// El tablero del admin. Es para la PC del que dirige la operación.

import { operativa, MODULOS } from './nube.js';
import { alCambiarLaSesion, entrarConCorreo, pedirContraseniaNueva, quienSoy, salir } from './sesion.js';
import { relojEnVivo } from './reloj.js';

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
//
// La plataforma abre con una foto del depósito, el logotipo y una frase. No es
// adorno: el que entra todos los días a las siete de la mañana merece abrir
// algo que se parezca a su trabajo y no a una pantalla de sistema. La entrada
// va sobre la foto, a un lado, y no en el medio de la nada.
function puerta(mensaje = '') {
  pintar(`
    <div class="portada-pc">
      <div class="foto"></div><div class="velo"></div>
      <div class="adentro">
        <div class="firma-sofisticado">Sofisticado</div>
        <div class="centro-portada">
          <div class="logotipo">Bro<i>°</i><small>Aidajo</small></div>
          <p class="frase">Todo lo que pasa en el depósito, contado por quien lo hizo.</p>
        </div>
        <div class="abajo">
          <p class="al-margen">
            Una herramienta de Sofisticado · sofisticado.uy<br>
            Las cuentas las da Sofisticado: acá no se crean cuentas solas.
          </p>
          <div class="hoja entrada">
            <label class="campo"><span>Tu correo</span><input id="correo" type="email" autocomplete="username" inputmode="email"></label>
            <label class="campo"><span>Tu contraseña</span><input id="clave" type="password" autocomplete="current-password"></label>
            <div id="dicho" class="aviso ${/no coinciden|no se pudo/i.test(mensaje) ? 'malo' : ''}" ${mensaje ? '' : 'hidden'}>${esc(mensaje)}</div>
            <button id="entrar" class="boton ancho" style="margin-top:16px">Entrar</button>
            <button id="olvide" class="boton callado ancho" style="margin-top:10px">Me olvidé la contraseña</button>
          </div>
        </div>
      </div>
    </div>`);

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
// Los grupos no son un adorno de menú: son cómo se piensa un depósito. Primero
// la mercadería -dónde está y qué entra-, después el trabajo -quién hace qué-,
// y al final la gente y lo que sale. Doce botones en fila no dicen nada; estos
// mismos doce, agrupados, se leen sin buscar.
// Cada pantalla tiene su foto detrás. No es decoración: cambiar de módulo se
// SIENTE, como se siente pasar del muelle al racking, y el encargado sabe
// dónde está parado antes de leer un título. Va atrás de todo y bajo un velo
// casi opaco, porque lo que se tiene que leer son los números.
const FONDOS = {
  hoy: 'img/temas/autoelevador.webp',
  productos: 'img/temas/carga.webp',
  ubicaciones: 'img/pallets/rack.webp',
  stock: 'img/pallets/cargado.webp',
  pallets: 'img/pallets/parcial.webp',
  // El camión que llega por la ruta: eso es una carga antes de ser una carga.
  cargas: 'img/temas/california.webp',
  tareas: 'img/temas/celeste.webp',
  conteos: 'img/temas/conteo.webp',
  equipo: 'img/temas/costa.webp',
  clientes: 'img/temas/islas.webp',
  pedidos: 'img/pallets/vacio.webp',
  libro: 'img/temas/noche.webp'
};

// Dos capas que se cruzan: la que entra aparece mientras la que estaba se va.
// Con una sola, el cambio sería un parpadeo.
let capaEncima = 0;
function ponerFondo(id) {
  const capas = pantalla.querySelectorAll('.fondo .capa');
  if (capas.length !== 2) return;
  const foto = FONDOS[id] || FONDOS.hoy;
  const entra = capas[capaEncima];
  const sale = capas[capaEncima ? 0 : 1];
  if (entra.dataset.foto === foto) return;
  entra.style.backgroundImage = `url('${foto}')`;
  entra.dataset.foto = foto;
  entra.style.opacity = '1';
  sale.style.opacity = '0';
  capaEncima = capaEncima ? 0 : 1;
}

const DIBUJOS = {
  hoy: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  productos: '<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/>',
  ubicaciones: '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>',
  stock: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M3 11h18"/>',
  pallets: '<rect x="3" y="4" width="18" height="7" rx="1"/><rect x="3" y="13" width="18" height="7" rx="1"/>',
  cargas: '<path d="M3 7h13v10H3z"/><path d="M16 10h3l2 3v4h-5z"/><circle cx="7" cy="19" r="1.6"/><circle cx="18" cy="19" r="1.6"/>',
  tareas: '<path d="M9 11l2 2 5-5"/><rect x="4" y="3" width="16" height="18" rx="2"/>',
  conteos: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  equipo: '<circle cx="12" cy="8" r="3.4"/><path d="M5 20c1.2-3.6 4-5 7-5s5.8 1.4 7 5"/>',
  clientes: '<path d="M4 20V7l8-4 8 4v13"/><path d="M9 20v-5h6v5"/><path d="M9 10h.01M15 10h.01"/>',
  pedidos: '<path d="M6 2h12l2 6H4z"/><path d="M5 8v12h14V8"/><path d="M10 12h4"/>',
  picking: '<path d="M4 4v16M20 4v16M4 10h16M4 17h16"/><path d="M12 12v3"/><path d="M8 4h8v4H8z"/>',
  ajustes: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  libro: '<path d="M4 4h7v16H4z"/><path d="M13 4h7v16h-7z"/>'
};

const TODAS = [
  { id: 'hoy', grupo: 'Hoy', nombre: 'El depósito', traer: () => import('./pantalla-tablero.js').then((m) => m.pintarTablero) },
  { id: 'productos', grupo: 'La mercadería', nombre: 'Productos', traer: () => import('./pantalla-productos.js').then((m) => m.pintarProductos) },
  { id: 'ubicaciones', grupo: 'La mercadería', nombre: 'Posiciones', traer: () => import('./pantalla-ubicaciones.js').then((m) => m.pintarUbicaciones) },
  { id: 'stock', grupo: 'La mercadería', nombre: 'Lo que hay', traer: () => import('./pantalla-existencias.js').then((m) => m.pintarExistencias) },
  { id: 'pallets', grupo: 'La mercadería', nombre: 'Pallets', traer: () => import('./pantalla-pallets.js').then((m) => m.pintarPallets) },
  { id: 'cargas', grupo: 'La mercadería', nombre: 'Cargas', traer: () => import('./pantalla-importaciones.js').then((m) => m.pintarImportaciones), modulo: 'importaciones' },
  // Va con la mercadería y no con el trabajo: la pregunta que contesta es qué
  // hueco se queda vacío, no quién hace qué. Las tareas que salen de ahí
  // aparecen en Tareas, como todas.
  { id: 'picking', grupo: 'La mercadería', nombre: 'Huecos de picking', traer: () => import('./pantalla-picking.js').then((m) => m.pintarPicking), modulo: 'picking' },
  { id: 'ajustes', grupo: 'El trabajo', nombre: 'Ajustes', traer: () => import('./pantalla-ajustes.js').then((m) => m.pintarAjustes) },
  { id: 'tareas', grupo: 'El trabajo', nombre: 'Tareas', traer: () => import('./pantalla-tareas.js').then((m) => m.pintarTareas), modulo: 'tareas' },
  { id: 'conteos', grupo: 'El trabajo', nombre: 'Inventarios', traer: () => import('./pantalla-conteos.js').then((m) => m.pintarConteos), modulo: 'conteos' },
  { id: 'equipo', grupo: 'El trabajo', nombre: 'Equipo', traer: () => import('./pantalla-equipo.js').then((m) => m.pintarEquipo) },
  { id: 'clientes', grupo: 'Lo que sale', nombre: 'Clientes', traer: () => import('./pantalla-clientes.js').then((m) => m.pintarClientes), modulo: 'pedidos' },
  { id: 'pedidos', grupo: 'Lo que sale', nombre: 'Pedidos', traer: () => import('./pantalla-pedidos.js').then((m) => m.pintarPedidos), modulo: 'pedidos' },
  { id: 'libro', nombre: 'El libro', traer: () => import('./pantalla-libro.js').then((m) => m.pintarLibro) }
];

/**
 * UN MÓDULO APAGADO NO EXISTE: no aparece en la navegación, no se puede llegar
 * a su pantalla escribiendo el hash, y su archivo ni siquiera se descarga. Es
 * la palanca con la que se arma cada clon, así que esconder el botón no
 * alcanzaría: lo que no está prendido, no está.
 */
const PANTALLAS = TODAS.filter((p) => !p.modulo || MODULOS[p.modulo]);

// Los dos dibujos que usa el armazón. Van acá y no en el HTML para que no se
// repitan en cada pantalla.
const SONIDOS = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  pausa: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
  lupa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>'
};

/**
 * LA CORREDERA: el fondo del botón activo, que se DESLIZA de uno a otro.
 *
 * Antes el activo era una pastilla naranja maciza. Llenaba de color el
 * costado, peleaba con el acento de los botones de la pantalla -que es el que
 * de verdad hay que mirar- y no contaba de dónde venías. Ahora es un panel
 * tenue con una rayita del acento al costado, y se mueve: en un menú de doce
 * ver el recuadro viajar dice dónde estás mejor que cualquier color.
 *
 * Se posiciona midiendo el botón, no con CSS, porque los grupos tienen títulos
 * en el medio y las alturas no son parejas.
 */
function correrLaCorredera() {
  const nav = pantalla.querySelector('.nav');
  const corredera = nav?.querySelector('.corredera');
  const activo = nav?.querySelector('[aria-current="true"]');
  if (!nav || !corredera || !activo) return;
  // SE MIDE CON RECTÁNGULOS Y NO CON offsetTop.
  //
  // offsetTop se mide contra el primer padre POSICIONADO, que no tiene por
  // qué ser el menú: acá era el costado. Restarle el offsetTop del menú
  // parecía corregirlo, pero ese número también se mide contra otro padre,
  // así que quedaba un desplazamiento de más y la corredera se paraba encima
  // del rótulo de un grupo en vez de encima del botón.
  //
  // El rectángulo de un elemento es dónde está en la ventana, y no le
  // importa quién sea su padre: la resta de dos rectángulos es la distancia
  // de verdad entre los dos.
  const suyo = activo.getBoundingClientRect();
  const delMenu = nav.getBoundingClientRect();
  corredera.hidden = false;
  corredera.style.height = `${suyo.height}px`;
  corredera.style.transform = `translateY(${suyo.top - delMenu.top + nav.scrollTop}px)`;
}

/**
 * LA RADIO EN EL COSTADO. Es la misma que la del Bro, del mismo módulo, así
 * que lo que suena en el depósito es lo que suena en la oficina.
 *
 * No tiene pantalla propia ni lista de emisoras: toca y corta, nada más. El
 * encargado que quiera cambiar de emisora lo hace una vez y se acuerda; poner
 * acá las cuatro sería pedirle que elija todos los días.
 */
async function engancharLaRadio() {
  const chapa = $('#fm');
  if (!chapa) return;
  const { cualEs, radioElegida, queSuena, tocarOCortar, alCambiarLaRadio } = await import('./radio.js');
  const dibujar = () => {
    const suena = queSuena();
    const r = cualEs(suena || radioElegida());
    chapa.classList.toggle('suena', !!suena);
    chapa.querySelector('.play').innerHTML = suena ? SONIDOS.pausa : SONIDOS.play;
    chapa.querySelector('#fm-nombre').textContent = r.nombre;
    chapa.querySelector('#fm-donde').textContent = suena ? r.donde : 'Tocá para oír';
  };
  alCambiarLaRadio(dibujar);
  chapa.onclick = () => tocarOCortar();
  dibujar();
}

/**
 * CLARO Y OSCURO, y se acuerda.
 *
 * Son dos depósitos distintos: el que trabaja de noche con la persiana baja y
 * el que tiene la oficina con ventana al sol. Obligar a uno de los dos a la
 * pantalla del otro es pedirle que entrecierre los ojos ocho horas.
 *
 * Queda en el aparato y no en la base, igual que el ambiente del Bro: es de la
 * pantalla donde se está mirando, no de la persona, y así se aplica antes de
 * que haya señal.
 */
const DONDE_EL_MODO = 'bro-modo';
function modoPuesto() {
  try { return localStorage.getItem(DONDE_EL_MODO) === 'claro' ? 'claro' : 'oscuro'; } catch { return 'oscuro'; }
}
function ponerModo(cual) {
  const modo = cual === 'claro' ? 'claro' : 'oscuro';
  document.documentElement.dataset.modo = modo;
  try { localStorage.setItem(DONDE_EL_MODO, modo); } catch { /* se ve igual hasta que cierre */ }
  pantalla.querySelectorAll('#llave button').forEach((b) => {
    b.classList.toggle('si', b.dataset.modo === modo);
  });
  // La barra del sistema operativo también cambia: si no, queda un marco de
  // otro color arriba y se ve mal hecho.
  const fondo = getComputedStyle(document.documentElement).getPropertyValue('--fondo').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', fondo || '#12100D');
  return modo;
}
function engancharLaLlave() {
  pantalla.querySelectorAll('#llave button').forEach((b) => {
    b.onclick = () => ponerModo(b.dataset.modo);
  });
  ponerModo(modoPuesto());
}

/**
 * EL BUSCADOR DE ARRIBA: uno solo, para todo.
 *
 * En el depósito no se sabe de antemano qué se tiene en la mano, y en la
 * oficina tampoco: el que busca "CER-473" no quiere elegir primero si eso es
 * un producto, una posición o un pallet. Es el mismo criterio que la cámara
 * del Bro, que tiene una sola puerta.
 *
 * Por ahora lleva a la pantalla que corresponde con lo escrito puesto; el
 * resultado mezclado entre módulos entra cuando haya con qué probarlo.
 */
function engancharElBuscador() {
  const campo = $('#buscar-todo');
  if (!campo) return;
  campo.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    const q = campo.value.trim();
    if (!q) return;
    // Una posición se escribe 01-02-A-03; lo demás se busca en productos, que
    // es donde está el código de barras y el SKU.
    ir(/^\d{2}-\d{2}-[A-Za-z]-\d{2}$/.test(q) ? 'ubicaciones' : 'productos');
    // La pantalla se dibuja después, así que el texto se le pasa cuando ya está.
    setTimeout(() => {
      const suyo = $('#buscar');
      if (!suyo) return;
      suyo.value = q;
      suyo.dispatchEvent(new Event('input', { bubbles: true }));
      suyo.focus();
    }, 260);
  };
}

async function tablero() {
  // La navegación va de costado y no arriba: doce pantallas no entran a lo
  // ancho de una laptop, y partidas en dos renglones empujan el trabajo para
  // abajo. De costado entran todas, agrupadas, y siempre en el mismo lugar.
  let grupoAnterior = null;
  const botones = PANTALLAS.map((p) => {
    const encabezado = p.grupo && p.grupo !== grupoAnterior ? `<span class="grupo">${esc(p.grupo)}</span>` : '';
    grupoAnterior = p.grupo || null;
    return `${encabezado}<button data-ir="${p.id}">
      <svg viewBox="0 0 24 24" aria-hidden="true">${DIBUJOS[p.id] || ''}</svg>
      <span>${esc(p.nombre)}</span></button>`;
  }).join('');

  pintar(`
    <div class="tablero">
      <div class="fondo"><div class="capa"></div><div class="capa"></div><div class="velo"></div></div>
      <aside class="costado">
        <p class="marca">Bro<i>\u00b0</i><small>Sofisticado</small></p>
        <nav class="nav"><span class="corredera" hidden></span>${botones}</nav>
        <button class="fm" id="fm" type="button" aria-label="La radio">
          <span class="play">${SONIDOS.play}</span>
          <span class="fm-que"><b id="fm-nombre"></b><span id="fm-donde"></span></span>
          <span class="ondas"><i></i><i></i><i></i><i></i></span>
        </button>
        <div class="yo">
          <span class="numero propio">${esc((yo.nombre || 'E').trim().charAt(0).toUpperCase())}</span>
          <span class="crece"><strong>${esc(yo.nombre || 'Encargado')}</strong><span class="al-pie">Administra</span></span>
          <button id="salir" class="boton callado chico">Salir</button>
        </div>
      </aside>
      <div class="lo-de-trabajar">
        <header class="cabecera">
          <h1 id="titulo">Hoy</h1>
          <div class="derecha">
            <span class="reloj" id="reloj"></span>
            <label class="buscar">
              ${SONIDOS.lupa}
              <input id="buscar-todo" type="search" placeholder="Buscar lo que sea" aria-label="Buscar">
            </label>
          </div>
        </header>
        <div id="rechazado" class="aviso malo" style="margin:20px 32px 0" hidden></div>
        <main class="pagina" id="donde"></main>
      </div>
      <div class="llave" id="llave">
        <button data-modo="oscuro">Oscuro</button><button data-modo="claro">Claro</button>
      </div>
    </div>`);

  relojEnVivo($('#reloj'));
  engancharLaRadio();
  engancharLaLlave();
  engancharElBuscador();

  // Lo que el teléfono guardó y el servidor después rechazó no puede quedar en
  // silencio: el que lo hizo se fue a seguir trabajando creyendo que estaba.
  const { alFallarUnaEscritura } = await import('./stock.js');
  alFallarUnaEscritura((e, mov) => {
    const d = $('#rechazado');
    if (!d) return;
    d.textContent = `El servidor rechazó un movimiento de ${mov?.palletId || mov?.sku || 'un producto'}: ${e?.message || 'no dijo por qué'}. No quedó guardado.`;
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
  // El botón de atrás del navegador vuelve de la ficha a la lista, que es lo
  // que cualquiera espera.
  window.addEventListener('hashchange', () => {
    const quiere = location.hash.replace('#', '');
    if (quiere && quiere !== ultimoHash) ir(quiere);
  });
}

let soltarLoAnterior = null;
let ultimoHash = '';

/**
 * LA FICHA TIENE SU PROPIA DIRECCIÓN.
 *
 * El hash puede traer un argumento después de la barra -productos/CER-473-, y
 * la pantalla lo recibe. Sin esto, abrir una ficha no se podía compartir, el
 * botón de atrás del navegador salía del módulo entero, y guardar volvía a la
 * lista perdiendo el lugar donde uno estaba.
 */
async function ir(entero) {
  const [id, ...resto] = String(entero || '').split('/');
  const arg = resto.length ? decodeURIComponent(resto.join('/')) : null;
  // Una pantalla que mira algo en vivo lo tiene que soltar al irse: si no, el
  // tablero sigue escuchando por detrás de todas las que se abran después.
  if (soltarLoAnterior) { try { soltarLoAnterior(); } catch { /* ya estaba suelto */ } soltarLoAnterior = null; }

  const cual = PANTALLAS.find((p) => p.id === id) || PANTALLAS[0];
  location.hash = arg ? `${cual.id}/${encodeURIComponent(arg)}` : cual.id;
  ultimoHash = location.hash.replace('#', '');
  ponerFondo(cual.id);
  pantalla.querySelectorAll('[data-ir]').forEach((b) => {
    b.setAttribute('aria-current', String(b.dataset.ir === cual.id));
  });
  correrLaCorredera();
  const t = $('#titulo');
  if (t) t.textContent = cual.nombre;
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
  if (location.hash.replace('#', '').split('/')[0] !== cual.id) return;
  main.innerHTML = '';
  main.appendChild(donde);
  const soltar = await pintarla(donde, arg);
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
