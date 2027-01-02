// El equipo: dar de alta un Bro y mostrarle su QR.

import { sumarBro, listarMiembros, darDeBaja, direccionDeAlta, codigoDe } from './equipo.js';
import { dibujar } from './qr.js';
import { esc, avisar, hoja, vacio } from './ui.js';
import { movimientosDeHoy } from './stock.js';
import { contar, enPalabras, PAGA } from './puntaje.js';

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
  const todos = await listarMiembros();
  // El puntaje no se guarda en el miembro: se deriva del libro de hoy, acá
  // mismo. Si el libro no se puede leer -sin señal, por ejemplo-, la pantalla
  // muestra el equipo sin puntajes en vez de no mostrar nada: null no es cero.
  let puntajes = null;
  try {
    const [movs, lineas] = await Promise.all([
      movimientosDeHoy(),
      import('./conteos.js').then((m) => m.lineasContadasDeHoy()).catch(() => [])
    ]);
    puntajes = contar(movs, lineas);
  } catch (e) {
    puntajes = null;
  }
  const gente = todos.filter((m) => m.rol === 'bro');
  // Los vendedores se muestran aparte y sin QR: entran con correo y
  // contraseña por su propia pantalla, y la cuenta la da Sofisticado. Van acá
  // igual para que el encargado sepa quién puede tomarle pedidos.
  const vendedores = todos.filter((m) => m.rol === 'vendedor');
  const caja = donde.querySelector('#gente');
  if (!gente.length) {
    caja.innerHTML = vacio('Todavía no hay nadie en el equipo. El primero que sumes va a ser el Bro 1.');
    return;
  }
  caja.innerHTML = gente.map((m) => {
    // Un Bro puede estar conectado en varias terminales, así que su puntaje es
    // la suma de todos sus uids: la persona es una sola.
    const suyos = puntajes && (m.uids || []).map((u) => puntajes.find((p) => p.uid === u)).filter(Boolean);
    const puntos = suyos && suyos.reduce((t, p) => t + p.puntos, 0);
    const hizo = {};
    for (const p of suyos || []) for (const [t, v] of Object.entries(p.hizo)) hizo[t] = (hizo[t] || 0) + v;
    return `
    <div class="renglon">
      <span class="numero ${m.activo ? 'propio' : ''}">Bro ${m.numeroBro}</span>
      <span class="crece">
        <span class="nombre">${esc(m.nombre)}</span>
        <div class="al-pie">${m.activo
          ? (m.uids?.length ? `Conectado en ${m.uids.length} ${m.uids.length === 1 ? 'terminal' : 'terminales'}` : 'Todavía no escaneó su QR')
          : 'Dado de baja. Lo que hizo queda.'}</div>
        ${puntos ? `<div class="hizo">${enPalabras(hizo).map((h) =>
          `<span><i>${h.veces}</i> ${esc(h.dice)}</span>`).join('')}</div>` : ''}
      </span>
      ${puntajes ? `<span class="tanto"><b>${puntos || '—'}</b><span>puntos hoy</span></span>` : ''}
      ${m.activo ? `<button class="boton callado" data-qr="${esc(m.miembroId)}">Su QR</button>
      <button class="boton callado" data-baja="${esc(m.miembroId)}">Dar de baja</button>` : ''}
    </div>`;
  }).join('') + (puntajes?.some((p) => !p.uid) ? `
    <div class="renglon sin-firmar">
      <span class="numero">?</span>
      <span class="crece"><span class="nombre">Sin firmar</span>
        <div class="al-pie">
          Movimientos de antes de que el equipo tuviera nombres. No se reparten entre la gente:
          eso sería inventar quién los hizo.
        </div>
      </span>
      <span class="tanto"><b>${puntajes.find((p) => !p.uid).puntos}</b><span>puntos</span></span>
    </div>` : '') + (vendedores.length ? `
    <h2 style="margin:28px 0 14px;font-size:17px">Vendedores</h2>
    <p class="al-margen" style="margin:-8px 0 14px">
      Entran por su propia pantalla, con correo y contraseña. Ven sus clientes, sus pedidos y el
      disponible; no ven posiciones, pallets ni inventarios.
    </p>
    ${vendedores.map((m) => `
      <div class="renglon">
        <span class="numero">V</span>
        <span class="crece"><span class="nombre">${esc(m.nombre || '')}</span>
          <div class="al-pie">${m.activo ? 'Activo' : 'Dado de baja. Lo que hizo queda.'}</div>
        </span>
      </div>`).join('')}` : '');

  caja.querySelectorAll('[data-qr]').forEach((b) => {
    b.onclick = () => verQR(gente.find((m) => m.miembroId === b.dataset.qr));
  });
  caja.querySelectorAll('[data-baja]').forEach((b) => {
    b.onclick = async () => {
      const m = gente.find((x) => x.miembroId === b.dataset.baja);
      b.disabled = true;
      await darDeBaja(m.miembroId);
      await dibujarGente(donde);
    };
  });
}

// El QR NO se entrega: vive acá, en la pantalla del admin. El Bro lo escanea
// parado adelante de la PC, con la cámara del celular. Así nunca circula, y
// nadie puede entrar como ese Bro sin estar físicamente acá. La presencia hace
// de contraseña, y es una contraseña que no se olvida.
async function verQR(miembro) {
  const codigo = await codigoDe(miembro.miembroId);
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
  dibujar(tapa.querySelector('#lienzo'), direccionDeAlta(codigo), { escala: 8, margen: 4 });
  tapa.querySelector('#listo').onclick = () => tapa.remove();
}
