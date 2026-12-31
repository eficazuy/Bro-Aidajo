// Banco de pruebas del paso 4: los pallets.
//
// Entra por la misma puerta que el usuario: abre el tablero en un navegador,
// toca los botones y LEE LA ETIQUETA con jsQR, como la leería la cámara del
// Bro. Lo único que se arma por fuera son los maestros y el admin.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import jsQR from 'jsqr';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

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
  if (v === null) return { nullValue: null };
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
async function leerDoc(ruta) {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  if (!r.ok) return null;
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, crudo(v)]));
}
async function listar(coleccion) {
  const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}?pageSize=300`, { headers: DUENIO });
  const d = await r.json();
  return (d.documents || []).map((x) => ({
    id: decodeURIComponent(x.name.split('/').pop()),
    ...Object.fromEntries(Object.entries(x.fields || {}).map(([k, v]) => [k, crudo(v)]))
  }));
}
/** Espera un aviso en pantalla. Si no aparece, lo cuenta como falla y sigue. */
async function elAvisoDice(pagina, que, queFalla) {
  const vino = await pagina.waitForSelector('#dicho:not([hidden])', { timeout: 8000 }).then(() => true).catch(() => false);
  const texto = vino ? await pagina.textContent('#dicho') : '(no avisó nada)';
  afirmar(vino && que.test(texto), `${queFalla}: "${texto.trim()}"`);
  return vino;
}

async function hastaQue(f, intentos = 40) {
  for (let i = 0; i < intentos; i++) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}
const cuantoHay = async (llave) => (await leerDoc(`empresas/empresa/existencias/${encodeURIComponent(llave)}`))?.cantidad ?? 0;
const ocupadosDe = async (u) => (await leerDoc(`empresas/empresa/ubicaciones/${encodeURIComponent(u)}`))?.ocupados ?? 0;

function revisarLosIndices() {
  const d = JSON.parse(readFileSync(new URL('../firebase/firestore.indexes.json', import.meta.url), 'utf8'));
  const hay = (coleccion, campos) => d.indexes.some((i) =>
    i.collectionGroup === coleccion && campos.every((c, k) => i.fields[k]?.fieldPath === c));
  afirmar(hay('existencias', ['palletId', 'cantidad']),
    'falta el índice de existencias por palletId + cantidad: ver qué tiene un pallet anda en el emulador y falla en lo del cliente');
}

function servir() {
  return spawn('python3', ['-m', 'http.server', '8093', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

async function leerLaEtiqueta(pagina) {
  const png = await pagina.locator('.qr-marco canvas').screenshot();
  const img = PNG.sync.read(png);
  const r = jsQR(new Uint8ClampedArray(img.data), img.width, img.height);
  return r ? r.data : null;
}

// --------------------------------------------------------------------- la tanda
revisarLosIndices();

const servidor = servir();
await new Promise((r) => setTimeout(r, 900));
const navegador = await chromium.launch();

try {
  await vaciar();
  const admin = (await (await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'jefe@acme.uy', password: 'una-clave-larga', returnSecureToken: true })
  })).json());
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: { brosDanAltas: false, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false }
  });
  await sembrar(`usuarios/${admin.localId}`, {
    empresaId: 'empresa', miembroId: 'admin-1', rol: 'admin',
    numeroBro: null, nombre: 'Rodrigo', activo: true, codigo: null
  });
  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true, controlaLote: false,
    presentaciones: [
      { nombre: 'Unidad', barcode: '7730123456789', unidades: 1, esBase: true },
      { nombre: 'Caja x12', barcode: '17730123456786', unidades: 12, esBase: false }
    ], barcodes: ['7730123456789', '17730123456786']
  });
  await sembrar('empresas/empresa/productos/AGU-2L', {
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'UN', activo: true, controlaLote: false,
    presentaciones: [{ nombre: 'Unidad', barcode: '7730987654321', unidades: 1, esBase: true }],
    barcodes: ['7730987654321']
  });
  // Una posición de UN SOLO PALLET a propósito, para probar que no entre otro.
  for (const [codigo, cap] of [['MUELLE 1', 6], ['03-12-B-02', 1], ['03-12-B-01', 2]]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, zona: 'Almacén', depositoId: 'principal', tipo: 'rack',
      capacidadPallets: cap, ocupados: 0, estado: 'activa', nivel: 1
    });
  }

  const ctx = await navegador.newContext();
  const pc = await ctx.newPage();
  const errores = [];
  pc.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });

  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav');
  await pc.click('[data-ir="pallets"]');
  await pc.waitForSelector('#lista .aviso');
  afirmar((await pc.textContent('#lista')).includes('P-0001'),
    'sin pallets no dice que el primero va a ser el P-0001');

  // ------------------------------------------------------- 1. armar el primero
  const armar = async (ubicacion) => {
    await pc.click('#armar');
    await pc.waitForSelector('#guardar');
    await pc.fill('#ubicacion', ubicacion);
    await pc.click('#guardar');
    // Si no pudo armarlo, lo dice en vez de dejar adivinar.
    const ok = await pc.waitForFunction(() => document.querySelector('.hoja h2')?.textContent?.startsWith('P-'), null, { timeout: 8000 }).then(() => true).catch(() => false);
    if (!ok) afirmar(false, `no se pudo armar el pallet: ${await pc.textContent('#dicho').catch(() => '(sin aviso)')}`);
  };
  await armar('MUELLE 1');
  afirmar((await pc.textContent('.hoja h2')) === 'P-0001', 'el primer pallet no es el P-0001');

  await hastaQue(async () => !!(await leerDoc('empresas/empresa/pallets/P-0001'))?.armadoEl);
  const p1 = await leerDoc('empresas/empresa/pallets/P-0001');
  afirmar(p1?.armadoPor?.nombre === 'Rodrigo' && !!p1?.armadoEl,
    'no queda quién armó el pallet ni cuándo');
  afirmar(await ocupadosDe('MUELLE 1') === 1, 'armar un pallet no ocupa lugar en la posición');

  // --------------------------------------------- 2. la etiqueta se puede leer
  await pc.click('#etiqueta');
  await pc.waitForSelector('.qr-marco canvas');
  const dice = await leerLaEtiqueta(pc);
  afirmar(!!dice && dice.includes('terminal.html?p=P-0001'),
    `la etiqueta no lleva al terminal con ese pallet: dice "${dice}"`);
  afirmar(!!dice && dice.startsWith('http'),
    'la dirección de la etiqueta es relativa: la cámara del celular no la va a poder abrir');
  await pc.click('#cerrar-etiqueta');

  // ----------------------------------------------------- 3. subirle mercadería
  const subir = async (sku, cuantos, pres = null, desde = '') => {
    await pc.click('#subir');
    await pc.waitForSelector('#guardar');
    await pc.fill('#sku', sku);
    await pc.fill('#cantidad', String(cuantos));
    if (pres) await pc.selectOption('#presentacion', { label: pres });
    if (desde) await pc.fill('#desde', desde);
    await pc.click('#guardar');
    await pc.waitForSelector('.hoja h2');
  };
  await subir('CER-473', 20, 'Caja x12 (12)');
  await hastaQue(async () => await cuantoHay('MUELLE 1__P-0001__CER-473__SIN-LOTE') === 240);
  afirmar(await cuantoHay('MUELLE 1__P-0001__CER-473__SIN-LOTE') === 240,
    `veinte cajas de doce arriba del pallet no son 240: hay ${await cuantoHay('MUELLE 1__P-0001__CER-473__SIN-LOTE')}`);

  await subir('AGU-2L', 90);
  await hastaQue(async () => await cuantoHay('MUELLE 1__P-0001__AGU-2L__SIN-LOTE') === 90);
  afirmar((await pc.textContent('.hoja')).includes('Agua sin gas'),
    'un pallet con dos productos distintos no muestra los dos');

  // ------------------------------------- 4. mover el pallet se lleva todo
  const moverA = async (ubicacion) => {
    await pc.click('#mover');
    await pc.waitForSelector('#guardar');
    await pc.fill('#ubicacion', ubicacion);
    await pc.click('#guardar');
    await new Promise((r) => setTimeout(r, 600));
  };
  await moverA('03-12-B-02');
  await hastaQue(async () => await cuantoHay('03-12-B-02__P-0001__CER-473__SIN-LOTE') === 240);

  afirmar(await cuantoHay('03-12-B-02__P-0001__CER-473__SIN-LOTE') === 240
    && await cuantoHay('03-12-B-02__P-0001__AGU-2L__SIN-LOTE') === 90,
    'mover el pallet no se llevó todo lo que tenía arriba');
  afirmar(await cuantoHay('MUELLE 1__P-0001__CER-473__SIN-LOTE') === 0,
    'lo que se movió quedó también en la posición vieja: el stock se duplicó');
  afirmar(await ocupadosDe('MUELLE 1') === 0 && await ocupadosDe('03-12-B-02') === 1,
    'el pallet se movió pero las posiciones siguen diciendo que está donde estaba');

  const movs = await listar('movimientos');
  afirmar(movs.filter((m) => m.tipo === 'ubicacion').length === 2,
    'mover un pallet con dos productos no dejó un movimiento por cada uno');

  // --------------------------- 5. en una posición de un pallet no entran dos
  await pc.click('#cerrarhoja');
  await armar('MUELLE 1');
  const p2 = await pc.textContent('.hoja h2');
  afirmar(p2 === 'P-0002', `el segundo pallet no es el P-0002: es ${p2}`);
  await pc.click('#mover');
  await pc.waitForSelector('#guardar');
  await pc.fill('#ubicacion', '03-12-B-02');
  await pc.click('#guardar');
  // Si no avisó nada es porque lo dejó pasar: la hoja ya se cerró sola y no
  // hay nada que cancelar. Esperar el botón serían treinta segundos de nada.
  if (await elAvisoDice(pc, /entran 1.*ya hay 1/s, 'deja meter dos pallets donde entra uno')) await pc.click('#cerrar');

  // ------------------------------------------------- 6. desarme PARCIAL
  await pc.click('#cerrarhoja');
  await pc.waitForSelector('[data-pallet="P-0001"]');
  await pc.click('[data-pallet="P-0001"]');
  await pc.waitForSelector('[data-bajar]');
  await pc.click('[data-bajar]');
  await pc.waitForSelector('#guardar');
  await pc.fill('#cantidad', '60');
  await pc.fill('#hacia', '03-12-B-01');
  await pc.click('#guardar');
  await pc.waitForSelector('.hoja h2');
  await hastaQue(async () => await cuantoHay('03-12-B-01__SIN-PALLET__AGU-2L__SIN-LOTE') === 60
    || await cuantoHay('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE') === 60);

  const bajoAgua = await cuantoHay('03-12-B-01__SIN-PALLET__AGU-2L__SIN-LOTE');
  const bajoCerveza = await cuantoHay('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE');
  afirmar(bajoAgua === 60 || bajoCerveza === 60, 'el desarme parcial no bajó lo que se le pidió');
  const quedaArriba = bajoAgua === 60
    ? await cuantoHay('03-12-B-02__P-0001__AGU-2L__SIN-LOTE')
    : await cuantoHay('03-12-B-02__P-0001__CER-473__SIN-LOTE');
  const teniaArriba = bajoAgua === 60 ? 90 : 240;
  afirmar(quedaArriba === teniaArriba - 60,
    `el desarme parcial se llevó de más: quedan ${quedaArriba} y tendrían que quedar ${teniaArriba - 60}`);

  // ... y no se puede bajar más de lo que hay arriba
  await pc.click('[data-bajar]');
  await pc.waitForSelector('#guardar');
  await pc.fill('#cantidad', '9999');
  await pc.click('#guardar');
  // Si no avisó nada es porque lo dejó pasar: la hoja ya se cerró sola y no
  // hay nada que cancelar. Esperar el botón serían treinta segundos de nada.
  if (await elAvisoDice(pc, /no se puede bajar más/, 'deja bajar más de lo que el pallet tiene arriba')) await pc.click('#cerrar');

  // ------------------------------------------------------ 7. desarme TOTAL
  // Cancelar devuelve al pallet, así que ya estamos parados en el P-0001.
  await pc.waitForSelector('#desarmar');
  await pc.click('#desarmar');
  await pc.waitForSelector('#guardar');
  await pc.fill('#hacia', '03-12-B-01');
  await pc.click('#guardar');
  await new Promise((r) => setTimeout(r, 900));
  await hastaQue(async () => !!(await leerDoc('empresas/empresa/pallets/P-0001'))?.desarmadoEl);

  const despues = await leerDoc('empresas/empresa/pallets/P-0001');
  afirmar(despues?.estado === 'liberado', 'el pallet desarmado no quedó liberado');
  afirmar(despues?.desarmadoPor?.nombre === 'Rodrigo' && !!despues?.desarmadoEl,
    'no queda quién desarmó el pallet ni cuándo');
  afirmar(await ocupadosDe('03-12-B-02') === 0, 'el pallet se desarmó y la posición sigue ocupada');
  afirmar(await cuantoHay('03-12-B-02__P-0001__CER-473__SIN-LOTE') === 0,
    'después de desarmarlo, la mercadería sigue figurando arriba del pallet');
  afirmar(await cuantoHay('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE') === 240,
    'lo que bajó del pallet no apareció completo en la posición');

  // -------------------------------- 8. el número no se reusa después de un desarme
  await armar('MUELLE 1');
  afirmar((await pc.textContent('.hoja h2')) === 'P-0003',
    `después de desarmar el P-0001, el que entra tiene que ser el P-0003 y es ${await pc.textContent('.hoja h2')}`);

  // ------------------------------------ 9. cerrar frena la carga, abrir la deja
  await pc.click('#estado');
  await pc.waitForSelector('.hoja h2');
  await hastaQue(async () => (await leerDoc('empresas/empresa/pallets/P-0003'))?.estado === 'cerrado');
  await pc.click('#subir');
  await pc.waitForSelector('#guardar');
  await pc.fill('#sku', 'AGU-2L');
  await pc.fill('#cantidad', '5');
  await pc.click('#guardar');
  // Si no avisó nada es porque lo dejó pasar: la hoja ya se cerró sola y no
  // hay nada que cancelar. Esperar el botón serían treinta segundos de nada.
  if (await elAvisoDice(pc, /está cerrado/, 'le deja cargar a un pallet cerrado sin decir nada')) await pc.click('#cerrar');

  await pc.waitForSelector('#estado');
  await pc.click('#estado');            // rearmarlo
  await pc.waitForSelector('.hoja h2');
  await hastaQue(async () => (await leerDoc('empresas/empresa/pallets/P-0003'))?.estado === 'abierto');
  afirmar((await leerDoc('empresas/empresa/pallets/P-0003'))?.estado === 'abierto',
    'un pallet cerrado no se puede volver a abrir para seguir cargándolo');

  // ------------- 10. el número tampoco vuelve atrás si se borra un pallet
  // Un pallet desarmado deja su documento, así que contar los que existen
  // "parece" que alcanza. Pero el admin puede borrar uno cargado por error, y
  // ahí contar devuelve un número que YA SE USÓ: la etiqueta vieja pegada en
  // una tarima pasaría a apuntar a mercadería que no es.
  const tokenAdmin = (await (await fetch(`${AUTH}/accounts:signInWithPassword?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'jefe@acme.uy', password: 'una-clave-larga', returnSecureToken: true })
  })).json()).idToken;
  const borrado = await fetch(`${FIRESTORE}/empresas/empresa/pallets/P-0002`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${tokenAdmin}` }
  });
  afirmar(borrado.ok, 'el admin no pudo borrar un pallet cargado por error');

  await pc.click('#cerrarhoja').catch(() => {});
  await pc.waitForSelector('#armar');
  await armar('MUELLE 1');
  afirmar((await pc.textContent('.hoja h2')) === 'P-0004',
    `después de borrar un pallet el número volvió atrás: el que entró es ${await pc.textContent('.hoja h2')} y tenía que ser el P-0004`);
  await pc.click('#cerrarhoja');

  // ----------------------------- 11. las existencias siguen siendo el saldo del libro
  const movimientos = await listar('movimientos');
  const saldo = new Map();
  const mover2 = (donde, sku, loteId, delta) => {
    if (!donde) return;
    const llave = [donde.ubicacion, donde.pallet, sku, loteId].join('__');
    saldo.set(llave, (saldo.get(llave) || 0) + delta);
  };
  for (const m of movimientos) {
    if (m.tipo === 'conteo') continue;
    mover2(m.desde, m.sku, m.loteId, -m.cantidad);
    mover2(m.hacia, m.sku, m.loteId, +m.cantidad);
  }
  const guardadas = await listar('existencias');
  const difieren = [];
  for (const [llave, cantidad] of saldo) {
    const e = guardadas.find((x) => x.id === llave);
    if ((e?.cantidad ?? 0) !== cantidad) difieren.push(`${llave}: libro ${cantidad}, existencia ${e?.cantidad ?? 0}`);
  }
  afirmar(difieren.length === 0, `con pallets de por medio, las existencias dejaron de ser el saldo del libro: ${difieren.join(' | ')}`);

  // ------------- 12. poner un pallet en un hueco es el trabajo del piso
  // El interruptor de altas está APAGADO, así que este Bro no puede crear ni
  // cambiar una posición. Pero tiene que poder ocuparla: si no, un Bro no
  // podría guardar un pallet sin que alguien de la oficina le abra la puerta.
  const bro = await (await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true })
  })).json();
  await sembrar(`usuarios/${bro.localId}`, {
    empresaId: 'empresa', miembroId: 'bro-1', rol: 'bro', numeroBro: 1,
    nombre: 'Marcelo', activo: true, codigo: 'm'.repeat(24)
  });
  const comoBro = (cuerpo, campos) => fetch(
    `${FIRESTORE}/empresas/empresa/ubicaciones/03-12-B-01?${campos.map((c) => `updateMask.fieldPaths=${c}`).join('&')}`,
    { method: 'PATCH', headers: { Authorization: `Bearer ${bro.idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });

  const ocupar = await comoBro({ fields: { ocupados: valor(1) } }, ['ocupados']);
  afirmar(ocupar.ok, `un Bro no puede ocupar una posición con un pallet (${ocupar.status})`);

  const cambiar = await comoBro({ fields: { capacidadPallets: valor(99) } }, ['capacidadPallets']);
  afirmar(cambiar.status === 403, `un Bro pudo cambiarle la capacidad a una posición con el interruptor apagado (${cambiar.status})`);

  afirmar(errores.length === 0, `la consola del navegador tiró errores: ${errores.slice(0, 3).join(' | ')}`);
  await ctx.close();
} finally {
  await navegador.close();
  servidor.kill();
}

console.log(`\n  ${bien} bien, ${mal} mal`);
if (fallas.length) {
  console.log('\n  Lo que falló:');
  for (const f of fallas) console.log(`   · ${f}`);
}
process.exit(mal ? 1 : 0);
