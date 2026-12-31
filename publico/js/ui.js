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

/** Una hoja que se abre encima. Se cierra tocando afuera o con el botón. */
export function hoja(contenido, { ancha = false } = {}) {
  const tapa = document.createElement('div');
  tapa.className = 'centro';
  tapa.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.72);backdrop-filter:blur(8px);z-index:200;overflow:auto;align-items:start;padding:40px 20px';
  tapa.innerHTML = `<div class="hoja" style="${ancha ? 'max-width:720px' : ''}">${contenido}</div>`;
  tapa.onclick = (e) => { if (e.target === tapa) tapa.remove(); };
  document.body.appendChild(tapa);
  return tapa;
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
      <button class="boton callado ancho" data-vale="" style="margin-top:18px">Dejarlo como está</button>`);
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
  panel.querySelector('.cerrar-costado').onclick = () => { panel.innerHTML = ''; };
  panel.scrollIntoView?.({ block: 'nearest' });
  // Lo que devuelve se comporta como la tapa de una hoja: quien lo tenga puede
  // sacarlo de la pantalla sin saber dónde terminó dibujado.
  const tapa = panel.firstElementChild;
  const sacar = () => { panel.innerHTML = ''; };
  tapa.remove = sacar;
  return tapa;
}
