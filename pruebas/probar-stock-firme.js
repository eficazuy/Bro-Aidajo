// Banco de la etapa 1: QUE EL STOCK NO MIENTA.
//
// Sale de una auditoría externa que leyó el código y reprodujo las fallas. Cada
// caso de acá reproduce una de ellas ANTES de arreglarla, y cada uno entra por
// la misma puerta que el usuario: o toca el botón en la pantalla, o llama la
// misma función que ese botón llama, desde la página, con la sesión iniciada.
//
// Al final de cada caso que mueve stock se compara el libro contra las
// existencias. Si no coinciden, no alcanza con que el caso pase.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1`;
const SITIO = 'http://127.0.0.1:8099';
const DUENIO = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

let bien = 0, mal = 0;
const fallas = [];
const afirmar = (ok, que) => { if (ok) bien++; else { mal++; fallas.push(que); } };

const valor = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  // Una fecha va como fecha: sembrada como texto, la app la compara contra un
  // Date y el alta por QR se rechaza sin decir por qué.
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
  // Sin updateMask, un PATCH reemplaza el documento entero: así se perdía todo
  // lo que el motor había escrito y el libro dejaba de cerrar.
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
    body: JSON.stringify(correo ? { email: correo, password: clave, returnSecureToken: true } : { returnSecureToken: true })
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
async function hastaQue(f, intentos = 40) {
  for (let i = 0; i < intentos; i++) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}
/** Como lo arma la app: el lote lleva el SKU adelante para que no se mezcle entre productos. */
const L = (x) => `CER-473__${x}`;

const cuanto = async (llave) => {
  const e = (await listar('existencias')).find((x) => x.id === llave);
  return e ? (e.cantidad || 0) : 0;
};

/**
 * EL LIBRO MANDA. Suma todos los movimientos y los compara contra las
 * existencias guardadas. Si una sola no coincide, la etapa no está terminada:
 * el resumen dejó de ser un resumen y pasó a ser una segunda verdad.
 */
async function elLibroCierra(donde) {
  const movs = await listar('movimientos');
  const TIPOS = {
    recepcion: { suma: 1, resta: 0 }, ubicacion: { suma: 1, resta: 1 }, traslado: { suma: 1, resta: 1 },
    armado: { suma: 1, resta: 1 }, desarme: { suma: 1, resta: 1 }, picking: { suma: 1, resta: 1 },
    despacho: { suma: 0, resta: 1 }, ajuste: { suma: 1, resta: 1 }, conteo: { suma: 0, resta: 0 }
  };
  const llave = (d, sku, lote) => [d.ubicacion, d.pallet, sku, lote].join('__').replaceAll('/', '-');
  const saldo = new Map();
  for (const m of movs) {
    const v = TIPOS[m.tipo];
    if (!v) continue;
    if (v.resta && m.desde) saldo.set(llave(m.desde, m.sku, m.loteId), (saldo.get(llave(m.desde, m.sku, m.loteId)) || 0) - m.cantidad);
    if (v.suma && m.hacia) saldo.set(llave(m.hacia, m.sku, m.loteId), (saldo.get(llave(m.hacia, m.sku, m.loteId)) || 0) + m.cantidad);
  }
  const guardadas = new Map((await listar('existencias')).map((e) => [e.id, e.cantidad || 0]));
  const diferencias = [];
  for (const [k, v] of saldo) if ((guardadas.get(k) || 0) !== v) diferencias.push(`${k}: libro ${v}, existencia ${guardadas.get(k) || 0}`);
  for (const [k, v] of guardadas) if (!saldo.has(k) && v !== 0) diferencias.push(`${k}: existencia ${v} sin ningún movimiento que la explique`);
  afirmar(!diferencias.length, `después de ${donde} el libro y las existencias no coinciden: ${diferencias.slice(0, 3).join(' | ')}`);
}

function servir() {
  return spawn('python3', ['-m', 'http.server', '8099', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

/** El motor, llamado desde la página con la sesión puesta: la misma función que llama el botón. */
async function enElMotor(pc, modulo, fn, arg) {
  return pc.evaluate(async ({ modulo, fn, arg }) => {
    try {
      const m = await import(`./js/${modulo}`);
      const r = await m[fn](...(Array.isArray(arg) ? arg : [arg]));
      if (r?.promesa) await r.promesa;
      return { ok: true, dato: r?.clave ? { clave: r.clave } : null };
    } catch (e) { return { ok: false, error: String(e?.message || e) }; }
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
    config: { brosDanAltas: true, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false, diasMinimosDespacho: 30 }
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
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', barcodes: ['7730111000111'],
    presentaciones: [{ nombre: 'Caja', unidades: 24, esBase: false }], controlaLote: true, controlaVencimiento: true, activo: true
  });
  for (const [codigo, zona, tipo, secuencia] of [
    ['01-01-A-01', 'Almacén', 'rack', 10],
    ['01-02-A-01', 'Almacén', 'rack', 20],
    ['MUELLE 1', 'Muelle', 'muelle', 90],
    ['CUARENTENA', 'Cuarentena', 'cuarentena', 95]
  ]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, depositoId: 'principal', zona, tipo, capacidadPallets: 4, ocupados: 0,
      estado: 'activa', secuenciaPicking: secuencia, permiteMezclaSku: true, permiteMezclaLote: true
    });
  }
  await sembrar('empresas/empresa/ubicaciones/09-99-Z-99', {
    codigo: '09-99-Z-99', depositoId: 'principal', zona: 'Almacén', tipo: 'rack', capacidadPallets: 2,
    ocupados: 0, estado: 'bloqueada', secuenciaPicking: 99, permiteMezclaSku: true, permiteMezclaLote: true
  });

  const navegador = await chromium.launch();
  navegadores.push(navegador);

  // ------------------------------------------------- el admin, con sesión puesta
  const pc = await (await navegador.newContext()).newPage();
  const errores = [];
  pc.on('pageerror', (e) => errores.push(String(e)));
  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav');

  // Mercadería de verdad, hecha con la misma función que usa el botón de cargar:
  // así el libro arranca cuadrado y lo que se mida después es lo que pasó acá.
  const unAnio = new Date(Date.now() + 400 * 864e5).toISOString().slice(0, 10);
  const poner = async (sku, ubicacion, cantidad, loteId, vencimiento) =>
    enElMotor(pc, 'stock.js', 'registrarMovimiento', {
      tipo: 'recepcion', sku, cantidad, loteId, vencimiento,
      hacia: { ubicacion, palletId: 'SIN-PALLET' }
    });

  await poner('CER-473', '01-01-A-01', 100, L('BUENO'), unAnio);
  await hastaQue(async () => (await cuanto(`01-01-A-01__SIN-PALLET__CER-473__${L('BUENO')}`)) === 100);

  // ============================================================ 1.1 el celular
  //
  // Los cuatro botones del pallet en el celular llaman a las funciones con dos
  // argumentos, y las funciones reciben uno solo: el número de pallet llega
  // indefinido y los cuatro dan error. Es la falla más barata de todas, y deja
  // al Bro sin poder armar, cargar, mover ni desarmar un pallet.
  await enElMotor(pc, 'pallets.js', 'armarPallet', { ubicacion: '01-01-A-01' });
  await hastaQue(async () => (await listar('pallets')).length === 1);
  const pallet = (await listar('pallets'))[0]?.id;
  afirmar(!!pallet, 'no se pudo armar el pallet de prueba');

  const ctxBro = await navegador.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const tel = await ctxBro.newPage();
  const erroresBro = [];
  tel.on('pageerror', (e) => erroresBro.push(String(e)));
  await tel.goto(`${SITIO}/terminal.html?emulador=1&q=CODIGOCODIGOCODIGOCODIGO1`);
  await tel.waitForSelector('#escanear', { timeout: 20000 });

  // Con un número distinto cada vez, porque ir a la MISMA dirección con el
  // mismo hash no recarga nada y la hoja anterior queda abierta tapando todo.
  const abrirElPallet = async () => {
    await tel.goto(`${SITIO}/terminal.html?emulador=1&n=${Date.now()}#cosa/${pallet}`);
    await tel.waitForSelector('#subir, #mover, #desarmar', { timeout: 20000 });
  };

  await abrirElPallet();
  await tel.click('#subir');
  await tel.waitForSelector('#guardar');
  await tel.fill('#sku', 'CER-473');
  await tel.fill('#cantidad', '10');
  await tel.fill('#desde', '01-01-A-01');
  await tel.fill('#lote', 'BUENO');

  // Primero: ¿se puede tocar? En un celular de 390 px el botón de guardar
  // quedaba debajo de un campo que le tapa el toque. Un botón que no se puede
  // tocar no existe, por más que esté dibujado.
  const seDejaTocar = await tel.click('#guardar', { timeout: 4000 }).then(() => true).catch(() => false);
  afirmar(seDejaTocar, 'en el celular el botón de guardar está tapado por un campo del formulario: no se puede tocar');
  if (!seDejaTocar) await tel.$eval('#guardar', (b) => b.click());
  const subio = await hastaQue(async () => (await listar('existencias'))
    .some((e) => e.palletId === pallet && (e.cantidad || 0) === 10), 24);
  const loQueDijo = await tel.$eval('#dicho', (d) => d.textContent).catch(() => '');
  afirmar(subio, `el Bro no puede subir mercadería a un pallet desde el celular: ${loQueDijo || 'no dijo nada'}`);

  await abrirElPallet();
  await tel.click('#mover');
  await tel.waitForSelector('#guardar');
  await tel.fill('#ubicacion', '01-02-A-01');
  if (!await tel.click('#guardar', { timeout: 4000 }).then(() => true).catch(() => false)) {
    await tel.$eval('#guardar', (b) => b.click());
  }
  const movio = await hastaQue(async () => (await listar('pallets')).find((p) => p.id === pallet)?.ubicacion === '01-02-A-01', 24);
  afirmar(movio, 'el Bro no puede mover un pallet desde el celular: el botón llama mal a la función');

  await elLibroCierra('los botones del pallet en el celular');

  // ============================================================ 1.4 el vencimiento
  //
  // Cada movimiento escribe `vencimiento` y `estado` aunque no se los hayan
  // dado. Al sacar 10 de un lote de 100 con fecha, las 90 que quedan pierden la
  // fecha y se van al final de la fila del FEFO, que es justo al revés de lo
  // que el FEFO existe para hacer.
  await poner('CER-473', '01-01-A-01', 60, L('FECHA'), unAnio);
  await hastaQue(async () => (await cuanto(`01-01-A-01__SIN-PALLET__CER-473__${L('FECHA')}`)) === 60);

  // Se prepara con el picking de verdad -el mismo que toca el Bro-, no
  // llamando al motor a mano: lo que se mide es justamente si el picking lleva
  // la fecha hasta la zona de salida.
  await sembrar('empresas/empresa/clientes/CLI-1', {
    clienteId: 'CLI-1', nombre: 'Supermercados del Centro', activo: true,
    direcciones: [{ nombre: 'Casa central', direccion: 'Rivera 1234' }]
  });
  await sembrar('empresas/empresa/pedidos/PE-0001', {
    pedidoId: 'PE-0001', numero: 1, depositoId: 'principal', clienteId: 'CLI-1',
    nombreCliente: 'Supermercados del Centro', direccionEntrega: 'Rivera 1234',
    estado: 'en preparación', ubicacionDeSalida: 'MUELLE 1', prioridad: 'normal',
    fechaPedido: new Date(), creadoPor: { uid: 'x', nombre: 'Laura', numeroBro: null },
    tocado: new Date()
  });
  await sembrar('empresas/empresa/pedidos/PE-0001/lineas/CER-473', {
    sku: 'CER-473', cantidadPedida: 10, cantidadPreparada: 0, orden: 1,
    sugerencias: [{ ubicacion: '01-01-A-01', palletId: 'SIN-PALLET', loteId: L('FECHA'), cantidad: 10 }],
    tomado: [], liberado: {}, faltante: null, motivoDelFaltante: null, precio: null, importe: null
  });
  const elPicking = await enElMotor(pc, 'pedidos.js', 'tomarDeLaLinea',
    ['PE-0001', 'CER-473', { ubicacion: '01-01-A-01', loteId: L('FECHA'), cantidad: 10 }]);
  afirmar(elPicking.ok, `el Bro no pudo preparar la línea del pedido: ${elPicking.error}`);
  await hastaQue(async () => (await cuanto(`01-01-A-01__SIN-PALLET__CER-473__${L('FECHA')}`)) === 50);

  const quedo = (await listar('existencias')).find((e) => e.id === `01-01-A-01__SIN-PALLET__CER-473__${L('FECHA')}`);
  afirmar(!!quedo?.vencimiento,
    'preparar una parte le borró el vencimiento a lo que quedó: ese lote se va al final de la fila del FEFO y se vende primero el que vence después');
  // En la zona de salida la unidad de manejo es el pedido: la estiba lleva su número.
  const enElMuelle = (await listar('existencias')).find((e) => e.id === `MUELLE 1__PE-0001__CER-473__${L('FECHA')}`);
  afirmar(!!enElMuelle?.vencimiento, 'lo que se preparó llegó a la zona de salida sin fecha de vencimiento');

  // Y el estado: una existencia bloqueada a mano no puede destrabarse sola
  // porque alguien le sacó una unidad.
  await poner('CER-473', '01-02-A-01', 20, L('TRABA'), unAnio);
  await hastaQue(async () => (await cuanto(`01-02-A-01__SIN-PALLET__CER-473__${L('TRABA')}`)) === 20);
  await sembrar(`empresas/empresa/existencias/01-02-A-01__SIN-PALLET__CER-473__${L('TRABA')}`, { estado: 'bloqueado' }, ['estado']);
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', {
    tipo: 'ajuste', sku: 'CER-473', cantidad: 1, loteId: L('TRABA'), motivo: 'Rotura',
    desde: { ubicacion: '01-02-A-01', palletId: 'SIN-PALLET' }
  });
  await hastaQue(async () => (await cuanto(`01-02-A-01__SIN-PALLET__CER-473__${L('TRABA')}`)) === 19);
  const traba = (await listar('existencias')).find((e) => e.id === `01-02-A-01__SIN-PALLET__CER-473__${L('TRABA')}`);
  afirmar(traba?.estado === 'bloqueado',
    'un movimiento cualquiera destrabó una existencia bloqueada: escribe estado "disponible" siempre, se lo hayan pedido o no');

  // ============================================================ 1.6 lo que no hay
  //
  // Validar en la pantalla no es validar. Se pudo preparar desde una posición
  // inventada y subir a un pallet desde una posición vacía, que quedó en -50.
  const desdeElAire = await enElMotor(pc, 'pallets.js', 'subirAlPallet', {
    palletId: pallet, sku: 'CER-473', cantidad: 50, loteId: L('BUENO'),
    desde: { ubicacion: 'NO-EXISTE-01', palletId: 'SIN-PALLET' }
  });
  afirmar(!desdeElAire.ok, 'se pudo subir mercadería a un pallet desde una posición que no existe');

  const deMas = await enElMotor(pc, 'pallets.js', 'subirAlPallet', {
    palletId: pallet, sku: 'CER-473', cantidad: 5000, loteId: L('BUENO'),
    desde: { ubicacion: '01-01-A-01', palletId: 'SIN-PALLET' }
  });
  afirmar(!deMas.ok, 'se pudo subir a un pallet más mercadería de la que hay en la posición: la deja en negativo');

  const negativas = (await listar('existencias')).filter((e) => (e.cantidad || 0) < 0);
  afirmar(!negativas.length, `quedaron existencias en negativo: ${negativas.map((e) => `${e.id} en ${e.cantidad}`).join(', ')}`);

  // ============================================================ 1.7 los números
  //
  // 1.000 se guarda como 1 y 1,5 da un error que no explica nada. Un depósito
  // uruguayo escribe así todos los días.
  // Que haya de dónde sacar mil: lo que se mide acá es cómo se lee el número,
  // no si alcanza la mercadería.
  await poner('CER-473', '01-01-A-01', 1200, L('BUENO'), unAnio);
  await hastaQue(async () => (await cuanto(`01-01-A-01__SIN-PALLET__CER-473__${L('BUENO')}`)) >= 1200);

  await abrirElPallet();
  await tel.click('#subir');
  await tel.waitForSelector('#guardar');
  await tel.fill('#sku', 'CER-473');
  await tel.fill('#cantidad', '1.000');
  await tel.fill('#desde', '01-01-A-01');
  await tel.fill('#lote', 'BUENO');

  // Lo entendido se lee ANTES de guardar: es lo que la persona tiene delante
  // mientras escribe, y al guardar la hoja se cierra.
  const loEntendido = await tel.$eval('.lo-entendido', (d) => d.textContent).catch(() => '');
  afirmar(/1\.000 unidades/.test(loEntendido),
    `la pantalla no muestra lo que entendió del número: dice "${loEntendido}"`);

  if (!await tel.click('#guardar', { timeout: 4000 }).then(() => true).catch(() => false)) {
    await tel.$eval('#guardar', (b) => b.click());
  }
  await tel.waitForTimeout(1200);
  const mil = await hastaQue(async () => (await listar('movimientos'))
    .some((m) => m.hacia?.pallet === pallet && m.cantidad === 1000), 16);
  afirmar(mil, 'escribir 1.000 no guardó mil: en Uruguay el punto separa los miles y la plataforma lo tomaba como decimal');

  // ============================================================ 1.5 lo que no se vende
  //
  // La plataforma sugirió y dejó preparar un lote vencido en 2020 guardado en
  // cuarentena, y también una posición bloqueada. Lo que no se puede vender no
  // se sugiere, no se acepta y no se cuenta como disponible.
  const ayer = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  await poner('CER-473', 'CUARENTENA', 40, L('CUARENTENA'), unAnio);
  await poner('CER-473', '09-99-Z-99', 30, L('BLOQUEADA'), unAnio);
  await poner('CER-473', '01-02-A-01', 25, L('VENCIDO'), ayer);
  await hastaQue(async () => (await cuanto(`01-02-A-01__SIN-PALLET__CER-473__${L('VENCIDO')}`)) === 25);

  const sugeridas = await pc.evaluate(async () => {
    const { sugerirDe } = await import('./js/pedidos.js');
    const { existencias } = await import('./js/stock.js');
    const { listarUbicaciones } = await import('./js/maestros.js');
    const hay = await existencias({ sku: 'CER-473' });
    const ubicaciones = await listarUbicaciones();
    return (sugerirDe(hay, { sku: 'CER-473', cantidad: 400, ubicaciones }).sugerencias || [])
      .map((x) => `${x.ubicacion}|${x.loteId}`);
  });
  const deDonde = sugeridas.map((x) => x.split('|')[0]);
  const queLote = sugeridas.map((x) => x.split('|')[1]);
  afirmar(!deDonde.includes('CUARENTENA'), 'la plataforma sugiere sacar mercadería de cuarentena');
  afirmar(!deDonde.includes('09-99-Z-99'), 'la plataforma sugiere sacar de una posición bloqueada');
  afirmar(!queLote.includes(L('VENCIDO')), 'la plataforma sugiere un lote vencido');
  afirmar(!queLote.includes(L('TRABA')), 'la plataforma sugiere un lote bloqueado a mano');
  afirmar(!deDonde.includes('MUELLE 1'), 'la plataforma sugiere sacar de la zona de salida, que es lo que ya está preparado para otro pedido');

  // ============================================================ 1.2 dos celulares
  //
  // Dos personas mueven el mismo pallet al mismo tiempo, cada una sin señal.
  // Tiene que ganar una sola: el total de unidades no puede cambiar, y la
  // segunda tiene que enterarse de que su movimiento no entró.
  // Mercadería arriba del pallet, puesta con el motor: si el botón del celular
  // falla, el caso del choque no mediría nada.
  const dondeEstaElPallet = (await listar('pallets')).find((x) => x.id === pallet)?.ubicacion;
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', {
    tipo: 'armado', sku: 'CER-473', cantidad: 20, loteId: L('BUENO'), vencimiento: unAnio,
    desde: { ubicacion: '01-01-A-01', palletId: 'SIN-PALLET' },
    hacia: { ubicacion: dondeEstaElPallet, palletId: pallet }
  });
  await hastaQue(async () => (await cuanto(`${dondeEstaElPallet}__${pallet}__CER-473__${L('BUENO')}`)) > 0);

  const antesDelChoque = (await listar('existencias')).reduce((a, e) => a + (e.cantidad || 0), 0);
  const dosManos = [];
  const dosDestinos = ['01-01-A-01', 'MUELLE 1'].filter((x) => x !== dondeEstaElPallet);
  for (const destino of dosDestinos) {
    const ctx = await navegador.newContext();
    const p2 = await ctx.newPage();
    await p2.goto(`${SITIO}/index.html?emulador=1`);
    await p2.waitForSelector('#entrar');
    await p2.fill('#correo', 'jefe@acme.uy');
    await p2.fill('#clave', 'una-clave-larga');
    await p2.click('#entrar');
    await p2.waitForSelector('.nav');
    // Leer el pallet y las dos posiciones ANTES de cortar la señal: sin eso el
    // teléfono no tiene nada guardado y el caso no prueba nada.
    await enElMotor(p2, 'pallets.js', 'traerPallet', pallet);
    await enElMotor(p2, 'pallets.js', 'hayLugarPara', destino);
    await enElMotor(p2, 'pallets.js', 'loQueTiene', pallet);
    dosManos.push({ ctx, p2, destino });
  }
  for (const m of dosManos) await m.ctx.setOffline(true);
  const resultados = await Promise.all(dosManos.map((m) =>
    enElMotor(m.p2, 'pallets.js', 'ubicarPallet', { palletId: pallet, ubicacion: m.destino })));
  for (const m of dosManos) await m.ctx.setOffline(false);
  await new Promise((r) => setTimeout(r, 3500));

  const despuesDelChoque = (await listar('existencias')).reduce((a, e) => a + (e.cantidad || 0), 0);
  afirmar(antesDelChoque === despuesDelChoque,
    `dos personas moviendo el mismo pallet cambiaron el total del depósito: antes ${antesDelChoque}, después ${despuesDelChoque}`);
  // Sin señal los dos teléfonos dicen que sí, y así tiene que ser: la escritura
  // quedó guardada y se manda cuando vuelve la red. Lo que no puede pasar es
  // que las dos queden en la base.
  afirmar(resultados.some((r) => r.ok),
    `ninguno de los dos movimientos del pallet se llegó a anotar, así que el caso no probó nada: ${resultados.map((r) => r.error).join(' | ')}`);
  const mudanzas = (await listar('movimientos')).filter((m) => m.tipo === 'ubicacion'
    && m.hacia?.pallet === pallet && dosDestinos.includes(m.hacia?.ubicacion));
  const destinos = new Set(mudanzas.map((m) => m.hacia?.ubicacion));
  afirmar(destinos.size <= 1,
    `el mismo pallet se movió a ${destinos.size} destinos a la vez: ${[...destinos].join(' y ')}`);
  const enDosLados = (await listar('existencias')).filter((e) => e.palletId === pallet && (e.cantidad || 0) > 0);
  afirmar(new Set(enDosLados.map((e) => e.ubicacion)).size <= 1,
    `el pallet quedó repartido en ${new Set(enDosLados.map((e) => e.ubicacion)).size} posiciones a la vez`);

  // ============================================================ 1.3 dos toques
  //
  // Con mala red, el que toca dos veces despacha dos veces: el muelle queda en
  // negativo y una carga de 50 entra como 100. La clave del movimiento es al
  // azar en cada llamada, así que no protege de nada.
  await sembrar('empresas/empresa/importaciones/I-0001', {
    importacionId: 'I-0001', depositoId: 'principal', proveedor: 'Distribuidora del Sur',
    estado: 'cerrada', referencia: { remito: 'R-889', contenedor: null }, muelle: 'MUELLE 1',
    asignadaA: null, lineas: 1, creadaEl: new Date(), anunciadaEl: new Date(),
    creadaPor: { uid: 'x', nombre: 'Laura', numeroBro: null }
  });
  await sembrar('empresas/empresa/importaciones/I-0001/lineas/CER-473', {
    sku: 'CER-473', cantidadEsperada: 50, cantidadContada: 50, presentacion: null,
    unidadesPorPresentacion: null, loteEsperado: 'LOTE-A', vencimientoEsperado: unAnio, orden: 1
  });

  const dosPantallas = [];
  for (let i = 0; i < 2; i++) {
    const ctx = await navegador.newContext();
    const p2 = await ctx.newPage();
    await p2.goto(`${SITIO}/index.html?emulador=1`);
    await p2.waitForSelector('#entrar');
    await p2.fill('#correo', 'jefe@acme.uy');
    await p2.fill('#clave', 'una-clave-larga');
    await p2.click('#entrar');
    await p2.waitForSelector('.nav');
    dosPantallas.push(p2);
  }
  await Promise.all(dosPantallas.map((p2) =>
    enElMotor(p2, 'importaciones.js', 'ingresarAlStock', ['I-0001', { ubicacion: '01-01-A-01' }])));
  await new Promise((r) => setTimeout(r, 2500));
  const entraron = (await listar('movimientos')).filter((m) => m.ref?.importacionId === 'I-0001');
  afirmar(entraron.length === 1,
    `la misma carga entró ${entraron.length} veces al stock: tocar dos veces duplica la mercadería`);

  for (const [queEscribio, queTieneQueDecir] of [['0', /mayor que cero/i], ['1,5', /unidades enteras/i], ['dos', /no es un n/i]]) {
    await abrirElPallet();
    await tel.click('#subir');
    await tel.waitForSelector('#guardar');
    await tel.fill('#sku', 'CER-473');
    await tel.fill('#desde', '01-01-A-01');
    await tel.fill('#lote', 'BUENO');
    await tel.fill('#cantidad', queEscribio);
    if (!await tel.click('#guardar', { timeout: 4000 }).then(() => true).catch(() => false)) {
      await tel.$eval('#guardar', (b) => b.click());
    }
    await tel.waitForTimeout(700);
    const dijo = await tel.$eval('#dicho', (d) => d.textContent).catch(() => '');
    afirmar(queTieneQueDecir.test(dijo), `escribiendo "${queEscribio}" la pantalla dijo "${dijo}"`);
  }

  await elLibroCierra('la etapa 1');

  afirmar(!errores.length, `la pantalla del encargado tiró errores: ${errores.slice(0, 2).join(' | ')}`);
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
