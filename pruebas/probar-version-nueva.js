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
  await hoja.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await hoja.waitForSelector('.version-nueva button', { timeout: 20000 });
  afirmar(true, 'avisa que hay una versión nueva');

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
