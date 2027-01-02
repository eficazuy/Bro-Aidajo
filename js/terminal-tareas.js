// Las tareas, en el celular del Bro.
//
// Una lista corta de lo que hay que hacer, y cada una lleva al lugar donde se
// hace: la tarea no se tilda, se cumple. Tocarla abre la posición, el pallet,
// la carga o el inventario que nombra, y cuando el trabajo se escribe la
// tarea se cierra sola.

import { TIPOS_DE_TAREA, misTareasAbiertas, cerrarAMano, aDondeLleva, SE_CIERRA_A_MANO } from './tareas.js';
import { esc, numero, avisar, vacio } from './ui.js';
import { ir } from './terminal.js';

const cuando = (t) => (t?.toDate
  ? t.toDate().toLocaleString('es-UY', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  : null);

export async function pintarTareas(pantalla, { yo }) {
  const mias = await misTareasAbiertas(yo?.numeroBro ?? null);

  pantalla.innerHTML = `
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>Tareas</strong><span class="al-pie">Lo que hay para hacer</span></span>
    </header>
    <main class="pagina-bro">
      <div class="lista">
        ${mias.length ? mias.map((t) => `
          <button class="renglon tocable" data-tarea="${esc(t.tareaId)}">
            <span class="numero ${t.paraBro === null ? '' : 'propio'}">${t.paraBro === null ? '·' : numero(t.paraBro)}</span>
            <span class="crece"><span class="nombre">${esc(t.instruccion)}</span>
              <div class="al-pie">
                ${esc(TIPOS_DE_TAREA[t.tipo] || t.tipo)}
                ${t.ref?.ubicacion ? ` · ${esc(t.ref.ubicacion)}` : ''}
                ${t.ref?.palletId ? ` · ${esc(t.ref.palletId)}` : ''}
                ${t.vence ? ` · para ${esc(cuando(t.vence) || '')}` : ''}
                ${t.paraBro === null ? ' · la puede agarrar cualquiera' : ''}
              </div></span>
          </button>`).join('') : vacio('No tenés nada pendiente. Cuando el encargado mande algo, te aparece acá.')}
      </div>
      <div id="dicho" class="aviso" style="margin-top:14px" hidden></div>
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('turno');
  pantalla.querySelectorAll('[data-tarea]').forEach((b) => {
    b.onclick = async () => {
      const t = mias.find((x) => x.tareaId === b.dataset.tarea);
      if (!t) return;

      // Las que no dejan rastro en el stock son las únicas que se tildan.
      if (SE_CIERRA_A_MANO.includes(t.tipo)) {
        try {
          await cerrarAMano(t.tareaId);
          await pintarTareas(pantalla, { yo });
          avisar(pantalla.querySelector('#dicho'), 'Listo, queda anotado que lo miraste.');
        } catch (e) {
          avisar(pantalla.querySelector('#dicho'), e.message, 'malo');
        }
        return;
      }

      // Las demás llevan al lugar donde se hace el trabajo. Si la tarea no
      // nombra ninguno, se dice: una orden sin lugar es una orden a medias.
      const donde = aDondeLleva(t);
      if (!donde) {
        avisar(pantalla.querySelector('#dicho'),
          'Esta tarea no dice dónde es. Hacela y se cierra sola con el movimiento; si no, pedile al encargado que te diga la posición.');
        return;
      }
      ir(donde);
    };
  });
}
