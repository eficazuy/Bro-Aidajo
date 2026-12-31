// El service worker. Para sacar una versión nueva se sube este número y se
// suben por FTP los archivos cambiados. Nada más.
const VERSION = '2.7.0';

const CACHE = `bro-aidajo-${VERSION}`;

// Lo que tiene que estar en el teléfono para que la plataforma abra sin señal.
// El SDK de Firebase está acá adentro a propósito: así cada instalación es
// autónoma y no depende de que otro servidor conteste.
const LO_BASICO = [
  'index.html',
  'terminal.html',
  'manifest.webmanifest',
  'css/temas.css',
  'css/base.css',
  'js/config.js',
  'js/nube.js',
  'js/sesion.js',
  'js/equipo.js',
  'js/admin.js',
  'js/terminal.js',
  'js/terminal-escanear.js',
  'js/terminal-cosa.js',
  'js/version.js',
  'js/qr.js',
  // El lector de QR va en lo básico: el Bro escanea justo donde no hay señal.
  'js/camara.js',
  'js/buscar.js',
  'js/maestros.js',
  'js/stock.js',
  'js/pallets.js',
  // Un inventario se cuenta caminando el depósito, que es donde no hay señal.
  'js/conteos.js',
  'js/terminal-conteos.js',
  // Las tareas también: el Bro mira qué tiene que hacer parado en el pasillo.
  'js/tareas.js',
  'js/terminal-tareas.js',
  // Preparar un pedido es caminar el depósito, que es donde no hay señal.
  'js/pedidos.js',
  'js/clientes.js',
  'js/terminal-pedidos.js',
  'js/ui.js',
  'js/vendor/jsqr.js',
  'js/vendor/firebase-app.js',
  'js/vendor/firebase-auth.js',
  'js/vendor/firebase-firestore.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(LO_BASICO)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((claves) => Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.que === 'tomar-el-control') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;

  // Primero la red y, si no hay, lo guardado. Al revés, una versión nueva
  // tardaría un día en aparecer.
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        const copia = r.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copia)).catch(() => {});
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('terminal.html')))
  );
});
