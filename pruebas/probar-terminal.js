// Banco de pruebas del paso 6: el terminal del Bro.
//
// LA CÁMARA SE PRUEBA DE VERDAD. Chromium sabe tomar un archivo de video como
// si fuera la cámara del celular, así que la prueba:
//   1. imprime la etiqueta de una posición desde el tablero del admin,
//   2. la saca en PNG, la convierte en video con ffmpeg,
//   3. abre el terminal con ESE video enchufado como cámara,
//   4. y espera que el Bro termine parado en esa posición.
//
// Es la única forma de probar que el lector anda: si la prueba le pasara el
// texto del QR por la puerta de atrás, estaría probando que una función
// devuelve lo que le damos.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8097';
const DUENIO = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const CELULAR = { width: 390, height: 844 };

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
const cuantoHay = async (llave) => (await leerDoc(`empresas/empresa/existencias/${encodeURIComponent(llave)}`))?.cantidad ?? 0;

const carpeta = mkdtempSync(join(tmpdir(), 'terminal-'));

function servir() {
  return spawn('python3', ['-m', 'http.server', '8097', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

/** Convierte el PNG de una etiqueta en lo que Chromium va a ver por la cámara. */
function camaraQueMuestra(png, nombre) {
  const archivo = join(carpeta, `${nombre}.y4m`);
  const r = spawnSync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-loop', '1', '-i', png, '-t', '4', '-r', '10',
    // Centrada y con aire blanco alrededor, como una etiqueta pegada en el rack.
    '-vf', 'scale=380:380:flags=neighbor,pad=640:480:(ow-iw)/2:(oh-ih)/2:white',
    '-pix_fmt', 'yuv420p', archivo
  ]);
  if (r.status !== 0) throw new Error(`ffmpeg no pudo armar la cámara: ${r.stderr}`);
  return archivo;
}

/** Un navegador que tiene esa "cámara" enchufada, como el celular del Bro. */
function celularQueVe(y4m) {
  return chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-video-capture=${y4m}`
    ]
  });
}

// Se anota cada cámara que se prende, para después verificar que se apagó.
const ESPIAR_LA_CAMARA = `
  window.__pistas = [];
  const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (...a) => {
    const flujo = await original(...a);
    window.__pistas.push(...flujo.getTracks());
    return flujo;
  };`;

async function entrarComoBro(navegador, alta) {
  const ctx = await navegador.newContext({ viewport: CELULAR, permissions: ['camera'], hasTouch: true, isMobile: true });
  await ctx.addInitScript(ESPIAR_LA_CAMARA);
  const tel = await ctx.newPage();
  await tel.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
  await tel.waitForSelector('#escanear', { timeout: 15000 });
  return { ctx, tel };
}

const servidores = [];
const navegadores = [];

try {
  // --------------------------------------------------------- la mesa servida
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
  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true, controlaLote: false,
    presentaciones: [
      { nombre: 'Unidad', barcode: '7730123456789', unidades: 1, esBase: true },
      { nombre: 'Caja x12', barcode: '17730123456786', unidades: 12, esBase: false }
    ],
    barcodes: ['7730123456789', '17730123456786']
  });
  await sembrar('empresas/empresa/productos/CER-1L', {
    sku: 'CER-1L', descripcion: 'Cerveza rubia 1 litro', unidadBase: 'UN', activo: true, controlaLote: false,
    presentaciones: [{ nombre: 'Unidad', barcode: null, unidades: 1, esBase: true }], barcodes: []
  });
  for (const c of ['7730123456789', '17730123456786']) {
    await sembrar(`empresas/empresa/barcodes/${c}`, {
      tipo: 'producto', ref: 'CER-473', unidades: c.length === 13 ? 1 : 12
    });
  }
  for (const [codigo, zona, cap] of [['MUELLE 1', 'Recepción', 8], ['03-12-B-01', 'Almacén', 2]]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, zona, depositoId: 'principal', tipo: 'rack',
      capacidadPallets: cap, ocupados: 0, estado: 'activa', nivel: 1
    });
  }

  servidores.push(servir());
  await new Promise((r) => setTimeout(r, 900));

  // --------------- 1. el admin imprime las etiquetas y da de alta al Bro
  const pc = await chromium.launch();
  navegadores.push(pc);
  const tablero = await pc.newPage();
  await tablero.goto(`${SITIO}/index.html?emulador=1`);
  await tablero.waitForSelector('#entrar');
  await tablero.fill('#correo', 'jefe@acme.uy');
  await tablero.fill('#clave', 'una-clave-larga');
  await tablero.click('#entrar');
  await tablero.waitForSelector('.nav');

  // La etiqueta de la posición, la que se pega en el rack.
  await tablero.click('[data-ir="ubicaciones"]');
  await tablero.waitForSelector('[data-codigo="03-12-B-01"]');
  await tablero.click('[data-codigo="03-12-B-01"]');
  await tablero.waitForSelector('#etiqueta');
  await tablero.click('#etiqueta');
  await tablero.waitForSelector('.qr-marco canvas');
  const pngUbicacion = join(carpeta, 'ubicacion.png');
  writeFileSync(pngUbicacion, await tablero.locator('.qr-marco canvas').screenshot());
  afirmar((await tablero.textContent('.etiqueta')).includes('03-12-B-01'),
    'la etiqueta de la posición no lleva el código grande: a tres metros de altura el QR no se lee');
  await tablero.click('#cerrar-etiqueta');
  await tablero.click('#cerrar');            // y la hoja de la posición, que quedó abajo

  // La etiqueta de un pallet.
  await tablero.click('[data-ir="pallets"]');
  await tablero.waitForSelector('#armar');
  await tablero.click('#armar');
  await tablero.waitForSelector('#guardar');
  await tablero.fill('#ubicacion', 'MUELLE 1');
  await tablero.click('#guardar');
  await tablero.waitForFunction(() => document.querySelector('.hoja h2')?.textContent?.startsWith('P-'), null, { timeout: 8000 });
  await tablero.click('#etiqueta');
  await tablero.waitForSelector('.qr-marco canvas');
  const pngPallet = join(carpeta, 'pallet.png');
  writeFileSync(pngPallet, await tablero.locator('.qr-marco canvas').screenshot());
  await tablero.click('#cerrar-etiqueta');
  await tablero.click('#cerrarhoja');

  // El alta del Bro.
  await tablero.click('[data-ir="equipo"]');
  await tablero.waitForSelector('#sumar');
  await tablero.fill('#nombre', 'Marcelo');
  await tablero.click('#sumar');
  await hastaQue(async () => (await listar('miembros')).length > 0);
  const invitaciones = await (await fetch(`${FIRESTORE.replace('/documents', '')}/documents/invitaciones?pageSize=10`, { headers: DUENIO })).json();
  const alta = decodeURIComponent(invitaciones.documents[0].name.split('/').pop());

  const camaraUbicacion = camaraQueMuestra(pngUbicacion, 'ubicacion');
  const camaraPallet = camaraQueMuestra(pngPallet, 'pallet');

  // ------------------- 2. el Bro entra y la cámara LEE la etiqueta del rack
  const tel1 = await celularQueVe(camaraUbicacion);
  navegadores.push(tel1);
  const { tel } = await entrarComoBro(tel1, alta);
  const errores = [];
  // Los avisos de "no hay internet" son de Firestore intentando subir lo que el
  // Bro cargó sin señal: es lo que tiene que pasar, no un error de la app.
  tel.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/.test(m.text())) errores.push(m.text());
  });

  // La tapa del turno es la que lleva el nombre, el número y la hora desde que
  // el terminal abre con la foto del ambiente arriba.
  afirmar((await tel.textContent('.tapa-bro')).includes('Marcelo'), 'el terminal no abre con el nombre del Bro');
  afirmar(/\d\d:\d\d/.test(await tel.textContent('.tapa-bro #reloj')), 'el turno no muestra la hora');
  const altoDelBoton = (await tel.locator('#escanear').boundingBox()).height;
  afirmar(altoDelBoton >= 100, `el botón de escanear mide ${Math.round(altoDelBoton)} px: con guantes y de parado eso no se toca`);

  await tel.click('#escanear');
  await tel.waitForSelector('.visor video');
  const llego = await tel.waitForSelector('.barra-bro strong:text("03-12-B-01")', { timeout: 25000 }).then(() => true).catch(() => false);
  afirmar(llego, 'LA CÁMARA NO LEYÓ LA ETIQUETA DE LA POSICIÓN: el Bro apuntó al rack y no pasó nada');

  if (llego) {
    // --------------- 3. la cámara se apaga al salir, que es media batería
    const prendidas = await tel.evaluate(() => (window.__pistas || []).filter((p) => p.readyState === 'live').length);
    afirmar(prendidas === 0,
      `la cámara quedó prendida al salir de la pantalla de escanear (${prendidas} pista(s) vivas): eso se come la batería del turno`);

    // -------------------------- 4. poner mercadería desde el celular
    await tel.click('#poner');
    await tel.waitForSelector('#guardar');
    await tel.fill('#sku', 'CER-473');
    await tel.fill('#cantidad', '20');
    await tel.selectOption('#presentacion', { label: 'Caja x12 (12)' });
    await tel.click('#guardar');
    // Si la hoja no se cierra es que no pudo guardar, y lo dice adentro.
    const guardo = await tel.waitForSelector('.hoja', { state: 'detached', timeout: 8000 }).then(() => true).catch(() => false);
    if (!guardo) afirmar(false, `el celular no pudo poner la mercadería: ${await tel.textContent('.hoja #dicho').catch(() => '(sin aviso)')}`);
    await hastaQue(async () => await cuantoHay('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE') === 240);
    afirmar(await cuantoHay('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE') === 240,
      'veinte cajas de doce puestas desde el celular no son 240');

    const movs = await listar('movimientos');
    const mio = movs.find((m) => m.sku === 'CER-473');
    afirmar(mio?.quien?.nombre === 'Marcelo' && mio?.quien?.numeroBro === 1,
      'el movimiento que hizo el Bro no quedó firmado con su nombre y su número');
  }

  // -------- 5. un código de barras de caja suma la caja, no la unidad
  if (await tel.isVisible('.hoja')) {
    afirmar(false, `quedó una hoja abierta encima del terminal: ${(await tel.textContent('.hoja')).trim().slice(0, 160)}`);
    await tel.evaluate(() => document.querySelector('.centro')?.remove());
  }
  await tel.click('#volver');
  await tel.waitForSelector('#buscar');
  await tel.fill('#buscar', '17730123456786');
  await tel.press('#buscar', 'Enter');
  await tel.waitForSelector('.barra-bro strong');
  const delProducto = await tel.textContent('.pagina-bro');
  afirmar((await tel.textContent('.barra-bro')).includes('Cerveza rubia 473'),
    'el código de barras de la caja no lleva al producto');
  afirmar(/12 unidades/.test(delProducto),
    'escanear el código de la caja no avisa que son 12 unidades: ahí se cargan 1 en vez de 12');

  // ------- 6. con el interruptor apagado, el maestro no se toca desde el piso
  afirmar(!(await tel.isVisible('#sumarcodigo')),
    'con el interruptor de altas apagado, el terminal igual ofrece sumarle un código al producto');
  afirmar((await tel.textContent('.pagina-bro')).includes('los toca el encargado'),
    'no explica por qué no puede tocar el maestro: un botón que no está sin motivo parece una falla');

  // ------------------------------- 7. buscar por parte del nombre
  await tel.click('#volver');
  await tel.waitForSelector('#buscar');
  await tel.fill('#buscar', 'cerveza');
  await tel.press('#buscar', 'Enter');
  await tel.waitForSelector('.renglon.tocable');
  afirmar((await tel.locator('.renglon.tocable').count()) === 2,
    'buscar "cerveza" no devuelve los dos productos que dicen cerveza');

  // ----------------- 8. el QR del alta de un Bro no es una posición
  await tel.click('#volver');
  await tel.waitForSelector('#buscar');
  await tel.fill('#buscar', `${SITIO}/terminal.html?q=${alta}`);
  await tel.press('#buscar', 'Enter');
  await tel.waitForSelector('.aviso.malo');
  afirmar((await tel.textContent('.aviso.malo')).includes('alta de un Bro'),
    'escanear el QR del alta de un Bro no avisa qué es: el Bro se queda mirando un error sin sentido');

  // --------------------- 9. sin señal el terminal sigue trabajando
  await tel.click('#volver');
  await tel.waitForSelector('#buscar');
  await tel.fill('#buscar', '03-12-B-01');
  await tel.press('#buscar', 'Enter');
  await tel.waitForSelector('#poner');
  await tel.context().setOffline(true);
  await tel.click('#poner');
  await tel.waitForSelector('#guardar');
  await tel.fill('#sku', 'CER-1L');
  await tel.fill('#cantidad', '7');
  await tel.click('#guardar');
  const siguio = await tel.waitForSelector('#poner', { timeout: 8000 }).then(() => true).catch(() => false);
  if (!siguio) afirmar(false, `sin señal quedó en: ${(await tel.textContent('body')).trim().slice(0, 160)}`);
  afirmar(siguio, 'SIN SEÑAL LA PANTALLA SE QUEDÓ COLGADA: el Bro mira el botón girar y no puede seguir');
  await tel.context().setOffline(false);
  await hastaQue(async () => await cuantoHay('03-12-B-01__SIN-PALLET__CER-1L__SIN-LOTE') === 7);
  afirmar(await cuantoHay('03-12-B-01__SIN-PALLET__CER-1L__SIN-LOTE') === 7,
    'lo que el Bro cargó sin señal no subió solo al volver la señal');

  afirmar(errores.length === 0, `la consola del celular tiró errores: ${errores.slice(0, 3).join(' | ')}`);

  // ------- 10. esconder el botón es comodidad; lo que frena es la regla
  const elBro = (await listar('miembros'))[0];
  const uidDelBro = (elBro?.uids || [])[0];
  const comoBro = await (await fetch(`${AUTH}/accounts:lookup?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: [uidDelBro] })
  })).json();
  afirmar(!!uidDelBro, 'el alta por QR no dejó el aparato del Bro anotado en el miembro');

  // Se pide un token del mismo usuario anónimo del celular.
  const token = await tel.evaluate(async () => {
    const { auth } = await import('./js/nube.js');
    return auth.currentUser.getIdToken();
  });
  const tocarElMaestro = (datos) => fetch(
    `${FIRESTORE}/empresas/empresa/productos/CER-1L?updateMask.fieldPaths=descripcion`,
    { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(datos) });

  const conElSwitchApagado = await tocarElMaestro({ fields: { descripcion: valor('Cerveza del Bro') } });
  afirmar(conElSwitchApagado.status === 403,
    `con el interruptor apagado, un Bro igual pudo cambiarle el nombre a un producto (${conElSwitchApagado.status}): esconder el botón no es la regla`);

  // ------- 11. con el interruptor prendido, el piso SÍ suma un código
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: { brosDanAltas: true, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false }
  });
  const enLaBase = await leerDoc('empresas/empresa');
  afirmar(enLaBase?.config?.brosDanAltas === true, `el interruptor no quedó prendido en la base: ${JSON.stringify(enLaBase?.config)}`);

  // Un celular limpio, como el que agarra el Bro al otro día. No se reusa el
  // de antes A PROPÓSITO: ese estuvo un rato sin señal, y Firestore le sigue
  // contestando un rato con la copia vieja que tiene guardada. Pasa igual en
  // el depósito, y es la prueba de que el interruptor no es lo que frena
  // nada: lo que frena son las reglas, y eso se verificó recién arriba.
  const otroCtx = await tel1.newContext({ viewport: CELULAR, permissions: ['camera'], hasTouch: true, isMobile: true });
  const tel3 = await otroCtx.newPage();
  await tel3.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
  await tel3.waitForSelector('#buscar', { timeout: 15000 });
  await tel3.fill('#buscar', 'CER-1L');
  await tel3.press('#buscar', 'Enter');
  const ofrece = await tel3.waitForSelector('#sumarcodigo', { timeout: 15000 }).then(() => true).catch(() => false);
  if (!ofrece) {
    const queDice = await tel3.evaluate(async () => {
      const { configDeLaEmpresa } = await import('./js/nube.js');
      return JSON.stringify(await configDeLaEmpresa());
    }).catch((e) => `no pude leer la config: ${e.message}`);
    afirmar(false, `con el interruptor prendido el terminal no deja sumar un código. La config que ve el celular: ${queDice}`);
  }
  if (ofrece) {
  await tel3.click('#sumarcodigo');
  await tel3.waitForSelector('#guardar');
  await tel3.fill('#nombre', 'Caja x6');
  await tel3.fill('#unidades', '6');
  await tel3.fill('#codigo', '7730555000111');
  await tel3.click('#guardar');
  await hastaQue(async () => !!(await leerDoc('empresas/empresa/barcodes/7730555000111')));

  const nuevo = await leerDoc('empresas/empresa/barcodes/7730555000111');
  afirmar(nuevo?.ref === 'CER-1L' && nuevo?.unidades === 6,
    'el código que sumó el Bro desde el piso no quedó atado al producto con sus unidades');
  const conCaja = await leerDoc('empresas/empresa/productos/CER-1L');
  afirmar((conCaja?.presentaciones || []).some((x) => x.barcode === '7730555000111' && x.unidades === 6),
    'el producto no quedó con la presentación nueva que cargó el Bro');
  }

  // -------------- 12. la cámara también lee la etiqueta de un pallet
  const tel2 = await celularQueVe(camaraPallet);
  navegadores.push(tel2);
  const ctx2 = await tel2.newContext({ viewport: CELULAR, permissions: ['camera'], hasTouch: true, isMobile: true });
  const otro = await ctx2.newPage();
  await otro.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
  await otro.waitForSelector('#escanear', { timeout: 15000 });
  await otro.click('#escanear');
  await otro.waitForSelector('.visor video');
  const vioElPallet = await otro.waitForSelector('.barra-bro strong:text("P-0001")', { timeout: 25000 }).then(() => true).catch(() => false);
  afirmar(vioElPallet, 'la cámara no leyó la etiqueta del pallet');
  if (vioElPallet) {
    afirmar(await otro.isVisible('#subir') && await otro.isVisible('#desarmar'),
      'el Bro abre un pallet y no puede ni cargarle ni desarmarlo');
  }

  // -------------- 13. la portada, el ambiente y el recreo
  //
  // El ambiente es lo único de la plataforma que es del Bro y de nadie más, y
  // tiene que seguir puesto cuando vuelve a abrir la app al otro día. Si se
  // pierde al cerrar, no es suyo: es una decoración que se le borra sola.
  const ctx3 = await tel2.newContext({ viewport: CELULAR, hasTouch: true, isMobile: true });
  const suyo = await ctx3.newPage();
  await suyo.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
  await suyo.waitForSelector('#escanear', { timeout: 15000 });
  await suyo.click('#ala-portada');
  await suyo.waitForSelector('.portada', { timeout: 10000 });
  afirmar((await suyo.textContent('.portada')).includes('cada pallet'),
    'la portada no dice de qué se trata esto: el que recién entra no tiene de dónde agarrarse');

  await suyo.click('[data-ambiente="costa"]');
  await suyo.waitForTimeout(400);
  afirmar(await suyo.getAttribute('html', 'data-tema') === 'costa', 'elegir un ambiente no cambió la plataforma');
  await suyo.reload();
  await suyo.waitForSelector('.portada, #escanear', { timeout: 15000 });
  afirmar(await suyo.getAttribute('html', 'data-tema') === 'costa',
    'el ambiente que eligió el Bro se perdió al cerrar y abrir la app');

  // El recreo trae lo suyo del hosting. Si ese archivo no está -y en este
  // banco NO está, porque el servidor de prueba no corre PHP- tiene que
  // DECIRLO, no quedarse en "buscando…" para siempre ni mostrar una tarjeta
  // vacía como si no hubiera partidos.
  await suyo.goto(`${SITIO}/terminal.html?emulador=1#recreo`);
  await suyo.waitForSelector('.tarjeta-recreo', { timeout: 15000 });
  afirmar((await suyo.textContent('.tarjeta-recreo')).includes('radio'),
    'el recreo abre sin la radio, que es lo único que anda sin señal del hosting');
  const dijoLaVerdad = await suyo.waitForSelector('#futbol:has-text("No pude traer")', { timeout: 15000 })
    .then(() => true).catch(() => false);
  afirmar(dijoLaVerdad, 'el recreo no avisa que no pudo traer los partidos: se queda en blanco y parece roto');
  afirmar(await suyo.isVisible('[data-abajo="turno"]'), 'del recreo no se puede volver al trabajo en un toque');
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
