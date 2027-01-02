// El service worker. Para sacar una versión nueva se sube este número y se
// manda el cambio a `main`: si las pruebas pasan, se publica solo.
const VERSION = '2.21.0';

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
  'js/puntaje.js',
  'js/radio.js',
  'js/numeros.js',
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
  'js/ambiente.js',
  'js/reloj.js',
  // Las tipografías: si no están guardadas, la primera vez sin señal la app se
  // ve con la letra del sistema y parece otra plataforma.
  'fonts/outfit.woff2',
  'fonts/manrope.woff2',
  // La foto del ambiente puesto no se sabe cuál es desde acá, así que van las
  // cinco: son chicas y son lo primero que se ve al abrir.
  'img/temas/celeste.webp',
  'img/temas/costa.webp',
  'img/temas/islas.webp',
  'img/temas/california.webp',
  'img/temas/noche.webp',
  'js/vendor/jsqr.js',
  'js/vendor/firebase-app.js',
  'js/vendor/firebase-auth.js',
  'js/vendor/firebase-firestore.js'
];

self.addEventListener('install', (e) => {
  // 'reload' porque el hosting deja que el navegador guarde los .js una semana:
  // sin esto, la versión nueva se armaba con los archivos de la anterior.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(LO_BASICO.map((u) => new Request(u, { cache: 'reload' })))));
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

  // El recreo NO se guarda: un resultado de fútbol de ayer mostrado como el de
  // hoy es peor que no mostrar nada. Si no hay señal, que lo diga la pantalla.
  if (url.pathname.endsWith('/recreo.php')) return;

  // Primero la red y, si no hay, lo guardado. Al revés, una versión nueva
  // tardaría un día en aparecer. Y "la red" es la red: 'no-cache' le pregunta al
  // servidor si el archivo cambió en vez de confiar en la copia del navegador.
  const pedido = e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(
    fetch(pedido)
      .then((r) => {
        const copia = r.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copia)).catch(() => {});
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('terminal.html')))
  );
});
