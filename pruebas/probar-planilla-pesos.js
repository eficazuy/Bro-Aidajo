// Banco del PESO DUDOSO en la planilla.
//
// El problema, en una línea: acá el punto separa los miles, así que "1.250" en
// una columna de kilos entra como MIL DOSCIENTOS CINCUENTA. Y a veces lo es:
// un pallet de mil doscientos cincuenta kilos existe. Pero una caja de un kilo
// y cuarto escrita "1.250" por un proveedor que usa la coma al revés también
// existe, y entra mil veces más pesada. Ninguna de las dos lecturas es
// adivinable desde el número: las dos son plausibles, y por eso se pregunta.
//
// El motor ya sabía dudar -`leerCantidad` devuelve la pregunta desde la Etapa
// 1-, pero la planilla tiraba esa pregunta a la basura y se quedaba con la
// primera lectura, en silencio. Eso es lo que vigila este banco.
//
// Entra por la misma puerta que el encargado: abre el admin, va a productos,
// sube el archivo por el mismo campo de archivo, lee lo que la pantalla dice y
// contesta tocando el botón que tocaría él.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8099';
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
  return d.localId;
}

async function leerDoc(ruta) {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  return r.ok ? (await r.json()).fields : null;
}

/** El número como quedó guardado, venga como entero o como decimal. */
const num = (campo) => {
  if (!campo) return null;
  if (campo.integerValue !== undefined) return Number(campo.integerValue);
  if (campo.doubleValue !== undefined) return Number(campo.doubleValue);
  return null;
};

function servir() {
  return spawn('python3', ['-m', 'http.server', '8099', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

async function subirPlanilla(pagina, texto) {
  await pagina.setInputFiles('#archivo', { name: 'productos.csv', mimeType: 'text/csv', buffer: Buffer.from(texto, 'utf8') });
  await pagina.waitForSelector('#lectura .tarjeta');
}

/**
 * Abre la ventana de subir planilla desde la pantalla de productos, limpia de
 * lo que haya quedado de la vez anterior.
 */
async function abrirLaPlanilla(pc) {
  await pc.click('[data-ir="productos"]');
  await pc.waitForSelector('#importar, #lista .aviso, #lista .renglon');
  await pc.click('#importar');
  // El campo de archivo está escondido a propósito: lo que se ve es la etiqueta
  // que lo dispara. Así que se espera a que EXISTA, no a que se vea.
  await pc.waitForSelector('#archivo', { state: 'attached' });
}

// --------------------------------------------------------------------- la tanda
const servidor = servir();
await new Promise((r) => setTimeout(r, 900));
const navegador = await chromium.launch();

try {
  await vaciar();
  const adminUid = await crearCuenta('jefe@acme.uy', 'una-clave-larga');
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: { brosDanAltas: false, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false }
  });
  await sembrar(`usuarios/${adminUid}`, {
    empresaId: 'empresa', miembroId: 'admin-1', rol: 'admin',
    numeroBro: null, nombre: 'Rodrigo', activo: true, codigo: null
  });

  const pc = await navegador.newPage({ viewport: { width: 1440, height: 900 } });
  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav');

  // =====================================================================
  // 1. LA PLANILLA CON UN PESO DUDOSO NO SE IMPORTA SIN PREGUNTAR.
  // =====================================================================
  await abrirLaPlanilla(pc);
  await subirPlanilla(pc, [
    'sku;descripcion;unidad;peso',
    'CER-473;Cerveza rubia 473 cc;UN;1.250',
    'YER-1K;Yerba un kilo;UN;1',
    'ACE-5L;Aceite cinco litros;UN;4.600'
  ].join('\n'));

  const lectura = (await pc.locator('#lectura').first().innerText()).replace(/\s+/g, ' ');
  afirmar(/1\.250/.test(lectura),
    `la pantalla no muestra el peso dudoso tal como vino escrito: "${lectura.slice(0, 260)}"`);
  // Las DOS lecturas con su número hecho, y distinguibles: "1.250" a secas no
  // sirve de nada, porque es exactamente lo que está escrito en la planilla.
  afirmar(/\b1250\b/.test(lectura),
    `no muestra cuánto sería leyéndolo como miles: "${lectura.slice(0, 300)}"`);
  afirmar(/1,25\b/.test(lectura),
    `no muestra cuánto sería leyéndolo como decimales, que es la lectura que hoy no se puede elegir: "${lectura.slice(0, 300)}"`);

  // Y NO DEJA IMPORTAR MIENTRAS LA DUDA SIGA EN PIE. Es el punto entero: si el
  // botón está vivo, el que viene apurado lo toca y el peso entra mal igual.
  const dale = pc.locator('#dale');
  afirmar(await dale.count() === 0 || await dale.isDisabled(),
    'deja cargar la planilla con el peso dudoso sin contestar: el aviso no frena nada');

  // =====================================================================
  // 2. LA PREGUNTA DICE CUÁNTAS FILAS TOCA Y CUÁLES SON.
  // =====================================================================
  afirmar(/2 filas|dos filas/i.test(lectura),
    `no dice cuántas filas quedaron dudosas (son dos, la 1 y la 3): "${lectura.slice(0, 260)}"`);
  // Se pide el número de fila CON la palabra "fila" adelante. Buscar un 1 y un
  // 3 sueltos no servía: el "1,25" del botón trae un 1 y el "3 filas debajo del
  // encabezado" trae un 3, así que la aserción pasaba con la lista vacía.
  afirmar(/Fila 1\b/.test(lectura) && /Fila 3\b/.test(lectura),
    `no dice qué filas son las dudosas: sin el número de fila hay que buscarlas a mano en la planilla: "${lectura.slice(0, 300)}"`);
  // La fila 2 tiene un peso sin punto: no hay nada que dudar ahí.
  afirmar(!/Fila 2\b/.test(lectura),
    'marca la fila 2, que escribe el peso sin punto y no tiene ninguna duda: preguntar de más enseña a contestar sin mirar');

  // =====================================================================
  // 3. CONTESTANDO "SON MILES", ENTRA COMO MIL DOSCIENTOS CINCUENTA.
  // =====================================================================
  await pc.click('[data-duda="peso"][data-lee="miles"]');
  await pc.waitForSelector('#dale:not([disabled])');
  await pc.click('#dale');
  await pc.waitForSelector('#lectura .aviso');

  const cer = await leerDoc('empresas/empresa/productos/CER-473');
  afirmar(num(cer?.peso) === 1250,
    `contestando que son miles el peso no quedó en 1250: quedó en ${num(cer?.peso)}`);
  const ace = await leerDoc('empresas/empresa/productos/ACE-5L');
  afirmar(num(ace?.peso) === 4600,
    `la otra fila dudosa no siguió la misma respuesta: quedó en ${num(ace?.peso)}`);
  const yer = await leerDoc('empresas/empresa/productos/YER-1K');
  afirmar(num(yer?.peso) === 1,
    `la fila que no tenía duda cambió de valor: quedó en ${num(yer?.peso)}`);

  // =====================================================================
  // 4. CONTESTANDO "SON DECIMALES", ENTRA COMO UNO Y CUARTO.
  //
  // Es la mitad que importa de verdad: la que hoy NO se puede elegir. Mil
  // doscientos cincuenta ya entraba solo; uno y cuarto no entraba nunca.
  // =====================================================================
  // La hoja de la planilla queda abierta y tapa la pantalla de atrás: para
  // volver a empezar hay que cerrarla, igual que haría el encargado.
  await pc.click('#cerrar');
  await abrirLaPlanilla(pc);
  await subirPlanilla(pc, [
    'sku;descripcion;unidad;peso',
    'CER-473;Cerveza rubia 473 cc;UN;1.250'
  ].join('\n'));
  await pc.click('[data-duda="peso"][data-lee="decimal"]');
  await pc.waitForSelector('#dale:not([disabled])');
  await pc.click('#dale');
  await pc.waitForSelector('#lectura .aviso');

  const cer2 = await leerDoc('empresas/empresa/productos/CER-473');
  afirmar(num(cer2?.peso) === 1.25,
    `contestando que son decimales el peso no quedó en 1.25: quedó en ${num(cer2?.peso)}`);

  // =====================================================================
  // 5. UNA PLANILLA SIN DUDAS NO PREGUNTA NADA.
  //
  // Un cartel que sale siempre no lo lee nadie, y acá además frena el trabajo.
  // =====================================================================
  await pc.click('#cerrar');
  await abrirLaPlanilla(pc);
  await subirPlanilla(pc, [
    'sku;descripcion;unidad;peso',
    'AGU-6L;Agua seis litros;UN;6',
    'VIN-750;Vino 750 cc;UN;1,2'
  ].join('\n'));
  // Se cuenta el BOTÓN de la pregunta, no la palabra "duda": la pantalla nunca
  // dice esa palabra, así que buscarla era una aserción que no podía fallar.
  afirmar(await pc.locator('[data-duda]').count() === 0,
    `pregunta por una planilla que no tiene ninguna duda: ${await pc.locator('[data-duda]').count()} botones de pregunta`);
  afirmar(await pc.locator('#dale').count() === 1 && !(await pc.locator('#dale').isDisabled()),
    'una planilla sin dudas igual queda frenada');
  await pc.click('#dale');
  await pc.waitForSelector('#lectura .aviso');
  const vin = await leerDoc('empresas/empresa/productos/VIN-750');
  afirmar(num(vin?.peso) === 1.2,
    `"1,2" con coma no necesita pregunta y tiene que entrar como 1.2: quedó en ${num(vin?.peso)}`);

  // =====================================================================
  // 6. LAS UNIDADES ENTERAS NO SE PREGUNTAN.
  //
  // "1.000" en una columna de stock mínimo son mil y no hay otra lectura:
  // nadie pide uno coma cero cero cero unidades de nada.
  // =====================================================================
  await pc.click('#cerrar');
  await abrirLaPlanilla(pc);
  await subirPlanilla(pc, [
    'sku;descripcion;unidad;stock_minimo',
    'AGU-6L;Agua seis litros;UN;1.000'
  ].join('\n'));
  afirmar(await pc.locator('[data-duda]').count() === 0,
    `pregunta por un stock mínimo en unidades, donde no hay duda posible: ${await pc.locator('[data-duda]').count()} botones de pregunta`);
  // Y entra como mil, que es lo único que puede ser.
  await pc.click('#dale');
  await pc.waitForSelector('#lectura .aviso');
  const agu = await leerDoc('empresas/empresa/productos/AGU-6L');
  afirmar(num(agu?.stockMinimo) === 1000,
    `"1.000" unidades no entró como mil: entró como ${num(agu?.stockMinimo)}`);

} catch (e) {
  mal++;
  fallas.push(`el banco se cortó: ${e.message}`);
} finally {
  await navegador.close();
  servidor.kill();
}

console.log(`\n  ${bien} bien, ${mal} mal\n`);
if (fallas.length) {
  console.log('  Lo que falló:');
  for (const f of fallas) console.log(`   · ${f}`);
  console.log('');
}
process.exit(mal ? 1 : 0);
