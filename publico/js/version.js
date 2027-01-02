// La barra de "hay una versión nueva".
//
// Para sacar una versión nueva se sube el número de VERSION en sw.js y se manda
// el cambio a `main`. Nada más. La plataforma se fija al abrir, al volver
// del fondo y cada media hora.
//
// Necesita HTTPS: sin HTTPS el navegador no registra el service worker, así que
// no hay aviso ni instalación, aunque la plataforma funcione igual.

// En el banco de pruebas no se registra: una prueba no tiene que pelearse con
// el caché de una versión anterior.
if ('serviceWorker' in navigator && !new URLSearchParams(location.search).has('emulador')) {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const mirar = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) mirar(); });
    setInterval(mirar, 30 * 60 * 1000);

    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      if (!nuevo) return;
      nuevo.addEventListener('statechange', () => {
        if (nuevo.state === 'installed' && navigator.serviceWorker.controller) avisar(nuevo);
      });
    });
  }).catch(() => {});
}

function avisar(trabajador) {
  if (document.querySelector('.version-nueva')) return;
  // Si hay una tarea de stock en curso, el aviso espera: una tarea que toca
  // stock no se interrumpe por una actualización.
  if (document.body.dataset.tarea === 'en-curso') {
    setTimeout(() => avisar(trabajador), 20000);
    return;
  }
  const barra = document.createElement('div');
  barra.className = 'version-nueva';
  barra.innerHTML = `<span><strong>Hay una versión nueva.</strong> No perdés nada de lo que cargaste.</span><button>Actualizar</button>`;
  barra.querySelector('button').onclick = () => {
    // Se recarga cuando el nuevo ya tomó el control, no antes: si no, la página
    // que se abre todavía la sirve el viejo. El reloj es por si nunca avisa.
    let yaFue = false;
    const recargar = () => { if (!yaFue) { yaFue = true; location.reload(); } };
    navigator.serviceWorker.addEventListener('controllerchange', recargar);
    setTimeout(recargar, 4000);
    trabajador.postMessage({ que: 'tomar-el-control' });
  };
  document.body.appendChild(barra);
}
