// El equipo: dar de alta un Bro y mostrarle su QR.

import { sumarBro, listarMiembros, darDeBaja, direccionDeAlta } from './equipo.js';
import { dibujar } from './qr.js';
import { esc, avisar, hoja, vacio } from './ui.js';

export async function pintarEquipo(donde) {
  donde.innerHTML = `
    <h1>El equipo</h1>
    <p class="bajada">
      Cada Bro tiene número, no cargo. El número no se reusa: si el Bro 2 se va, el que entra es el Bro 4,
      así lo que hizo cada uno queda firmado por quien lo hizo.
    </p>
    <div class="tarjeta" style="margin-bottom:26px">
      <h3 style="margin-bottom:16px">Sumar un Bro</h3>
      <label class="campo"><span>Su nombre</span><input id="nombre" placeholder="Con el que lo reconocen sus compañeros"></label>
      <button id="sumar" class="boton">Darlo de alta</button>
      <div id="dicho" class="aviso" style="margin-top:16px" hidden></div>
    </div>
    <div id="gente" class="lista"></div>`;

  const sumar = donde.querySelector('#sumar');
  sumar.onclick = async () => {
    sumar.disabled = true;
    try {
      const nuevo = await sumarBro(donde.querySelector('#nombre').value);
      donde.querySelector('#nombre').value = '';
      avisar(donde.querySelector('#dicho'), `Listo. ${nuevo.nombre} es el Bro ${nuevo.numeroBro}. Mostrale su QR para que entre.`, 'bien');
      await dibujarGente(donde);
      verQR(nuevo);
    } catch (e) {
      avisar(donde.querySelector('#dicho'), e.message || 'No se pudo dar el alta.', 'malo');
    }
    sumar.disabled = false;
  };

  await dibujarGente(donde);
}

async function dibujarGente(donde) {
  const gente = (await listarMiembros()).filter((m) => m.rol === 'bro');
  const caja = donde.querySelector('#gente');
  if (!gente.length) {
    caja.innerHTML = vacio('Todavía no hay nadie en el equipo. El primero que sumes va a ser el Bro 1.');
    return;
  }
  caja.innerHTML = gente.map((m) => `
    <div class="renglon">
      <span class="numero ${m.activo ? 'propio' : ''}">Bro ${m.numeroBro}</span>
      <span class="crece">
        <span class="nombre">${esc(m.nombre)}</span>
        <div class="al-pie">${m.activo
          ? (m.uids?.length ? `Conectado en ${m.uids.length} ${m.uids.length === 1 ? 'terminal' : 'terminales'}` : 'Todavía no escaneó su QR')
          : 'Dado de baja. Lo que hizo queda.'}</div>
      </span>
      ${m.activo ? `<button class="boton callado" data-qr="${esc(m.miembroId)}">Su QR</button>
      <button class="boton callado" data-baja="${esc(m.miembroId)}">Dar de baja</button>` : ''}
    </div>`).join('');

  caja.querySelectorAll('[data-qr]').forEach((b) => {
    b.onclick = () => verQR(gente.find((m) => m.miembroId === b.dataset.qr));
  });
  caja.querySelectorAll('[data-baja]').forEach((b) => {
    b.onclick = async () => {
      const m = gente.find((x) => x.miembroId === b.dataset.baja);
      b.disabled = true;
      await darDeBaja(m.miembroId, m.codigo);
      await dibujarGente(donde);
    };
  });
}

// El QR NO se entrega: vive acá, en la pantalla del admin. El Bro lo escanea
// parado adelante de la PC, con la cámara del celular. Así nunca circula, y
// nadie puede entrar como ese Bro sin estar físicamente acá. La presencia hace
// de contraseña, y es una contraseña que no se olvida.
function verQR(miembro) {
  const tapa = hoja(`
    <div class="qr-hoja">
      <span class="numero propio" style="margin-bottom:16px">Bro ${miembro.numeroBro}</span>
      <h2 style="margin:8px 0 6px">${esc(miembro.nombre)}</h2>
      <p class="bajada" style="text-align:center">Que lo escanee con la cámara del celular, parado acá.</p>
      <div class="qr-marco"><canvas id="lienzo"></canvas></div>
      <p class="al-margen" style="margin-top:18px">
        No lo imprimas ni se lo mandes. Si cambia de celular, que venga y lo escanee de nuevo.
      </p>
      <button id="listo" class="boton ancho" style="margin-top:22px">Listo</button>
    </div>`);
  dibujar(tapa.querySelector('#lienzo'), direccionDeAlta(miembro.codigo), { escala: 8, margen: 4 });
  tapa.querySelector('#listo').onclick = () => tapa.remove();
}
