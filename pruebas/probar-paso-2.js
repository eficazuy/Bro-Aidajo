// Banco de pruebas del paso 2: los maestros.
//
// Igual que el del paso 1, ENTRA POR LA MISMA PUERTA QUE EL USUARIO: abre las
// páginas en un navegador, escribe en los campos, toca los botones y sube una
// planilla por el mismo campo de archivo que usaría el encargado. Lo único que
// se hace por fuera es sembrar la empresa y el admin, que en la vida real los
// crea Sofisticado desde la consola.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';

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

async function contar(coleccion) {
  const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}`, { headers: DUENIO });
  const d = await r.json();
  return (d.documents || []).length;
}

async function leerDoc(ruta) {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  return r.ok ? (await r.json()).fields : null;
}

// ---------------------------------------------- la guarda de los colores
// Ninguna pantalla escribe un color a mano, así que una variable mal escrita no
// rompe nada visible: se ve gris y nadie se entera hasta que el cliente lo mira.
function revisarLosColores() {
  const css = readdirSync(new URL('../publico/css/', import.meta.url))
    .map((f) => readFileSync(new URL(`../publico/css/${f}`, import.meta.url), 'utf8'));
  const juntas = css.join('\n');
  const usadas = new Set([...juntas.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]));
  const definidas = new Set([...juntas.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]));
  const huerfanas = [...usadas].filter((v) => !definidas.has(v));
  afirmar(huerfanas.length === 0, `hay colores que no existen en la paleta: ${huerfanas.join(', ')}`);
}

function servir() {
  return spawn('python3', ['-m', 'http.server', '8098', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

async function subirPlanilla(pagina, nombre, texto) {
  await pagina.setInputFiles('#archivo', { name: nombre, mimeType: 'text/csv', buffer: Buffer.from(texto, 'utf8') });
  await pagina.waitForSelector('#lectura .tarjeta');
}

/**
 * Toca "Cargar estas filas". Si el botón no está es porque la plataforma no
 * entendió las columnas: eso se cuenta como falla con su explicación, y no
 * como media hora esperando un botón que no va a aparecer.
 */
async function cargarLasFilas(pagina) {
  if (!(await pagina.locator('#dale').count())) {
    const texto = (await pagina.locator('#lectura').first().innerText()).replace(/\s+/g, ' ');
    afirmar(false, `no entendió las columnas de la planilla: ${texto.slice(0, 200)}`);
    return false;
  }
  await pagina.click('#dale');
  await pagina.waitForSelector('#lectura .aviso');
  return true;
}

// --------------------------------------------------------------------- la tanda
revisarLosColores();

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

  const pc = await navegador.newPage();
  const errores = [];
  pc.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  const descargas = [];
  pc.on('download', (d) => descargas.push(d));

  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav');

  // ------------------------------------------------- 1. la navegación existe
  afirmar(await pc.locator('[data-ir="productos"]').isVisible(), 'el tablero no tiene dónde ir a productos');

  await pc.click('[data-ir="productos"]');
  await pc.waitForSelector('#lista .aviso, #lista .renglon');
  afirmar((await pc.textContent('#lista')).includes('Todavía no hay productos'),
    'con el maestro vacío no lo dice: muestra una lista en blanco');

  // -------------------------------------------- 2. un producto cargado a mano
  await pc.click('#nuevo');
  await pc.waitForSelector('#sku');
  await pc.fill('#sku', 'cer-473');            // en minúscula a propósito
  await pc.fill('#descripcion', 'Cerveza rubia 473 cc');
  await pc.fill('#barcode', '7730123456789');
  // La ficha ahora admite varios niveles de embalaje, así que cada uno lleva
  // su número: el primero es emb-*-0.
  await pc.fill('#emb-nombre-0', 'Caja x12');
  await pc.fill('#emb-barcode-0', '17730123456786');
  await pc.fill('#emb-unidades-0', '12');
  await pc.click('#guardar');
  // Al guardar un alta se queda en la ficha recién creada, que es donde uno
  // sigue completando: la lista es el paso de atrás.
  // No alcanza con que haya un encabezado -el alta también tiene uno-: hay que
  // esperar al encabezado DE ESTE producto, que es lo que dice que terminó.
  await pc.waitForFunction(() => document.querySelector('.ficha-quien')?.textContent.includes('CER-473'),
    null, { timeout: 15000 });

  const cer = await leerDoc('empresas/empresa/productos/CER-473');
  afirmar(!!cer, 'el SKU no se guardó en mayúsculas: cer-473 y CER-473 serían dos productos distintos');
  afirmar(cer?.presentaciones?.arrayValue?.values?.length === 2, 'la caja no quedó guardada como presentación aparte');

  // El código de la caja tiene que saber cuántas unidades trae: de eso depende
  // que un escaneo sume 12 y no 1.
  const dun = await leerDoc('empresas/empresa/barcodes/17730123456786');
  afirmar(dun?.unidades?.integerValue === '12', 'el código de la caja no sabe que trae 12 unidades');

  // ------------------------------------------- 3. el mismo SKU no entra dos veces
  // Guardar deja abierta la ficha del producto, que es donde uno quiere
  // quedarse: para cargar otro hay que volver a la lista.
  await pc.click('#volver');
  await pc.waitForSelector('#nuevo');
  await pc.click('#nuevo');
  await pc.waitForSelector('#sku');
  await pc.fill('#sku', 'CER-473');
  await pc.fill('#descripcion', 'Otra cosa');
  await pc.click('#guardar');
  await pc.waitForSelector('#dicho:not([hidden])');
  afirmar((await pc.textContent('#dicho')).includes('Ya hay un producto'),
    'deja cargar dos productos con el mismo SKU');

  // ------------------------------------- 4. un código de barras es de uno solo
  await pc.fill('#sku', 'AGU-2L');
  await pc.fill('#descripcion', 'Agua sin gas 2 L');
  await pc.fill('#barcode', '7730123456789');  // el de la cerveza
  await pc.click('#guardar');
  // El cartel ya estaba visible por el error anterior, así que esperar a que
  // "aparezca" no espera nada: hay que esperar a que DIGA otra cosa. Esta
  // misma trampa dio una falla mentirosa en el paso 1.
  let dicho = '';
  try {
    await pc.waitForFunction(() => document.querySelector('#dicho')?.textContent.includes('ya es de'), null, { timeout: 8000 });
    dicho = await pc.textContent('#dicho');
  } catch { dicho = await pc.textContent('#dicho'); }
  afirmar(dicho.includes('ya es de') && dicho.includes('CER-473'),
    `deja que el mismo código de barras sea de dos productos, o no dice de quién era: "${dicho}"`);
  // Y se mira la base, que es lo que importa: el producto no puede haber entrado.
  afirmar(!(await leerDoc('empresas/empresa/productos/AGU-2L')),
    'el producto con el código de barras de otro quedó guardado igual');
  afirmar((await leerDoc('empresas/empresa/barcodes/7730123456789'))?.ref?.stringValue === 'CER-473',
    'el código de barras cambió de dueño');
  // La ficha no es una ventanita que se cierra: es una pantalla, y de una
  // pantalla se vuelve.
  await pc.click('#cancelar');
  await pc.waitForSelector('#nuevo');

  // --------------------------------------------- 5. la planilla, con trampas
  await pc.click('#importar');
  await pc.waitForSelector('.elegir');

  // Encabezados que no son los nuestros, punto y coma adentro de un texto
  // entrecomillado, una fila sin SKU y un número con coma decimal.
  const planilla = [
    'Codigo de Articulo;Detalle;UM;EAN;Bulto;DUN;Unidades;Peso',
    'GAL-5;"Galletas surtidas; 400 g";UN;7730111111111;Caja x24;7730111111128;24;0,4',
    'VIN-750;Vino tinto 750 cc;UN;7730222222222;Caja x6;;6;1,2',
    ';Una fila sin SKU;UN;;;;;',
    'CER-473;Cerveza rubia 473 cc LATA;UN;7730123456789;Caja x12;17730123456786;12;0,5'
  ].join('\r\n');
  await subirPlanilla(pc, 'lo-que-manda-el-cliente.csv', planilla);

  const entendido = await pc.textContent('#lectura');
  afirmar(entendido.includes('Codigo de Articulo') && entendido.includes('SKU'),
    'no muestra qué columna entendió como SKU antes de tocar la base');
  afirmar(!/unidadesPorPresentacion|barcodePresentacion/.test(entendido),
    'muestra los nombres internos de los campos en vez de decirlos en castellano');
  afirmar(entendido.includes('4 filas'), `no cuenta bien las filas: dijo "${entendido.slice(0, 80)}"`);

  await cargarLasFilas(pc);
  const resultado = await pc.textContent('#lectura');
  afirmar(resultado.includes('2 nuevos') && resultado.includes('1 actualizado'),
    `no distingue lo nuevo de lo actualizado: "${resultado.replace(/\s+/g, ' ').slice(0, 120)}"`);
  afirmar(resultado.includes('1 sin cargar') && resultado.includes('no trae SKU'),
    'la fila sin SKU no se rechaza, o no dice por qué');

  const gal = await leerDoc('empresas/empresa/productos/GAL-5');
  afirmar(gal?.descripcion?.stringValue === 'Galletas surtidas; 400 g',
    `el punto y coma de adentro de las comillas partió la fila: quedó "${gal?.descripcion?.stringValue}"`);
  afirmar(gal?.peso?.doubleValue === 0.4, `la coma decimal no se entendió: quedó ${JSON.stringify(gal?.peso)}`);
  // Una celda vacía no es un cero: es que no lo dijeron. Si entra como cero, el
  // día que se usen los mínimos la plataforma va a creer que todo está en cero.
  afirmar('nullValue' in (gal?.stockMinimo || {}),
    `una celda vacía se guardó como un número: ${JSON.stringify(gal?.stockMinimo)}`);

  const cerDespues = await leerDoc('empresas/empresa/productos/CER-473');
  afirmar(cerDespues?.descripcion?.stringValue.includes('LATA'),
    'la fila que ya existía no actualizó la descripción');

  // El vino no trae código de caja, y eso no puede inventar un documento vacío.
  afirmar(await contar('barcodes') === 5,
    `los códigos de barras no son los que tienen que ser: hay ${await contar('barcodes')}`);

  await pc.click('#cerrar');
  await pc.waitForSelector('#lista .renglon');
  afirmar((await pc.locator('#lista .renglon').count()) === 3, 'la lista no muestra los tres productos');

  // ----------------------------------------- 6. lo que sale tiene que volver a entrar
  const bajada = pc.waitForEvent('download');
  await pc.click('#bajar');
  const archivo = await bajada;
  const salida = readFileSync(await archivo.path(), 'utf8');
  afirmar(salida.includes('"Galletas surtidas; 400 g"'),
    'la planilla que sale no entrecomilla el punto y coma, así que no se puede volver a subir');

  await pc.click('#importar');
  await pc.waitForSelector('.elegir');
  await subirPlanilla(pc, 'vuelta.csv', salida);
  await cargarLasFilas(pc);
  const vuelta = await pc.textContent('#lectura');
  afirmar(vuelta.includes('0 nuevos') && vuelta.includes('3 actualizados'),
    `la planilla que exporta la plataforma no vuelve a entrar igual: "${vuelta.replace(/\s+/g, ' ').slice(0, 140)}"`);
  await pc.click('#cerrar');

  // ----------------------------------------------- 7. las posiciones, a mano
  await pc.click('[data-ir="ubicaciones"]');
  await pc.waitForSelector('#lista .aviso, #lista .renglon');

  await pc.click('#nueva');
  await pc.waitForSelector('#libre');
  // Una cámara no tiene pasillo ni nivel: es un lugar con nombre propio, y
  // para ésos está el interruptor de nombre libre. El nombre de un hueco de
  // rack, en cambio, lo arma la plataforma con sus pedazos.
  await pc.check('#libre');
  await pc.fill('#codigo', 'Cámara 1');       // con acento, espacio y minúsculas
  await pc.fill('#capacidad', '6');
  await pc.selectOption('#tipo', 'piso');
  await pc.fill('#nivel', '0');               // el piso es el nivel 0 y es válido
  await pc.click('#guardar');
  await pc.waitForSelector('#lista .renglon');

  const camara = await leerDoc('empresas/empresa/ubicaciones/CÁMARA 1');
  afirmar(!!camara, 'no deja crear una posición con un nombre que no es un código de rack');
  afirmar(camara?.nivel?.integerValue === '0', 'el nivel 0, que es el piso, no se guardó: lo trató como vacío');

  // ------------------------------------------ 8. las posiciones, por planilla
  await pc.click('#importar');
  await pc.waitForSelector('.elegir');
  // La trampa que rompió el proyecto anterior: la columna "rack" viene ANTES
  // que "ubicacion", y el que adivina mal se lleva el número de rack como
  // posición.
  const posiciones = [
    'Rack;Ubicacion;Nivel;Pallets;Secuencia',
    '12;03-12-B-02;2;1;120',
    '12;03-12-B-01;1;1;119',
    '13;03-13-A-01;1;2;130'
  ].join('\n');
  await subirPlanilla(pc, 'posiciones.csv', posiciones);
  await cargarLasFilas(pc);
  afirmar((await pc.textContent('#lectura')).includes('3 nuevos'), 'no cargó las tres posiciones');

  const pos = await leerDoc('empresas/empresa/ubicaciones/03-12-B-02');
  afirmar(!!pos, 'la columna "rack" le ganó a "ubicacion": la posición quedó con el número de rack');
  afirmar(pos?.modulo?.stringValue === '12', 'el número de rack no quedó guardado como módulo');
  afirmar(pos?.secuenciaPicking?.integerValue === '120', 'el orden de recorrido no se guardó');
  await pc.click('#cerrar');

  await pc.waitForSelector('#resumen .cifra');
  afirmar((await pc.textContent('#resumen')).includes('Con lugar'),
    'no dice cuántas posiciones tienen lugar, que es lo único que se mira al ubicar');

  // -------------------------------- 9. las reglas, no la pantalla, frenan al Bro
  // Con el interruptor apagado, un Bro no da altas de productos. Se prueba
  // contra las reglas de verdad, no escondiendo un botón.
  const anonimo = await (await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true })
  })).json();
  await sembrar(`usuarios/${anonimo.localId}`, {
    empresaId: 'empresa', miembroId: 'bro-1', rol: 'bro',
    numeroBro: 1, nombre: 'Marcelo', activo: true, codigo: 'x'.repeat(24)
  });
  const intento = await fetch(`${FIRESTORE}/empresas/empresa/productos/PIRATA`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${anonimo.idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { sku: valor('PIRATA'), descripcion: valor('No debería entrar') } })
  });
  afirmar(intento.status === 403, `un Bro pudo dar de alta un producto con el interruptor apagado (${intento.status})`);

  // ------------------------------------------------------ 10. sin errores sueltos
  afirmar(errores.length === 0, `la consola del navegador tiró errores: ${errores.slice(0, 3).join(' | ')}`);

} catch (e) {
  // Para que una falla no obligue a adivinar: se dice qué había en pantalla.
  const pagina = navegador.contexts()[0]?.pages()[0];
  if (pagina) {
    console.log('\n  La pantalla cuando falló:');
    console.log('  hojas abiertas:', await pagina.locator('.hoja').count());
    console.log('  lectura:', (await pagina.locator('#lectura').first().innerText().catch(() => '(no hay)')).replace(/\s+/g, ' ').slice(0, 400));
  }
  throw e;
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
