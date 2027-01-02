// Banco de pruebas del paso 5: el control de cargas en el muelle.
//
// Entra por la misma puerta que el usuario: abre el tablero en un navegador,
// sube el remito por el campo de archivo y cuenta tocando los botones.
//
// Lo que más vigila es la regla que ordena todo el paso: CONTROLAR NO ES
// INGRESAR. Al cerrar un control, el stock no se mueve ni un bulto.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8094';
const SIN_CARGAS = 'http://127.0.0.1:8095';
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
async function hastaQue(f, intentos = 40) {
  for (let i = 0; i < intentos; i++) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}
/** Toca un botón. Si no está, lo cuenta como falla y sigue, sin esperar medio minuto. */
async function tocar(pagina, que, queFalla) {
  const hay = await pagina.waitForSelector(que, { timeout: 8000 }).then(() => true).catch(() => false);
  if (!hay) { afirmar(false, `${queFalla} (no apareció ${que})`); return false; }
  await pagina.click(que);
  return true;
}

async function elAvisoDice(pagina, que, queFalla) {
  const vino = await pagina.waitForSelector('#dicho:not([hidden])', { timeout: 8000 }).then(() => true).catch(() => false);
  const texto = vino ? await pagina.textContent('#dicho') : '(no avisó nada)';
  afirmar(vino && que.test(texto), `${queFalla}: "${texto.trim()}"`);
  return vino;
}
const cuantoHay = async (llave) => (await leerDoc(`empresas/empresa/existencias/${encodeURIComponent(llave)}`))?.cantidad ?? 0;

function servir(carpeta, puerto) {
  return spawn('python3', ['-m', 'http.server', String(puerto), '--bind', '127.0.0.1'], {
    cwd: carpeta, stdio: 'ignore'
  });
}

// El remito que manda el proveedor, con los nombres de columna que usa ÉL, no
// los nuestros: una carga de verdad no viene con nuestros encabezados.
const REMITO = [
  'Codigo de Articulo;Detalle;Cant.',
  'CER-473;CERVEZA RUBIA LATA 473;240',
  'AGU-2L;AGUA S/GAS 2 LITROS;90',
  'GAL-5;GALLETAS SURTIDAS 400G;48'
].join('\n');

const publico = new URL('../publico/', import.meta.url).pathname;
const servidores = [];
const navegadores = [];

try {
  // ----------------------------------------------------- la mesa servida
  await vaciar();
  const admin = await (await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'jefe@acme.uy', password: 'una-clave-larga', returnSecureToken: true })
  })).json();
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: { brosDanAltas: false, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false }
  });
  await sembrar(`usuarios/${admin.localId}`, {
    empresaId: 'empresa', miembroId: 'admin-1', rol: 'admin',
    numeroBro: null, nombre: 'Rodrigo', activo: true, codigo: null
  });
  for (const [sku, desc] of [['CER-473', 'Cerveza rubia 473 cc'], ['AGU-2L', 'Agua sin gas 2 L'], ['GAL-5', 'Galletas surtidas 400 g']]) {
    await sembrar(`empresas/empresa/productos/${sku}`, {
      sku, descripcion: desc, unidadBase: 'UN', activo: true, controlaLote: false,
      presentaciones: [{ nombre: 'Unidad', barcode: null, unidades: 1, esBase: true }], barcodes: []
    });
  }
  for (const [codigo, zona, cap] of [['MUELLE 1', 'Recepción', 8], ['03-12-B-01', 'Almacén', 2]]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, zona, depositoId: 'principal', tipo: 'rack',
      capacidadPallets: cap, ocupados: 0, estado: 'activa', nivel: 1
    });
  }
  const carpeta = mkdtempSync(join(tmpdir(), 'remito-'));
  const remito = join(carpeta, 'remito-proveedor.csv');
  writeFileSync(remito, REMITO, 'utf8');

  servidores.push(servir(publico, 8094));
  await new Promise((r) => setTimeout(r, 900));
  const navegador = await chromium.launch();
  navegadores.push(navegador);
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

  afirmar(await pc.isVisible('[data-ir="cargas"]'), 'con el módulo de importaciones prendido no aparece la pantalla de cargas');
  await pc.click('[data-ir="cargas"]');
  await pc.waitForSelector('#lista .aviso');

  // ------------------------------------------------------- 1. anunciarla
  await pc.click('#anunciar');
  await pc.waitForSelector('#guardar');
  await pc.fill('#proveedor', 'Importadora del Plata');
  await pc.fill('#remito', 'R-88421');
  await pc.fill('#contenedor', 'MSCU7788991');
  await pc.click('#guardar');
  await pc.waitForSelector('#lineas');
  afirmar((await pc.textContent('.hoja h2')) === 'Importadora del Plata', 'la carga anunciada no abre con el proveedor');

  const todas1 = await listar('importaciones');
  afirmar(todas1.length === 1 && todas1[0].estado === 'anunciada',
    'la carga recién anunciada no quedó en estado anunciada');
  afirmar(todas1[0].creadaPor?.nombre === 'Rodrigo', 'no queda quién anunció la carga');
  const carga = todas1[0].id;

  // -------------------------------------- 2. las líneas del remito, por planilla
  await pc.click('#lineas');
  await pc.waitForSelector('.elegir');
  await pc.setInputFiles('#archivo', remito);
  await pc.waitForSelector('ul.lectura li');
  const entendido = await pc.textContent('#previa');
  afirmar(/3 l[ií]neas le[ií]das/.test(entendido), `no leyó las tres líneas del remito: "${entendido.trim().slice(0, 120)}"`);
  afirmar(entendido.includes('Codigo de Articulo') && entendido.includes('Cant.'),
    'no dice qué columna del remito del proveedor entendió como qué');
  await pc.click('#guardar');
  await pc.waitForSelector('[data-contar]');

  const lineas = await listar(`importaciones/${carga}/lineas`);
  afirmar(lineas.length === 3, `no quedaron las tres líneas: quedaron ${lineas.length}`);
  afirmar(lineas.every((l) => l.cantidadContada === null),
    'una línea recién anotada ya figura contada: null no es cero, es que todavía nadie contó');

  // --------------------------- 3. no se muestra lo esperado antes de contar
  const cerveza = lineas.find((l) => l.sku === 'CER-473');
  await pc.click(`[data-contar="${cerveza.id}"]`);
  await pc.waitForSelector('#cantidad');
  const antes = await pc.textContent('.hoja');
  afirmar(!antes.includes('240'),
    'la pantalla de contar muestra la cantidad del remito ANTES de contar: así el que cuenta cuenta hasta ese número');

  // ------------------------------- 4. si no coincide, se cuenta de nuevo
  await pc.fill('#cantidad', '228');
  await pc.click('#guardar');
  await elAvisoDice(pc, /Contalo una vez más/, 'cuando el conteo no coincide no pide recontar');
  const pidiendo = await pc.textContent('.hoja');
  afirmar(!pidiendo.includes('240') && !pidiendo.includes('12'),
    'al pedir el recuento le dice cuánto tendría que dar: así el segundo conteo es copiar, no contar');

  await pc.fill('#cantidad', '228');
  await pc.click('#guardar');
  await pc.waitForSelector('[data-contar]');

  const c1 = await leerDoc(`empresas/empresa/importaciones/${carga}/lineas/${cerveza.id}`);
  afirmar(c1.cantidadContada === 228 && c1.diferencia === -12,
    `la diferencia no quedó bien: contó ${c1.cantidadContada}, diferencia ${c1.diferencia}`);
  afirmar(c1.recontada === true, 'la línea que no coincidió no quedó marcada como recontada');
  afirmar(c1.contadaPor?.nombre === 'Rodrigo' && !!c1.contadaEl, 'no queda quién contó la línea ni cuándo');

  const estadoEnControl = await leerDoc(`empresas/empresa/importaciones/${carga}`);
  afirmar(estadoEnControl.estado === 'en control' && !!estadoEnControl.llegada,
    'con la primera línea contada la carga no pasó a "en control" ni quedó la hora de llegada');

  // ------------------------- 5. no deja cerrar con una línea sin contar
  await tocar(pc, '#cerrarcontrol', 'no se puede probar cerrar el control con líneas sin contar');
  if (await elAvisoDice(pc, /Faltan contar 2/, 'deja cerrar el control con líneas sin contar')) {
    const queda = await pc.textContent('#dicho');
    afirmar(/no es cero/.test(queda), 'no explica por qué una línea sin contar no se puede dar por cero');
  }

  // --------------------------------------- 6. contar las que faltan
  for (const [sku, cuantos] of [['AGU-2L', '90'], ['GAL-5', '50']]) {
    const l = lineas.find((x) => x.sku === sku);
    if (!await tocar(pc, `[data-contar="${l.id}"]`, `no quedó cómo contar ${sku}`)) break;
    await pc.waitForSelector('#cantidad');
    await pc.fill('#cantidad', cuantos);
    await pc.click('#guardar');
    if (sku === 'GAL-5') {           // 50 contra 48: sobran dos, pide recontar
      await elAvisoDice(pc, /Contalo una vez más/, 'un sobrante no pide recuento, y un sobrante también es una diferencia');
      await pc.fill('#cantidad', '50');
      await pc.click('#guardar');
    }
    await pc.waitForSelector('[data-contar]');
  }

  // ------------------------------- 7. LO QUE JUSTIFICA TODO EL PASO
  const antesDeCerrar = (await listar('movimientos')).length;
  await tocar(pc, '#cerrarcontrol', 'no quedó cómo terminar el control');
  await hastaQue(async () => (await leerDoc(`empresas/empresa/importaciones/${carga}`))?.estado === 'cerrada con diferencias');

  const cerrada = await leerDoc(`empresas/empresa/importaciones/${carga}`);
  afirmar(cerrada.estado === 'cerrada con diferencias',
    `con dos diferencias el control no quedó marcado como tal: quedó ${cerrada.estado}`);
  afirmar(cerrada.cerradaPor?.nombre === 'Rodrigo' && !!cerrada.cerradaEl, 'no queda quién cerró el control ni cuándo');

  afirmar((await listar('movimientos')).length === antesDeCerrar,
    'CERRAR EL CONTROL MOVIÓ EL STOCK. Controlar no es ingresar: la diferencia se firma y el stock no se toca.');
  afirmar((await listar('existencias')).length === 0,
    'cerrar el control creó existencias: la mercadería entra recién cuando el admin lo aprueba');

  // ------------------------------------ 8. el ingreso, que es otro acto
  await tocar(pc, '#ingresar', 'una carga controlada no ofrece ingresarla al stock');
  await pc.waitForSelector('#guardar');
  await pc.fill('#ubicacion', 'MUELLE 1');
  await pc.click('#guardar');
  await hastaQue(async () => await cuantoHay('MUELLE 1__SIN-PALLET__CER-473__SIN-LOTE') === 228);

  afirmar(await cuantoHay('MUELLE 1__SIN-PALLET__CER-473__SIN-LOTE') === 228,
    'al ingresar no entró lo CONTADO: entró otra cosa, probablemente lo que decía el remito');
  afirmar(await cuantoHay('MUELLE 1__SIN-PALLET__GAL-5__SIN-LOTE') === 50,
    'el sobrante contado no entró completo');
  const movs = await listar('movimientos');
  afirmar(movs.filter((m) => m.tipo === 'recepcion').length === 3,
    'el ingreso no dejó un movimiento de recepción por línea');
  afirmar(movs.filter((m) => m.ref?.importacionId === carga).length === 3,
    'los movimientos del ingreso no dicen de qué carga vinieron: sin eso no se puede volver del stock al remito');

  const ingresada = await leerDoc(`empresas/empresa/importaciones/${carga}`);
  afirmar(ingresada.estado === 'ingresada' && ingresada.ingresadaPor?.nombre === 'Rodrigo',
    'no queda firmado quién aprobó el ingreso al stock');

  // ------------------------------------- 9. no se ingresa dos veces
  await pc.waitForSelector('.hoja h2');
  afirmar(!(await pc.isVisible('#ingresar')), 'una carga ya ingresada sigue ofreciendo el botón de ingresarla');

  // -------------------------- 10. las existencias son el saldo del libro
  const saldo = new Map();
  const mover = (donde, sku, loteId, delta) => {
    if (!donde) return;
    const llave = [donde.ubicacion, donde.pallet, sku, loteId].join('__');
    saldo.set(llave, (saldo.get(llave) || 0) + delta);
  };
  for (const m of movs) {
    if (m.tipo === 'conteo') continue;
    mover(m.desde, m.sku, m.loteId, -m.cantidad);
    mover(m.hacia, m.sku, m.loteId, +m.cantidad);
  }
  const guardadas = await listar('existencias');
  const difieren = [];
  for (const [llave, cantidad] of saldo) {
    const e = guardadas.find((x) => x.id === llave);
    if ((e?.cantidad ?? 0) !== cantidad) difieren.push(`${llave}: libro ${cantidad}, existencia ${e?.cantidad ?? 0}`);
  }
  afirmar(difieren.length === 0, `después de un ingreso, las existencias dejaron de ser el saldo del libro: ${difieren.join(' | ')}`);

  // ----------------- 11. lo que dijo el proveedor no lo toca el que cuenta
  const bro = await (await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true })
  })).json();
  await sembrar(`usuarios/${bro.localId}`, {
    empresaId: 'empresa', miembroId: 'bro-1', rol: 'bro', numeroBro: 1,
    nombre: 'Marcelo', activo: true, codigo: 'm'.repeat(24)
  });
  const comoBro = (ruta, cuerpo, campos) => fetch(
    `${FIRESTORE}/${ruta}?${campos.map((c) => `updateMask.fieldPaths=${c}`).join('&')}`,
    { method: 'PATCH', headers: { Authorization: `Bearer ${bro.idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });

  const laLinea = `empresas/empresa/importaciones/${carga}/lineas/${cerveza.id}`;
  const contar = await comoBro(laLinea, { fields: { cantidadContada: valor(300) } }, ['cantidadContada']);
  afirmar(contar.ok, `un Bro no puede escribir lo que contó (${contar.status})`);

  const trampa = await comoBro(laLinea, { fields: { cantidadEsperada: valor(228) } }, ['cantidadEsperada']);
  afirmar(trampa.status === 403,
    `un Bro pudo cambiar lo que el remito decía (${trampa.status}): así una diferencia se tapa en vez de reclamarse`);

  const aprobar = await comoBro(`empresas/empresa/importaciones/${carga}`, { fields: { estado: valor('ingresada') } }, ['estado']);
  afirmar(aprobar.status === 403,
    `un Bro pudo dar por ingresada una carga (${aprobar.status}): el que recibe no puede ser el único que decide que el faltante ya es de la empresa`);

  afirmar(errores.length === 0, `la consola del navegador tiró errores: ${errores.slice(0, 3).join(' | ')}`);
  await ctx.close();

  // --------------------- 12. un módulo apagado no existe, no está escondido
  const copia = mkdtempSync(join(tmpdir(), 'sin-cargas-'));
  cpSync(publico, copia, { recursive: true });
  const cfg = join(copia, 'js', 'config.js');
  writeFileSync(cfg, readFileSync(cfg, 'utf8').replace('importaciones: true', 'importaciones: false'), 'utf8');
  servidores.push(servir(copia, 8095));
  await new Promise((r) => setTimeout(r, 900));

  const otro = await navegador.newContext();
  const pc2 = await otro.newPage();
  const pedidos = [];
  pc2.on('request', (r) => pedidos.push(r.url()));
  await pc2.goto(`${SIN_CARGAS}/index.html?emulador=1#cargas`);
  await pc2.waitForSelector('#entrar');
  await pc2.fill('#correo', 'jefe@acme.uy');
  await pc2.fill('#clave', 'una-clave-larga');
  await pc2.click('#entrar');
  await pc2.waitForSelector('.nav');
  // El título está en la cabecera de arriba, no adentro de la pantalla.
  await pc2.waitForSelector('#titulo');

  afirmar(!(await pc2.isVisible('[data-ir="cargas"]')),
    'con el módulo de importaciones apagado, la pantalla de cargas sigue en la navegación');
  afirmar(!(await pc2.textContent('#donde')).includes('Controlar una carga no es ingresarla'),
    'con el módulo apagado, escribir #cargas en la dirección igual abre la pantalla');
  afirmar(!pedidos.some((u) => u.includes('pantalla-importaciones.js')),
    'con el módulo apagado el navegador igual se descarga la pantalla de cargas: un módulo apagado no existe, no está escondido');
  await otro.close();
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
