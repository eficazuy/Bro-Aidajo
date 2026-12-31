// La fecha y la hora, escritas como se dicen.
//
// Suena a detalle y no lo es: el Bro mira el celular con guantes para saber si
// llega al corte, y el encargado necesita que un movimiento "de hace 4
// minutos" sea de hace 4 minutos y no de la hora del servidor en otro huso.
// Todo sale de la hora del aparato, que es la que la persona está mirando.

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];

const dos = (n) => String(n).padStart(2, '0');

export const laHora = (d = new Date()) => `${dos(d.getHours())}:${dos(d.getMinutes())}`;
export const elDia = (d = new Date()) => `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
export const elDiaCorto = (d = new Date()) => `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`;

/**
 * Pone la hora en un elemento y la mantiene al minuto.
 *
 * Devuelve la función que lo apaga: una pantalla que se va sin apagar su reloj
 * deja un temporizador corriendo contra un elemento que ya no existe.
 */
export function relojEnVivo(donde, { corto = false } = {}) {
  if (!donde) return () => {};
  const escribir = () => {
    const ahora = new Date();
    donde.innerHTML = `<b>${laHora(ahora)}</b><span>${corto ? elDiaCorto(ahora) : elDia(ahora)}</span>`;
  };
  escribir();
  const cada = setInterval(escribir, 20000);
  return () => clearInterval(cada);
}

/** "Buenas" sirve a toda hora, pero a las 6 de la mañana suena raro. */
export function saludo(d = new Date()) {
  const h = d.getHours();
  if (h < 6) return 'Buenas noches';
  if (h < 13) return 'Buen día';
  if (h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}
