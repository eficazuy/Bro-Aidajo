// Banco de pruebas del paso 3: EL MOTOR.
//
// Acá se prueban las dos cosas que justificaron empezar de nuevo, y que en Bro°
// no andaban: DOS BROS TRABAJANDO A LA VEZ sin pisarse, y UN BRO SIN SEÑAL que
// sigue trabajando y sube todo cuando vuelve.
//
// Entra por la misma puerta que el usuario: abre las páginas en un navegador,
// escribe en los campos y toca los botones. Lo único que se arma por fuera es
// la empresa y el admin, que en la vida real los crea Sofisticado.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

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
async function crearCuenta(correo, clave) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(correo ? { email: correo, password: clave, returnSecureToken: true } : { returnSecureToken: true })
  });
  const d = await r.json();
  if (!d.localId) throw new Error(`no se pudo crear la cuenta: ${JSON.stringify(d)}`);
  return d;
}
async function leerDoc(ruta) {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  return r.ok ? (await r.json()).fields : null;
}
async function listar(coleccion) {
  const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}?pageSize=300`, { headers: DUENIO });
  const d = await r.json();
  return (d.documents || []).map((x) => ({
    id: x.name.split('/').pop(),
    ...Object.fromEntries(Object.entries(x.fields || {}).map(([k, v]) => [k, crudo(v)]))
  }));
}
/**
 * Espera a que algo pase EN EL SERVIDOR, hasta diez segundos.
 * Hace falta porque la plataforma no espera al servidor a propósito: guarda en
 * el teléfono y sigue. Si la prueba mirara el servidor en el mismo instante en
 * que se toca el botón, fallaría por carrera y diría una mentira.
 */
async function hastaQue(f, intentos = 40) {
  for (let i = 0; i < intentos; i++) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

const cuantoHay = async (llave) => crudo((await leerDoc(`empresas/empresa/existencias/${encodeURIComponent(llave)}`))?.cantidad) ?? 0;

// ------------------------------------------- los índices, que el emulador no mira
// El emulador inventa los índices al vuelo, así que una consulta sin índice pasa
// todas las pruebas y falla recién en la Firebase del cliente. Se verifican acá.
function revisarLosIndices() {
  const d = JSON.parse(readFileSync(new URL('../firebase/firestore.indexes.json', import.meta.url), 'utf8'));
  const hay = (coleccion, campos) => d.indexes.some((i) =>
    i.collectionGroup === coleccion &&
    i.fields.length >= campos.length &&
    campos.every((c, k) => i.fields[k]?.fieldPath === c));
  for (const [coleccion, campos] of [
    ['existencias', ['sku', 'cantidad']],
    ['existencias', ['ubicacion', 'cantidad']],
    ['movimientos', ['sku', 'cuando']]
  ]) {
    afirmar(hay(coleccion, campos), `falta el índice de ${coleccion} por ${campos.join(' + ')}: anda en el emulador y falla en lo del cliente`);
  }
}

function servir() {
  return spawn('python3', ['-m', 'http.server', '8097', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

/** Entra como el admin y queda parado en la pantalla que se le pida. */
async function entrarDeAdmin(navegador, pantalla) {
  const ctx = await navegador.newContext();
  const pc = await ctx.newPage();
  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav');
  await pc.click(`[data-ir="${pantalla}"]`);
  await pc.waitForSelector('#lista .aviso, #lista .renglon');
  return { ctx, pc };
}

async function cargarMercaderia(pc, { sku, ubicacion, cuantos, de = null }) {
  await pc.click('#cargar');
  await pc.waitForSelector('#guardar');
  await pc.fill('#sku', sku);
  await pc.fill('#ubicacion', ubicacion);
  await pc.fill('#cantidad', String(cuantos));
  if (de) await pc.selectOption('#presentacion', { label: de });
  await pc.click('#guardar');
}

// --------------------------------------------------------------------- la tanda
revisarLosIndices();

const servidor = servir();
await new Promise((r) => setTimeout(r, 900));
const navegador = await chromium.launch();

try {
  await vaciar();
  const admin = await crearCuenta('jefe@acme.uy', 'una-clave-larga');
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: { brosDanAltas: true, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false }
  });
  await sembrar(`usuarios/${admin.localId}`, {
    empresaId: 'empresa', miembroId: 'admin-1', rol: 'admin',
    numeroBro: null, nombre: 'Rodrigo', activo: true, codigo: null
  });
  // Maestros mínimos, cargados por fuera: lo que se prueba acá es el motor.
  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true,
    presentaciones: [
      { nombre: 'Unidad', barcode: '7730123456789', unidades: 1, esBase: true },
      { nombre: 'Caja x12', barcode: '17730123456786', unidades: 12, esBase: false }
    ],
    barcodes: ['7730123456789', '17730123456786'], controlaLote: false
  });
  for (const [codigo, zona] of [['03-12-B-02', 'Almacén'], ['03-12-B-01', 'Almacén'], ['MUELLE 1', 'Recepción']]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, zona, depositoId: 'principal', tipo: 'rack', capacidadPallets: 4,
      ocupados: 0, estado: 'activa', nivel: 1
    });
  }

  const { ctx, pc } = await entrarDeAdmin(navegador, 'stock');
  const errores = [];
  pc.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });

  afirmar((await pc.textContent('#lista')).includes('Todavía no hay mercadería'),
    'con el depósito vacío no lo dice');

  // ----------------------------------------- 1. entra mercadería, por cajas
  await cargarMercaderia(pc, { sku: 'CER-473', ubicacion: 'MUELLE 1', cuantos: 10, de: 'Caja x12 (12)' });
  await pc.waitForSelector('#lista .renglon');

  const llaveMuelle = 'MUELLE 1__SIN-PALLET__CER-473__SIN-LOTE';
  await hastaQue(async () => await cuantoHay(llaveMuelle) === 120);
  afirmar(await cuantoHay(llaveMuelle) === 120,
    `diez cajas de doce no son 120 unidades: quedaron ${await cuantoHay(llaveMuelle)}`);

  await hastaQue(async () => (await listar('movimientos')).length === 1);
  const libro1 = await listar('movimientos');
  afirmar(libro1.length === 1 && libro1[0].tipo === 'recepcion', 'el libro no anotó la recepción');
  afirmar(libro1[0].quien?.uid === admin.localId && libro1[0].quien?.nombre === 'Rodrigo',
    'el movimiento no quedó firmado por la persona');
  afirmar(libro1[0].bultos === 10 && libro1[0].presentacion === 'Caja x12',
    'el libro no guarda con qué se contó, así que después no se puede auditar');

  // ------------------------------------------------- 2. mover de una a otra
  await pc.click('.donde .chip');
  await pc.waitForSelector('#mover');
  await pc.click('#mover');
  await pc.waitForSelector('#guardar');
  await pc.fill('#cantidad', '48');
  await pc.fill('#ubicacion', '03-12-B-02');
  await pc.click('#guardar');
  await pc.waitForFunction(() => document.querySelectorAll('.donde .chip').length === 2, null, { timeout: 10000 }).catch(() => {});

  const llaveRack = '03-12-B-02__SIN-PALLET__CER-473__SIN-LOTE';
  await hastaQue(async () => await cuantoHay(llaveRack) === 48);
  afirmar(await cuantoHay(llaveMuelle) === 72, `en el muelle tendrían que quedar 72 y hay ${await cuantoHay(llaveMuelle)}`);
  afirmar(await cuantoHay(llaveRack) === 48, `en el rack tendrían que estar 48 y hay ${await cuantoHay(llaveRack)}`);

  // ------------------------------- 3. no se puede sacar más de lo que hay
  await pc.click('.donde .chip');
  await pc.waitForSelector('#mover');
  await pc.click('#mover');
  await pc.waitForSelector('#guardar');
  await pc.fill('#cantidad', '5000');
  await pc.fill('#ubicacion', '03-12-B-01');
  await pc.click('#guardar');
  await pc.waitForSelector('#dicho:not([hidden])');
  const dichoDeMas = await pc.textContent('#dicho');
  afirmar(/est[aá]s sacando/.test(dichoDeMas) && dichoDeMas.includes('ajuste'),
    `deja sacar más de lo que hay, o no explica cómo se arregla: "${dichoDeMas}"`);
  await pc.click('#cerrar');

  // ------------------------------------ 4. el ajuste sin motivo no se guarda
  await pc.waitForSelector('.donde .chip');
  await pc.click('.donde .chip');
  await pc.waitForSelector('#ajustar');
  await pc.click('#ajustar');
  await pc.waitForSelector('#guardar');
  const antesDelAjuste = (await listar('movimientos')).length;
  await pc.fill('#cantidad', '70');
  await pc.click('#guardar');
  await pc.waitForSelector('#dicho:not([hidden])');
  afirmar((await pc.textContent('#dicho')).includes('motivo'), 'deja ajustar sin motivo');
  afirmar((await listar('movimientos')).length === antesDelAjuste, 'el ajuste sin motivo igual se escribió en el libro');

  // ... y con motivo sí, y queda más firmado que ninguno
  await pc.click('[data-motivo="Rotura"]');
  await pc.click('#guardar');
  await hastaQue(async () => (await listar('movimientos')).some((m) => m.tipo === 'ajuste'));
  const conMotivo = (await listar('movimientos')).find((m) => m.tipo === 'ajuste');
  afirmar(!!conMotivo && conMotivo.motivo === 'Rotura', 'el ajuste con motivo no se guardó con su motivo');

  // ------------------------------------------- 5. el libro no se toca, nunca
  const unMovimiento = (await listar('movimientos'))[0];
  const tokenAdmin = (await (await fetch(`${AUTH}/accounts:signInWithPassword?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'jefe@acme.uy', password: 'una-clave-larga', returnSecureToken: true })
  })).json()).idToken;

  const intentoCambiar = await fetch(`${FIRESTORE}/empresas/empresa/movimientos/${unMovimiento.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { cantidad: valor(99999) } })
  });
  afirmar(intentoCambiar.status === 403, `el admin pudo modificar el libro (${intentoCambiar.status})`);

  const intentoBorrar = await fetch(`${FIRESTORE}/empresas/empresa/movimientos/${unMovimiento.id}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${tokenAdmin}` }
  });
  afirmar(intentoBorrar.status === 403, `el admin pudo borrar del libro (${intentoBorrar.status})`);

  // ------------------------------ 6. un movimiento firmado por otro no entra
  const otro = await crearCuenta(null, null);
  await sembrar(`usuarios/${otro.localId}`, {
    empresaId: 'empresa', miembroId: 'bro-9', rol: 'bro', numeroBro: 9,
    nombre: 'Un Bro', activo: true, codigo: 'z'.repeat(24)
  });
  const firmaFalsa = await fetch(`${FIRESTORE}/empresas/empresa/movimientos/inventado-1`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${otro.idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: {
      tipo: valor('ajuste'), sku: valor('CER-473'), cantidad: valor(50),
      quien: valor({ uid: admin.localId, nombre: 'Rodrigo' })
    } })
  });
  afirmar(firmaFalsa.status === 403, `se puede escribir un movimiento firmado por otro (${firmaFalsa.status})`);

  // -------------------------------------- 7. DOS BROS A LA VEZ, sin pisarse
  // Esto es lo que no andaba en Bro°: ahí el guardado reescribía el depósito
  // entero con un candado de un solo escritor, y el segundo Bro no podía
  // guardar. Acá cada uno escribe su incremento y se suman.
  const dos = [];
  for (const n of [1, 2]) {
    const c = await navegador.newContext();
    const p = await c.newPage();
    const bro = await crearCuenta(null, null);
    await sembrar(`usuarios/${bro.localId}`, {
      empresaId: 'empresa', miembroId: `bro-${n}`, rol: 'bro', numeroBro: n,
      nombre: `Bro ${n}`, activo: true, codigo: String(n).repeat(24)
    });
    dos.push({ ctx: c, pc: p, bro });
  }
  // Los dos entran como admin a la misma pantalla y cargan contra la MISMA
  // posición al mismo tiempo. Lo que importa es que ninguno pise al otro.
  await Promise.all(dos.map(async ({ pc: p }) => {
    await p.goto(`${SITIO}/index.html?emulador=1`);
    await p.waitForSelector('#entrar');
    await p.fill('#correo', 'jefe@acme.uy');
    await p.fill('#clave', 'una-clave-larga');
    await p.click('#entrar');
    await p.waitForSelector('.nav');
    await p.click('[data-ir="stock"]');
    await p.waitForSelector('#lista .renglon');
  }));

  const antes = await cuantoHay(llaveRack);
  await Promise.all(dos.map(({ pc: p }, i) =>
    cargarMercaderia(p, { sku: 'CER-473', ubicacion: '03-12-B-02', cuantos: (i + 1) * 100 })));
  await hastaQue(async () => await cuantoHay(llaveRack) === antes + 300);

  const despues = await cuantoHay(llaveRack);
  afirmar(despues === antes + 300,
    `dos Bros a la vez se pisaron: había ${antes}, cargaron 100 y 200, y quedó ${despues} en vez de ${antes + 300}`);

  // ---------------------------------------- 8. SIN SEÑAL se sigue trabajando
  const solo = dos[0].pc;
  await dos[0].ctx.setOffline(true);
  const libroAntes = (await listar('movimientos')).length;
  await cargarMercaderia(solo, { sku: 'CER-473', ubicacion: '03-12-B-01', cuantos: 7 });

  // La pantalla del Bro YA muestra lo que cargó, sin haber hablado con nadie.
  const loVeSinSenial = await solo.waitForFunction(
    () => document.querySelector('#lista')?.textContent.includes('03-12-B-01'),
    null, { timeout: 8000 }).then(() => true).catch(() => false);
  afirmar(loVeSinSenial, 'sin señal, el Bro carga algo y la pantalla no se lo muestra');

  const llegoSinSenial = await cuantoHay('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE');
  afirmar(llegoSinSenial === 0, 'sin señal igual llegó al servidor: entonces la prueba no probó nada');

  await dos[0].ctx.setOffline(false);
  const subio = await hastaQue(async () => await cuantoHay('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE') === 7);
  afirmar(subio, 'cuando volvió la señal, lo que el Bro cargó sin señal no subió solo');
  afirmar((await listar('movimientos')).length === libroAntes + 1,
    'el movimiento hecho sin señal no quedó en el libro, o quedó duplicado');

  // --------------------------- 9. las existencias son el saldo del libro
  const movimientos = await listar('movimientos');
  const saldo = new Map();
  const mover = (donde, sku, loteId, delta) => {
    if (!donde) return;
    const llave = [donde.ubicacion, donde.pallet, sku, loteId].join('__');
    saldo.set(llave, (saldo.get(llave) || 0) + delta);
  };
  for (const m of movimientos) {
    if (m.tipo === 'conteo') continue;
    mover(m.desde, m.sku, m.loteId, -m.cantidad);
    mover(m.hacia, m.sku, m.loteId, +m.cantidad);
  }
  const guardadas = await listar('existencias');
  let coinciden = true;
  const difieren = [];
  for (const [llave, cantidad] of saldo) {
    const e = guardadas.find((x) => x.id === llave);
    if ((e?.cantidad ?? 0) !== cantidad) { coinciden = false; difieren.push(`${llave}: libro ${cantidad}, existencia ${e?.cantidad ?? 0}`); }
  }
  afirmar(coinciden, `las existencias no son el saldo del libro: ${difieren.join(' | ')}`);

  // ------------------------------------------- 10. el libro se puede leer
  await pc.click('[data-ir="libro"]');
  await pc.waitForSelector('#lista .renglon');
  const textoLibro = await pc.textContent('#lista');
  afirmar(textoLibro.includes('Rodrigo') && textoLibro.includes('Rotura'),
    'el libro no muestra quién hizo cada cosa y por qué');

  afirmar(errores.length === 0, `la consola del navegador tiró errores: ${errores.slice(0, 3).join(' | ')}`);

  for (const d of dos) await d.ctx.close();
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
