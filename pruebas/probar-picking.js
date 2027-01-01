// Banco de la REPOSICIÓN DE LOS HUECOS DE PICKING.
//
// Lo que se vigila acá no es que el cálculo dé bien: es que la plataforma no
// mande a nadie a caminar al pedo. Cada una de estas pruebas es un viaje de
// autoelevador que se hace o no se hace, y un viaje mal mandado cuesta más que
// uno que falta: el que va y encuentra el hueco lleno deja de mirar la pantalla.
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

/** El libro manda: una existencia que no se explica con movimientos es una segunda verdad. */
async function elLibroCierra(pagina) {
  return pagina.evaluate(async () => {
    const m = await import('./js/stock.js');
    const segunElLibro = await m.saldoSegunElLibro();
    const hay = await m.existencias();
    const fuera = [];
    const vistas = new Set();
    for (const e of hay) {
      vistas.add(e.llave);
      const esperado = segunElLibro.get(e.llave) ?? 0;
      if ((e.cantidad || 0) !== esperado) fuera.push(`${e.llave}: existencia ${e.cantidad}, libro ${esperado}`);
    }
    for (const [llave, cuanto] of segunElLibro) {
      if (!vistas.has(llave) && cuanto !== 0) fuera.push(`${llave}: no hay existencia y el libro dice ${cuanto}`);
    }
    return fuera;
  });
}

/** Lo que la pantalla del encargado tiene adelante, por producto. */
const comoEsta = async (pagina, sku) => {
  const r = await enElMotor(pagina, 'picking.js', 'comoEstaElPicking');
  if (!r.ok) throw new Error(`comoEstaElPicking falló: ${r.error}`);
  return r.dato.find((l) => l.sku === sku) || null;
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

  // CERVEZA: el que más se mueve, con lote y vencimiento, y con caja de 12.
  // Es el producto que de verdad justifica un hueco de picking.
  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true,
    presentaciones: [
      { nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' },
      { nombre: 'Caja', unidades: 12, esBase: false, barcode: '17730111000118' }
    ],
    barcodes: ['7730111000111', '17730111000118'], controlaLote: true, controlaVencimiento: true, peso: 0.52,
    posicionDePicking: 'PICK-01', minimoEnPicking: 48, maximoEnPicking: 240
  });
  // AGUA: con hueco cargado y SIN los dos números. No se repone solo, y la
  // plataforma tiene que decir por qué en vez de ignorarlo.
  await sembrar('empresas/empresa/productos/AGU-2L', {
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000222' }],
    barcodes: ['7730111000222'], controlaLote: false, peso: 2,
    posicionDePicking: 'PICK-02', minimoEnPicking: null, maximoEnPicking: null
  });
  // YERBA: el hueco cargado apunta a una posición QUE NO EXISTE. Pasa siempre:
  // se carga la ficha antes de dar de alta el hueco, o se renombra el hueco.
  await sembrar('empresas/empresa/productos/YER-1K', {
    sku: 'YER-1K', descripcion: 'Yerba 1 kg', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000333' }],
    barcodes: ['7730111000333'], controlaLote: false, peso: 1,
    posicionDePicking: 'PICK-99', minimoEnPicking: 10, maximoEnPicking: 50
  });
  // ARROZ: sin hueco de picking. No tiene que aparecer en la pantalla.
  await sembrar('empresas/empresa/productos/ARR-1K', {
    sku: 'ARR-1K', descripcion: 'Arroz 1 kg', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000444' }],
    barcodes: ['7730111000444'], controlaLote: false, peso: 1
  });

  // El hueco de picking de la cerveza: no mezcla lotes, que es lo normal en un
  // hueco de donde se prepara.
  await sembrar('empresas/empresa/ubicaciones/PICK-01', {
    codigo: 'PICK-01', zona: 'Picking', depositoId: 'principal', tipo: 'picking',
    capacidadPallets: 1, ocupados: 0, estado: 'activa', secuenciaPicking: 10,
    pesoMax: null, alturaMax: null, permiteMezclaSku: false, permiteMezclaLote: false
  });
  await sembrar('empresas/empresa/ubicaciones/PICK-02', {
    codigo: 'PICK-02', zona: 'Picking', depositoId: 'principal', tipo: 'picking',
    capacidadPallets: 1, ocupados: 0, estado: 'activa', secuenciaPicking: 20,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });
  // La reserva, arriba.
  await sembrar('empresas/empresa/ubicaciones/03-12-B-02', {
    codigo: '03-12-B-02', zona: 'Almacén', depositoId: 'principal', tipo: 'rack',
    pasillo: '03', modulo: '12', nivelTexto: 'B', hueco: '02',
    capacidadPallets: 2, ocupados: 0, estado: 'activa', secuenciaPicking: 300,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });
  await sembrar('empresas/empresa/ubicaciones/05-02-A-01', {
    codigo: '05-02-A-01', zona: 'Almacén', depositoId: 'principal', tipo: 'rack',
    pasillo: '05', modulo: '02', nivelTexto: 'A', hueco: '01',
    capacidadPallets: 2, ocupados: 0, estado: 'activa', secuenciaPicking: 120,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });
  // Y un hueco de cuarentena: de ahí no se repone nada, nunca.
  await sembrar('empresas/empresa/ubicaciones/CUARENTENA', {
    codigo: 'CUARENTENA', zona: 'Cuarentena', depositoId: 'principal', tipo: 'cuarentena',
    capacidadPallets: 99, ocupados: 0, estado: 'activa', noSeVende: true,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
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
  const recibir = async (datos) => {
    const r = await enElMotor(pc, 'stock.js', 'registrarMovimiento', [{ tipo: 'recepcion', ...datos }]);
    await esperar();
    return r;
  };

  // ================================================== 1. el que no tiene hueco no aparece
  //
  // La pantalla es para los productos que se preparan de un hueco fijo, y en un
  // depósito de verdad esos son quince de trescientos. Si aparecieran todos, el
  // que mira tiene que leer trescientos renglones para encontrar los dos que
  // importan, y deja de mirar.
  const primeraVuelta = await enElMotor(pc, 'picking.js', 'comoEstaElPicking');
  afirmar(primeraVuelta.ok, `comoEstaElPicking falló de entrada: ${primeraVuelta.error}`);
  afirmar(!(primeraVuelta.dato || []).some((l) => l.sku === 'ARR-1K'),
    'un producto sin hueco de picking aparece en la pantalla de huecos: la lista se llena de renglones que no son de nadie');
  afirmar((primeraVuelta.dato || []).length === 3,
    `la pantalla tendría que mostrar los 3 productos con hueco y muestra ${(primeraVuelta.dato || []).length}`);

  // ================================================== 2. el hueco vacío, con mercadería arriba
  await recibir({ sku: 'CER-473', cantidad: 600, loteId: 'L-VIEJO', vencimiento: '2027-03-01', hacia: { ubicacion: '03-12-B-02', palletId: 'SIN-PALLET' } });

  const cervezaVacia = await comoEsta(pc, 'CER-473');
  afirmar(cervezaVacia?.hay === 0, `el hueco de la cerveza está vacío y la plataforma dice que hay ${cervezaVacia?.hay}`);
  afirmar(cervezaVacia?.falta === 240,
    `el hueco está en cero con un máximo de 240: faltan 240 y dice ${cervezaVacia?.falta}. Se repone HASTA EL MÁXIMO, no hasta el mínimo: reponer hasta el mínimo obliga a volver mañana`);
  afirmar(cervezaVacia?.enLaReserva === 600, `arriba hay 600 y dice ${cervezaVacia?.enLaReserva}`);
  afirmar(cervezaVacia?.porque === null, `el hueco se puede reponer y la plataforma dice que no: "${cervezaVacia?.porque}"`);

  // ================================================== 3. se baja de a bultos enteros
  const enBultos = await pc.evaluate(async (l) => {
    const m = await import('./js/picking.js');
    return m.cuantoBajar(l);
  }, cervezaVacia);
  afirmar(enBultos === 240, `240 es veinte cajas justas y manda a bajar ${enBultos}`);

  const raro = await pc.evaluate(async () => {
    const m = await import('./js/picking.js');
    // 50 unidades pedidas, cajas de 12: se bajan 4 cajas (48) y no 50 sueltas.
    return m.cuantoBajar({ sePuedeBajar: 50, bulto: 12, enLaReserva: 600 });
  });
  afirmar(raro === 48,
    `con cajas de 12 y 50 unidades para reponer tendría que mandar 48 (cuatro cajas) y manda ${raro}: nadie abre una caja para dejar dos unidades sueltas en el hueco`);

  const menosDeUnBulto = await pc.evaluate(async () => {
    const m = await import('./js/picking.js');
    // Falta menos de una caja: se baja la caja igual. El hueco está bajo el
    // mínimo y alguien va a venir a buscar; dejarlo así es el peor de los dos.
    return m.cuantoBajar({ sePuedeBajar: 5, bulto: 12, enLaReserva: 600 });
  });
  afirmar(menosDeUnBulto === 12,
    `falta menos de una caja y tendría que bajar la caja entera (12), y baja ${menosDeUnBulto}`);

  // ================================================== 4. sin los dos números no se inventa nada
  const agua = await comoEsta(pc, 'AGU-2L');
  afirmar(agua?.falta === 0, `el agua no tiene mínimo cargado y la plataforma inventó que faltan ${agua?.falta}`);
  afirmar(/cuánto tiene que haber/i.test(agua?.porque || ''),
    `sin mínimo ni máximo la plataforma tiene que decir que faltan esos números, y dice: "${agua?.porque}"`);

  // ================================================== 5. el hueco que no existe
  const yerba = await comoEsta(pc, 'YER-1K');
  afirmar(/no existe/i.test(yerba?.porque || ''),
    `la ficha apunta a un hueco que no está dado de alta y la plataforma no lo dice: "${yerba?.porque}"`);

  // ================================================== 6. FEFO: baja lo que vence antes
  //
  // Si la reposición bajara lo más nuevo, el lote viejo se queda arriba hasta
  // vencerse mientras abajo sale el nuevo. Es la forma más cara de perder
  // mercadería: nadie hizo nada mal y se vence igual.
  await recibir({ sku: 'CER-473', cantidad: 300, loteId: 'L-NUEVO', vencimiento: '2027-11-01', hacia: { ubicacion: '05-02-A-01', palletId: 'SIN-PALLET' } });

  const conDosLotes = await comoEsta(pc, 'CER-473');
  afirmar(conDosLotes?.deDonde?.[0]?.loteId === 'L-VIEJO',
    `hay un lote que vence en marzo y otro en noviembre, y manda a bajar el de ${conDosLotes?.deDonde?.[0]?.loteId}: el viejo se vence arriba mientras abajo sale el nuevo`);

  // ================================================== 7. no se repone de cuarentena
  await recibir({ sku: 'CER-473', cantidad: 96, loteId: 'L-ROTO', hacia: { ubicacion: 'CUARENTENA', palletId: 'SIN-PALLET' } });

  const conCuarentena = await comoEsta(pc, 'CER-473');
  afirmar(!(conCuarentena?.deDonde || []).some((d) => d.ubicacion === 'CUARENTENA'),
    'la plataforma ofrece bajar mercadería DESDE CUARENTENA al hueco de donde se prepara: eso es vender lo que está apartado por roto');
  afirmar(conCuarentena?.enLaReserva === 900,
    `arriba hay 900 vendibles (600 + 300) más 96 en cuarentena, y la plataforma cuenta ${conCuarentena?.enLaReserva}`);

  // ================================================== 8. mandar la reposición deja la tarea
  const mandada = await enElMotor(pc, 'picking.js', 'mandarLaReposicion', [conDosLotes]);
  afirmar(mandada.ok, `no se pudo mandar la reposición: ${mandada.error}`);
  afirmar(mandada.dato?.cuanto === 240, `la tarea tendría que ser de 240 y es de ${mandada.dato?.cuanto}`);
  await esperar();

  const tareas = await listar('tareas');
  const laTarea = tareas.find((t) => t.ref?.esReposicion === true);
  afirmar(!!laTarea, 'la tarea de reposición no quedó marcada como reposición: sin esa marca la pantalla no sabe cuáles ya pidió');
  afirmar(laTarea?.ref?.ubicacion === 'PICK-01' && laTarea?.ref?.sku === 'CER-473',
    `la tarea no apunta al hueco y al producto: ${JSON.stringify(laTarea?.ref)}`);
  afirmar(laTarea?.tipo === 'mover', `la tarea tendría que ser de mover y es "${laTarea?.tipo}"`);
  afirmar(/240/.test(laTarea?.instruccion || '') && /PICK-01/.test(laTarea?.instruccion || ''),
    `la instrucción no dice cuánto bajar ni adónde: "${laTarea?.instruccion}"`);
  afirmar(laTarea?.paraBro === null,
    'la tarea salió con dueño: en un depósito la agarra el que está libre, y elegir antes es pedirle al encargado que adivine quién va a estar cerca');

  // ================================================== 9. no se manda dos veces
  const deNuevo = await comoEsta(pc, 'CER-473');
  afirmar(deNuevo?.yaPedido === true,
    'el hueco ya tiene una tarea abierta y la pantalla no lo dice: se mandan dos personas a hacer el mismo viaje, y la segunda llega, lo encuentra lleno y se va con las manos vacías');

  // ================================================== 10. la tarea se cierra con el trabajo
  //
  // Nadie tilda nada: el Bro baja la mercadería y la tarea se cierra con ese
  // movimiento, que es como se cierran todas las demás en esta plataforma.
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', [{
    tipo: 'traslado', sku: 'CER-473', cantidad: 240, loteId: 'L-VIEJO', vencimiento: '2027-03-01',
    desde: { ubicacion: '03-12-B-02', palletId: 'SIN-PALLET' },
    hacia: { ubicacion: 'PICK-01', palletId: 'SIN-PALLET' }
  }]);
  await esperar(1400);

  const repuesto = await comoEsta(pc, 'CER-473');
  afirmar(repuesto?.hay === 240, `se bajaron 240 al hueco y la plataforma dice que hay ${repuesto?.hay}`);
  afirmar(repuesto?.falta === 0, `el hueco quedó lleno y la plataforma todavía pide ${repuesto?.falta}`);

  const tareasDespues = await listar('tareas');
  const cerrada = tareasDespues.find((t) => t.tareaId === laTarea?.tareaId);
  afirmar(cerrada?.estado === 'cerrada',
    `la mercadería llegó al hueco y la tarea sigue en "${cerrada?.estado}": una tarea se cierra con el trabajo, no con un tilde`);

  // ================================================== 11. repuesto el hueco, se puede volver a pedir
  //
  // Acá vivía una falla mía: la pantalla miraba TODAS las tareas de reposición,
  // cerradas incluidas, así que el primer hueco que se reponía quedaba marcado
  // como "ya pedido" para siempre y no se reponía nunca más. Un error así no se
  // ve el primer día: se ve cuando el hueco está vacío y nadie entiende por qué
  // la plataforma no avisó.
  afirmar(repuesto?.yaPedido === false,
    'la tarea ya se cerró y el hueco sigue marcado como "ya pedido": después de la primera reposición ese hueco no se repone nunca más');

  // ================================================== 12. no mezclar lotes en el hueco
  //
  // Abajo quedó el lote viejo. El hueco no mezcla lotes, así que bajar el nuevo
  // encima no se ofrece: dos lotes en un hueco hacen imposible decir cuál salió,
  // y el que viene a buscar agarra del montón que tiene más cerca.
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', [{
    tipo: 'despacho', sku: 'CER-473', cantidad: 228, loteId: 'L-VIEJO',
    desde: { ubicacion: 'PICK-01', palletId: 'SIN-PALLET' }, ref: { pedidoId: 'P-1' }
  }]);
  await esperar(1200);

  const conLoteAbajo = await comoEsta(pc, 'CER-473');
  afirmar(conLoteAbajo?.hay === 12, `quedaron 12 abajo y la plataforma dice ${conLoteAbajo?.hay}`);
  afirmar(conLoteAbajo?.falta > 0, 'el hueco quedó por debajo del mínimo y la plataforma no lo marca');
  afirmar((conLoteAbajo?.deDonde || []).every((d) => d.loteId === 'L-VIEJO'),
    `el hueco no mezcla lotes y la plataforma ofrece bajar otro lote: ${JSON.stringify(conLoteAbajo?.deDonde)}`);

  // ================================================== 13. el mínimo que se propone sale del libro
  const propuestas = await enElMotor(pc, 'picking.js', 'proponerLosMinimos');
  afirmar(propuestas.ok, `proponerLosMinimos falló: ${propuestas.error}`);
  const dePropuesta = (propuestas.dato || []).find((p) => p.sku === 'CER-473');
  afirmar(dePropuesta?.salioEnLosDias === 228,
    `salieron 228 unidades y la propuesta mira ${dePropuesta?.salioEnLosDias}: el número tiene que salir del libro, no de la cabeza de nadie`);
  afirmar(dePropuesta?.minimoPropuesto !== null && dePropuesta?.minimoPropuesto % 12 === 0,
    `el mínimo propuesto tiene que venir redondeado al bulto de 12 y vino ${dePropuesta?.minimoPropuesto}: un mínimo de media caja no sirve para decidir nada`);
  afirmar(dePropuesta?.minimoDeAhora === 48,
    `la propuesta tiene que mostrar el número que ya está cargado para no pisarlo a ciegas, y muestra ${dePropuesta?.minimoDeAhora}`);

  const sinVentas = (propuestas.dato || []).find((p) => p.sku === 'YER-1K');
  afirmar(sinVentas?.minimoPropuesto === null,
    'un producto que no salió en todo el mes recibe un mínimo propuesto: puede ser nuevo, o no moverse, y en los dos casos el número lo pone una persona');

  // ================================================== 14. el hueco entra por la planilla
  //
  // Es el agujero que tenía esto: el motor andaba, la pantalla andaba, y el
  // hueco se cargaba de a un producto por vez en su ficha. Para quince va; para
  // doscientos no lo hace nadie, y un módulo que nadie carga no existe.
  //
  // El camino de verdad es el que ya usa el resto de los maestros: bajar la
  // planilla, llenar tres columnas y volver a subirla. Se prueba LA IDA Y LA
  // VUELTA, porque si la exportación no trae el hueco, el que baja el maestro,
  // le corrige un precio y lo vuelve a subir se lo borra a todos.
  const planilla = [
    'sku;descripcion;unidad_base;hueco_picking;minimo_picking;maximo_picking',
    'ARR-1K;Arroz 1 kg;UN;pick-03;24;96'
  ].join('\n');

  const leida = await pc.evaluate(async (texto) => {
    const m = await import('./js/importar.js');
    const r = m.mirarPlanilla(texto, 'productos');
    return { mapa: r.mapa, faltan: r.faltan, filas: r.filas };
  }, planilla);
  afirmar(leida.mapa?.posicionDePicking !== undefined,
    `la planilla no entiende la columna del hueco de picking: ${JSON.stringify(leida.mapa)}`);
  afirmar(!(leida.faltan || []).length, `la planilla dice que falta algo: ${JSON.stringify(leida.faltan)}`);

  // Se sube lo que la pantalla sube: las filas ya leídas, no el texto. Llamarlo
  // con el CSV crudo no es el camino del usuario y además no anda.
  const subida = await enElMotor(pc, 'importar.js', 'importarProductos', [leida.filas]);
  afirmar(subida.ok, `no se pudo subir la planilla con el hueco: ${subida.error}`);
  await esperar(1200);

  const conHuecoNuevo = await leer('empresas/empresa/productos/ARR-1K');
  // EN MAYÚSCULAS: una posición se nombra igual en toda la plataforma, y
  // pick-03 en minúsculas apuntaría a un hueco que no existe sin que nadie
  // entienda por qué la pantalla dice que ese hueco no está.
  afirmar(conHuecoNuevo?.posicionDePicking === 'PICK-03',
    `el hueco entró como ${conHuecoNuevo?.posicionDePicking} y tiene que quedar PICK-03`);
  afirmar(conHuecoNuevo?.minimoEnPicking === 24 && conHuecoNuevo?.maximoEnPicking === 96,
    `los dos números del hueco no entraron: mínimo ${conHuecoNuevo?.minimoEnPicking}, entra ${conHuecoNuevo?.maximoEnPicking}`);

  const bajada = await enElMotor(pc, 'importar.js', 'exportarProductos');
  afirmar(bajada.ok, `no se pudo bajar el maestro: ${bajada.error}`);
  const csv = String(bajada.dato || '');
  const elRenglon = csv.split('\n').find((l) => l.startsWith('ARR-1K')) || '';
  afirmar(/hueco_picking/.test(csv),
    'la planilla que baja no trae la columna del hueco: al volver a subirla se lo borra a todos');
  afirmar(/PICK-03/.test(elRenglon), `la planilla que baja no trae el hueco cargado: ${elRenglon}`);
  afirmar(/minimo_picking/.test(csv) && /;24;/.test(elRenglon),
    `la planilla que baja no trae los números del hueco: ${elRenglon}`);

  // Y el que no hace picking no ve tres columnas que no va a llenar nunca.
  const modeloSinPicking = await pc.evaluate(async () => {
    const n = await import('./js/nube.js');
    const antes = n.MODULOS.picking;
    n.MODULOS.picking = false;
    const m = await import('./js/importar.js');
    const csv = m.modeloDeProductos();
    n.MODULOS.picking = antes;
    return csv.split('\n')[0];
  });
  afirmar(!/hueco_picking/.test(modeloSinPicking),
    `con el módulo apagado el archivo modelo igual trae las columnas del hueco: ${modeloSinPicking}`);

  // ================================================== 15. el libro cierra
  const descuadre = await elLibroCierra(pc);
  afirmar(descuadre.length === 0, `después de toda la reposición el libro no cierra: ${descuadre.slice(0, 3).join(' | ')}`);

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
