// Banco de la VERSIÓN NUEVA: que al tocar "Actualizar" llegue lo nuevo.
//
// El hosting deja que el navegador guarde los .js una semana. Acá se levanta un
// servidor que hace lo mismo, se abre la plataforma, se publica una versión
// nueva cambiando un archivo, y se toca el mismo botón que toca el encargado.
// No necesita el emulador.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const sitio = mkdtempSync(join(tmpdir(), 'bro-version-'));
cpSync(join(RAIZ, 'publico'), sitio, { recursive: true });

let bien = 0, mal = 0;
const afirmar = (ok, que) => { if (ok) bien++; else { mal++; console.log('  ✗ ' + que); } };

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };
const servidor = createServer((q, r) => {
  let ruta = new URL(q.url, 'http://x').pathname;
  if (ruta.endsWith('/')) ruta += 'index.html';
  try {
    const cuerpo = readFileSync(join(sitio, ruta));
    r.writeHead(200, {
      'content-type': TIPOS[extname(ruta)] || 'application/octet-stream',
      'cache-control': ruta.endsWith('/sw.js') ? 'no-store' : 'max-age=604800'
    });
    r.end(cuerpo);
  } catch { r.writeHead(404); r.end(); }
});
await new Promise((ok) => servidor.listen(8097, '127.0.0.1', ok));

const navegador = await chromium.launch();
try {
  const hoja = await (await navegador.newContext()).newPage();
  const marca = () => hoja.evaluate(() => window.__marca || null);
  const marcar = (v) => {
    const f = join(sitio, 'js/version.js');
    const limpio = readFileSync(f, 'utf8').replace(/\nwindow\.__marca = .*\n$/, '');
    writeFileSync(f, `${limpio}\nwindow.__marca = '${v}';\n`);
  };

  marcar('vieja');
  await hoja.goto('http://127.0.0.1:8097/index.html');
  await hoja.evaluate(() => navigator.serviceWorker.ready);
  await hoja.waitForFunction(() => navigator.serviceWorker.controller);
  await hoja.reload();
  await hoja.waitForFunction(() => window.__marca);
  afirmar(await marca() === 'vieja', 'de entrada corre la versión vieja');

  // Se publica: cambia un archivo y el número.
  marcar('nueva');
  const sw = join(sitio, 'sw.js');
  writeFileSync(sw, readFileSync(sw, 'utf8').replace(/const VERSION = '[^']+'/, "const VERSION = '99.0.0'"));
  // SE RECARGA LA PÁGINA, que es lo que hace una persona cuando quiere ver
  // un cambio. Antes este caso pedía la actualización desde la página
  // (`registration.update()`), y ése es justo el único camino donde el aviso
  // ya está enganchado, así que el banco daba verde con el aviso roto: al
  // recargar, el navegador encuentra la versión nueva DURANTE el registro y
  // el aviso se disparaba antes de que nadie lo escuchara. La versión nueva
  // quedaba instalada y esperando, sin barra y sin decir nada.
  await hoja.reload();
  await hoja.waitForFunction(() => window.__marca);
  afirmar(await marca() === 'vieja',
    'después de recargar ya corre lo nuevo sin que nadie lo haya aceptado');
  // Y la barra aparece sola. Esta aserción decía `afirmar(true, ...)`: se
  // daba la razón sola y no podía fallar nunca, que es exactamente por qué
  // la falla de arriba vivió sin que nadie la viera.
  const hayBarra = await hoja.waitForSelector('.version-nueva button', { timeout: 20000 })
    .then(() => true).catch(() => false);
  afirmar(hayBarra, 'recargando no avisa que hay una versión nueva, así que no hay forma de pasarse a ella');
  afirmar((await hoja.textContent('.version-nueva')).includes('versión nueva'),
    'la barra está pero no dice qué es');

  // SE RECARGA UNA SEGUNDA VEZ, SIN HABER TOCADO "ACTUALIZAR".
  //
  // Es el caso que de verdad agarra la falla, y hace falta porque la de
  // arriba es una CARRERA: al recargar, el aviso puede engancharse antes o
  // después de que el navegador encuentre la versión nueva, y casi siempre
  // llega a tiempo. Una prueba que depende de quién gana una carrera da
  // verde con el código roto, que fue exactamente lo que pasó acá.
  //
  // Esta recarga no es una carrera: la versión nueva YA está esperando de la
  // vez anterior, así que no se dispara ningún evento nuevo. Si lo único que
  // avisa es el evento, acá no aparece nada y la persona se queda para
  // siempre en la versión vieja sin forma de enterarse. Y es lo que pasa de
  // verdad: vio la barra, siguió trabajando, recargó más tarde, y la barra
  // no volvió nunca.
  await hoja.reload();
  await hoja.waitForFunction(() => window.__marca);
  const siguePreguntando = await hoja.waitForSelector('.version-nueva button', { timeout: 15000 })
    .then(() => true).catch(() => false);
  afirmar(siguePreguntando,
    'la versión nueva quedó esperando y la barra no vuelve: se queda en la vieja para siempre');
  // Y la que espera tiene que ser la nueva de verdad, no una barra de adorno.
  afirmar(await hoja.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
    'no hay ninguna versión esperando, así que la barra no lleva a ningún lado');

  const guardado = await hoja.evaluate(async () => {
    const c = await caches.open('bro-aidajo-99.0.0');
    const r = await c.match('js/version.js');
    return r ? await r.text() : '';
  });
  afirmar(guardado.includes("__marca = 'nueva'"), 'lo que queda guardado para trabajar sin señal es lo nuevo');

  await Promise.all([hoja.waitForNavigation({ timeout: 10000 }), hoja.click('.version-nueva button')]);
  await hoja.waitForFunction(() => window.__marca);
  afirmar(await marca() === 'nueva', 'después de tocar Actualizar corre lo nuevo');

  // Y sin señal también.
  await new Promise((ok) => { servidor.close(ok); servidor.closeAllConnections(); });
  await hoja.reload();
  await hoja.waitForFunction(() => window.__marca, null, { timeout: 10000 }).catch(() => {});
  afirmar(await marca() === 'nueva', 'sin señal abre, y con lo nuevo');
} catch (e) {
  mal++; console.log('  ✗ se cortó: ' + e.message);
} finally {
  await navegador.close();
  servidor.close();
  rmSync(sitio, { recursive: true, force: true });
}
console.log(`\nVersión nueva: ${bien} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);
