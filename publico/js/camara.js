// La cámara del terminal: leer un QR de una posición o de un pallet, y un
// código de barras de un producto.
//
// DOS LECTORES, PORQUE SON DOS COSAS DISTINTAS:
//
// - Los QR los lee jsQR, que viaja con la app. Son los que imprime la
//   plataforma: la etiqueta de un pallet y la de una posición. Tienen que
//   leerse siempre, en cualquier celular y sin señal.
//
// - Los códigos de barras de producto (EAN-13 de la unidad, DUN-14 de la caja)
//   los lee el navegador con BarcodeDetector, que está en el Chrome de
//   Android. Donde no esté, el Bro escribe el código o lo dispara con una
//   pistola, que tipea igual que un teclado. No se trae una segunda librería
//   de 300 kB para un caso que el celular del depósito ya resuelve.
//
// La cámara se apaga SIEMPRE al salir. Una cámara que queda prendida se come
// la batería del turno, y el Bro no tiene dónde enchufar en el pasillo.

let detector = null;
let probado = false;

/** Los formatos de código de barras que se usan en un depósito. */
const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'code_128', 'code_39'];

async function detectorDeBarras() {
  if (probado) return detector;
  probado = true;
  try {
    if (!('BarcodeDetector' in window)) return null;
    const puede = await window.BarcodeDetector.getSupportedFormats();
    const sirven = FORMATOS.filter((f) => puede.includes(f));
    detector = sirven.length ? new window.BarcodeDetector({ formats: sirven }) : null;
  } catch { detector = null; }
  return detector;
}

export async function hayLectorDeBarras() {
  return !!(await detectorDeBarras());
}

/**
 * Prende la cámara adentro de un elemento y avisa cada vez que lee algo.
 *
 * @param donde  el div donde va el video
 * @param alLeer función que recibe { texto, formato }
 * @returns      { apagar, linterna } — linterna(true|false) devuelve si pudo
 */
export async function mirarPorLaCamara(donde, alLeer) {
  const { default: jsQR } = await import('./vendor/jsqr.js');

  donde.innerHTML = `
    <div class="visor">
      <video id="video" playsinline muted autoplay></video>
      <div class="mira"></div>
    </div>`;
  const video = donde.querySelector('#video');

  let flujo;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
  } catch (e) {
    const porque = e?.name === 'NotAllowedError'
      ? 'No me diste permiso para usar la cámara. Está en los ajustes del navegador, en este sitio.'
      : 'No pude prender la cámara de este celular.';
    throw new Error(porque);
  }

  video.srcObject = flujo;
  await video.play().catch(() => {});

  const lienzo = document.createElement('canvas');
  const pincel = lienzo.getContext('2d', { willReadFrequently: true });
  const barras = await detectorDeBarras();

  let vivo = true;
  let ultimo = '';
  let cuandoUltimo = 0;

  const avisar = (texto, formato) => {
    const ahora = Date.now();
    // El mismo código dos veces seguidas es la misma etiqueta que sigue
    // adelante de la cámara, no un segundo escaneo. Dos segundos de gracia.
    if (texto === ultimo && ahora - cuandoUltimo < 2000) return;
    ultimo = texto;
    cuandoUltimo = ahora;
    alLeer({ texto, formato });
  };

  const mirar = async () => {
    if (!vivo) return;
    if (video.readyState >= 2 && video.videoWidth) {
      lienzo.width = video.videoWidth;
      lienzo.height = video.videoHeight;
      pincel.drawImage(video, 0, 0, lienzo.width, lienzo.height);

      const foto = pincel.getImageData(0, 0, lienzo.width, lienzo.height);
      const qr = jsQR(foto.data, foto.width, foto.height, { inversionAttempts: 'dontInvert' });
      if (qr?.data) avisar(qr.data, 'qr');
      else if (barras) {
        try {
          const vistos = await barras.detect(lienzo);
          if (vistos.length) avisar(vistos[0].rawValue, vistos[0].format);
        } catch { /* un cuadro que no se pudo mirar no es un error */ }
      }
    }
    if (vivo) setTimeout(mirar, 120);
  };
  // Con un tiempo de cero, NO porque haya que esperar: es para que la primera
  // mirada ocurra después de que el que llamó tenga el apagador en la mano. Si
  // se mira acá nomás, un QR que ya esté adelante de la cámara se lee antes de
  // que nadie pueda apagarla, y la cámara queda prendida toda la tarde.
  setTimeout(mirar, 0);

  const pista = flujo.getVideoTracks()[0];
  return {
    apagar() {
      vivo = false;
      for (const p of flujo.getTracks()) p.stop();
      video.srcObject = null;
    },
    /** La linterna, para el pasillo del fondo. Devuelve si este celular pudo. */
    async linterna(prendida) {
      try {
        await pista.applyConstraints({ advanced: [{ torch: !!prendida }] });
        return true;
      } catch { return false; }
    },
    get hayLinterna() {
      try { return !!pista.getCapabilities?.().torch; } catch { return false; }
    }
  };
}
