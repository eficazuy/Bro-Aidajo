// Banco del PACKING: bultos, etiquetas y control de salida.
//
// Del depósito no sale mercadería: salen cajas cerradas, con una etiqueta y un
// número. Lo que se vigila acá es que la plataforma pueda contestar las tres
// preguntas que aparecen el día del reclamo, y que hoy no tienen respuesta:
// cuántas cajas se le dieron al chofer, qué había adentro de cada una, y quién
// dijo que el camión podía irse.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8093';
const DUENIO = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

let bien = 0, mal = 0;
const fallas = [];
const afirmar = (ok, que) => { if (ok) bien++; else { mal++; fallas.push(que); } };

const valor = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valor(x)])) } };
  return { stringValue: String(v) };
};
const crudo = (f) => {
  if (!f) return null;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('doubleValue' in f) return f.doubleValue;
  if ('stringValue' in f) return f.stringValue;
  if ('timestampValue' in f) return f.timestampValue;
  if ('booleanValue' in f) return f.booleanValue;
  if ('nullValue' in f) return null;
  if ('mapValue' in f) return Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, crudo(v)]));
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(crudo);
  return null;
};

async function vaciar() {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROYECTO}/accounts`, { method: 'DELETE' });
}
async function sembrar(ruta, datos) {
  const r = await fetch(`${FIRESTORE}/${ruta}`, {
    method: 'PATCH', headers: DUENIO,
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, valor(v)])) })
  });
  if (!r.ok) throw new Error(`no se pudo sembrar ${ruta}: ${r.status} ${await r.text()}`);
}
async function crearCuenta(correo, clave) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: correo, password: clave, returnSecureToken: true })
  });
  const d = await r.json();
  if (!d.localId) throw new Error(`no se pudo crear la cuenta: ${JSON.stringify(d)}`);
  return d;
}
const leer = async (ruta) => {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  if (!r.ok) return null;
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, crudo(v)]));
};
async function listar(coleccion) {
  const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}?pageSize=300`, { headers: DUENIO });
  const d = await r.json();
  return (d.documents || []).map((x) => ({
    id: decodeURIComponent(x.name.split('/').pop()),
    ...Object.fromEntries(Object.entries(x.fields || {}).map(([k, v]) => [k, crudo(v)]))
  }));
}

function servir() {
  return spawn('python3', ['-m', 'http.server', '8093', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

async function enElMotor(pagina, modulo, fn, arg) {
  return pagina.evaluate(async ({ modulo, fn, arg }) => {
    try {
      const m = await import(`./js/${modulo}`);
      const r = await m[fn](...(Array.isArray(arg) ? arg : [arg]));
      if (r?.promesa) await r.promesa;
      return { ok: true, dato: JSON.parse(JSON.stringify(r ?? null)) };
    } catch (e) { return { ok: false, error: String(e?.message || e) }; }
  }, { modulo, fn, arg });
}

/**
 * Escribe derecho a la base, salteando el motor: la única forma de medir una
 * regla. Medir "no se pudo cambiar el contenido" llamando al motor no prueba
 * nada de la base, porque el motor ni siquiera tiene esa función. La pantalla
 * es del lado de afuera; lo que importa se frena en la regla.
 */
async function derechoALaBase(pagina, bultoId, cambios) {
  return pagina.evaluate(async ({ bultoId, cambios }) => {
    try {
      const n = await import('./js/nube.js');
      await n.updateDoc(n.doc(n.db, 'empresas', 'empresa', 'bultos', bultoId), cambios);
      return { ok: true };
    } catch (e) { return { ok: false, error: `${e?.code || ''} ${e?.message || e}`.trim() }; }
  }, { bultoId, cambios });
}

const hastaQue = async (fn, cuanto = 9000) => {
  const fin = Date.now() + cuanto;
  while (Date.now() < fin) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
};

const servidores = [];
const navegadores = [];

try {
  servidores.push(servir());
  await new Promise((r) => setTimeout(r, 900));
  await vaciar();

  const admin = await crearCuenta('jefe@acme.uy', 'una-clave-larga');
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: {
      brosDanAltas: true, conteoCiego: 'opcional', fefo: 'sugerido',
      permiteStockNegativo: false, diasMinimosDespacho: 0,
      modulos: { pedidos: true, precios: true, lotes: true, pallets: true, conteos: true, tareas: true }
    }
  });
  await sembrar(`usuarios/${admin.localId}`, {
    empresaId: 'empresa', miembroId: 'jefe', rol: 'admin', numeroBro: null,
    nombre: 'Laura', activo: true, codigo: null
  });
  await sembrar('empresas/empresa/miembros/jefe', {
    miembroId: 'jefe', rol: 'admin', nombre: 'Laura', activo: true, uids: [admin.localId], numeroBro: null, codigo: null
  });

  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' }],
    barcodes: ['7730111000111'], controlaLote: false, peso: 0.52
  });
  await sembrar('empresas/empresa/productos/AGU-2L', {
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000222' }],
    barcodes: ['7730111000222'], controlaLote: false, peso: 2
  });
  // SIN PESO EN LA FICHA, a propósito: es el caso que decide si la plataforma
  // inventa un peso o se calla.
  await sembrar('empresas/empresa/productos/YER-1K', {
    sku: 'YER-1K', descripcion: 'Yerba 1 kg', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000333' }],
    barcodes: ['7730111000333'], controlaLote: false
  });

  await sembrar('empresas/empresa/ubicaciones/05-02-A-01', {
    codigo: '05-02-A-01', zona: 'Almacén', depositoId: 'principal', tipo: 'rack',
    capacidadPallets: 5, ocupados: 0, estado: 'activa', secuenciaPicking: 120,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });
  await sembrar('empresas/empresa/ubicaciones/MUELLE-1', {
    codigo: 'MUELLE-1', zona: 'Salida', depositoId: 'principal', tipo: 'muelle',
    capacidadPallets: 20, ocupados: 0, estado: 'activa',
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });
  await sembrar('empresas/empresa/clientes/CLI-1', {
    clienteId: 'CLI-1', nombre: 'Almacén El Trigal', direccion: 'Rivera 1234', activo: true
  });

  const navegador = await chromium.launch();
  navegadores.push(navegador);
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/Montevideo', locale: 'es-UY' });
  const pc = await ctx.newPage();
  const errores = [];
  pc.on('pageerror', (e) => errores.push(String(e)));
  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav', { timeout: 25000 });

  const esperar = (ms = 900) => new Promise((r) => setTimeout(r, ms));

  // Mercadería para preparar.
  for (const [sku, cuanto] of [['CER-473', 400], ['AGU-2L', 200], ['YER-1K', 100]]) {
    await enElMotor(pc, 'stock.js', 'registrarMovimiento', [{
      tipo: 'recepcion', sku, cantidad: cuanto, hacia: { ubicacion: '05-02-A-01', palletId: 'SIN-PALLET' }
    }]);
  }
  await esperar(1200);

  // Un pedido preparado: dos productos juntados, uno de ellos incompleto.
  const creado = await enElMotor(pc, 'pedidos.js', 'crearPedido', {
    clienteId: 'CLI-1', direccionEntrega: 'Rivera 1234', fechaEntrega: '2027-01-15'
  });
  const PE = creado.dato;
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE, { sku: 'CER-473', cantidadPedida: 120 }]);
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE, { sku: 'AGU-2L', cantidadPedida: 30 }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PE);
  await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PE, {}]);
  await esperar();
  await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [PE, 'CER-473', { ubicacion: '05-02-A-01', cantidad: 120 }]);
  // Del agua se juntan 20 de 30: lo que falta NO tiene que aparecer en ninguna
  // caja, porque no está adentro de ninguna caja.
  await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [PE, 'AGU-2L', { ubicacion: '05-02-A-01', cantidad: 20 }]);
  await esperar(1200);
  const termino = await enElMotor(pc, 'pedidos.js', 'terminarPreparacion', [PE, { motivoDelFaltante: 'no había' }]);
  afirmar(termino.ok, `el pedido no terminó la preparación: ${termino.error}`);
  await esperar();

  // ====================================================== 1. no se embala más de lo que se juntó
  //
  // Es la falla que le escribe al cliente que le mandaron algo que no salió.
  // La etiqueta es lo que él cuenta contra la caja: si dice 30 y hay 20, el
  // reclamo lo gana él y tiene razón.
  const deMas = await enElMotor(pc, 'bultos.js', 'armarBultos', [PE, [{ contenido: [{ sku: 'AGU-2L', cantidad: 30 }] }]]);
  afirmar(!deMas.ok, 'se etiquetaron 30 unidades de agua cuando sólo se juntaron 20: la etiqueta promete lo que no está en la caja');
  afirmar(/prepararon 20|no se puede embalar/i.test(deMas.error || ''),
    `rechazó embalar de más con un error que no dice qué pasó: "${deMas.error}"`);

  const ajeno = await enElMotor(pc, 'bultos.js', 'armarBultos', [PE, [{ contenido: [{ sku: 'YER-1K', cantidad: 1 }] }]]);
  afirmar(!ajeno.ok && /no está preparado/i.test(ajeno.error || ''),
    `entró en el bulto un producto que no es de este pedido: "${ajeno.error}"`);

  const vacio = await enElMotor(pc, 'bultos.js', 'armarBultos', [PE, [{ contenido: [] }]]);
  afirmar(!vacio.ok && /vac[íi]o/i.test(vacio.error || ''),
    `se etiquetó un bulto vacío: "${vacio.error}"`);

  afirmar((await listar('bultos')).length === 0,
    'quedó escrito un bulto de los intentos que tenían que fallar: se revisa todo antes de escribir nada, porque un reparto que falla por la mitad deja cajas etiquetadas y cajas sin etiquetar y nadie sabe cuáles');

  // ====================================================== 2. tres cajas de un pedido
  const tres = await enElMotor(pc, 'bultos.js', 'armarBultos', [PE, [
    { contenido: [{ sku: 'CER-473', cantidad: 60 }] },
    { contenido: [{ sku: 'CER-473', cantidad: 60 }] },
    { contenido: [{ sku: 'AGU-2L', cantidad: 20 }] }
  ]]);
  afirmar(tres.ok, `no se pudieron armar los tres bultos: ${tres.error}`);
  await esperar();

  const cajas = await listar('bultos');
  afirmar(cajas.length === 3, `tendrían que ser tres cajas y hay ${cajas.length}`);
  afirmar(cajas.every((b) => /^B-\d{4}$/.test(b.bultoId)),
    `algún bulto no tiene número propio: ${cajas.map((b) => b.bultoId).join(', ')}`);
  afirmar(new Set(cajas.map((b) => b.numero)).size === 3, 'dos bultos comparten número');
  afirmar(cajas.every((b) => b.pedidoId === PE),
    'algún bulto no dice a qué pedido pertenece: sin eso no hay nada que reclamar');
  afirmar(cajas.every((b) => b.armadoPor?.nombre === 'Laura'),
    'el bulto no quedó firmado por quien lo armó');

  // Y lo que ya está adentro de una caja no se vuelve a embalar: dos etiquetas
  // dirían tener la misma mercadería, y el control de salida contaría dos veces
  // lo que salió una. El agua está toda adentro de la tercera caja.
  const dosVeces = await enElMotor(pc, 'bultos.js', 'armarBultos', [PE, [{ contenido: [{ sku: 'AGU-2L', cantidad: 20 }] }]]);
  afirmar(!dosVeces.ok,
    'se armó otra caja con mercadería que ya está adentro de otra: dos etiquetas dirían tener lo mismo y el control de salida contaría dos veces lo que salió una');
  afirmar(/ya hay 20 en otro bulto/i.test(dosVeces.error || ''),
    `lo rechazó sin decir que ya estaba embalado: "${dosVeces.error}"`);

  // ====================================================== 3. el peso se calcula, no se pide
  const laDeCerveza = cajas.find((b) => (b.contenido || []).some((c) => c.sku === 'CER-473'));
  afirmar(laDeCerveza?.peso === 31.2,
    `60 cervezas de 520 g pesan 31,2 kg y el bulto dice ${laDeCerveza?.peso}: pedir el peso a mano bulto por bulto es garantizar que nadie lo cargue`);

  // ...y cuando falta el peso de un producto, se calla. Media caja pesada no es
  // un peso: decir "2 kg" cuando faltan tres productos es peor que no decir nada.
  const conYerba = await enElMotor(pc, 'pedidos.js', 'crearPedido', { clienteId: 'CLI-1', direccionEntrega: 'Rivera 1234' });
  const PE2 = conYerba.dato;
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE2, { sku: 'YER-1K', cantidadPedida: 4 }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PE2);
  await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PE2, {}]);
  await esperar();
  await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [PE2, 'YER-1K', { ubicacion: '05-02-A-01', cantidad: 4 }]);
  await esperar(1000);
  await enElMotor(pc, 'pedidos.js', 'terminarPreparacion', [PE2, {}]);
  await esperar();
  const sinPeso = await enElMotor(pc, 'bultos.js', 'embalarTodoJunto', [PE2, {}]);
  afirmar(sinPeso.ok, `no se pudo embalar el pedido de la yerba: ${sinPeso.error}`);
  await esperar();
  const laDeYerba = (await listar('bultos')).find((b) => b.pedidoId === PE2);
  afirmar(laDeYerba?.peso === null,
    `un producto sin peso en la ficha y el bulto igual declara ${laDeYerba?.peso} kg: null no es cero, es que no me lo dijeron`);

  // ====================================================== 4. el caso simple es un toque
  afirmar((laDeYerba?.contenido || []).length === 1 && laDeYerba?.contenido?.[0]?.cantidad === 4,
    'embalar todo junto no metió lo preparado en una sola caja: el caso simple tiene que seguir siendo un toque o nadie lo usa');

  // ====================================================== 5. la etiqueta dice 2 de 3
  //
  // De acá en adelante el banco se cuida de seguir con menos cajas de las que
  // esperaba: con una falla puesta, reventar acá le hace perder todos los
  // hallazgos que vienen después, que es justo cuando más sirven.
  const porNumero = [...cajas].sort((a, b) => a.numero - b.numero);
  const segunda = porNumero[1];
  if (!segunda) afirmar(false, 'no hay una segunda caja que etiquetar: el reparto en tres bultos no se armó');
  const etiqueta = segunda
    ? await enElMotor(pc, 'bultos.js', 'loQueDiceLaEtiqueta', [segunda.bultoId])
    : { ok: false, error: 'no hay caja', dato: {} };
  afirmar(etiqueta.ok, `no se pudo armar la etiqueta: ${etiqueta.error}`);
  afirmar(etiqueta.dato?.esEl === 2 && etiqueta.dato?.deCuantos === 3,
    `la etiqueta tendría que decir "2 de 3" y dice "${etiqueta.dato?.esEl} de ${etiqueta.dato?.deCuantos}": sin eso el cliente no puede contar`);
  afirmar(etiqueta.dato?.cliente === 'Almacén El Trigal',
    `la etiqueta no dice a quién va: "${etiqueta.dato?.cliente}"`);
  afirmar(etiqueta.dato?.direccion === 'Rivera 1234',
    `la etiqueta no lleva la dirección: "${etiqueta.dato?.direccion}"`);

  // ====================================================== 6. el control de salida
  const antes = await enElMotor(pc, 'bultos.js', 'comoVaLaSalida', [PE]);
  afirmar(antes.dato?.deCuantos === 3 && antes.dato?.salieron === 0,
    `antes de cargar el camión tendría que decir 0 de 3 y dice ${antes.dato?.salieron} de ${antes.dato?.deCuantos}`);
  afirmar(antes.dato?.estanTodos === false, 'dice que están todos sin que haya salido ninguno');

  const ordenadas = porNumero;
  if (ordenadas.length < 3) {
    afirmar(false, `el control de salida se mide sobre tres cajas y hay ${ordenadas.length}: lo que sigue no se pudo probar`);
  }
  if (ordenadas.length >= 3) {
    await enElMotor(pc, 'bultos.js', 'marcarSalida', [ordenadas[0].bultoId]);
    await enElMotor(pc, 'bultos.js', 'marcarSalida', [ordenadas[2].bultoId]);
  }
  await esperar();

  const aMedias = await enElMotor(pc, 'bultos.js', 'comoVaLaSalida', [PE]);
  afirmar(aMedias.dato?.salieron === 2, `salieron dos y dice ${aMedias.dato?.salieron}`);
  afirmar(aMedias.dato?.faltan?.length === 1 && aMedias.dato.faltan[0] === (ordenadas[1]?.bultoId ?? 'B-0000'),
    `tiene que decir QUÉ bulto falta, por número, y dice ${JSON.stringify(aMedias.dato?.faltan)}: "falta uno" no sirve, "falta el B-0002" sí`);
  afirmar(aMedias.dato?.estanTodos === false, 'falta una caja y dice que están todas');

  // Escanear dos veces la misma caja no es error de nadie: en la puerta se
  // escanea rápido. Se contesta que ya estaba y la hora sigue siendo la primera.
  const repetido = await enElMotor(pc, 'bultos.js', 'marcarSalida', [ordenadas[0].bultoId]);
  afirmar(repetido.ok && repetido.dato?.yaEstaba === true,
    `escanear dos veces la misma caja tendría que contestar que ya estaba, y contestó: ${repetido.ok ? JSON.stringify(repetido.dato) : repetido.error}`);

  const inventado = await enElMotor(pc, 'bultos.js', 'marcarSalida', ['B-9999']);
  afirmar(!inventado.ok && /no existe/i.test(inventado.error || ''),
    `una etiqueta que no es de acá pasó el control: "${inventado.error}"`);

  // ====================================================== 7. el bulto no toca el stock
  const hayAhora = await pc.evaluate(async () => {
    const m = await import('./js/stock.js');
    const e = await m.existencias({ sku: 'CER-473' });
    return e.reduce((a, x) => a + (x.cantidad || 0), 0);
  });
  afirmar(hayAhora === 400,
    `embalar y marcar la salida movió el stock: había 400 y quedaron ${hayAhora}. El bulto dice cómo está empaquetado lo ya preparado; la mercadería sale del depósito cuando se despacha el pedido`);

  // ====================================================== 8. anular, no borrar
  const sinMotivo = await enElMotor(pc, 'bultos.js', 'anularBulto', [(ordenadas[1]?.bultoId ?? 'B-0000'), '']);
  afirmar(!sinMotivo.ok && /por qu[ée]/i.test(sinMotivo.error || ''),
    `se anuló un bulto sin decir por qué: una etiqueta impresa que deja de valer sin explicación vuelve a aparecer en la puerta. "${sinMotivo.error}"`);

  const anulado = await enElMotor(pc, 'bultos.js', 'anularBulto', [(ordenadas[1]?.bultoId ?? 'B-0000'), 'Se rompió la caja y se rearmó']);
  afirmar(anulado.ok, `no se pudo anular el bulto: ${anulado.error}`);
  await esperar();
  const siguePero = await leer(`empresas/empresa/bultos/${(ordenadas[1]?.bultoId ?? 'B-0000')}`);
  afirmar(siguePero?.estado === 'anulado',
    'el bulto anulado se borró en vez de quedar anulado: una etiqueta impresa que no nombra nada deja al de la puerta sin saber si el error es suyo');
  afirmar(siguePero?.anuladoPorque === 'Se rompió la caja y se rearmó', 'el bulto anulado no guarda por qué');

  const yaSalio = await enElMotor(pc, 'bultos.js', 'anularBulto', [(ordenadas[0]?.bultoId ?? 'B-0000'), 'me equivoqué']);
  afirmar(!yaSalio.ok && /ya sali[óo]/i.test(yaSalio.error || ''),
    `se anuló un bulto que ya salió del depósito: eso no se anula, se corrige con una devolución. "${yaSalio.error}"`);

  // Y el anulado sale de la cuenta: si no, el control pide para siempre una
  // caja que ya no existe y el de la puerta aprende a ignorar el aviso.
  const trasAnular = await enElMotor(pc, 'bultos.js', 'comoVaLaSalida', [PE]);
  afirmar(trasAnular.dato?.deCuantos === 2 && trasAnular.dato?.estanTodos === true,
    `anulada la caja rota quedan dos y las dos salieron, así que están todos: dice ${trasAnular.dato?.salieron} de ${trasAnular.dato?.deCuantos}`);

  // ====================================================== 9. lo que se frena en la regla
  //
  // El contenido de una caja etiquetada no se cambia nunca: el cliente cuenta
  // contra la etiqueta. Y una salida no se deshace: "salió a las 16:40 y la
  // despachó Richard" es la única respuesta que sirve cuando falta una caja.
  // SE MIDE SOBRE UNA CAJA TODAVÍA ARMADA, no sobre una que ya salió.
  //
  // La primera versión de esta prueba golpeaba la caja que ya había pasado por
  // la puerta, y con la regla del contenido rota de par en par el banco siguió
  // en verde: lo que frenaba la escritura era la cláusula del estado, no la del
  // contenido. Es la misma lección que ya apareció en la etapa 5 y van dos:
  // medir en un lugar donde la falla no vive da verde sin probar nada.
  const laDeYerbaId = laDeYerba?.id;
  afirmar(!!laDeYerbaId, 'no hay una caja todavía armada sobre la cual medir la regla del contenido');
  const cambiarContenido = await derechoALaBase(pc, laDeYerbaId ?? 'B-0000', {
    contenido: [{ sku: 'YER-1K', cantidad: 999 }]
  });
  afirmar(!cambiarContenido.ok,
    'se pudo cambiar lo que una caja etiquetada dice tener: la etiqueta ya está pegada y el cliente va a contar contra ella');
  // Y el peso declarado SÍ se puede corregir: es lo único de la etiqueta que se
  // corrige, porque el resto ya se imprimió.
  const corregirPeso = await derechoALaBase(pc, laDeYerbaId ?? 'B-0000', { pesoDeclarado: 4.2 });
  afirmar(corregirPeso.ok,
    `no se pudo corregir el peso declarado de una caja armada: ${corregirPeso.error}. Es lo único que se corrige, y hay que poder`);

  const deshacerSalida = await derechoALaBase(pc, (ordenadas[2]?.bultoId ?? 'B-0000'), { estado: 'armado' });
  afirmar(!deshacerSalida.ok,
    'se pudo deshacer la salida de un bulto: si la hora y la firma se pueden borrar, no sirven para contestar un reclamo');

  const borrar = await pc.evaluate(async (id) => {
    try {
      const n = await import('./js/nube.js');
      await n.deleteDoc(n.doc(n.db, 'empresas', 'empresa', 'bultos', id));
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e?.message || e) }; }
  }, (ordenadas[2]?.bultoId ?? 'B-0000'));
  afirmar(!borrar.ok, 'se pudo borrar un bulto: la etiqueta ya se imprimió y puede estar pegada en una caja');

  // Y lo que estaba en la caja anulada VUELVE A ESTAR LIBRE para embalar: para
  // eso se anula. Si quedara contado como embalado, la única forma de rearmar
  // una caja rota sería inventar un pedido nuevo.
  const rearmar = await enElMotor(pc, 'bultos.js', 'armarBultos', [PE, [{ contenido: [{ sku: 'CER-473', cantidad: 60 }] }]]);
  afirmar(rearmar.ok,
    `no se pudo rearmar la caja que se había anulado: ${rearmar.error}. Para eso se anula: si su mercadería quedara contada como embalada, una caja rota no se podría volver a armar`);
  await esperar();

  // ====================================================== 10. el número no se reusa
  const contador = await leer('empresas/empresa/contadores/bultos');
  afirmar((contador?.ultimo || 0) >= 4,
    `el contador de bultos tendría que ir en 4 o más y va en ${contador?.ultimo}: un número que se reusa hace que una etiqueta vieja nombre otra cosa`);

  // ====================================================== 11. los que se quedaron
  //
  // La salida no se frena por un bulto que falta: se avisa y se deja salir,
  // porque frenar un camión desde una pantalla es la forma más rápida de que el
  // depósito deje de usar la plataforma. Pero eso no se puede perder.
  const tercero = await enElMotor(pc, 'pedidos.js', 'crearPedido', { clienteId: 'CLI-1', direccionEntrega: 'Rivera 1234' });
  const PE3 = tercero.dato;
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE3, { sku: 'CER-473', cantidadPedida: 24 }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PE3);
  await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PE3, {}]);
  await esperar();
  await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [PE3, 'CER-473', { ubicacion: '05-02-A-01', cantidad: 24 }]);
  await esperar(1000);
  await enElMotor(pc, 'pedidos.js', 'terminarPreparacion', [PE3, {}]);
  await esperar();
  await enElMotor(pc, 'bultos.js', 'armarBultos', [PE3, [
    { contenido: [{ sku: 'CER-473', cantidad: 12 }] },
    { contenido: [{ sku: 'CER-473', cantidad: 12 }] }
  ]]);
  await esperar();

  const delTercero = (await listar('bultos')).filter((b) => b.pedidoId === PE3).sort((a, b) => a.numero - b.numero);
  // Sale una sola de las dos, y el camión se va igual.
  await enElMotor(pc, 'bultos.js', 'marcarSalida', [(delTercero[0]?.bultoId ?? 'B-0000')]);
  await esperar();
  const despacho = await enElMotor(pc, 'pedidos.js', 'despachar', [PE3, {}]);
  afirmar(despacho.ok,
    `la plataforma frenó el despacho porque faltaba un bulto: se avisa, no se frena. "${despacho.error}"`);
  await esperar(1400);

  const quedaron = await enElMotor(pc, 'bultos.js', 'losQueSeQuedaron');
  afirmar(quedaron.ok, `no se pudo mirar qué bultos se quedaron: ${quedaron.error}`);
  afirmar((quedaron.dato || []).some((b) => b.bultoId === (delTercero[1]?.bultoId ?? 'B-0000')),
    `el camión se fue sin una caja y al otro día no aparece en ningún lado: ${JSON.stringify((quedaron.dato || []).map((b) => b.bultoId))}`);
  afirmar(!(quedaron.dato || []).some((b) => b.pedidoId === PE2),
    'un bulto de un pedido que todavía no se despachó figura como "se quedó": eso manda a alguien a buscar una caja que está donde tiene que estar');

  // ====================================================== 12. el celular, que es donde se embala
  //
  // Todo lo de arriba entra por el motor. Esto entra por la misma puerta que el
  // que embala: el celular. Es la mitad que el motor no muestra —el botón que
  // no está, la cámara que queda prendida, el formulario que no se puede
  // completar con guantes—, y en este proyecto ya apareció más de una vez.
  const CELULAR = { width: 390, height: 844 };
  const ESPIAR_LA_CAMARA = `
    window.__pistas = [];
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (...a) => {
      const flujo = await original(...a);
      window.__pistas.push(...flujo.getTracks());
      return flujo;
    };`;

  await sembrar('empresas/empresa/miembros/bro-1', {
    miembroId: 'bro-1', rol: 'bro', nombre: 'Richard', activo: true, uids: [], numeroBro: 1,
    codigo: 'CODIGOCODIGOCODIGOCODIGO1'
  });
  await sembrar('invitaciones/CODIGOCODIGOCODIGOCODIGO1', {
    empresaId: 'empresa', miembroId: 'bro-1', rol: 'bro', numeroBro: 1, nombre: 'Richard',
    usada: false, revocada: false, creadaEl: new Date(), expira: new Date(Date.now() + 864e5)
  });

  // UN NAVEGADOR CON CÁMARA FALSA, aparte.
  //
  // El navegador de arriba no tiene cámara, así que getUserMedia falla: el
  // visor se dibuja igual, la pantalla cae en "escribí el número" y las dos
  // pruebas de cámara dan verde sin haber prendido nada. Con la falla de la
  // cámara puesta a propósito, el banco ni se enteraba.
  const celular = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
  });
  navegadores.push(celular);
  const ctxBro = await celular.newContext({
    viewport: CELULAR, permissions: ['camera'], hasTouch: true, isMobile: true,
    timezoneId: 'America/Montevideo', locale: 'es-UY'
  });
  await ctxBro.addInitScript(ESPIAR_LA_CAMARA);
  const tel = await ctxBro.newPage();
  const erroresBro = [];
  tel.on('pageerror', (e) => erroresBro.push(String(e)));
  await tel.goto(`${SITIO}/terminal.html?emulador=1&q=CODIGOCODIGOCODIGOCODIGO1`);
  await tel.waitForSelector('#escanear', { timeout: 20000 });

  // Un pedido preparado y sin embalar, para hacerlo desde el celular.
  const cuarto = await enElMotor(pc, 'pedidos.js', 'crearPedido', { clienteId: 'CLI-1', direccionEntrega: 'Rivera 1234' });
  const PE4 = cuarto.dato;
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE4, { sku: 'CER-473', cantidadPedida: 36 }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PE4);
  await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PE4, {}]);
  await esperar();
  await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [PE4, 'CER-473', { ubicacion: '05-02-A-01', cantidad: 36 }]);
  await esperar(1000);
  await enElMotor(pc, 'pedidos.js', 'terminarPreparacion', [PE4, {}]);
  await esperar();

  const hayTecla = await tel.locator('[data-ir="bultos"]').count() > 0;
  afirmar(hayTecla,
    'el celular no tiene cómo llegar a embalar: sin la tecla en el turno, el módulo existe y nadie lo encuentra');
  // Si no está la tecla se entra por la dirección, para que el resto del banco
  // igual se corra: una falla que tapa a las otras diez que venían atrás es
  // media prueba.
  if (hayTecla) await tel.click('[data-ir="bultos"]');
  else await tel.goto(`${SITIO}/terminal.html?emulador=1#bultos`);
  await tel.waitForSelector('#a-la-puerta', { timeout: 20000 });

  const elRenglon = tel.locator(`[data-pedido="${PE4}"]`);
  afirmar(await elRenglon.count() > 0, 'el pedido preparado y sin embalar no aparece en la pantalla de embalar');
  await elRenglon.click();
  await tel.waitForSelector('#todo-junto', { timeout: 20000 });

  const loQueFalta = (await tel.textContent('.pagina-bro')) || '';
  afirmar(/36/.test(loQueFalta),
    `la pantalla no dice cuántas unidades faltan embalar: "${loQueFalta.replace(/\s+/g, ' ').slice(0, 140)}"`);

  // EL CASO SIMPLE ES UN TOQUE: todo el pedido en una caja, y sale la etiqueta.
  await tel.click('#todo-junto');
  const salioLaEtiqueta = await tel.waitForSelector('.qr-hoja.etiqueta', { timeout: 20000 }).then(() => true).catch(() => false);
  if (!salioLaEtiqueta) {
    const porque = ((await tel.textContent('#dicho')) || '').replace(/\s+/g, ' ');
    afirmar(false, `embalar desde el celular no llegó a la etiqueta. La pantalla dijo: "${porque || 'nada'}"`);
  }
  const laEtiqueta = (await tel.textContent('.qr-hoja.etiqueta')) || '';
  afirmar(/B-\d{4}/.test(laEtiqueta), `la etiqueta no muestra el número del bulto: "${laEtiqueta.replace(/\s+/g, ' ')}"`);
  afirmar(/1 de 1/.test(laEtiqueta), `la etiqueta no dice "1 de 1": "${laEtiqueta.replace(/\s+/g, ' ')}"`);
  afirmar(/El Trigal/.test(laEtiqueta), `la etiqueta no dice a quién va: "${laEtiqueta.replace(/\s+/g, ' ')}"`);
  afirmar(await tel.locator('.qr-hoja.etiqueta canvas').count() > 0, 'la etiqueta no trae el QR');
  // El QR se dibuja de verdad, no queda un lienzo en blanco: es el que se
  // escanea en la puerta, y uno vacío se descubre con el camión cargado.
  const tinta = await tel.evaluate(() => {
    const c = document.querySelector('.qr-hoja.etiqueta canvas');
    if (!c) return 0;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let negros = 0;
    // SE MIRA TAMBIÉN EL ALFA. Un lienzo en el que nadie dibujó está
    // transparente, y en un píxel transparente el rojo vale cero: contando sólo
    // el color, un QR que no se dibujó se contaba entero como tinta, y la
    // prueba daba verde con el lienzo en blanco.
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && d[i] < 128) negros++;
    return negros;
  });
  afirmar(tinta > 50, `el QR de la etiqueta quedó en blanco (${tinta} puntos dibujados)`);
  await tel.click('#cerrar-etiqueta');

  // ====================================================== 13. la puerta, con la cámara
  await tel.waitForSelector('#a-la-puerta, #volver', { timeout: 20000 });
  await tel.click('#volver');
  await tel.waitForSelector('#a-la-puerta', { timeout: 20000 });
  await tel.click('#a-la-puerta');
  await tel.waitForSelector('#a-mano', { timeout: 20000 });

  // Y SE MIDE QUE LA CÁMARA ARRANCÓ, no que el visor está dibujado: el visor se
  // dibuja antes de pedir permiso, así que existe igual cuando la cámara falla.
  const arranco = await tel.waitForFunction(
    () => (window.__pistas || []).some((p) => p.readyState === 'live'),
    null, { timeout: 15000 }
  ).then(() => true).catch(() => false);
  afirmar(arranco, 'el control de salida no prende la cámara: en la puerta no se escribe, se escanea');

  const delCuarto = (await listar('bultos')).filter((b) => b.pedidoId === PE4);
  afirmar(delCuarto.length === 1, `el celular tendría que haber armado una caja y armó ${delCuarto.length}`);

  // Se escribe el número a mano, que es lo que se hace cuando el QR está
  // arrugado o la caja está abajo de otras tres.
  await tel.fill('#a-mano', delCuarto[0].bultoId);
  await tel.press('#a-mano', 'Enter');
  // Se espera LA CUENTA, no el aviso: la cuenta se dibuja un instante después
  // —hay que ir a buscar los hermanos del bulto— y mirar antes da un verde o un
  // rojo que dependen de la velocidad de la máquina.
  const contesto = await tel.waitForFunction(
    () => (document.querySelector('#cuenta')?.textContent || '').trim().length > 0,
    null, { timeout: 15000 }
  ).then(() => true).catch(() => false);
  afirmar(contesto, `la puerta no contestó la cuenta. El aviso dijo: "${((await tel.textContent('#dicho')) || '').trim()}"`);

  const loQueDice = (await tel.textContent('.pagina-bro')) || '';
  afirmar(/Están l|están los|Están el|1 de 1|Salieron 1/i.test(loQueDice),
    `la puerta no contesta la cuenta: "${loQueDice.replace(/\s+/g, ' ').slice(0, 160)}"`);

  await esperar();
  const yaSalido = await leer(`empresas/empresa/bultos/${delCuarto[0].bultoId}`);
  afirmar(yaSalido?.estado === 'salido',
    `se escaneó en la puerta y el bulto no quedó marcado como salido: está ${yaSalido?.estado}`);
  afirmar(yaSalido?.salidaPor?.numeroBro === 1,
    'la salida no quedó firmada por el que la escaneó: sin eso no hay quién conteste cuando falta una caja');

  // Una etiqueta que no es de acá, escrita a mano: tiene que decirlo y no
  // romperse. Es lo que pasa cuando llega una caja de otro depósito.
  await tel.fill('#a-mano', 'B-7777');
  await tel.press('#a-mano', 'Enter');
  // `afirmar(true, ...)` era lo que había acá: una aserción que se da la razón
  // sola y no mide nada. Lo que importa es QUÉ dice, y que lo diga.
  const avisoDeLaRara = await tel.waitForFunction(
    () => {
      const t = document.querySelector('#dicho')?.textContent || '';
      return t.includes('B-7777') ? t : false;
    },
    null, { timeout: 15000 }
  ).then((h) => h.jsonValue()).catch(() => '');
  afirmar(/no existe/i.test(avisoDeLaRara),
    `una etiqueta que no es de este depósito tiene que decir que no existe, y dijo: "${avisoDeLaRara.trim() || 'nada'}"`);

  // Y AL SALIR, LA CÁMARA SE APAGA. Una cámara olvidada se come la batería del
  // turno y sigue leyendo lo que le pase por delante.
  await tel.click('#volver');
  await tel.waitForSelector('#a-la-puerta', { timeout: 20000 });
  const prendida = await tel.evaluate(() => (window.__pistas || []).some((p) => p.readyState === 'live'));
  afirmar(!prendida, 'la cámara del control de salida quedó prendida al salir de la pantalla');

  afirmar(!erroresBro.length, `el celular tiró errores: ${erroresBro.slice(0, 2).join(' | ')}`);
  await ctxBro.close();

  afirmar(!errores.length, `la pantalla tiró errores: ${errores.slice(0, 2).join(' | ')}`);
} finally {
  for (const n of navegadores) await n.close();
  for (const s of servidores) s.kill();
}

console.log(`\n  ${bien} bien, ${mal} mal`);
if (fallas.length) {
  console.log('\n  Lo que falló:');
  for (const f of fallas) console.log(`   · ${f}`);
}
process.exit(mal ? 1 : 0);
