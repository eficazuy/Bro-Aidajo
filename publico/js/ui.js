// Lo que comparten todas las pantallas del tablero.
// Nada de tablas: listas con aire, una acción principal por pantalla.

export const esc = (t) =>
  String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const numero = (n) => (n === null || n === undefined || n === '' ? '—' : new Intl.NumberFormat('es-UY').format(n));

/** Un cartelito que dice cómo salió algo. */
export function avisar(donde, texto, clase = '') {
  const d = typeof donde === 'string' ? document.querySelector(donde) : donde;
  if (!d) return;
  d.className = `aviso ${clase}`;
  d.textContent = texto;
  d.hidden = false;
}

/**
 * Una hoja que se abre encima.
 *
 * LO ESCRITO NO SE PIERDE DE UN TOQUE. Antes se cerraba tocando afuera, sin
 * preguntar nada: con medio remito cargado, un toque al costado -de esos que
 * se dan sin querer al mover el mouse- lo borraba todo y había que empezar de
 * nuevo. Ahora, si hay algo escrito, primero pregunta.
 *
 * Y el teclado alcanza para todo, que es lo que pide el que carga datos todo
 * el día: al abrir, el foco va al primer campo; Enter guarda; Escape cierra.
 *
 * Con `confirmacion: true` no se instala nada de eso: es el cuadro chico que
 * hace la pregunta, y una pregunta dentro de otra no termina nunca.
 */
export function hoja(contenido, { ancha = false, confirmacion = false } = {}) {
  const tapa = document.createElement('div');
  tapa.className = 'centro';
  tapa.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,.72);backdrop-filter:blur(8px);z-index:${confirmacion ? 300 : 200};overflow:auto;align-items:${confirmacion ? 'center' : 'start'};padding:40px 20px`;
  tapa.innerHTML = `<div class="hoja${confirmacion ? ' chica' : ''}" style="${ancha ? 'max-width:720px' : ''}">${contenido}</div>`;
  document.body.appendChild(tapa);
  if (confirmacion) {
    tapa.onclick = (e) => { if (e.target === tapa) tapa.remove(); };
    return tapa;
  }
  prepararLaHoja(tapa);
  return tapa;
}

/** Los campos que la persona puede llenar, en el orden en que los ve. */
const camposDe = (tapa) => [...tapa.querySelectorAll('input, select, textarea')]
  .filter((c) => !c.disabled && c.type !== 'hidden' && c.offsetParent !== null);

/**
 * ¿Hay algo escrito que se pueda perder?
 *
 * Se escucha lo que la PERSONA toca, no se compara el formulario con una foto
 * de cómo estaba: la hoja se termina de llenar sola después de abrirse -las
 * posiciones libres, los embalajes del producto, lo que la base todavía estaba
 * trayendo-, y comparar daba "hay cambios" sin que nadie hubiera tocado una
 * tecla. Resultado: salir de una hoja recién abierta preguntaba si se quería
 * perder algo que no existía. Lo que escribe el programa no es trabajo de
 * nadie; lo que escribe la persona, sí.
 */
function loEscritoPorLaPersona(tapa) {
  let tocado = false;
  const anotar = (e) => { if (e.isTrusted) tocado = true; };
  tapa.addEventListener('input', anotar, true);
  tapa.addEventListener('change', anotar, true);
  return () => tocado;
}

/**
 * El teclado, el foco y la salida, iguales en toda la plataforma. Una sola vez
 * acá y no doce veces repartidas: si cada pantalla lo resolviera a su manera,
 * el que aprende una no sabe las otras, que es justo lo que se vino a arreglar.
 */
function prepararLaHoja(tapa) {
  const hayCambios = loEscritoPorLaPersona(tapa);

  const irse = async () => {
    if (hayCambios()) {
      const sigue = await confirmarDescartar();
      if (!sigue) return;
    }
    tapa.remove();
    document.removeEventListener('keydown', porTeclado, true);
  };

  // El primer campo, enfocado: el que carga veinte renglones no tiene por qué
  // ir a buscarlo con el mouse cada vez.
  const primero = camposDe(tapa)[0];
  primero?.focus?.();

  function porTeclado(e) {
    if (!document.body.contains(tapa)) { document.removeEventListener('keydown', porTeclado, true); return; }
    // Si hay un cuadro de confirmación arriba, manda él.
    if (document.querySelector('.centro .hoja.chica')) return;
    if (e.key === 'Escape') { e.preventDefault(); irse(); return; }
    if (e.key === 'Enter') {
      const en = e.target;
      // En un texto largo Enter es un renglón nuevo, no guardar.
      if (en?.tagName === 'TEXTAREA' || en?.tagName === 'BUTTON') return;
      const guardar = tapa.querySelector('#guardar, .boton:not(.callado)');
      if (guardar && !guardar.disabled) { e.preventDefault(); guardar.click(); }
    }
  }
  document.addEventListener('keydown', porTeclado, true);

  tapa.onclick = (e) => { if (e.target === tapa) irse(); };
  // Quien la abrió puede seguir sacándola sin preguntar nada: cerrar después de
  // guardar no tiene por qué pedir permiso.
  const sacar = tapa.remove.bind(tapa);
  tapa.remove = () => { document.removeEventListener('keydown', porTeclado, true); sacar(); };
}

/** El cuadro chico, centrado, que es la única forma de confirmar en la plataforma. */
function confirmarDescartar() {
  return new Promise((resolver) => {
    const chico = hoja(`
      <h2>Tenés algo sin guardar</h2>
      <p class="bajada">Si salís ahora se pierde lo que escribiste.</p>
      <button id="seguir" class="boton ancho">Seguir editando</button>
      <button id="perder" class="boton callado ancho" style="margin-top:10px">Salir y perderlo</button>`,
    { confirmacion: true });
    chico.querySelector('#seguir').onclick = () => { chico.remove(); resolver(false); };
    chico.querySelector('#perder').onclick = () => { chico.remove(); resolver(true); };
    chico.querySelector('#seguir').focus();
  });
}

/**
 * UNA PREGUNTA CON LAS SALIDAS A LA VISTA.
 *
 * Para cuando la plataforma no puede decidir sola y adivinar sale caro. Cada
 * opción dice lo que va a pasar, con el número adentro ("Sumar: queda en 15"),
 * no "Sí" y "No": el que lee "Sí" a las siete de la tarde no sabe a qué.
 * Devuelve el valor elegido, o null si la cerraron.
 */
export function preguntar(texto, opciones) {
  return new Promise((resolver) => {
    const tapa = hoja(`
      <h2>Un momento</h2>
      <p class="bajada">${esc(texto)}</p>
      ${opciones.map((o, i) => `<button class="boton ${i ? 'callado ' : ''}ancho" data-vale="${esc(o.valor)}" style="margin-top:10px">${esc(o.texto)}</button>`).join('')}
      <button class="boton callado ancho" data-vale="" style="margin-top:18px">Dejarlo como está</button>`,
    { confirmacion: true });
    const cerrar = (v) => { tapa.remove(); resolver(v || null); };
    tapa.querySelectorAll('[data-vale]').forEach((b) => { b.onclick = () => cerrar(b.dataset.vale); });
    tapa.onclick = (e) => { if (e.target === tapa) cerrar(null); };
  });
}

/** Nada cargado todavía: se dice, no se muestra una lista en blanco. */
export const vacio = (texto) => `<div class="aviso">${esc(texto)}</div>`;

/** El buscador de una lista, que filtra lo que ya está en pantalla. */
export function filtrar(lista, texto, campos) {
  const t = String(texto || '').trim().toLowerCase();
  if (!t) return lista;
  return lista.filter((x) => campos.some((c) => String(x[c] ?? '').toLowerCase().includes(t)));
}

/**
 * LOS BOTONES NO SE TOCAN HASTA QUE ESTÁN LOS DATOS.
 *
 * Cada pantalla dibuja primero y pide las listas después, que es lo correcto:
 * así se ve algo enseguida. Pero el que toca "Armar un pallet" en ese segundo
 * y medio abre una ventana con las listas de productos y posiciones VACÍAS, y
 * entonces nada se encuentra y la plataforma parece rota. Pasaba en nueve
 * pantallas y no lo agarró ninguna prueba, porque una prueba espera.
 *
 * Devuelve la función que los vuelve a encender.
 */
export function mientrasCarga(donde) {
  const botones = [...donde.querySelectorAll('.titulo-con-acciones button')];
  // Nacen apagados en el HTML de cada pantalla, que es lo único que no deja
  // ni un instante para tocarlos. Acá se apagan igual, por si alguna pantalla
  // nueva se olvida.
  botones.forEach((b) => { b.disabled = true; });
  return () => botones.forEach((b) => { b.disabled = false; });
}

/**
 * EL DETALLE AL COSTADO, NO ENCIMA.
 *
 * En una PC, abrir una posición tapaba la lista entera con una ventana negra,
 * y para mirar la de al lado había que cerrar, buscar de nuevo y volver a
 * abrir. En un depósito eso se hace cincuenta veces por día: es la diferencia
 * entre revisar un rack en dos minutos o en veinte.
 *
 * Así que en pantalla ancha el detalle va en una columna al costado y la lista
 * se queda ahí, viva: se toca otro renglón y el costado cambia. En el celular
 * y en una pantalla angosta no hay lugar para dos columnas y sigue siendo una
 * hoja encima, que ahí es lo correcto.
 *
 * Por dentro devuelve lo mismo que `hoja()` -un elemento con `.remove()` y el
 * contenido adentro de un `.hoja`-, así las pantallas y las pruebas no tienen
 * que saber cuál de las dos les tocó.
 */
export function hojaAlCostado(donde, contenido, { ancha = false } = {}) {
  if (!donde || !matchMedia('(min-width: 1100px)').matches) return hoja(contenido, { ancha });

  let panel = donde.querySelector(':scope > .al-costado');
  if (!panel) {
    const izquierda = document.createElement('div');
    izquierda.className = 'la-lista';
    while (donde.firstChild) izquierda.appendChild(donde.firstChild);
    panel = document.createElement('aside');
    panel.className = 'al-costado';
    donde.appendChild(izquierda);
    donde.appendChild(panel);
    donde.classList.add('con-costado');
  }

  panel.innerHTML = `<div class="hoja">
    <button class="cerrar-costado" type="button" aria-label="Cerrar">\u00d7</button>
    ${contenido}</div>`;
  // Al cerrar, la pantalla vuelve a ser una sola columna. El CSS ya no parte
  // nada si el costado está vacío, pero se saca la clase igual: una pantalla
  // rota no puede depender de que el navegador entienda un selector nuevo.
  const cerrarElCostado = () => {
    panel.innerHTML = '';
    donde.classList.remove('con-costado');
    const izquierda = donde.querySelector(':scope > .la-lista');
    if (izquierda) { while (izquierda.firstChild) donde.insertBefore(izquierda.firstChild, izquierda); izquierda.remove(); }
    panel.remove();
  };
  panel.querySelector('.cerrar-costado').onclick = cerrarElCostado;
  panel.scrollIntoView?.({ block: 'nearest' });
  // Lo que devuelve se comporta como la tapa de una hoja: quien lo tenga puede
  // sacarlo de la pantalla sin saber dónde terminó dibujado.
  const tapa = panel.firstElementChild;
  tapa.remove = cerrarElCostado;

  // El teclado funciona igual que en la ventana: foco en el primer campo,
  // Enter guarda, Escape cierra. Lo que no aplica es "tocar afuera", porque
  // afuera está la lista y tocarla es justamente para lo que está ahí.
  camposDe(tapa)[0]?.focus?.();
  const porTeclado = (e) => {
    if (!document.body.contains(tapa)) { document.removeEventListener('keydown', porTeclado, true); return; }
    if (document.querySelector('.centro .hoja.chica')) return;
    if (e.key === 'Escape') { e.preventDefault(); cerrarElCostado(); return; }
    if (e.key === 'Enter') {
      const en = e.target;
      if (en?.tagName === 'TEXTAREA' || en?.tagName === 'BUTTON' || !tapa.contains(en)) return;
      const guardar = tapa.querySelector('#guardar, .boton:not(.callado)');
      if (guardar && !guardar.disabled) { e.preventDefault(); guardar.click(); }
    }
  };
  document.addEventListener('keydown', porTeclado, true);
  return tapa;
}
