// El terminal del Bro. Es para el celular, de parado y con guantes.
//
// Tres cosas mandan en este archivo, y las tres salen de cómo se trabaja en un
// depósito, no de cómo queda lindo:
//
// 1. UNA SOLA ACCIÓN PRINCIPAL POR PANTALLA, y es un botón grande. El Bro
//    tiene una mano ocupada con la caja.
// 2. LA CÁMARA ES LA PUERTA. No se le pide que elija primero qué va a buscar:
//    apunta a lo que tenga adelante y la plataforma contesta qué es.
// 3. NO SE ESPERA AL SERVIDOR. Lo que toca queda guardado en el teléfono y
//    sube solo cuando hay señal. En el fondo del depósito no hay.

import { operativa, MODULOS } from './nube.js';
import { alCambiarLaSesion, entrarSinCuenta, quienSoy } from './sesion.js';
import { engancharEsteAparato } from './equipo.js';

const pantalla = document.getElementById('pantalla');
const pintar = (html) => { pantalla.innerHTML = html; };
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const pedido = new URLSearchParams(location.search);
const codigo = pedido.get('q');

/**
 * Saca de la dirección lo que ya se usó, y deja lo demás.
 *
 * El código del alta no puede quedar en el historial del navegador ni viajar
 * si alguien pasa el link. Pero se saca ESE, no la dirección entera: lo otro
 * que venga ahí es de quien la armó, y borrárselo es romperle algo que no era
 * nuestro.
 */
function sacarDeLaDireccion(...cuales) {
  const u = new URL(location.href);
  for (const c of cuales) u.searchParams.delete(c);
  history.replaceState(null, '', `${u.pathname}${u.search}${u.hash}`);
}

let yo = null;

function hoja(contenido) {
  pintar(`<div class="centro"><div class="hoja">${contenido}</div></div>`);
}

function sinFirebase() {
  hoja(`
    <p class="marca">Bro<i>°</i></p>
    <h2 style="margin:22px 0 12px">Falta conectar la base</h2>
    <p style="color:var(--tinta-suave)">Avisale a quien instaló la plataforma: falta completar <code>js/config.js</code>.</p>`);
}

function esperando(texto) {
  hoja(`<p class="marca">Bro<i>°</i></p><p style="color:var(--tinta-suave);margin-top:20px">${esc(texto)}</p>`);
}

function pedileElQR(porque = '') {
  hoja(`
    <p class="marca">Bro<i>°</i></p>
    <h2 style="margin:22px 0 12px">Pedile tu QR a tu encargado</h2>
    <p style="color:var(--tinta-suave)">
      Tu alta la da él desde la computadora. Apuntale con la cámara del celular al QR que te muestre
      en la pantalla, y entrás directo.
    </p>
    ${porque ? `<div class="aviso malo" style="margin-top:20px">${esc(porque)}</div>` : ''}
    <p class="al-margen" style="margin-top:22px">No hace falta que instales ni que escribas nada.</p>`);
}

// ------------------------------------------------------------------ el turno
const PANTALLAS = [
  { id: 'escanear', traer: () => import('./terminal-escanear.js').then((m) => m.pintarEscanear) },
  { id: 'cosa', traer: () => import('./terminal-cosa.js').then((m) => m.pintarCosa) },
  { id: 'cargas', traer: () => import('./terminal-cargas.js').then((m) => m.pintarCargas), modulo: 'importaciones' },
  { id: 'conteos', traer: () => import('./terminal-conteos.js').then((m) => m.pintarConteos), modulo: 'conteos' },
  { id: 'tareas', traer: () => import('./terminal-tareas.js').then((m) => m.pintarTareas), modulo: 'tareas' },
  { id: 'pedidos', traer: () => import('./terminal-pedidos.js').then((m) => m.pintarPedidos), modulo: 'pedidos' }
];

let apagarLoAnterior = null;

/** Al salir de una pantalla se la deja apagar: si no, la cámara queda prendida. */
export function alSalirDeAca(f) { apagarLoAnterior = f; }

export async function ir(donde) {
  if (apagarLoAnterior) { try { apagarLoAnterior(); } catch { /* ya estaba apagado */ } apagarLoAnterior = null; }

  const [id, ...resto] = String(donde || 'turno').split('/');
  const arg = decodeURIComponent(resto.join('/') || '');
  if (location.hash !== `#${donde}`) history.pushState(null, '', `#${donde}`);

  if (id === 'turno' || !id) { turno(); return; }
  const cual = PANTALLAS.find((p) => p.id === id);
  if (!cual || (cual.modulo && !MODULOS[cual.modulo])) { turno(); return; }

  pantalla.innerHTML = '<div class="pagina-bro"><p class="al-margen">Un segundo…</p></div>';
  try {
    const pintarla = await cual.traer();
    await pintarla(pantalla, { arg, yo });
  } catch (e) {
    // Una pantalla que no pudo abrir tiene que DECIRLO. Dejar el "Un
    // segundo…" para siempre es lo peor que le podés hacer a alguien que está
    // parado en un pasillo sin señal: no sabe si esperar o si se colgó.
    pantalla.innerHTML = `
      <header class="barra-bro">
        <button id="volver" class="boton callado chico">Volver</button>
        <span class="crece"><strong>No se pudo abrir</strong><span class="al-pie">Probá de nuevo</span></span>
      </header>
      <main class="pagina-bro">
        <div class="aviso malo">${esc(e?.message || 'Algo falló y no sé qué.')}</div>
        <button id="dnuevo" class="boton ancho" style="margin-top:18px">Probar de nuevo</button>
      </main>`;
    pantalla.querySelector('#volver').onclick = () => ir('turno');
    pantalla.querySelector('#dnuevo').onclick = () => ir(donde);
  }
}

function turno() {
  pintar(`
    <header class="barra-bro">
      <span class="numero propio">${esc(String(yo.numeroBro ?? '?'))}</span>
      <span class="crece"><strong>${esc(yo.nombre || 'Bro')}</strong><span class="al-pie">Bro<i>°</i> ${esc(yo.empresaNombre || '')}</span></span>
    </header>
    <main class="pagina-bro">
      <button id="escanear" class="boton gigante">
        <span class="icono-camara" aria-hidden="true"></span>
        Escanear
      </button>
      <p class="al-margen" style="text-align:center;margin:14px 0 22px">
        Apuntá a la etiqueta de una posición, a la de un pallet o al código de barras de un producto.
      </p>
      <label class="buscador grande">
        <input id="buscar" placeholder="O escribí un SKU, una posición o un código" enterkeyhint="search" autocomplete="off">
      </label>
      <div class="teclas">
        ${MODULOS.importaciones ? '<button class="tecla" data-ir="cargas"><strong>Cargas</strong><span>Controlar lo que llegó</span></button>' : ''}
        ${MODULOS.tareas ? '<button class="tecla" data-ir="tareas"><strong>Tareas</strong><span>Lo que hay para hacer</span></button>' : ''}
        ${MODULOS.pedidos ? '<button class="tecla" data-ir="pedidos"><strong>Pedidos</strong><span>Preparar lo que sale</span></button>' : ''}
        ${MODULOS.conteos ? '<button class="tecla" data-ir="conteos"><strong>Inventario</strong><span>Contar lo que hay</span></button>' : ''}
        <button class="tecla" data-ir="escanear"><strong>Pallets</strong><span>Escaneá la etiqueta del pallet</span></button>
      </div>
    </main>`);

  pantalla.querySelector('#escanear').onclick = () => ir('escanear');
  pantalla.querySelectorAll('[data-ir]').forEach((b) => { b.onclick = () => ir(b.dataset.ir); });

  const campo = pantalla.querySelector('#buscar');
  // Una pistola de códigos tipea y manda Enter, igual que una persona apurada.
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && campo.value.trim()) ir(`cosa/${encodeURIComponent(campo.value.trim())}`);
  });
}

// ------------------------------------------------------------------ arranque
async function arrancar(usuario) {
  // 1. Llega con el QR de su alta: se engancha este aparato a la persona.
  if (codigo) {
    try {
      await engancharEsteAparato(usuario.uid, codigo);
      // Hay que volver a preguntar quién soy, aunque el alta ya devolvió los
      // datos: ES ESA LLAMADA la que deja la firma a mano para los
      // movimientos. Sin esto, el Bro recién dado de alta no puede mover nada
      // hasta que cierre y vuelva a abrir, y el cartel que ve ("no se sabe
      // quién sos") no le dice nada.
      yo = await quienSoy(usuario.uid);
      sacarDeLaDireccion('q');
      await ir('turno');
      return;
    } catch (e) {
      pedileElQR(e.message);
      return;
    }
  }

  yo = await quienSoy(usuario.uid);
  if (!yo || yo.rol !== 'bro') { pedileElQR(); return; }

  // LA TAREA SE CIERRA CON EL TRABAJO: a partir de acá, cada movimiento que el
  // Bro escriba cierra la tarea que cumple, sin que él tenga que tildar nada.
  if (MODULOS.tareas) {
    try {
      const { vigilarElTrabajo } = await import('./tareas.js');
      vigilarElTrabajo(yo);
    } catch { /* las tareas se siguen viendo y cerrando a mano */ }
  }

  // 2. Llega con la etiqueta de un pallet o de una posición pegada en el
  //    rack: se abre eso directo, sin pasar por el menú.
  const directo = pedido.get('p') ? `cosa/${encodeURIComponent(pedido.get('p'))}`
    : pedido.get('u') ? `cosa/${encodeURIComponent(pedido.get('u'))}` : null;
  if (directo) {
    sacarDeLaDireccion('p', 'u');
    await ir(directo);
    return;
  }

  await ir(location.hash.replace('#', '') || 'turno');
}

addEventListener('popstate', () => { if (yo) ir(location.hash.replace('#', '') || 'turno'); });

if (!operativa) {
  sinFirebase();
} else {
  esperando('Un segundo…');
  alCambiarLaSesion(async (usuario) => {
    if (!usuario) {
      // La sesión anónima es el llavero de este celular. No pide nada a nadie:
      // un operario de depósito no tiene casilla de la empresa, y pedirle una
      // frena el alta justo cuando está parado en el pasillo.
      try {
        await entrarSinCuenta();
      } catch {
        pedileElQR('No se pudo conectar. Fijate que el celular tenga señal y probá de nuevo.');
      }
      return;
    }
    await arrancar(usuario);
  });
}
