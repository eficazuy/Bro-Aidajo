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
