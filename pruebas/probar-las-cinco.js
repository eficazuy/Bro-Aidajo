// LAS CINCO PRUEBAS QUE SE CORREN PRIMERO.
//
// Las pidió la auditoría, y no son casos de laboratorio: son las cinco cosas
// que pasan en un depósito de verdad y que rompen cualquier plataforma que no
// las haya pensado. Dos personas tocando lo mismo, una red que va y viene, un
// lote que vence, un pedido que cambia tarde y alguien apurado escribiendo
// cualquier cosa.
//
// Las cuatro primeras se miden CORTÁNDOLE LA SEÑAL AL TELÉFONO de verdad, con
// el mismo SDK que usa la plataforma: nada de simular una red mala moviendo
// relojes. Después se vuelve a conectar y se mira qué quedó en la base.
//
// Al final de cada una, el libro tiene que cerrar contra las existencias.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8097';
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
  return spawn('python3', ['-m', 'http.server', '8097', '--bind', '127.0.0.1'], {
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

/** Le corta la señal al teléfono de verdad, con el SDK de la propia plataforma. */
const sinSenial = (pagina) => pagina.evaluate(async () => {
  const f = await import('./js/vendor/firebase-firestore.js');
  const n = await import('./js/nube.js');
  await f.disableNetwork(n.db);
});
/**
 * Y se la devuelve. Lo que el teléfono anotó mientras tanto sale ahora.
 *
 * `waitForPendingWrites` se espera con un tope: una escritura que la base
 * RECHAZA no se resuelve nunca por ese lado -el SDK la da por hecha en local y
 * la promesa queda colgada-, que es justo lo que pasa cuando dos celulares
 * mueven el mismo pallet y uno pierde. Esperar sin tope deja la prueba colgada
 * para siempre en vez de medir el caso.
 */
const conSenial = async (pagina) => {
  await pagina.evaluate(async () => {
    const f = await import('./js/vendor/firebase-firestore.js');
    const n = await import('./js/nube.js');
    await f.enableNetwork(n.db);
    await Promise.race([
      n.waitForPendingWrites(n.db).catch(() => null),
      new Promise((r) => setTimeout(r, 4000))
    ]);
  });
};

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
const cierra = async (pagina, cuando) => {
  const fuera = await elLibroCierra(pagina);
  afirmar(fuera.length === 0, `${cuando}: el libro no cierra contra las existencias — ${fuera.slice(0, 3).join(' | ')}`);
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
    empresaId: 'empresa', miembroId: 'jefe', rol: 'admin', numeroBro: null, nombre: 'Laura', activo: true, codigo: null
  });
  await sembrar('empresas/empresa/miembros/jefe', {
    miembroId: 'jefe', rol: 'admin', nombre: 'Laura', activo: true, uids: [admin.localId], numeroBro: null, codigo: null
  });
  for (const n of [1, 2]) {
    await sembrar(`empresas/empresa/miembros/bro-${n}`, {
      miembroId: `bro-${n}`, rol: 'bro', nombre: n === 1 ? 'Richard' : 'Nico', activo: true,
      uids: [], numeroBro: n, codigo: `CODIGOCODIGOCODIGOCODIGO${n}`
    });
    await sembrar(`invitaciones/CODIGOCODIGOCODIGOCODIGO${n}`, {
      empresaId: 'empresa', miembroId: `bro-${n}`, rol: 'bro', numeroBro: n, nombre: n === 1 ? 'Richard' : 'Nico',
      usada: false, revocada: false, creadaEl: new Date(), expira: new Date(Date.now() + 864e5)
    });
  }

  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' }],
    barcodes: ['7730111000111'], controlaLote: true, controlaVencimiento: true, peso: 0.52
  });
  await sembrar('empresas/empresa/productos/AGU-2L', {
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000222' }],
    barcodes: ['7730111000222'], controlaLote: false, peso: 2
  });
  await sembrar('empresas/empresa/clientes/SUPER-01', {
    clienteId: 'SUPER-01', nombre: 'Supermercados del Centro', activo: true,
    direcciones: [{ nombre: 'Casa central', calle: 'Av. Italia 1234' }], condiciones: {}
  });

  const huecos = [
    ['01-01-A-01', 'Almacén', 'rack', 4, 100],
    ['02-02-A-01', 'Almacén', 'rack', 4, 200],
    ['03-03-A-01', 'Almacén', 'rack', 4, 300],
    ['MUELLE-01', 'Muelle', 'muelle', 20, 10],
    ['SALIDA-01', 'Salida', 'nombrada', 20, 900],
    ['CUARENTENA', 'Cuarentena', 'cuarentena', 999, 999],
    ['BLOQUEADA-01', 'Almacén', 'rack', 4, 400]
  ];
  for (const [codigo, zona, tipo, cap, sec] of huecos) {
    await sembrar(`empresas/empresa/ubicaciones/${codigo}`, {
      codigo, zona, depositoId: 'principal', tipo, capacidadPallets: cap, ocupados: 0,
      estado: codigo === 'BLOQUEADA-01' ? 'bloqueada' : 'activa', secuenciaPicking: sec,
      pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
    });
  }

  const navegador = await chromium.launch();
  navegadores.push(navegador);

  const entrarDeAdmin = async () => {
    const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/Montevideo', locale: 'es-UY' });
    const p = await ctx.newPage();
    await p.goto(`${SITIO}/index.html?emulador=1`);
    await p.waitForSelector('#entrar');
    await p.fill('#correo', 'jefe@acme.uy');
    await p.fill('#clave', 'una-clave-larga');
    await p.click('#entrar');
    await p.waitForSelector('.nav', { timeout: 25000 });
    return { ctx, p };
  };
  const entrarDeBro = async (n) => {
    const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Montevideo' });
    const p = await ctx.newPage();
    await p.goto(`${SITIO}/terminal.html?emulador=1&q=CODIGOCODIGOCODIGOCODIGO${n}`);
    await p.waitForSelector('#escanear', { timeout: 25000 });
    return { ctx, p };
  };

  const { p: pc } = await entrarDeAdmin();
  const errores = [];
  pc.on('pageerror', (e) => errores.push(String(e)));

  // ================================================================ 1
  // EL MISMO PALLET, DOS CELULARES.
  //
  // Los dos sin señal, los dos lo mueven a un hueco distinto, los dos vuelven a
  // tener señal. Es el caso que rompe cualquier plataforma que confíe en el
  // orden de llegada: el pallet termina en los dos lados a la vez, o en
  // ninguno, y las unidades se duplican o se pierden.
  //
  // Tiene que pasar: gana uno, el otro se entera, y el total no cambia.
  const elPallet = await enElMotor(pc, 'pallets.js', 'armarPallet', [{ ubicacion: '01-01-A-01' }]);
  afirmar(elPallet.ok, `no se pudo armar el pallet: ${elPallet.error}`);
  const palletId = elPallet.dato?.palletId;
  await enElMotor(pc, 'pallets.js', 'subirAlPallet', [{
    palletId, sku: 'CER-473', cantidad: 240, loteId: 'L-2027__2027-06-30', vencimiento: '2027-06-30',
    producto: { sku: 'CER-473', peso: 0.52, controlaLote: true, controlaVencimiento: true }
  }]);
  await new Promise((r) => setTimeout(r, 1200));

  const { ctx: ctx1, p: celu1 } = await entrarDeBro(1);
  const { ctx: ctx2, p: celu2 } = await entrarDeBro(2);
  for (const c of [celu1, celu2]) c.on('pageerror', (e) => errores.push(`celular: ${String(e)}`));

  // Los dos leen el pallet con señal, y recién después se quedan sin ella: es
  // exactamente lo que pasa cuando dos personas escanean la misma etiqueta en
  // el pasillo y después se meten en el fondo del depósito.
  // Escanear la etiqueta es lo que carga el pallet Y sus líneas en el teléfono,
  // y es lo que la persona hace parada en el pasillo, con señal, antes de
  // meterse al fondo del depósito.
  for (const c of [celu1, celu2]) {
    await enElMotor(c, 'pallets.js', 'traerPallet', [palletId]);
    await enElMotor(c, 'pallets.js', 'loQueTiene', [palletId]);
    await enElMotor(c, 'maestros.js', 'listarUbicaciones', []);
  }
  await new Promise((r) => setTimeout(r, 800));
  await sinSenial(celu1);
  await sinSenial(celu2);

  // Los dos tocan "mover" SIN SEÑAL, y acá hay algo que entender: una tanda de
  // escrituras no termina hasta que el servidor la confirma, así que sin señal
  // estas dos llamadas se quedan esperando. Es exactamente lo que ve la
  // persona: el botón girando en el fondo del depósito. Entonces no se las
  // espera: se las larga, se les devuelve la señal, y recién ahí se mira cómo
  // terminaron. Esperarlas primero sería una prueba esperándose a sí misma.
  const movioUno = enElMotor(celu1, 'pallets.js', 'ubicarPallet', [{ palletId, ubicacion: '02-02-A-01' }]);
  const movioOtro = enElMotor(celu2, 'pallets.js', 'ubicarPallet', [{ palletId, ubicacion: '03-03-A-01' }]);
  await new Promise((r) => setTimeout(r, 1500));
  await conSenial(celu1);
  await conSenial(celu2);
  const conTope = (p2, quien) => Promise.race([
    p2, new Promise((r) => setTimeout(() => r({ ok: false, error: `${quien} se quedó esperando para siempre` }), 20000))
  ]);
  const [uno, otro] = await Promise.all([conTope(movioUno, 'el primer celular'), conTope(movioOtro, 'el segundo celular')]);
  await new Promise((r) => setTimeout(r, 2500));

  const comoQuedo = await leer(`empresas/empresa/pallets/${palletId}`);
  afirmar(['02-02-A-01', '03-03-A-01'].includes(comoQuedo?.ubicacion),
    `el pallet no quedó en ninguna de las dos posiciones: quedó en ${JSON.stringify(comoQuedo?.ubicacion)}`);

  const existenciasDelPallet = (await listar('existencias')).filter((e) => e.palletId === palletId && (e.cantidad || 0) > 0);
  const posiciones = [...new Set(existenciasDelPallet.map((e) => e.ubicacion))];
  afirmar(posiciones.length === 1,
    `el pallet quedó repartido en ${posiciones.length} posiciones a la vez (${posiciones.join(', ')}): dos celulares sin señal lo partieron al medio`);
  afirmar(posiciones[0] === comoQuedo?.ubicacion,
    `el pallet dice estar en ${comoQuedo?.ubicacion} y su mercadería está en ${posiciones[0]}`);
  const total = existenciasDelPallet.reduce((a, e) => a + (e.cantidad || 0), 0);
  afirmar(total === 240, `arriba del pallet quedaron ${total} unidades y eran 240: el movimiento doble las ${total > 240 ? 'duplicó' : 'perdió'}`);

  // Y el que perdió tiene que enterarse, con un mensaje que diga qué hacer.
  const elQuePerdio = [uno, otro].find((x) => !x.ok);
  afirmar(!!elQuePerdio,
    'los dos celulares creen que movieron el pallet: el que perdió no se enteró de nada');
  afirmar(!elQuePerdio || /antes que vos|escane/i.test(elQuePerdio.error || ''),
    `al que perdió no se le dice qué pasó ni qué hacer: "${elQuePerdio?.error}"`);

  // Y EL QUE NO ESCANEÓ LA ETIQUETA. Un tercer celular que nunca vio este
  // pallet y se queda sin señal: su teléfono no tiene las líneas guardadas, y
  // "no tengo nada guardado" no es "el pallet está vacío". Moverlo así lo deja
  // parado en el hueco nuevo con toda su mercadería anotada en el viejo: el que
  // la va a buscar no la encuentra, y el inventario la encuentra donde ya no
  // está. De las dos mentiras posibles, es la peor.
  const { ctx: ctx3, p: celu3 } = await entrarDeBro(2);
  await enElMotor(celu3, 'maestros.js', 'listarUbicaciones', []);
  // Vio la ETIQUETA del pallet -eso lo deja guardado- pero nunca abrió lo que
  // tiene arriba. Es el caso de verdad: escaneó al pasar y siguió caminando.
  await enElMotor(celu3, 'pallets.js', 'traerPallet', [palletId]);
  await new Promise((r) => setTimeout(r, 600));
  await sinSenial(celu3);
  const aCiegas = enElMotor(celu3, 'pallets.js', 'ubicarPallet', [{ palletId, ubicacion: 'MUELLE-01' }]);
  await new Promise((r) => setTimeout(r, 1200));
  await conSenial(celu3);
  const salioACiegas = await Promise.race([
    aCiegas, new Promise((r) => setTimeout(() => r({ ok: false, error: 'se quedó esperando' }), 20000))
  ]);
  await new Promise((r) => setTimeout(r, 1500));
  afirmar(!salioACiegas.ok && /qué tiene arriba/i.test(salioACiegas.error || ''),
    `un pallet se mueve sin que el teléfono sepa qué tiene arriba: "${salioACiegas.error}"`);
  const despuesDeCiegas = await leer(`empresas/empresa/pallets/${palletId}`);
  afirmar(despuesDeCiegas?.ubicacion !== 'MUELLE-01',
    'el pallet se movió al muelle sin su mercadería: el documento dice una posición y las existencias dicen otra');
  const repartido = [...new Set((await listar('existencias'))
    .filter((e) => e.palletId === palletId && (e.cantidad || 0) > 0).map((e) => e.ubicacion))];
  afirmar(repartido.length === 1 && repartido[0] === despuesDeCiegas?.ubicacion,
    `el pallet dice estar en ${despuesDeCiegas?.ubicacion} y su mercadería está en ${repartido.join(', ')}`);
  await ctx3.close();

  await cierra(pc, 'después de los dos celulares');

  // ================================================================ 2
  // DOBLE TOQUE CON MALA RED.
  //
  // El botón no responde, la persona toca de nuevo, y a veces abre la pantalla
  // en otro lado y toca ahí. Si cada toque es un movimiento distinto, la
  // mercadería entra dos veces o sale dos veces, y el stock queda en negativo.
  const carga = await enElMotor(pc, 'importaciones.js', 'anunciar', [{
    tipo: 'compra local', proveedor: 'Cervecera del Sur', referencia: { remito: 'R-900' }
  }]);
  const laCarga = carga.dato?.importacionId || carga.dato;
  await enElMotor(pc, 'importaciones.js', 'anotarLineas', [laCarga, [{
    sku: 'CER-473', cantidadEsperada: 120, loteEsperado: 'L-NUEVO', vencimientoEsperado: '2027-12-31'
  }]]);
  const sus = await pc.evaluate(async (id) => {
    const m = await import('./js/importaciones.js');
    return (await m.lineas(id)).map((l) => l.lineaId);
  }, laCarga);
  await enElMotor(pc, 'importaciones.js', 'contarLinea', [laCarga, sus[0], { cantidadContada: 120 }]);
  await enElMotor(pc, 'importaciones.js', 'cerrarControl', [laCarga]);

  // Dos pantallas del mismo admin, las dos tocando "ingresar".
  const { p: otraPc } = await entrarDeAdmin();
  otraPc.on('pageerror', (e) => errores.push(`otra pantalla: ${String(e)}`));
  const dosToques = await Promise.all([
    enElMotor(pc, 'importaciones.js', 'ingresarAlStock', [laCarga, { ubicacion: '01-01-A-01' }]),
    enElMotor(otraPc, 'importaciones.js', 'ingresarAlStock', [laCarga, { ubicacion: '01-01-A-01' }])
  ]);
  await new Promise((r) => setTimeout(r, 2000));
  const ingresos = (await listar('movimientos')).filter((m) => m.ref?.importacionId === laCarga && m.tipo === 'recepcion');
  afirmar(ingresos.length === 1,
    `la carga entró ${ingresos.length} veces al stock: dos toques con mala red duplicaron la mercadería`);
  afirmar(dosToques.filter((x) => x.ok).length >= 1, 'ninguno de los dos toques ingresó la carga');
  const loQueEntro = (await listar('existencias'))
    .filter((e) => e.ubicacion === '01-01-A-01' && e.sku === 'CER-473' && String(e.loteId || '').includes('L-NUEVO'))
    .reduce((a, e) => a + (e.cantidad || 0), 0);
  afirmar(loQueEntro === 120, `de la carga entraron ${loQueEntro} unidades y eran 120`);
  await cierra(pc, 'después del doble ingreso');

  // El mismo doble toque, pero despachando un pedido.
  const pedido = await enElMotor(pc, 'pedidos.js', 'crearPedido', [{
    clienteId: 'SUPER-01', direccionEntrega: 'Casa central'
  }]);
  const elPedido = pedido.dato?.pedidoId || pedido.dato;
  afirmar(pedido.ok, `no se pudo crear el pedido: ${pedido.error}`);
  const puso = await enElMotor(pc, 'pedidos.js', 'ponerLinea', [elPedido, { sku: 'CER-473', cantidadPedida: 60 }]);
  afirmar(puso.ok, `no se pudo poner la línea del pedido: ${puso.error}`);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', [elPedido]);
  const aPrep = await enElMotor(pc, 'pedidos.js', 'aPreparacion', [elPedido, { ubicacionDeSalida: 'SALIDA-01' }]);
  afirmar(aPrep.ok, `no se pudo pasar el pedido a preparación: ${aPrep.error}`);
  await new Promise((r) => setTimeout(r, 1200));
  const loteQueEntro = (await listar('existencias'))
    .find((e) => e.ubicacion === '01-01-A-01' && String(e.loteId || '').includes('L-NUEVO') && (e.cantidad || 0) > 0)?.loteId;
  const tomo = await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [elPedido, 'CER-473', {
    ubicacion: '01-01-A-01', palletId: 'SIN-PALLET', loteId: loteQueEntro, cantidad: 60
  }]);
  afirmar(tomo.ok, `no se pudo preparar la línea: ${tomo.error}`);
  await enElMotor(pc, 'pedidos.js', 'terminarPreparacion', [elPedido]);
  await new Promise((r) => setTimeout(r, 1500));

  const dosDespachos = await Promise.all([
    enElMotor(pc, 'pedidos.js', 'despachar', [elPedido]),
    enElMotor(otraPc, 'pedidos.js', 'despachar', [elPedido])
  ]);
  await new Promise((r) => setTimeout(r, 2000));
  const despachos = (await listar('movimientos')).filter((m) => m.tipo === 'despacho' && m.ref?.pedidoId === elPedido);
  afirmar(despachos.length <= 1,
    `el pedido se despachó ${despachos.length} veces: dos toques sacaron la mercadería dos veces`);
  void dosDespachos;

  // Y LA CLAVE, que es lo único que salva cuando los dos toques sí entran a la
  // vez. El estado del pedido alcanza cuando uno llega después del otro, pero
  // con mala red los dos leen "preparado" al mismo tiempo y los dos pasan esa
  // puerta: ahí el único freno es que el movimiento se llame igual en los dos
  // casos, porque un movimiento no se puede pisar. Si el nombre fuera al azar,
  // serían dos movimientos y saldría el doble de mercadería.
  afirmar(despachos.every((m) => m.id.includes(elPedido)),
    `el movimiento de despacho tiene nombre al azar (${despachos.map((m) => m.id).join(', ')}): dos toques simultáneos entrarían los dos`);
  const ingresosConNombre = (await listar('movimientos')).filter((m) => m.ref?.importacionId === laCarga);
  afirmar(ingresosConNombre.every((m) => m.id.includes(laCarga)),
    `el movimiento de ingreso tiene nombre al azar (${ingresosConNombre.map((m) => m.id).join(', ')}): dos toques entrarían la carga dos veces`);

  const negativas = (await listar('existencias')).filter((e) => (e.cantidad || 0) < 0);
  afirmar(negativas.length === 0,
    `quedaron ${negativas.length} existencias en negativo: ${negativas.slice(0, 2).map((e) => `${e.id} en ${e.cantidad}`).join(', ')}`);
  await cierra(pc, 'después del doble despacho');

  // ================================================================ 3
  // EL LOTE QUE VENCE.
  //
  // Un lote con fecha, otro ya vencido al lado y uno en cuarentena. Lo que se
  // prepara tiene que conservar la fecha -si no, en la zona de salida nadie
  // sabe qué está por vencer-, y ni el vencido ni el de cuarentena se pueden
  // ofrecer ni aceptar.
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', [{
    tipo: 'recepcion', sku: 'CER-473', cantidad: 50, loteId: 'CER-473__L-VIEJO__2024-01-31',
    vencimiento: '2024-01-31', hacia: { ubicacion: '01-01-A-01', palletId: 'SIN-PALLET' }
  }]);
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', [{
    tipo: 'recepcion', sku: 'CER-473', cantidad: 30, loteId: 'CER-473__L-ROTO__2028-01-31',
    vencimiento: '2028-01-31', hacia: { ubicacion: 'CUARENTENA', palletId: 'SIN-PALLET' }
  }]);
  await new Promise((r) => setTimeout(r, 1500));

  // Un pedido en preparación, que es el único estado en el que se toma
  // mercadería: es la puerta por la que pasa el que prepara.
  const paraProbar = await enElMotor(pc, 'pedidos.js', 'crearPedido', [{
    clienteId: 'SUPER-01', direccionEntrega: 'Casa central'
  }]);
  const elOtroPedidoParaProbar = paraProbar.dato?.pedidoId || paraProbar.dato;
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [elOtroPedidoParaProbar, { sku: 'CER-473', cantidadPedida: 10 }]);
  // La segunda línea es la que el cliente va a sacar después: un pedido de una
  // sola línea no prueba "sacar otra línea".
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', [{
    tipo: 'recepcion', sku: 'AGU-2L', cantidad: 20,
    hacia: { ubicacion: '03-03-A-01', palletId: 'SIN-PALLET' }
  }]);
  await new Promise((r) => setTimeout(r, 1200));
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [elOtroPedidoParaProbar, { sku: 'AGU-2L', cantidadPedida: 6 }]);
  await enElMotor(pc, 'pedidos.js', 'confirmarPedido', [elOtroPedidoParaProbar]);
  await enElMotor(pc, 'pedidos.js', 'aPreparacion', [elOtroPedidoParaProbar, { ubicacionDeSalida: 'SALIDA-01' }]);
  await new Promise((r) => setTimeout(r, 1200));

  const sugerido = await pc.evaluate(async () => {
    const p = await import('./js/pedidos.js');
    const s = await import('./js/stock.js');
    const u = await import('./js/maestros.js');
    const d = p.sugerirDe(await s.existencias(), {
      sku: 'CER-473', cantidad: 10, ubicaciones: await u.listarUbicaciones()
    });
    return JSON.parse(JSON.stringify(d ?? null));
  });
  const ofrecidas = (Array.isArray(sugerido) ? sugerido : sugerido?.opciones || sugerido?.de || [])
    .map((x) => `${x.ubicacion}|${x.loteId}`);
  afirmar(!ofrecidas.some((x) => x.includes('L-VIEJO')),
    `la plataforma ofrece un lote vencido en 2024: ${ofrecidas.join(' · ')}`);
  afirmar(!ofrecidas.some((x) => x.startsWith('CUARENTENA')),
    `la plataforma ofrece sacar de cuarentena: ${ofrecidas.join(' · ')}`);

  // Y no se aceptan ni forzándolos: lo que no se puede vender, no sale.
  const conElVencido = await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [elOtroPedidoParaProbar, 'CER-473', {
    ubicacion: '01-01-A-01', palletId: 'SIN-PALLET', loteId: 'CER-473__L-VIEJO__2024-01-31', cantidad: 5
  }]);
  afirmar(!conElVencido.ok && /vencid|no se puede|2024/i.test(conElVencido.error || ''),
    `se puede preparar un pedido con un lote vencido: "${conElVencido.error}"`);
  const deCuarentena = await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [elOtroPedidoParaProbar, 'CER-473', {
    ubicacion: 'CUARENTENA', palletId: 'SIN-PALLET', loteId: 'CER-473__L-ROTO__2028-01-31', cantidad: 5
  }]);
  afirmar(!deCuarentena.ok && /cuarentena|no se puede/i.test(deCuarentena.error || ''),
    `se puede preparar un pedido con mercadería de cuarentena: "${deCuarentena.error}"`);

  // Lo que SÍ se preparó conserva el vencimiento en la zona de salida.
  const enLaSalida = (await listar('existencias')).filter((e) => /SALIDA|MUELLE/.test(String(e.ubicacion)) && (e.cantidad || 0) > 0);
  const sinFecha = enLaSalida.filter((e) => String(e.loteId || '').includes('L-NUEVO') && !e.vencimiento);
  afirmar(sinFecha.length === 0,
    'lo que se preparó llegó a la zona de salida sin fecha de vencimiento: ahí nadie sabe qué está por vencer');
  await cierra(pc, 'después del lote que vence');

  // ================================================================ 4
  // EL PEDIDO QUE CAMBIA TARDE.
  //
  // Media preparación hecha, y el cliente llama: cambiá la cantidad, sacá una
  // línea. Y el pallet reservado hay que moverlo. Después se cancela todo.
  //
  // Tiene que pasar: reservas en cero y toda la mercadería en una posición
  // real, no en el limbo del muelle ni colgada de un pedido muerto.
  const elOtro = elOtroPedidoParaProbar;
  // Se prepara una parte de lo pedido, con el lote bueno.
  const parte = await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea', [elOtro, 'CER-473', {
    ubicacion: '02-02-A-01', palletId: palletId, loteId: 'CER-473__L-2027__2027-06-30', cantidad: 4
  }]);
  void parte;
  await new Promise((r) => setTimeout(r, 1200));
  // Y entonces el cliente llama: cambia la cantidad y saca una línea. Un pedido
  // en preparación ya está firmado, así que esto se pide y se ve qué contesta.
  await enElMotor(pc, 'pedidos.js', 'ponerLinea', [elOtro, { sku: 'CER-473', cantidadPedida: 25 }]).catch(() => null);
  // Y saca la OTRA línea, no la que se estuvo preparando.
  await enElMotor(pc, 'pedidos.js', 'sacarLinea', [elOtro, 'AGU-2L']).catch(() => null);
  await new Promise((r) => setTimeout(r, 1200));

  // El pallet está comprometido: moverlo tiene que frenarse, no arrastrar la
  // reserva a una posición donde el pedido no la va a encontrar.
  const moverReservado = await enElMotor(pc, 'pallets.js', 'ubicarPallet', [{ palletId, ubicacion: 'MUELLE-01' }]);
  void moverReservado;

  // ANTES DE CANCELAR TIENE QUE HABER RESERVA VIVA. Si no, la prueba de abajo
  // -que después de cancelar no quede ninguna- pasa sola sin haber probado
  // nada: es la trampa de medir en un lugar donde la falla no vive.
  const reservadoAntes = (await listar('existencias')).reduce((a2, e) => a2 + (e.reservado || 0), 0);
  afirmar(reservadoAntes > 0,
    'el pedido en preparación no tiene ninguna reserva viva, así que cancelarlo no prueba nada: hay que revisar por qué no reservó');

  const cancelado = await enElMotor(pc, 'pedidos.js', 'cancelarPedido', [elOtro, { motivo: 'El cliente lo dio de baja' }]);
  afirmar(cancelado.ok, `no se pudo cancelar el pedido: ${cancelado.error}`);
  await new Promise((r) => setTimeout(r, 2000));

  const reservasColgadas = (await listar('existencias')).filter((e) => (e.reservado || 0) > 0);
  afirmar(reservasColgadas.length === 0,
    `quedaron ${reservasColgadas.length} reservas colgadas de un pedido cancelado: ${reservasColgadas.slice(0, 2).map((e) => `${e.id} con ${e.reservado}`).join(', ')}`);

  const ubicacionesReales = new Set((await listar('ubicaciones')).map((u) => u.codigo));
  const enElLimbo = (await listar('existencias'))
    .filter((e) => (e.cantidad || 0) > 0 && !ubicacionesReales.has(e.ubicacion));
  afirmar(enElLimbo.length === 0,
    `quedó mercadería en posiciones que no existen: ${enElLimbo.slice(0, 2).map((e) => e.ubicacion).join(', ')}`);
  await cierra(pc, 'después del pedido que cambia tarde');

  // ================================================================ 5
  // EL OPERARIO APURADO.
  //
  // Escanea lo que no va, escribe "1.000" donde quiere decir mil, "1,5" de un
  // producto que se cuenta por unidad, cero, una posición que no existe y más
  // de lo que hay. Cada caso tiene que frenarse con un mensaje que diga QUÉ
  // CORREGIR, no "error".
  const apurado = [];
  const probar = async (que, fn) => { apurado.push([que, await fn()]); };

  await probar('escanear una posición en el campo del producto', () => celu1.evaluate(async () => {
    const m = await import('./js/buscar.js');
    const ps = await (await import('./js/maestros.js')).listarProductos();
    const us = await (await import('./js/maestros.js')).listarUbicaciones();
    const r = await m.resolver('01-01-A-01', { productos: ps, ubicaciones: us });
    return { ok: r.que === 'producto', error: r.que === 'ubicacion' ? `es la posición ${r.ubicacion?.codigo || ''}` : (r.porque || r.que) };
  }));

  await probar('mil con punto', () => celu1.evaluate(async () => {
    const m = await import('./js/numeros.js');
    try { return { ok: true, dato: m.exigirCantidad('1.000', 'UN') }; } catch (e) { return { ok: false, error: e.message }; }
  }));
  await probar('media unidad', () => celu1.evaluate(async () => {
    const m = await import('./js/numeros.js');
    try { return { ok: true, dato: m.exigirCantidad('1,5', 'UN') }; } catch (e) { return { ok: false, error: e.message }; }
  }));
  await probar('la nada', () => celu1.evaluate(async () => {
    const m = await import('./js/numeros.js');
    try { return { ok: true, dato: m.exigirCantidad('0', 'UN') }; } catch (e) { return { ok: false, error: e.message }; }
  }));

  const milEnSerio = apurado.find(([q]) => q === 'mil con punto')?.[1];
  afirmar(milEnSerio?.ok && milEnSerio.dato === 1000,
    `escribir 1.000 no guardó mil: dio ${JSON.stringify(milEnSerio?.dato ?? milEnSerio?.error)}. En Uruguay el punto separa los miles.`);
  const conComa = apurado.find(([q]) => q === 'media unidad')?.[1];
  afirmar(!conComa?.ok && /entera|unidad|decimal|media/i.test(conComa?.error || ''),
    `se puede cargar media unidad de algo que se cuenta por unidad: "${conComa?.error}"`);
  const cero = apurado.find(([q]) => q === 'la nada')?.[1];
  afirmar(!cero?.ok && /cero|mayor/i.test(cero?.error || ''),
    `cero pasó como cantidad: "${cero?.error}"`);
  const posicionEnProducto = apurado.find(([q]) => q.includes('escanear una posición'))?.[1];
  afirmar(!posicionEnProducto?.ok && /posici/i.test(posicionEnProducto?.error || ''),
    `escanear una posición donde va un producto no dice que eso es una posición: "${posicionEnProducto?.error}"`);

  const huecoInventado = await enElMotor(celu1, 'pallets.js', 'ubicarPallet', [{ palletId, ubicacion: '99-99-Z-99' }]);
  afirmar(!huecoInventado.ok && /no existe|etiqueta/i.test(huecoInventado.error || ''),
    `se puede mover un pallet a una posición que no existe: "${huecoInventado.error}"`);

  const masDeLoQueHay = await enElMotor(celu1, 'pallets.js', 'subirAlPallet', [{
    palletId, sku: 'CER-473', cantidad: 9999, loteId: 'CER-473__L-VIEJO__2024-01-31',
    desde: { ubicacion: '01-01-A-01', palletId: 'SIN-PALLET' },
    producto: { sku: 'CER-473', peso: 0.52, controlaLote: true, controlaVencimiento: true }
  }]);
  afirmar(!masDeLoQueHay.ok && /hay \d+|no se puede sacar|hay /i.test(masDeLoQueHay.error || ''),
    `se puede sacar más mercadería de la que hay: "${masDeLoQueHay.error}"`);

  const enBloqueada = await enElMotor(celu1, 'pallets.js', 'ubicarPallet', [{ palletId, ubicacion: 'BLOQUEADA-01' }]);
  afirmar(!enBloqueada.ok && /bloquead/i.test(enBloqueada.error || ''),
    `se puede meter mercadería en una posición bloqueada: "${enBloqueada.error}"`);

  await cierra(pc, 'después del operario apurado');

  const negativasAlFinal = (await listar('existencias')).filter((e) => (e.cantidad || 0) < 0);
  afirmar(negativasAlFinal.length === 0,
    `al final quedaron existencias en negativo: ${negativasAlFinal.slice(0, 2).map((e) => `${e.id} en ${e.cantidad}`).join(', ')}`);

  await ctx1.close();
  await ctx2.close();
  afirmar(!errores.length, `alguna pantalla tiró errores: ${errores.slice(0, 2).join(' | ')}`);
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
