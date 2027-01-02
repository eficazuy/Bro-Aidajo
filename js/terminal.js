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
import { AMBIENTES, ambientePuesto, ponerAmbiente, fotoDe } from './ambiente.js';
import { relojEnVivo, saludo } from './reloj.js';

// El ambiente se aplica ANTES de pintar nada: si no, la app abre un segundo
// con los colores de otro tema y parpadea.
ponerAmbiente(ambientePuesto());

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
  { id: 'pedidos', traer: () => import('./terminal-pedidos.js').then((m) => m.pintarPedidos), modulo: 'pedidos' },
  { id: 'bultos', traer: () => import('./terminal-bultos.js').then((m) => m.pintarBultos), modulo: 'packing' },
  { id: 'recreo', traer: () => import('./terminal-recreo.js').then((m) => m.pintarRecreo) }
];

let apagarLoAnterior = null;

/** Al salir de una pantalla se la deja apagar: si no, la cámara queda prendida. */
export function alSalirDeAca(f) { apagarLoAnterior = f; }

export async function ir(donde) {
  if (apagarLoAnterior) { try { apagarLoAnterior(); } catch { /* ya estaba apagado */ } apagarLoAnterior = null; }

  const [id, ...resto] = String(donde || 'turno').split('/');
  const arg = decodeURIComponent(resto.join('/') || '');
  if (location.hash !== `#${donde}`) history.pushState(null, '', `#${donde}`);

  if (id === 'portada') { portada(); return; }
  if (id === 'aprender') { aprender(); return; }
  if (id === 'turno' || !id) { turno(); return; }
  const cual = PANTALLAS.find((p) => p.id === id);
  if (!cual || (cual.modulo && !MODULOS[cual.modulo])) { turno(); return; }

  pantalla.innerHTML = '<div class="pagina-bro"><p class="al-margen">Un segundo…</p></div>';
  try {
    const pintarla = await cual.traer();
    await pintarla(pantalla, { arg, yo });
    ponerLaBarra(id);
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

/**
 * LA PORTADA.
 *
 * Abre con la foto de su ambiente, el logotipo y una frase. Es lo primero que
 * ve el que recién empieza, y le dice de qué se trata esto antes de pedirle
 * nada. Acá elige su ambiente, que es lo único de la plataforma que es suyo y
 * de nadie más, y de acá entra al turno.
 */
/**
 * Sus puntos de hoy, al lado de su nombre.
 *
 * Sólo aparece si hizo algo. Un "0 puntos" arriba de todo, apenas abre la app a
 * las seis de la mañana, no informa nada y suena a reproche; y el que usa el
 * terminal sin haber movido nada todavía no tiene por qué empezar el día
 * debiendo. Si el libro no se puede leer, no se dibuja: null no es cero.
 *
 * Va acá y no en una pantalla propia a propósito. El puntaje no es un lugar
 * adonde ir: es algo que se mira de reojo mientras se trabaja.
 */
async function misPuntos(donde) {
  if (!donde) return;
  try {
    const { movimientosDeHoy } = await import('./stock.js');
    const { puntosDe } = await import('./puntaje.js');
    const { misLineasContadasDeHoy } = await import('./conteos.js');
    const [movs, lineas] = await Promise.all([
      movimientosDeHoy(), misLineasContadasDeHoy(yo.uid).catch(() => [])
    ]);
    const puntos = puntosDe(movs, yo.uid, lineas);
    if (puntos > 0) donde.textContent = `${puntos} pts hoy`;
  } catch (e) { /* sin libro no hay puntaje, y no pasa nada */ }
}

function portada() {
  const puesto = ambientePuesto();
  pintar(`
    <div class="portada">
      <div class="foto"></div><div class="velo"></div>
      <div class="firma-sofisticado">Sofisticado</div>
      <div class="centro-portada">
        <div class="logotipo">Bro<i>°</i></div>
        <p class="frase">El compañero que sabe dónde está cada pallet.</p>
        <div class="ambientes">
          ${AMBIENTES.slice(0, 4).map((a) => `
            <button class="ambiente" data-ambiente="${a.id}" aria-pressed="${a.id === puesto}" aria-label="Ambiente ${esc(a.nombre)}">
              <img src="${fotoDe(a.id)}" alt=""><span>${esc(a.nombre)}</span>
            </button>`).join('')}
        </div>
        <button id="entrar-al-turno" class="boton ancho">Entrar al turno</button>
        <div class="accesos">
          <button data-ir="recreo">Recreo</button>
          <button id="aprender">Aprender Bro°</button>
        </div>
      </div>
    </div>`);

  pantalla.querySelectorAll('[data-ambiente]').forEach((b) => {
    b.onclick = () => { ponerAmbiente(b.dataset.ambiente); portada(); };
  });
  pantalla.querySelector('#entrar-al-turno').onclick = () => ir('turno');
  pantalla.querySelector('[data-ir="recreo"]').onclick = () => ir('recreo');
  pantalla.querySelector('#aprender').onclick = () => ir('aprender');
}

/** La barra de abajo, igual en todas las pantallas del turno. */
function barraAbajo(puesta) {
  const ojo = (id, titulo, dibujo) => `
    <button data-abajo="${id}" aria-current="${puesta === id}">${dibujo}${titulo}</button>`;
  return `
    <nav class="barra-abajo">
      ${ojo('turno', 'Hoy', '<svg viewBox="0 0 24 24"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg>')}
      ${ojo('escanear', 'Escanear', '<svg viewBox="0 0 24 24"><path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3"/><path d="M8 12h8"/></svg>')}
      ${MODULOS.tareas ? ojo('tareas', 'Tareas', '<svg viewBox="0 0 24 24"><path d="M9 11l2 2 5-5"/><rect x="4" y="3" width="16" height="18" rx="2"/></svg>') : ''}
      ${ojo('recreo', 'Recreo', '<span class="disco"><i></i></span>')}
    </nav>`;
}

function engancharBarra() {
  pantalla.querySelectorAll('[data-abajo]').forEach((b) => { b.onclick = () => ir(b.dataset.abajo); });
}

/**
 * La barra de abajo va en TODAS las pantallas del turno, no sólo en la
 * primera. Sin ella, el que entró a Cargas y no encontró nada tiene un solo
 * camino de vuelta -el botón Volver, arriba a la izquierda, donde el pulgar
 * no llega-, y las otras pantallas quedan a dos toques en vez de uno.
 *
 * Se pone acá y no en cada archivo: una pantalla nueva la hereda sin que nadie
 * se acuerde de agregársela.
 */
function ponerLaBarra(id) {
  if (pantalla.querySelector('.barra-abajo')) return;
  const main = pantalla.querySelector('.pagina-bro');
  if (main) main.classList.add('con-barra-abajo');
  pantalla.insertAdjacentHTML('beforeend', barraAbajo(id));
  engancharBarra();
}

function turno() {
  pintar(`
    <header class="tapa-bro">
      <div class="foto"></div><div class="velo"></div>
      <div class="adentro">
        <div class="fila1">
          <button class="chapa" id="ala-portada">
            <span class="numero propio">${esc(String(yo.numeroBro ?? '?'))}</span>
            <span>${esc(yo.nombre || 'Bro')}<em id="mis-puntos"></em></span>
          </button>
          <div class="reloj" id="reloj"></div>
        </div>
        <div class="saludo">
          <h1>${esc(saludo())}, ${esc((yo.nombre || 'Bro').split(' ')[0])}</h1>
          <p id="resumen">Mirando si tenés algo para hacer…</p>
        </div>
      </div>
    </header>
    <main class="pagina-bro con-barra-abajo">
      <div id="primero"></div>
      <button id="escanear" class="boton gigante" style="margin-top:14px">
        <span class="icono-camara" aria-hidden="true"></span>
        Escanear
      </button>
      <p class="al-margen" style="text-align:center;margin:12px 0 4px">
        Apuntá a la etiqueta de un rack, a la de un pallet o al código de barras de una caja.
        La app te dice qué es.
      </p>
      <div class="teclas de-a-dos">
        <button class="tecla" data-ir="escanear">
          <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="7" rx="1"/><rect x="3" y="13" width="18" height="7" rx="1"/></svg>
          <strong>Pallets</strong><span>Escaneá su etiqueta</span></button>
        ${MODULOS.importaciones ? `<button class="tecla" data-ir="cargas">
          <svg viewBox="0 0 24 24"><path d="M3 7h13v10H3z"/><path d="M16 10h3l2 3v4h-5z"/><circle cx="7" cy="19" r="1.6"/><circle cx="18" cy="19" r="1.6"/></svg>
          <strong>Cargas</strong><span>Controlar lo que llegó</span></button>` : ''}
        ${MODULOS.conteos ? `<button class="tecla" data-ir="conteos">
          <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>
          <strong>Contar</strong><span>El inventario de hoy</span></button>` : ''}
        ${MODULOS.pedidos ? `<button class="tecla" data-ir="pedidos">
          <svg viewBox="0 0 24 24"><path d="M6 2h12l2 6H4z"/><path d="M5 8v12h14V8"/><path d="M10 12h4"/></svg>
          <strong>Pedidos</strong><span>Preparar lo que sale</span></button>` : ''}
        ${MODULOS.packing ? `<button class="tecla" data-ir="bultos">
          <svg viewBox="0 0 24 24"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4"/><path d="M12 11v10"/></svg>
          <strong>Bultos</strong><span>Embalar y despachar</span></button>` : ''}
        ${MODULOS.tareas ? `<button class="tecla" data-ir="tareas">
          <svg viewBox="0 0 24 24"><path d="M9 11l2 2 5-5"/><rect x="4" y="3" width="16" height="18" rx="2"/></svg>
          <strong>Tareas</strong><span>Lo que hay para hacer</span></button>` : ''}
      </div>
      <label class="buscador grande" style="margin-top:13px">
        <input id="buscar" placeholder="O escribí un SKU, una posición o un código" enterkeyhint="search" autocomplete="off">
      </label>
      <button class="ayuda" id="aprender">
        <span class="i">?</span>
        <span><b>¿No sabés qué hacer?</b><small>Tocá acá y te lo cuento en tres pasos.</small></span>
      </button>
    </main>
    ${barraAbajo('turno')}`);

  pantalla.querySelectorAll('[data-ir]').forEach((b) => { b.onclick = () => ir(b.dataset.ir); });
  pantalla.querySelector('#escanear').onclick = () => ir('escanear');
  pantalla.querySelector('#ala-portada').onclick = () => ir('portada');
  misPuntos(pantalla.querySelector('#mis-puntos'));
  pantalla.querySelector('#aprender').onclick = () => ir('aprender');
  engancharBarra();
  const pararElReloj = relojEnVivo(pantalla.querySelector('#reloj'), { corto: true });
  alSalirDeAca(pararElReloj);

  const campo = pantalla.querySelector('#buscar');
  // Una pistola de códigos tipea y manda Enter, igual que una persona apurada.
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && campo.value.trim()) ir(`cosa/${encodeURIComponent(campo.value.trim())}`);
  });

  loPrimero();
}

/**
 * LO PRIMERO: la única cosa que hay que hacer ahora.
 *
 * El que recién entra no sabe por dónde empezar, y una pantalla con seis
 * botones iguales no se lo dice. Esto va a buscar qué hay pendiente y lo pone
 * arriba de todo con un botón grande. Si no hay nada, lo dice y listo: nada de
 * inventar trabajo.
 */
async function loPrimero() {
  const donde = pantalla.querySelector('#primero');
  const resumen = pantalla.querySelector('#resumen');
  if (!donde) return;

  const poner = (rotulo, titulo, dato, aDonde, boton) => {
    if (!pantalla.contains(donde)) return;
    donde.innerHTML = `
      <div class="lo-primero">
        <div class="rotulo">${esc(rotulo)}</div>
        <h2>${esc(titulo)}</h2>
        <div class="dato">${esc(dato)}</div>
        <button id="dale" class="boton ancho" style="margin-top:16px">${esc(boton)}</button>
      </div>`;
    donde.querySelector('#dale').onclick = () => ir(aDonde);
  };

  try {
    if (MODULOS.tareas) {
      const { misTareasAbiertas, TIPOS_DE_TAREA } = await import('./tareas.js');
      const mias = await misTareasAbiertas(yo.numeroBro);
      if (mias.length) {
        const t = mias[0];
        if (resumen) {
          resumen.textContent = mias.length === 1
            ? 'Tenés una cosa para hacer ahora.'
            : `Tenés ${mias.length} cosas para hacer.`;
        }
        poner('Lo primero', t.instruccion || TIPOS_DE_TAREA[t.tipo] || 'Una tarea',
          [t.ref?.ubicacion, t.ref?.palletId, t.ref?.sku].filter(Boolean).join(' · ') || 'Te la mandó la oficina',
          'tareas', 'Ver la tarea');
        return;
      }
    }
    if (MODULOS.importaciones) {
      const { listarCargas } = await import('./importaciones.js');
      const esperando = (await listarCargas({ paraBro: yo.numeroBro }))
        .filter((c) => c.estado === 'anunciada' || c.estado === 'en control');
      if (esperando.length) {
        const c = esperando[0];
        const nombre = c.referencia?.remito ? `el remito ${c.referencia.remito}`
          : c.referencia?.contenedor ? `el contenedor ${c.referencia.contenedor}`
          : c.referencia?.factura ? `la factura ${c.referencia.factura}` : 'la carga';
        if (resumen) resumen.textContent = 'Hay una carga esperando que la controles.';
        poner('Lo primero', `Controlar ${nombre}`,
          [c.proveedor, c.estado === 'en control' ? 'ya empezada' : 'todavía sin empezar'].filter(Boolean).join(' · '),
          'cargas', 'Escanear y contar');
        return;
      }
    }
    if (resumen) resumen.textContent = 'No hay nada esperándote. Escaneá lo que tengas adelante.';
    donde.innerHTML = '';
  } catch {
    // Sin señal no se sabe qué hay pendiente, y eso no es una falla: el resto
    // de la pantalla sirve igual. Mejor callarse que mentir con un cero.
    if (resumen) resumen.textContent = 'Sin señal todavía. Podés escanear igual.';
    donde.innerHTML = '';
  }
}

/**
 * APRENDER BRO°, en tres pasos.
 *
 * El que empieza en un depósito sabe de mercadería, no de software, y la
 * primera media hora con una app nueva la pasa sin tocar nada por miedo a
 * romper algo. Esto le dice las tres cosas que necesita y se va.
 */
function aprender() {
  const paso = (n, titulo, texto) => `
    <div class="tecla" style="display:flex;gap:14px;align-items:flex-start;text-align:left">
      <span class="numero propio" aria-hidden="true">${n}</span>
      <span><strong style="display:block">${esc(titulo)}</strong>
      <span style="display:block;margin-top:4px">${esc(texto)}</span></span>
    </div>`;
  pintar(`
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>Aprender Bro<i>°</i></strong><span class="al-pie">Tres cosas y listo</span></span>
    </header>
    <main class="pagina-bro con-barra-abajo">
      <div class="teclas">
        ${paso(1, 'Apuntá con la cámara', 'A la etiqueta de un rack, a la de un pallet o al código de barras de una caja. La app te dice qué es y qué podés hacer con eso. No elijas nada antes: escaneá.')}
        ${paso(2, 'Lo que tocás queda guardado', 'Aunque no haya señal en el fondo del depósito. Cuando el celular agarre, sube solo. No hace falta que esperes mirando la pantalla.')}
        ${paso(3, 'No se cierra nada a mano', 'La tarea se cierra cuando hacés el trabajo. Si bajaste las cajas, ya está: no tenés que tildar nada ni avisarle a nadie.')}
      </div>
      <p class="al-margen" style="margin-top:20px">
        Si algo no te cierra, preguntale a tu encargado: él ve en la computadora todo lo que vos hacés acá,
        con tu nombre y la hora. No es para controlarte: es para que, cuando falte algo, nadie tenga que adivinar.
      </p>
    </main>
    ${barraAbajo('')}`);
  pantalla.querySelector('#volver').onclick = () => ir('turno');
  engancharBarra();
}

// ------------------------------------------------------------------ arranque
/**
 * LOS AVISOS Y EL CIERRE DE TAREAS, que valen para los DOS caminos de entrada.
 *
 * Estaban sueltos adentro de `arrancar`, después del camino del QR, que vuelve
 * antes de llegar. O sea que al Bro recién dado de alta -que es como entra
 * siempre la primera vez- no le funcionaba ninguna de las tres cosas hasta que
 * cerraba la app y la volvía a abrir: no veía que algo no había quedado
 * guardado, no veía que algo faltaba confirmar, y sus tareas no se le cerraban
 * solas con el trabajo. Lo encontró el banco de los pendientes.
 */
async function engancharLosAvisos() {
  // LO QUE LA BASE RECHAZA SE DICE, Y QUEDA HASTA QUE ALGUIEN LO CIERRE. El
  // que trabajó sin señal ya está en otro pasillo: si no se entera, cree que
  // movió un pallet que sigue donde estaba.
  // GUARDADO EN EL TELÉFONO, FALTA CONFIRMAR. No es un error: el trabajo está
  // hecho. Se dice en voz baja -una franja, sin vibrar y sin botón- y se va
  // sola cuando el servidor confirma. Lo que no puede pasar es que el Bro se
  // vaya del rack creyendo que el encargado ya lo ve.
  const { alQuedarPendiente } = await import('./stock.js');
  alQuedarPendiente((que, listo) => {
    let franja = document.querySelector('.pendiente');
    if (!franja) {
      franja = document.createElement('div');
      franja.className = 'pendiente';
      franja.setAttribute('role', 'status');
      document.body.appendChild(franja);
    }
    franja.dataset.cuantos = String(Number(franja.dataset.cuantos || 0) + 1);
    const deQue = que?.palletId || que?.hacia?.pallet || que?.sku || '';
    franja.textContent = franja.dataset.cuantos === '1'
      ? `Guardado en el teléfono, falta confirmar${deQue ? `: ${deQue}` : ''}`
      : `Guardado en el teléfono, falta confirmar: ${franja.dataset.cuantos} cosas`;
    const menos = () => {
      const quedan = Number(franja.dataset.cuantos || 1) - 1;
      franja.dataset.cuantos = String(quedan);
      if (quedan <= 0) franja.remove();
      else franja.textContent = quedan === 1
        ? 'Guardado en el teléfono, falta confirmar'
        : `Guardado en el teléfono, falta confirmar: ${quedan} cosas`;
    };
    // Si falló, se va igual: de eso avisa el cartel de "no quedó guardado",
    // que es otra cosa y se dice fuerte.
    listo.then(menos, menos);
  });

  const { alFallarUnaEscritura } = await import('./stock.js');
  alFallarUnaEscritura((e, que) => {
    const caja = document.createElement('div');
    caja.className = 'rechazo';
    caja.setAttribute('role', 'alert');
    const dicho = document.createElement('p');
    const deQue = que?.palletId || que?.sku || 'algo que hiciste';
    const porque = /permission|insufficient/i.test(String(e?.message || ''))
      ? 'otra persona lo tocó antes, o esa posición se está contando.' : (e?.message || 'no dijo por qué');
    dicho.innerHTML = '<strong>No quedó guardado</strong>';
    dicho.append(` ${deQue}: ${porque} Fijate cómo está ahora antes de seguir.`);
    const boton = document.createElement('button');
    boton.className = 'boton chico';
    boton.textContent = 'Entendido';
    boton.onclick = () => caja.remove();
    caja.append(dicho, boton);
    document.body.appendChild(caja);
    navigator.vibrate?.([120, 80, 120]);
  });

  // LA TAREA SE CIERRA CON EL TRABAJO: a partir de acá, cada movimiento que el
  // Bro escriba cierra la tarea que cumple, sin que él tenga que tildar nada.
  if (MODULOS.tareas) {
    try {
      const { vigilarElTrabajo } = await import('./tareas.js');
      vigilarElTrabajo(yo);
    } catch { /* las tareas se siguen viendo y cerrando a mano */ }
  }
}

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
      await engancharLosAvisos();
      await ir('turno');
      return;
    } catch (e) {
      pedileElQR(e.message);
      return;
    }
  }

  yo = await quienSoy(usuario.uid);
  if (!yo || yo.rol !== 'bro') { pedileElQR(); return; }

  await engancharLosAvisos();

  // 2. Llega con la etiqueta de un pallet o de una posición pegada en el
  //    rack: se abre eso directo, sin pasar por el menú.
  //    La etiqueta de un BULTO abre el control de salida, no el bulto: quien
  //    escanea una caja está parado en la puerta con el camión esperando, y lo
  //    que necesita es la cámara prendida para las otras tres, no la ficha de
  //    ésta. El primer escaneo ya cuenta como pasado.
  const directo = pedido.get('p') ? `cosa/${encodeURIComponent(pedido.get('p'))}`
    : pedido.get('u') ? `cosa/${encodeURIComponent(pedido.get('u'))}`
      : pedido.get('b') ? `bultos/puerta/${encodeURIComponent(pedido.get('b'))}` : null;
  if (directo) {
    sacarDeLaDireccion('p', 'u', 'b');
    await ir(directo);
    return;
  }

  // ABRE POR LA PORTADA. El que viene con el QR de su alta o con una etiqueta
  // escaneada ya pasó por acá arriba y entró derecho a lo suyo: a éste, que
  // abrió la app porque sí, se le muestra de qué se trata y se le deja elegir
  // su ambiente antes de entrar.
  await ir(location.hash.replace('#', '') || 'portada');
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
