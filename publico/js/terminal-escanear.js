// Escanear. Es la pantalla que más se usa del terminal, así que no tiene nada
// más que la cámara, la linterna y una salida.

import { mirarPorLaCamara, hayLectorDeBarras } from './camara.js';
import { ir, alSalirDeAca } from './terminal.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function pintarEscanear(pantalla) {
  const conBarras = await hayLectorDeBarras();

  pantalla.innerHTML = `
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>Escanear</strong><span class="al-pie">${conBarras
        ? 'Posiciones, pallets y códigos de barras'
        : 'Posiciones y pallets. Los códigos de barras, escribilos.'}</span></span>
      <button id="luz" class="boton callado chico" hidden>Luz</button>
    </header>
    <main class="pagina-bro">
      <div id="camara"></div>
      <div id="dicho" class="aviso" style="margin:16px 0" hidden></div>
      <label class="buscador grande" style="margin-top:18px">
        <input id="amano" placeholder="O escribilo acá" enterkeyhint="search" autocomplete="off">
      </label>
    </main>`;

  const irA = (texto) => ir(`cosa/${encodeURIComponent(texto)}`);
  pantalla.querySelector('#volver').onclick = () => ir('turno');

  const campo = pantalla.querySelector('#amano');
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && campo.value.trim()) irA(campo.value.trim());
  });

  let ojo = null;
  try {
    ojo = await mirarPorLaCamara(pantalla.querySelector('#camara'), ({ texto }) => {
      // Un pitido corto, que es lo único que se escucha con un autoelevador al
      // lado, y un golpecito donde el celular lo tenga.
      navigator.vibrate?.(60);
      irA(texto);
    });
  } catch (e) {
    const d = pantalla.querySelector('#dicho');
    d.textContent = `${e.message} Igual podés escribir lo que diga la etiqueta acá abajo.`;
    d.className = 'aviso malo';
    d.hidden = false;
    campo.focus();
    return;
  }

  alSalirDeAca(() => ojo.apagar());

  if (ojo.hayLinterna) {
    const luz = pantalla.querySelector('#luz');
    luz.hidden = false;
    let prendida = false;
    luz.onclick = async () => {
      prendida = !prendida;
      const pudo = await ojo.linterna(prendida);
      if (!pudo) { luz.hidden = true; return; }
      luz.textContent = prendida ? 'Apagar' : 'Luz';
      luz.classList.toggle('encendido', prendida);
    };
  }
}
