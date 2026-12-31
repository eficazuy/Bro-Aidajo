// Banco de la gestión de los datos: crear, corregir y BORRAR.
//
// Nació de una vuelta de Martín por el tablero el 2026-12-31: "hay muchas
// fallas en eliminar, editar, o simplemente no están las opciones". Tenía
// razón, y ninguna prueba lo agarraba porque todas probaban el camino feliz
// de cargar datos, nunca el de corregirlos.
//
// Entra por la misma puerta que el usuario: abre el tablero en un navegador y
// toca los botones.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8112';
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
  if ('booleanValue' in f) return f.booleanValue;
  if ('nullValue' in f) return null;
  if ('mapValue' in f) return Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, crudo(v)]));
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(crudo);
  return null;
};
async function sembrar(ruta, datos) {
  const r = await fetch(`${FIRESTORE}/${ruta}`, {
    method: 'PATCH', headers: DUENIO,
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, valor(v)])) })
  });
  if (!r.ok) throw new Error(`no se pudo sembrar ${ruta}: ${r.status} ${await r.text()}`);
}
const leerDoc = async (ruta) => {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  if (!r.ok) return null;
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, crudo(v)]));
};
const cuantos = async (coleccion) => {
  const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}?pageSize=400`, { headers: DUENIO });
  return ((await r.json()).documents || []).length;
};
async function hastaQue(f, intentos = 40) {
  for (let i = 0; i < intentos; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 250)); }
  return false;
}

const servidor = spawn('python3', ['-m', 'http.server', '8112', '--bind', '127.0.0.1'],
  { cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 900));
const navegador = await chromium.launch();

try {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROYECTO}/accounts`, { method: 'DELETE' });

  const admin = await (await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'jefa@acme.uy', password: 'una-clave-larga', returnSecureToken: true })
  })).json();
  await sembrar('empresas/empresa', { nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: { brosDanAltas: false, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false } });
  await sembrar(`usuarios/${admin.localId}`, { empresaId: 'empresa', miembroId: 'admin-1', rol: 'admin',
    numeroBro: null, nombre: 'Laura', activo: true, codigo: null });
  for (const [sku, desc] of [['CER-473', 'Cerveza rubia 473 cc'], ['AGU-2L', 'Agua sin gas 2 L'], ['VIN-750', 'Vino tinto 750 cc']]) {
    await sembrar(`empresas/empresa/productos/${sku}`, { sku, descripcion: desc, unidadBase: 'UN', activo: true,
      controlaLote: false, presentaciones: [{ nombre: 'Unidad', barcode: `900${sku}`, unidades: 1, esBase: true }],
      barcodes: [`900${sku}`] });
  }
  await sembrar('empresas/empresa/ubicaciones/MUELLE%201', { codigo: 'MUELLE 1', zona: 'Muelle',
    depositoId: 'principal', tipo: 'muelle', capacidadPallets: 8, ocupados: 0, estado: 'activa', nivel: 0 });

  const pc = await (await navegador.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const errores = [];
  pc.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  pc.on('pageerror', (e) => errores.push('PAGEERROR ' + e.message));

  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefa@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav');

  // ============================================ 1. las listas antes de cargar
  //
  // EL QUE TOCA ENSEGUIDA. La pantalla se dibuja antes de que lleguen las
  // listas, así que entre una cosa y la otra hay un segundo en que los
  // botones están ahí y las listas no. El que toca en ese segundo abría una
  // ventana con los productos y las posiciones VACÍOS, y entonces nada se
  // encontraba y la plataforma parecía rota.
  //
  // Para probarlo hay que frenar la base a propósito: si no, en el emulador
  // contesta tan rápido que la carrera no existe y la prueba se da la razón.
  let frenar = true;
  await pc.route('**/127.0.0.1:8080/**', async (ruta) => {
    if (frenar) await new Promise((r) => setTimeout(r, 1200));
    await ruta.continue().catch(() => {});
  });
  await pc.click('[data-ir="ubicaciones"]');
  await pc.waitForSelector('#rango');
  afirmar(await pc.isDisabled('#rango'),
    'con la base lenta, los botones de la pantalla se pueden tocar antes de que estén las listas');
  frenar = false;
  afirmar(await hastaQue(async () => !(await pc.isDisabled('#rango'))),
    'los botones quedaron apagados para siempre después de cargar');

  // ====================================== 2. un rack entero de una sola vez
  await pc.click('#rango');
  await pc.waitForSelector('#cuenta');
  await pc.fill('#zona', 'Almacén');
  for (const [id, a, b] of [['pasillos', '1', '2'], ['modulos', '1', '3'], ['niveles', 'A', 'B'], ['huecos', '1', '1']]) {
    await pc.fill(`#${id}-desde`, a); await pc.fill(`#${id}-hasta`, b);
  }
  await pc.fill('#secuencia', '10');
  const dice = await pc.textContent('#cuenta');
  afirmar(/12/.test(dice), `no dice cuántas posiciones van a salir antes de crearlas: "${dice.trim()}"`);
  afirmar(/01-01-A-01/.test(dice), 'no muestra con qué nombre van a quedar');
  await pc.click('#guardar');
  afirmar(await hastaQue(async () => await cuantos('ubicaciones') === 13),
    `el rack no creó las 12 posiciones (hay ${await cuantos('ubicaciones')} contando el muelle)`);

  const unHueco = await leerDoc('empresas/empresa/ubicaciones/02-03-B-01');
  afirmar(!!unHueco, 'el nombre no se compuso como pasillo-módulo-nivel-hueco');
  afirmar(unHueco?.pasillo === '02' && unHueco?.modulo === '03' && unHueco?.hueco === '01',
    'los pedazos del nombre no quedaron guardados como datos: así nadie puede pedir "todo el pasillo 2"');
  afirmar(unHueco?.zona === 'Almacén' && unHueco?.capacidadPallets === 1, 'el rango no aplicó zona y capacidad');
  afirmar(Number.isFinite(unHueco?.secuenciaPicking), 'el rango no numeró el orden de recorrido');

  // Los números se completan a dos cifras: 1 y 01 son el mismo hueco.
  afirmar(!(await leerDoc('empresas/empresa/ubicaciones/1-1-A-1')), 'el nombre no se completó a dos cifras');

  // ======================================= 3. crear una sola, con el nombre armado
  await pc.click('#nueva');
  await pc.waitForSelector('#preview');
  await pc.fill('#pasillo', '9'); await pc.fill('#modulo', '4');
  await pc.fill('#nivel', 'C'); await pc.fill('#hueco', '2');
  afirmar(/09-04-C-02/.test(await pc.textContent('#preview')), 'no muestra el nombre que va a quedar mientras se escribe');
  await pc.click('#guardar');
  afirmar(await hastaQue(async () => !!(await leerDoc('empresas/empresa/ubicaciones/09-04-C-02'))),
    'no se creó la posición con el nombre compuesto');

  // ====================================== 4. borrar una posición vacía
  await pc.fill('#buscar', '09-04');
  await pc.waitForSelector('[data-codigo="09-04-C-02"]');
  await pc.click('[data-codigo="09-04-C-02"]');
  await pc.waitForSelector('#borrar');
  await pc.click('#borrar');
  await pc.waitForSelector('#va');
  await pc.click('#va');
  afirmar(await hastaQue(async () => !(await leerDoc('empresas/empresa/ubicaciones/09-04-C-02'))),
    'no se puede borrar una posición vacía');

  // ============================ 5. una posición CON MERCADERÍA no se borra
  await sembrar(`empresas/empresa/existencias/${encodeURIComponent('01-01-A-01__SIN-PALLET__CER-473__SIN-LOTE')}`, {
    ubicacion: '01-01-A-01', palletId: 'SIN-PALLET', sku: 'CER-473', loteId: 'SIN-LOTE', cantidad: 40
  });
  await pc.fill('#buscar', '01-01-A-01');
  await pc.waitForSelector('[data-codigo="01-01-A-01"]');
  await pc.click('[data-codigo="01-01-A-01"]');
  await pc.waitForSelector('#borrar');
  await pc.click('#borrar');
  const aviso = await pc.waitForSelector('#dicho:not([hidden])', { timeout: 8000 }).then(() => pc.textContent('#dicho')).catch(() => '');
  afirmar(/mercadería/i.test(aviso), `borrar una posición con mercadería tendría que explicar por qué no: "${aviso.trim()}"`);
  afirmar(!!(await leerDoc('empresas/empresa/ubicaciones/01-01-A-01')), 'BORRÓ una posición que tenía mercadería adentro');
  await pc.click('#cerrar');

  // ===================== 6. armar un pallet Y CARGARLO en la misma ventana,
  //                          escribiendo el NOMBRE del producto, no el código
  await pc.click('[data-ir="pallets"]');
  // Esperar el botón ANTES de preguntar si está apagado: preguntar por algo
  // que todavía no se dibujó no es "está apagado", es un error que corta la
  // corrida y después parece una falla de la plataforma.
  await pc.waitForSelector('#armar');
  await hastaQue(async () => !(await pc.isDisabled('#armar')));
  await pc.click('#armar');
  await pc.waitForSelector('#sku');
  await pc.fill('#ubicacion', 'MUELLE 1');
  await pc.fill('#sku', 'Vino');
  await pc.fill('#cantidad', '18');
  afirmar(/subirle/i.test(await pc.textContent('#guardar')),
    'el botón no avisa que va a armar el pallet CON la mercadería');
  await pc.click('#guardar');
  afirmar(await hastaQue(async () => {
    const e = await leerDoc(`empresas/empresa/existencias/${encodeURIComponent('MUELLE 1__P-0001__VIN-750__SIN-LOTE')}`);
    return e?.cantidad === 18;
  }), 'armar y cargar en una ventana no dejó la mercadería arriba del pallet');
  afirmar(!!(await leerDoc('empresas/empresa/pallets/P-0001')), 'no se armó el P-0001');

  // ================== 7. un pallet vacío se borra y libera el lugar
  await pc.click('#cerrarhoja');
  await pc.click('#armar');
  await pc.waitForSelector('#ubicacion');
  await pc.fill('#ubicacion', 'MUELLE 1');
  await pc.click('#guardar');
  await pc.waitForSelector('#borrar', { timeout: 9000 });
  afirmar(await leerDoc('empresas/empresa/ubicaciones/MUELLE%201').then((u) => u.ocupados === 2),
    'armar dos pallets no ocupó dos lugares');
  await pc.click('#borrar');
  afirmar(await hastaQue(async () => !(await leerDoc('empresas/empresa/pallets/P-0002'))),
    'no se puede borrar un pallet vacío armado por error');
  afirmar(await hastaQue(async () => (await leerDoc('empresas/empresa/ubicaciones/MUELLE%201'))?.ocupados === 1),
    'borrar un pallet no devolvió el lugar a la posición');

  // ============ 8. el que TIENE carga no se borra: se desarma y queda en el libro
  await pc.waitForSelector('[data-pallet="P-0001"]');
  await pc.click('[data-pallet="P-0001"]');
  await pc.waitForSelector('#desarmar');
  afirmar(!(await pc.$('#borrar')), 'un pallet con mercadería arriba ofrece borrarlo, y eso haría desaparecer stock');

  // ===================== 9. el número no se reusa aunque se haya borrado uno
  await pc.click('#cerrarhoja');
  await pc.click('#armar');
  await pc.waitForSelector('#ubicacion');
  await pc.fill('#ubicacion', 'MUELLE 1');
  await pc.click('#guardar');
  afirmar(await hastaQue(async () => !!(await leerDoc('empresas/empresa/pallets/P-0003'))),
    'después de borrar el P-0002, el siguiente tendría que ser el P-0003 y no reusar el número');
  await pc.click('#borrar').catch(() => {});
  await pc.click('#cerrarhoja').catch(() => {});

  // ================= 10. una carga con sus líneas anotadas A MANO
  await pc.click('[data-ir="cargas"]');
  // Esperar el botón ANTES de preguntar si está apagado: preguntar por algo
  // que todavía no se dibujó no es "está apagado", es un error que corta la
  // corrida y después parece una falla de la plataforma.
  await pc.waitForSelector('#anunciar');
  await hastaQue(async () => !(await pc.isDisabled('#anunciar')));
  await pc.click('#anunciar');
  await pc.waitForSelector('#proveedor');
  await pc.fill('#proveedor', 'Distribuidora Sur');
  await pc.fill('#remito', 'R-884');
  await pc.click('#guardar');
  await pc.waitForSelector('#aMano', { timeout: 9000 });
  await pc.click('#aMano');
  await pc.waitForSelector('#sku');
  await pc.fill('#sku', 'Cerveza');
  await pc.fill('#cantidad', '120');
  await pc.click('#guardar');
  await pc.waitForSelector('#puestas .renglon', { timeout: 9000 });
  await pc.fill('#sku', 'AGU-2L');
  await pc.fill('#cantidad', '60');
  await pc.click('#guardar');
  afirmar(await hastaQue(async () => (await pc.$$('#puestas .renglon')).length === 2),
    'la ventana de anotar líneas no se queda abierta para la siguiente');
  await pc.click('#cerrar');

  const cargas = await fetch(`${FIRESTORE}/empresas/empresa/importaciones?pageSize=10`, { headers: DUENIO }).then((r) => r.json());
  const cargaId = cargas.documents[0].name.split('/').pop();
  const laLinea = await leerDoc(`empresas/empresa/importaciones/${cargaId}/lineas/CER-473__SIN-LOTE`);
  afirmar(laLinea?.cantidadEsperada === 120, 'la línea anotada a mano no guardó lo que dice el remito');
  afirmar(laLinea?.cantidadContada === null, 'una línea recién anotada no puede nacer contada: null no es cero');

  // ================= 11. una línea sin contar se borra; una contada NO
  await pc.waitForSelector('[data-borrar]');
  const antes = (await pc.$$('[data-borrar]')).length;
  afirmar(antes === 2, 'las líneas sin contar tendrían que poder borrarse');
  await pc.click('[data-borrar]');
  afirmar(await hastaQue(async () => !(await leerDoc(`empresas/empresa/importaciones/${cargaId}/lineas/AGU-2L__SIN-LOTE`))
    || !(await leerDoc(`empresas/empresa/importaciones/${cargaId}/lineas/CER-473__SIN-LOTE`))),
    'no se pudo borrar una línea mal anotada');

  // La que ya se contó lleva una diferencia firmada: borrarla sería taparla.
  await fetch(`${FIRESTORE}/empresas/empresa/importaciones/${cargaId}/lineas/CER-473__SIN-LOTE?updateMask.fieldPaths=cantidadContada&updateMask.fieldPaths=diferencia`, {
    method: 'PATCH', headers: DUENIO,
    body: JSON.stringify({ fields: { cantidadContada: { integerValue: '118' }, diferencia: { integerValue: '-2' } } })
  }).catch(() => {});
  await pc.click('#cerrarhoja').catch(() => {});
  await pc.click(`[data-carga="${cargaId}"]`).catch(async () => { await pc.click('#lista .renglon'); });
  await pc.waitForSelector('.hoja', { timeout: 9000 });
  afirmar(!(await pc.$('[data-borrar]')), 'ofrece borrar una línea YA CONTADA: eso taparía una diferencia firmada');

  // ================= 12. la carga entera se borra mientras no haya entrado
  await pc.click('#borrarcarga');
  await pc.waitForSelector('#va');
  await pc.click('#va');
  afirmar(await hastaQue(async () => await cuantos('importaciones') === 0),
    'no se puede borrar una carga anunciada por error');

  afirmar(!errores.length, `la consola del navegador tiró errores: ${errores.slice(0, 3).join(' | ')}`);
} catch (e) {
  afirmar(false, `se cortó: ${e.message}`);
} finally {
  await navegador.close();
  servidor.kill();
}

console.log(`  ${bien} bien, ${mal} mal`);
fallas.forEach((f) => console.log('   ·', f));
process.exit(mal ? 1 : 0);
