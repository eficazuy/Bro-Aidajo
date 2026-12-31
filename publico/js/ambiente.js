// El ambiente del Bro: su tema, guardado en el teléfono.
//
// No va a la base a propósito. Es del APARATO, no de la persona: el mismo Bro
// puede agarrar el celular del depósito un día y el suyo al otro, y lo que
// eligió para uno no tiene por qué mandar en el otro. Además así se aplica
// antes de que haya señal, que es cuando se abre la app.

const DONDE = 'bro-ambiente';

export const AMBIENTES = [
  { id: 'celeste', nombre: 'Celeste' },
  { id: 'costa', nombre: 'Costa' },
  { id: 'islas', nombre: 'Islas' },
  { id: 'california', nombre: 'California' },
  { id: 'noche', nombre: 'Noche' }
];

const vale = (id) => AMBIENTES.some((a) => a.id === id);

export function ambientePuesto() {
  try {
    const guardado = localStorage.getItem(DONDE);
    if (vale(guardado)) return guardado;
  } catch { /* el navegador puede tener el almacenamiento trabado */ }
  return 'celeste';
}

export function ponerAmbiente(id) {
  const cual = vale(id) ? id : 'celeste';
  document.documentElement.dataset.tema = cual;
  // El color de la barra del sistema operativo también cambia: si no, el
  // celular le pone un marco de otro color arriba y se ve mal hecho.
  const fondo = getComputedStyle(document.documentElement).getPropertyValue('--fondo').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', fondo || '#0D1B2A');
  try { localStorage.setItem(DONDE, cual); } catch { /* da igual: se ve igual hasta que cierre */ }
  return cual;
}

/** La foto del ambiente, para cuando hace falta la etiqueta <img> y no el CSS. */
export const fotoDe = (id) => `img/temas/${vale(id) ? id : 'celeste'}.webp`;
