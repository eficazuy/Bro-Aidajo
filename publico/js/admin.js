// El tablero del admin. Es para la PC del que dirige la operación.

import { operativa, MODULOS } from './nube.js';
import { alCambiarLaSesion, entrarConCorreo, pedirContraseniaNueva, quienSoy, salir } from './sesion.js';

const pantalla = document.getElementById('pantalla');
const pintar = (html) => { pantalla.innerHTML = html; };
const $ = (sel) => pantalla.querySelector(sel);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let yo = null;

// ------------------------------------------------------- falta configurar
function sinFirebase() {
  pintar(`
    <div class="centro"><div class="hoja">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <h2 style="margin:22px 0 12px">Falta conectar la base</h2>
      <p class="al-pie" style="color:var(--tinta-suave)">
        Abrí <code>js/config.js</code> y poné ahí los datos del proyecto de Firebase de este cliente.
        Es el único archivo que cambia entre un cliente y otro.
      </p>
      <p class="al-margen" style="margin-top:18px">
        Mientras diga PONER, la plataforma arranca y avisa, en vez de romperse con un error que nadie entiende.
      </p>
    </div></div>`);
}

// ----------------------------------------------------------------- la puerta
function puerta(mensaje = '') {
  pintar(`
    <div class="centro"><div class="hoja">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <h2 style="margin:22px 0 24px">Entrá a tu depósito</h2>
      <label class="campo"><span>Correo</span><input id="correo" type="email" autocomplete="username" inputmode="email"></label>
      <label class="campo"><span>Contraseña</span><input id="clave" type="password" autocomplete="current-password"></label>
      <div id="dicho" class="aviso ${/no coinciden|no se pudo/i.test(mensaje) ? 'malo' : ''}" ${mensaje ? '' : 'hidden'}>${esc(mensaje)}</div>
      <button id="entrar" class="boton ancho" style="margin-top:18px">Entrar</button>
      <button id="olvide" class="boton callado ancho" style="margin-top:12px">Me olvidé la contraseña</button>
      <p class="al-margen" style="margin-top:22px">
        Las cuentas las da Sofisticado. Acá no se crean cuentas solas.
      </p>
    </div></div>`);

  const intentar = async () => {
    const b = $('#entrar');
    b.disabled = true;
    b.textContent = 'Entrando…';
    const r = await entrarConCorreo($('#correo').value, $('#clave').value);
    if (!r.bien) puerta(r.porque);
  };
  $('#entrar').onclick = intentar;
  $('#clave').onkeydown = (e) => { if (e.key === 'Enter') intentar(); };
  $('#olvide').onclick = async () => {
    const correo = $('#correo').value.trim();
    if (!correo) { puerta('Escribí tu correo y volvé a tocar.'); return; }
    puerta(await pedirContraseniaNueva(correo));
  };
}

function noEsTuPantalla() {
  pintar(`
    <div class="centro"><div class="hoja">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <h2 style="margin:22px 0 12px">Esta pantalla es la del encargado de la operación</h2>
      <p style="color:var(--tinta-suave)">Si trabajás en el depósito, tu pantalla es la del celular: pedile a tu encargado que te muestre tu QR.</p>
      <button id="salir" class="boton callado ancho" style="margin-top:22px">Salir</button>
    </div></div>`);
  $('#salir').onclick = () => salir();
}

// ----------------------------------------------------------------- el tablero
// Las pantallas se cargan recién cuando se tocan: así el día que haya doce, la
// primera sigue abriendo igual de rápido.
const TODAS = [
  { id: 'hoy', nombre: 'Hoy', traer: () => import('./pantalla-tablero.js').then((m) => m.pintarTablero) },
  { id: 'equipo', nombre: 'Equipo', traer: () => import('./pantalla-equipo.js').then((m) => m.pintarEquipo) },
  { id: 'productos', nombre: 'Productos', traer: () => import('./pantalla-productos.js').then((m) => m.pintarProductos) },
  { id: 'ubicaciones', nombre: 'Posiciones', traer: () => import('./pantalla-ubicaciones.js').then((m) => m.pintarUbicaciones) },
  { id: 'stock', nombre: 'Lo que hay', traer: () => import('./pantalla-existencias.js').then((m) => m.pintarExistencias) },
  { id: 'pallets', nombre: 'Pallets', traer: () => import('./pantalla-pallets.js').then((m) => m.pintarPallets) },
  { id: 'cargas', nombre: 'Cargas', traer: () => import('./pantalla-importaciones.js').then((m) => m.pintarImportaciones), modulo: 'importaciones' },
  { id: 'conteos', nombre: 'Inventarios', traer: () => import('./pantalla-conteos.js').then((m) => m.pintarConteos), modulo: 'conteos' },
  { id: 'tareas', nombre: 'Tareas', traer: () => import('./pantalla-tareas.js').then((m) => m.pintarTareas), modulo: 'tareas' },
  { id: 'clientes', nombre: 'Clientes', traer: () => import('./pantalla-clientes.js').then((m) => m.pintarClientes), modulo: 'pedidos' },
  { id: 'pedidos', nombre: 'Pedidos', traer: () => import('./pantalla-pedidos.js').then((m) => m.pintarPedidos), modulo: 'pedidos' },
  { id: 'libro', nombre: 'El libro', traer: () => import('./pantalla-libro.js').then((m) => m.pintarLibro) }
];

/**
 * UN MÓDULO APAGADO NO EXISTE: no aparece en la navegación, no se puede llegar
 * a su pantalla escribiendo el hash, y su archivo ni siquiera se descarga. Es
 * la palanca con la que se arma cada clon, así que esconder el botón no
 * alcanzaría: lo que no está prendido, no está.
 */
const PANTALLAS = TODAS.filter((p) => !p.modulo || MODULOS[p.modulo]);

async function tablero() {
  pintar(`
    <header class="barra">
      <p class="marca">Bro<i>\u00b0</i> Aidajo</p>
      <nav class="nav">${PANTALLAS.map((p) => `<button data-ir="${p.id}">${p.nombre}</button>`).join('')}</nav>
      <span class="crece"></span>
      <span class="al-margen">${esc(yo.nombre || 'Encargado')}</span>
      <button id="salir" class="boton callado">Salir</button>
    </header>
    <div id="rechazado" class="aviso malo" style="margin:0 24px" hidden></div>
    <main class="pagina" id="donde"></main>`);

  // Lo que el teléfono guardó y el servidor después rechazó no puede quedar en
  // silencio: el que lo hizo se fue a seguir trabajando creyendo que estaba.
  const { alFallarUnaEscritura } = await import('./stock.js');
  alFallarUnaEscritura((e, mov) => {
    const d = $('#rechazado');
    if (!d) return;
    d.textContent = `El servidor rechazó un movimiento de ${mov?.sku || 'un producto'}: ${e?.message || 'no dijo por qué'}. No quedó guardado.`;
    d.hidden = false;
  });

  // El encargado también mueve mercadería desde su pantalla, y una tarea que
  // él mismo cumple se cierra igual: es trabajo hecho, lo haya hecho quien lo
  // haya hecho.
  if (MODULOS.tareas) {
    try {
      const { vigilarElTrabajo } = await import('./tareas.js');
      vigilarElTrabajo(yo);
    } catch { /* las tareas se siguen viendo y cerrando a mano */ }
  }

  $('#salir').onclick = () => salir();
  pantalla.querySelectorAll('[data-ir]').forEach((b) => { b.onclick = () => ir(b.dataset.ir); });
  await ir(location.hash.replace('#', '') || 'hoy');
}

let soltarLoAnterior = null;

async function ir(id) {
  // Una pantalla que mira algo en vivo lo tiene que soltar al irse: si no, el
  // tablero sigue escuchando por detrás de todas las que se abran después.
  if (soltarLoAnterior) { try { soltarLoAnterior(); } catch { /* ya estaba suelto */ } soltarLoAnterior = null; }

  const cual = PANTALLAS.find((p) => p.id === id) || PANTALLAS[0];
  location.hash = cual.id;
  pantalla.querySelectorAll('[data-ir]').forEach((b) => {
    b.setAttribute('aria-current', String(b.dataset.ir === cual.id));
  });
  // CADA PANTALLA SE DIBUJA EN SU PROPIO LIENZO.
  //
  // Antes todas escribían adentro del mismo <main>. Una acción que termina
  // tarde -borrar un pallet, guardar algo- vuelve a dibujar su pantalla
  // cuando el await le contesta, y si para entonces la persona ya se fue a
  // otra, la vieja se dibuja ENCIMA de la nueva: quedás en Cargas viendo
  // Pallets, o peor, viendo una pantalla que no responde porque sus botones
  // son de otra. Con un lienzo nuevo por visita, la que llega tarde escribe
  // en un div que ya no está en la página y no molesta a nadie.
  const main = $('#donde');
  main.innerHTML = '<p class="al-margen">Un segundo\u2026</p>';
  const donde = document.createElement('div');
  const pintarla = await cual.traer();
  // Si mientras cargaba el archivo la persona se fue a otra pantalla, ésta ya
  // no va: dibujarla sería pisar la que eligió después.
  if (location.hash.replace('#', '') !== cual.id) return;
  main.innerHTML = '';
  main.appendChild(donde);
  const soltar = await pintarla(donde);
  if (typeof soltar === 'function') soltarLoAnterior = soltar;
}

// ------------------------------------------------------------------ arranque
if (!operativa) {
  sinFirebase();
} else {
  alCambiarLaSesion(async (usuario) => {
    if (!usuario) { yo = null; puerta(); return; }
    yo = await quienSoy(usuario.uid);
    if (!yo || yo.rol !== 'admin') { noEsTuPantalla(); return; }
    await tablero();
  });
}
