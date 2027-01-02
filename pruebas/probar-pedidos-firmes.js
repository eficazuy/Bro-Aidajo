// Banco de la etapa 2: PEDIDOS Y RESERVAS.
//
// Diez fallas que encontró la auditoría externa sobre la plataforma publicada.
// Cada caso de acá las reproduce antes de arreglarlas, y cada uno entra por la
// misma puerta que el usuario: o toca el botón, o llama la misma función que
// ese botón llama, con la sesión iniciada.
//
// Lo que se vigila en todos: que la reserva no quede colgada en ningún lado.
// Una reserva que sobra miente para abajo (el vendedor no puede prometer lo que
// hay) y una que falta miente para arriba (promete lo que no hay). Las dos se
// pagan con un cliente esperando.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8098';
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
async function sembrar(ruta, datos, soloEstos = null) {
  const mascara = soloEstos ? `?${soloEstos.map((c) => `updateMask.fieldPaths=${c}`).join('&')}` : '';
  const r = await fetch(`${FIRESTORE}/${ruta}${mascara}`, {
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
async function listar(coleccion) {
  const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}?pageSize=300`, { headers: DUENIO });
  const d = await r.json();
  return (d.documents || []).map((x) => ({
    id: decodeURIComponent(x.name.split('/').pop()),
    ...Object.fromEntries(Object.entries(x.fields || {}).map(([k, v]) => [k, crudo(v)]))
  }));
}
const leer = async (ruta) => {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  if (!r.ok) return null;
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, crudo(v)]));
};
async function hastaQue(f, intentos = 40) {
  for (let i = 0; i < intentos; i++) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

/** Como lo arma la app: el lote lleva el SKU adelante. */
const L = (sku, x) => `${sku}__${x}`;
const llave = (ubicacion, palletId, sku, loteId) => `${ubicacion}__${palletId}__${sku}__${loteId}`;
const existencia = async (k) => (await listar('existencias')).find((e) => e.id === k) || null;

/** Toda la reserva viva, para poder decir si alguna quedó colgada. */
async function reservas() {
  return (await listar('existencias'))
    .filter((e) => (e.reservado || 0) !== 0)
    .map((e) => `${e.id}=${e.reservado}`);
}

function servir() {
  return spawn('python3', ['-m', 'http.server', '8098', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

/** El motor, llamado desde la página con la sesión puesta. */
async function enElMotor(pagina, modulo, fn, arg) {
  return pagina.evaluate(async ({ modulo, fn, arg }) => {
    try {
      const m = await import(`./js/${modulo}`);
      const r = await m[fn](...(Array.isArray(arg) ? arg : [arg]));
      if (r?.promesa) await r.promesa;
      return { ok: true, dato: JSON.parse(JSON.stringify(r ?? null)) };
    } catch (e) { return { ok: false, error: String(e?.message || e), donde: String(e?.stack || '').split('\n').slice(0, 4).join(' | ') }; }
  }, { modulo, fn, arg });
}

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
  await sembrar('empresas/empresa/miembros/bro-1', {
    miembroId: 'bro-1', rol: 'bro', nombre: 'Diego', numeroBro: 1, activo: true, uids: []
  });
  await sembrar('invitaciones/CODIGOCODIGOCODIGOCODIGO1', {
    empresaId: 'empresa', miembroId: 'bro-1', rol: 'bro', numeroBro: 1, nombre: 'Diego',
    usada: false, revocada: false, creadaEl: new Date(), expira: new Date(Date.now() + 864e5)
  });

  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' }],
    barcodes: ['7730111000111'], controlaLote: true, controlaVencimiento: true, precio: 48
  });
  await sembrar('empresas/empresa/productos/AGU-2L', {
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000222' }],
    barcodes: ['7730111000222'], controlaLote: false, precio: 62
  });

  for (const [codigo, zona, tipo, secuencia] of [
    ['MUELLE 1', 'Salida', 'muelle', 90],
    ['03-12-B-01', 'Almacén', 'rack', 300],
    ['05-02-A-01', 'Almacén', 'rack', 120]
  ]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, zona, depositoId: 'principal', tipo, capacidadPallets: 6, ocupados: 0,
      estado: 'activa', secuenciaPicking: secuencia, permiteMezclaSku: true, permiteMezclaLote: true
    });
  }

  await sembrar('empresas/empresa/clientes/CLI-1', {
    clienteId: 'CLI-1', nombre: 'Supermercados del Centro', activo: true,
    direcciones: [{ nombre: 'Casa central', direccion: 'Rivera 1234' }]
  });
  await sembrar('empresas/empresa/clientes/CLI-2', {
    clienteId: 'CLI-2', nombre: 'Almacén La Esquina', activo: true,
    direcciones: [{ nombre: 'Local', direccion: 'Propios 500' }]
  });

  const navegador = await chromium.launch();
  navegadores.push(navegador);

  const entrarComoAdmin = async () => {
    // EL NAVEGADOR TRABAJA EN MONTEVIDEO, no en hora universal. Sin esto la
    // falla de la fecha no aparece nunca: el contenedor donde corre la prueba
    // está en UTC y ahí el día no se corre. El depósito no está en UTC.
    const ctx = await navegador.newContext({ timezoneId: 'America/Montevideo', locale: 'es-UY' });
    const p = await ctx.newPage();
    await p.goto(`${SITIO}/index.html?emulador=1`);
    await p.waitForSelector('#entrar');
    await p.fill('#correo', 'jefe@acme.uy');
    await p.fill('#clave', 'una-clave-larga');
    await p.click('#entrar');
    await p.waitForSelector('.nav', { timeout: 25000 });
    return { ctx, p };
  };

  const { p: pc } = await entrarComoAdmin();
  const errores = [];
  pc.on('pageerror', (e) => errores.push(String(e)));

  // Mercadería puesta con el mismo motor que usa el botón de cargar: el libro
  // arranca cuadrado.
  const enUnAnio = new Date(Date.now() + 400 * 864e5).toISOString().slice(0, 10);
  const enUnMes = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const poner = async (sku, ubicacion, cantidad, loteId, vencimiento, palletId = 'SIN-PALLET') =>
    enElMotor(pc, 'stock.js', 'registrarMovimiento', {
      tipo: 'recepcion', sku, cantidad, loteId, vencimiento,
      hacia: { ubicacion, palletId }
    });

  // Dos lotes del mismo producto: uno en pallet entero que vence en un año, y
  // otro suelto que vence en un mes. El que vence primero sale primero.
  const armado = await enElMotor(pc, 'pallets.js', 'armarPallet', {
    ubicacion: '03-12-B-01', tipoTarima: 'americano', lineas: []
  });
  afirmar(armado.ok, `no se pudo armar el pallet: ${armado.error}`);
  const PALLET = typeof armado.dato === 'string' ? armado.dato : (armado.dato?.palletId || 'P-0001');
  await poner('CER-473', '03-12-B-01', 40, L('CER-473', 'LARGO'), enUnAnio, PALLET);
  await poner('CER-473', '05-02-A-01', 200, L('CER-473', 'CORTO'), enUnMes);
  await poner('AGU-2L', '05-02-A-01', 100, 'SIN-LOTE', null);
  await hastaQue(async () => (await existencia(llave('05-02-A-01', 'SIN-PALLET', 'CER-473', L('CER-473', 'CORTO'))))?.cantidad === 200);

  // ============================================================ 2.7 el vencimiento manda
  //
  // Se sugirió un pallet entero que vence dentro de un año antes que un lote
  // que vence el mes que viene. El pallet entero ahorra pasos, pero lo que
  // vence primero sale primero: lo otro se vuelve mercadería vieja en el fondo
  // del rack y termina en la basura.
  const sugerido = await pc.evaluate(async () => {
    const { sugerirDe } = await import('./js/pedidos.js');
    const { existencias } = await import('./js/stock.js');
    const { listarUbicaciones } = await import('./js/maestros.js');
    const hay = await existencias({ sku: 'CER-473' });
    return sugerirDe(hay, { sku: 'CER-473', cantidad: 40, ubicaciones: await listarUbicaciones() }).sugerencias;
  });
  afirmar(/CORTO/.test(sugeridoPrimero(sugerido)),
    `la sugerencia manda a buscar el lote que vence en un año antes que el que vence en un mes: ${sugeridoPrimero(sugerido)}`);

  // ============================================================ 2.9 lo que se pide
  const pedido1 = await enElMotor(pc, 'pedidos.js', 'crearPedido', {
    clienteId: 'CLI-1', direccionEntrega: 'Rivera 1234', fechaEntrega: '2027-01-15'
  });
  afirmar(pedido1.ok, `no se pudo crear el pedido: ${pedido1.error}`);
  const PE1 = pedido1.dato;

  const inventado = await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE1, { sku: 'cerveza', cantidadPedida: 10 }]);
  afirmar(!inventado.ok, 'un pedido acepta un producto que no existe: se cargó la línea con el código "cerveza"');
  // Y tiene que fallar DICIENDO QUE NO EXISTE, no reventando por el camino: un
  // error de programa deja al encargado sin saber qué corregir, y además no
  // garantiza que la línea no se haya escrito.
  afirmar(/no existe/i.test(inventado.error || ''),
    `rechazó el producto inventado con un error que no se entiende: "${inventado.error}"`);
  afirmar(!(await leer(`empresas/empresa/pedidos/${PE1}/lineas/cerveza`)),
    'quedó escrita la línea de un producto que no existe');

  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE1, { sku: 'CER-473', cantidadPedida: 10 }]);
  const otraVez = await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE1, { sku: 'CER-473', cantidadPedida: 5 }]);
  const laLinea = await leer(`empresas/empresa/pedidos/${PE1}/lineas/CER-473`);
  afirmar(!otraVez.ok || laLinea?.cantidadPedida === 15,
    `agregar dos veces el mismo producto reemplazó la cantidad en vez de sumarla o preguntar: quedó en ${laLinea?.cantidadPedida}`);

  // ============================================================ 2.10 la fecha de entrega
  //
  // Este caso entra por la pantalla y no por el motor A PROPÓSITO: el día se
  // corría al convertirlo, y eso pasa justo en el formulario. Probándolo
  // desde el motor, la falla no aparece nunca.
  await pc.click('[data-ir="pedidos"]');
  await pc.waitForSelector('#nuevo', { timeout: 15000 });
  await pc.click('#nuevo');
  await pc.waitForSelector('#guardar');
  await pc.selectOption('#cliente', 'CLI-1');
  await pc.fill('#fecha', '2027-01-15');
  // Una marca propia, para medir ESTE pedido y no otro que ande dando vueltas
  // con fecha: la primera versión de esta prueba se miraba al pedido que había
  // creado el motor y daba verde con la falla puesta.
  await pc.fill('#referencia', 'OC-DE-LA-FECHA');
  await pc.click('#guardar');
  const laMarca = (ps) => ps.find((p) => p.referencia === 'OC-DE-LA-FECHA');
  await hastaQue(async () => !!laMarca(await listar('pedidos')));

  const conFecha = laMarca(await listar('pedidos'));
  afirmar(String(conFecha?.fechaEntrega || '').startsWith('2027-01-15'),
    `la fecha de entrega se guardó corrida: se pidió el 15/01/2027 y quedó ${conFecha?.fechaEntrega}`);
  // Y se mira el renglón DE ESE PEDIDO, no la lista entera: con otros pedidos
  // en pantalla, buscar la fecha suelta encuentra la de cualquiera.
  await pc.waitForSelector(`[data-pedido="${conFecha.id}"]`, { timeout: 15000 });
  const suRenglon = ((await pc.textContent(`[data-pedido="${conFecha.id}"]`)) || '').replace(/\s+/g, ' ');
  afirmar(/entrega 15\/01/.test(suRenglon),
    `la fecha de entrega no se muestra el día que se pidió: "${suRenglon.slice(0, 160)}"`);

  // ============================================================ 2.1 la salida de cada pedido
  //
  // Dos pedidos del mismo producto preparados a la vez: si lo preparado se
  // amontona suelto en el muelle, nadie sabe qué caja es de quién y despachar
  // uno se lleva lo del otro.
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE1, { sku: 'CER-473', cantidadPedida: 20, como: 'reemplazar' }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PE1);
  await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PE1, {}]);

  const pedido2 = await enElMotor(pc, 'pedidos.js', 'crearPedido', {
    clienteId: 'CLI-2', direccionEntrega: 'Propios 500', fechaEntrega: '2027-01-16'
  });
  const PE2 = pedido2.dato;
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE2, { sku: 'CER-473', cantidadPedida: 30 }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PE2);
  const prep2 = await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PE2, {}]);
  afirmar(prep2.ok, `el segundo pedido no pasó a preparación: ${prep2.error} ${prep2.donde || ''}`);

  const tomar = async (pedido, sku, datos) => enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [pedido, sku, datos]);
  await tomar(PE1, 'CER-473', { ubicacion: '05-02-A-01', loteId: L('CER-473', 'CORTO'), cantidad: 20 });
  await tomar(PE2, 'CER-473', { ubicacion: '05-02-A-01', loteId: L('CER-473', 'CORTO'), cantidad: 30 });

  const enLaSalida = (await listar('existencias')).filter((e) => e.ubicacion === 'MUELLE 1' && (e.cantidad || 0) > 0);
  afirmar(enLaSalida.length >= 2 && new Set(enLaSalida.map((e) => e.palletId)).size >= 2,
    `lo preparado para los dos pedidos quedó amontonado en la zona de salida sin separar: ${enLaSalida.map((e) => `${e.id}=${e.cantidad}`).join(', ')}`);

  await enElMotor(pc, 'pedidos.js', 'terminarPreparacion', [PE1, {}]);
  await enElMotor(pc, 'pedidos.js', 'despachar', [PE1, {}]);
  const loDelOtro = (await listar('existencias'))
    .filter((e) => e.ubicacion === 'MUELLE 1' && (e.cantidad || 0) > 0)
    .reduce((a, e) => a + e.cantidad, 0);
  afirmar(loDelOtro === 30,
    `despachar un pedido se llevó lo que estaba preparado para el otro: en la salida quedaron ${loDelOtro} y tenían que quedar 30`);

  // ============================================================ 2.2 cancelar lo preparado
  //
  // Cancelar un pedido ya preparado dejaba la mercadería tirada en el muelle:
  // no se ofrece como disponible, ningún pedido la puede tomar y nadie sabe que
  // hay que guardarla.
  await enElMotor(pc, 'pedidos.js', 'terminarPreparacion', [PE2, {}]);
  await enElMotor(pc, 'pedidos.js', 'cancelarPedido', [PE2, { motivo: 'El cliente lo dio de baja' }]);

  const cancelado = await leer(`empresas/empresa/pedidos/${PE2}`);
  const tareas = await listar('tareas');
  const devolver = tareas.find((t) => t.ref?.ubicacion === 'MUELLE 1' && t.estado === 'pendiente');
  afirmar(!!devolver, 'cancelar un pedido preparado no dejó ninguna tarea de guardar lo que quedó en el muelle');
  afirmar(cancelado?.faltaGuardar === true,
    'el pedido cancelado no quedó marcado como "falta guardar": nadie se entera de que hay mercadería en el muelle sin dueño');

  // Y al guardarla de verdad, la tarea se cierra sola y la mercadería vuelve.
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', {
    tipo: 'traslado', sku: 'CER-473', cantidad: 30, loteId: L('CER-473', 'CORTO'),
    desde: { ubicacion: 'MUELLE 1', palletId: PE2 },
    hacia: { ubicacion: '05-02-A-01', palletId: 'SIN-PALLET' }
  });
  afirmar(await hastaQue(async () => {
    const t = (await listar('tareas')).find((x) => x.tareaId === devolver?.tareaId);
    return t && t.estado === 'cerrada';
  }, 20), 'guardar lo que volvió del muelle no cerró sola la tarea de devolución');

  // ============================================================ 2.3 cambiar una línea empezada
  const pedido3 = await enElMotor(pc, 'pedidos.js', 'crearPedido', {
    clienteId: 'CLI-1', direccionEntrega: 'Rivera 1234', fechaEntrega: '2027-02-01'
  });
  const PE3 = pedido3.dato;
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE3, { sku: 'AGU-2L', cantidadPedida: 10 }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PE3);
  await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PE3, {}]);
  await tomar(PE3, 'AGU-2L', { ubicacion: '05-02-A-01', cantidad: 4 });

  // El encargado baja el pedido de 10 a 6 con el Bro caminando.
  const baja = await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE3, { sku: 'AGU-2L', cantidadPedida: 6, como: 'reemplazar' }]);
  afirmar(baja.ok, `no se pudo bajar la cantidad de una línea en preparación: ${baja.error}`);
  const linea3 = await leer(`empresas/empresa/pedidos/${PE3}/lineas/AGU-2L`);
  afirmar((linea3?.cantidadPreparada || 0) === 4,
    `cambiar la línea en preparación borró lo que el Bro ya había sacado: quedó en ${linea3?.cantidadPreparada} y tenía que seguir en 4`);
  afirmar((linea3?.sugerencias || []).length > 0,
    'cambiar la línea en preparación borró las sugerencias: el Bro se queda sin saber de dónde sacar el resto');

  const agua = await existencia(llave('05-02-A-01', 'SIN-PALLET', 'AGU-2L', 'SIN-LOTE'));
  afirmar((agua?.reservado || 0) === 2,
    `al bajar el pedido de 10 a 6 con 4 ya sacados, tenían que quedar 2 reservados y quedaron ${agua?.reservado}`);

  // ============================================================ 2.4 sacar una línea empezada
  await enElMotor(pc, 'pedidos.js', 'sacarLinea', [PE3, 'AGU-2L']);
  const agua2 = await existencia(llave('05-02-A-01', 'SIN-PALLET', 'AGU-2L', 'SIN-LOTE'));
  afirmar((agua2?.reservado || 0) === 0,
    `sacar una línea en preparación dejó ${agua2?.reservado} reservados para siempre: ese stock no se lo puede prometer nadie`);
  const devolver2 = (await listar('tareas')).filter((t) => t.estado === 'pendiente' && t.ref?.sku === 'AGU-2L');
  afirmar(devolver2.length > 0,
    'sacar una línea que ya tenía 4 unidades en el muelle no pidió devolverlas: quedaron ahí sin dueño');

  // ============================================================ 2.5 la reserva viaja o frena
  //
  // El pallet P-0001 está reservado para un pedido. Moverlo a otra posición
  // dejaba la reserva anotada en la posición vieja: el pedido apunta a un lugar
  // donde ya no hay nada, y la posición nueva se ofrece como libre.
  const pedido4 = await enElMotor(pc, 'pedidos.js', 'crearPedido', {
    clienteId: 'CLI-1', direccionEntrega: 'Rivera 1234', fechaEntrega: '2027-02-10'
  });
  const PE4 = pedido4.dato;
  // Se pide más de lo que hay suelto, para que la reserva llegue al pallet
  // entero: es el pallet comprometido lo que este caso mide.
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE4, { sku: 'CER-473', cantidadPedida: 400 }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PE4);
  await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PE4, {}]);

  const reservadoEnElPallet = (await existencia(llave('03-12-B-01', PALLET, 'CER-473', L('CER-473', 'LARGO'))))?.reservado || 0;
  const mudanza = await enElMotor(pc, 'pallets.js', 'ubicarPallet', { palletId: PALLET, ubicacion: '05-02-A-01' });
  if (reservadoEnElPallet > 0) {
    const viejo = await existencia(llave('03-12-B-01', PALLET, 'CER-473', L('CER-473', 'LARGO')));
    const nuevo = await existencia(llave('05-02-A-01', PALLET, 'CER-473', L('CER-473', 'LARGO')));
    const quedoColgada = (viejo?.reservado || 0) > 0 && (viejo?.cantidad || 0) === 0;
    afirmar(!mudanza.ok || !quedoColgada,
      `mover un pallet reservado dejó ${viejo?.reservado} reservados en la posición vieja, que quedó vacía`);
    afirmar(!mudanza.ok || (nuevo?.reservado || 0) === reservadoEnElPallet,
      'el pallet se movió pero su reserva no viajó con él: el pedido apunta a una posición donde ya no está la mercadería');
    if (!mudanza.ok) {
      afirmar(/pedido|reserv/i.test(mudanza.error),
        `frenar el movimiento está bien, pero el aviso tiene que decir para qué pedido está comprometido: "${mudanza.error}"`);
    }
  } else {
    afirmar(false, 'el pallet entero no quedó reservado por el pedido, así que el caso no probó nada');
  }

  // ============================================================ 2.6 dos encargados a la vez
  //
  // Esta sale de leer el código: aPreparacion lee las existencias y después
  // escribe, sin control. Dos encargados tocando el botón al mismo tiempo
  // reservan los dos lo mismo.
  const pedidos56 = [];
  for (const cliente of [['CLI-1', 'Rivera 1234'], ['CLI-2', 'Propios 500']]) {
    const r = await enElMotor(pc, 'pedidos.js', 'crearPedido', {
      clienteId: cliente[0], direccionEntrega: cliente[1], fechaEntrega: '2027-03-01'
    });
    const id = r.dato;
    await enElMotor(pc, 'pedidos.js', 'ponerLinea', [id, { sku: 'AGU-2L', cantidadPedida: 50 }]);
    await enElMotor(pc, 'pedidos.js', 'confirmarPedido', id);
    pedidos56.push(id);
  }
  const otra = await entrarComoAdmin();
  const aLaVez = await Promise.all([
    enElMotor(pc, 'pedidos.js', 'aPreparacion', [pedidos56[0], {}]),
    enElMotor(otra.p, 'pedidos.js', 'aPreparacion', [pedidos56[1], {}])
  ]);
  await new Promise((r) => setTimeout(r, 1500));
  const aguaFinal = await existencia(llave('05-02-A-01', 'SIN-PALLET', 'AGU-2L', 'SIN-LOTE'));
  afirmar((aguaFinal?.reservado || 0) <= (aguaFinal?.cantidad || 0),
    `dos encargados reservando a la vez comprometieron ${aguaFinal?.reservado} de ${aguaFinal?.cantidad}: se prometió mercadería que no está`);
  afirmar(aLaVez.every((r) => r.ok) || aLaVez.some((r) => r.ok),
    'ninguno de los dos pedidos pasó a preparación');

  // ============================================================ 2.8 el lote que se sacó
  //
  // El celular anotaba siempre el lote de la primera sugerencia, sacara el Bro
  // el que sacara. La trazabilidad de un retiro de producto se apoya en esto.
  const ctxBro = await navegador.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const tel = await ctxBro.newPage();
  await tel.goto(`${SITIO}/terminal.html?emulador=1&q=CODIGOCODIGOCODIGOCODIGO1`);
  await tel.waitForSelector('#escanear', { timeout: 25000 });

  const pedido7 = await enElMotor(pc, 'pedidos.js', 'crearPedido', {
    clienteId: 'CLI-1', direccionEntrega: 'Rivera 1234', fechaEntrega: '2027-04-01'
  });
  const PE7 = pedido7.dato;
  // Mercadería fresca de dos lotes distintos, para que el Bro tenga de dónde
  // elegir: es justamente lo que el caso mide.
  await poner('CER-473', '03-12-B-01', 30, L('CER-473', 'OTRO'), enUnAnio);
  await hastaQue(async () => (await existencia(llave('03-12-B-01', 'SIN-PALLET', 'CER-473', L('CER-473', 'OTRO'))))?.cantidad === 30);

  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PE7, { sku: 'CER-473', cantidadPedida: 5 }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PE7);
  const listo7 = await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PE7, {}]);
  afirmar(listo7.ok, `el pedido del celular no pasó a preparación: ${listo7.error}`);

  if (listo7.ok) {
    await tel.goto(`${SITIO}/terminal.html?emulador=1&n=${Date.now()}#pedidos/${PE7}`);
    const seVe = await tel.waitForSelector('[data-linea]', { timeout: 25000 }).then(() => true).catch(() => false);
    afirmar(seVe, 'el Bro no ve las líneas del pedido que tiene que preparar');
    if (seVe) {
      await tel.click('[data-linea]');
      await tel.waitForSelector('#guardar');
      afirmar(await tel.isVisible('#lote'),
        'el celular no deja decir qué lote se sacó: anota siempre el de la primera sugerencia, y con eso la trazabilidad queda mal');
    }
  }

  await elLibroCierra('la etapa 2');
  afirmar(!errores.length, `la pantalla del encargado tiró errores: ${errores.slice(0, 2).join(' | ')}`);

  // Lo que todavía está reservado es de pedidos vivos, y está bien que lo esté.
  // Pero si se cancelan todos, no puede sobrar ni una: una reserva que
  // sobrevive a su pedido se come el disponible para siempre.
  for (const p of await listar('pedidos')) {
    if (['confirmado', 'en preparación', 'preparado'].includes(p.estado)) {
      await enElMotor(pc, 'pedidos.js', 'cancelarPedido', [p.id, { motivo: 'cierre de la prueba' }]);
    }
  }
  const colgadas = await reservas();
  afirmar(!colgadas.length, `cancelados todos los pedidos, quedaron reservas colgadas: ${colgadas.join(', ')}`);

  // ============================================================ llevarse lo último
  //
  // El pedido reserva TODO lo que hay y después lo saca. Contestaba "está todo
  // reservado": sí, para él. Cualquier pedido que se llevaba lo último de una
  // posición, o un pallet entero, no se podía preparar.
  const aguaLlave = llave('05-02-A-01', 'SIN-PALLET', 'AGU-2L', 'SIN-LOTE');
  const queda = (await existencia(aguaLlave))?.cantidad || 0;
  afirmar(queda > 0, 'para este caso tiene que quedar agua en la posición');
  const PU = (await enElMotor(pc, 'pedidos.js', 'crearPedido', {
    clienteId: 'CLI-1', direccionEntrega: 'Rivera 1234', fechaEntrega: '2027-01-20'
  })).dato;
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [PU, { sku: 'AGU-2L', cantidadPedida: queda }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', PU);
  await enElMotor(pc, 'pedidos.js', 'aPreparacion', [PU, {}]);
  afirmar((await existencia(aguaLlave))?.reservado === queda, 'el pedido tenía que reservar toda el agua de la posición');
  const deMas = await tomar(PU, 'AGU-2L', { ubicacion: '05-02-A-01', cantidad: queda + 1 });
  afirmar(!deMas.ok, 'se pudo preparar más de lo que el pedido pide');
  const lasUltimas = await tomar(PU, 'AGU-2L', { ubicacion: '05-02-A-01', cantidad: queda });
  const vacia = await existencia(aguaLlave);
  afirmar(lasUltimas.ok && vacia?.cantidad === 0 && vacia?.reservado === 0,
    `un pedido no pudo sacar lo que él mismo reservó: ${lasUltimas.error || ''} quedó ${vacia?.cantidad} con ${vacia?.reservado} reservadas`);
  await elLibroCierra('llevarse lo último de una posición');

  // ============================================================ dos lotes en una carga
  //
  // El mismo producto en dos lotes son dos líneas. Compartían la clave del
  // movimiento, la base rechazaba la carga entera y la pantalla decía que ya
  // estaba ingresada.
  const carga = (await enElMotor(pc, 'importaciones.js', 'anunciar', { tipo: 'compra local', proveedor: 'Prueba' })).dato;
  await enElMotor(pc, 'importaciones.js', 'anotarLineas', [carga, [
    { sku: 'AGU-2L', loteEsperado: 'LA', cantidadEsperada: 7 }, { sku: 'AGU-2L', loteEsperado: 'LB', cantidadEsperada: 9 }
  ]]);
  for (const l of await listar(`importaciones/${carga}/lineas`)) {
    await enElMotor(pc, 'importaciones.js', 'contarLinea', [carga, l.id, { cantidadContada: l.cantidadEsperada }]);
  }
  await enElMotor(pc, 'importaciones.js', 'cerrarControl', [carga]);
  const entro = await enElMotor(pc, 'importaciones.js', 'ingresarAlStock', [carga, { ubicacion: '05-02-A-01' }]);
  const deLaCarga = (await listar('existencias')).filter((e) => e.sku === 'AGU-2L' && /__L[AB]$/.test(e.id)).map((e) => e.cantidad).sort();
  afirmar(entro.ok && String(deLaCarga) === '7,9',
    `una carga con dos lotes del mismo producto no entró bien: ${entro.error || ''} quedaron ${deLaCarga}`);
  await elLibroCierra('ingresar dos lotes del mismo producto');
} finally {
  for (const n of navegadores) await n.close();
  for (const s of servidores) s.kill();
}

function sugeridoPrimero(sugerencias) {
  const s = (sugerencias || [])[0];
  return s ? `${s.ubicacion} · ${s.loteId}` : 'no sugirió nada';
}

/** El libro manda: se compara contra las existencias guardadas. */
async function elLibroCierra(donde) {
  const movs = await listar('movimientos');
  const TIPOS = {
    recepcion: { suma: 1, resta: 0 }, ubicacion: { suma: 1, resta: 1 }, traslado: { suma: 1, resta: 1 },
    armado: { suma: 1, resta: 1 }, desarme: { suma: 1, resta: 1 }, picking: { suma: 1, resta: 1 },
    despacho: { suma: 0, resta: 1 }, ajuste: { suma: 1, resta: 1 }, conteo: { suma: 0, resta: 0 }
  };
  const k = (d, sku, lote) => [d.ubicacion, d.pallet, sku, lote].join('__').replaceAll('/', '-');
  const saldo = new Map();
  for (const m of movs) {
    const v = TIPOS[m.tipo];
    if (!v) continue;
    if (v.resta && m.desde) saldo.set(k(m.desde, m.sku, m.loteId), (saldo.get(k(m.desde, m.sku, m.loteId)) || 0) - m.cantidad);
    if (v.suma && m.hacia) saldo.set(k(m.hacia, m.sku, m.loteId), (saldo.get(k(m.hacia, m.sku, m.loteId)) || 0) + m.cantidad);
  }
  const guardadas = new Map((await listar('existencias')).map((e) => [e.id, e.cantidad || 0]));
  const diferencias = [];
  for (const [kk, v] of saldo) if ((guardadas.get(kk) || 0) !== v) diferencias.push(`${kk}: libro ${v}, existencia ${guardadas.get(kk) || 0}`);
  afirmar(!diferencias.length, `después de ${donde} el libro y las existencias no coinciden: ${diferencias.slice(0, 3).join(' | ')}`);
}

console.log(`\n  ${bien} bien, ${mal} mal`);
if (fallas.length) {
  console.log('\n  Lo que falló:');
  for (const f of fallas) console.log(`   · ${f}`);
}
process.exit(mal ? 1 : 0);
