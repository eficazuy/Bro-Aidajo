// LA RADIO, QUE ES DE LA APP Y NO DE UNA PANTALLA.
//
// Vivía adentro del recreo del Bro, encerrada ahí. Sale acá porque el
// encargado también pasa ocho horas en la app y hasta ahora le dimos un
// archivador: si al Bro le suena la radio, al encargado también. No es un
// adorno, es lo que hace que esto sea Bro° y no un WMS.
//
// El audio vive en el módulo y no en la pantalla, a propósito: si lo creara la
// pantalla, al cambiar de pantalla se iría con ella y la radio se cortaría
// sola en medio de un tema. Acá sigue sonando mientras el encargado recorre
// las doce pantallas, que es justo lo que uno espera de una radio.
//
// Las emisoras son las de la Bro° anterior: suenan en el navegador, sin app de
// por medio y sin cuenta de nadie.

export const RADIOS = [
  { id: 'pipicucu', nombre: 'Radio Pipí Cucú', donde: 'Montevideo · De todo un poco', url: 'https://comodin.uy/radio/8000/320.mp3' },
  { id: 'babel', nombre: 'Babel FM', donde: 'Montevideo · Música del mundo', url: 'https://streaming.babelfm.uy/babel.mp3' },
  { id: 'fip', nombre: 'FIP', donde: 'París · Jazz y soul', url: 'https://icecast.radiofrance.fr/fip-hifi.aac' },
  { id: 'paradise', nombre: 'Radio Paradise', donde: 'California · Rock sin cortes', url: 'https://stream.radioparadise.com/aac-320' }
];

let audio = null;
let sonando = null;
const oyentes = [];

/** Para que la chapa de la radio se entere de que arrancó o paró, esté donde esté. */
export function alCambiarLaRadio(f) { oyentes.push(f); return () => oyentes.splice(oyentes.indexOf(f), 1); }
const avisar = () => oyentes.forEach((f) => { try { f(sonando); } catch { /* una pantalla rota no corta la radio */ } });

export const queSuena = () => sonando;
export const cualEs = (id) => RADIOS.find((x) => x.id === id) || RADIOS[0];

export const radioElegida = () => {
  try { return localStorage.getItem('bro-radio') || RADIOS[0].id; } catch { return RADIOS[0].id; }
};

export function ponerRadio(id) {
  const r = cualEs(id);
  if (!audio) audio = new Audio();
  audio.src = r.url;
  // Se avisa ANTES de que conteste el servidor: el que tocó play quiere ver
  // que algo pasó. Si después falla, se avisa de nuevo y la chapa se apaga.
  sonando = r.id;
  avisar();
  audio.play().then(() => { sonando = r.id; avisar(); }, () => { sonando = null; avisar(); });
  try { localStorage.setItem('bro-radio', r.id); } catch { /* da igual */ }
  return r;
}

export function cortarRadio() {
  if (audio) { audio.pause(); audio.src = ''; }
  sonando = null;
  avisar();
}

/** Toca o corta, que es lo único que hace la chapa del costado. */
export function tocarOCortar(id) {
  if (sonando) { cortarRadio(); return null; }
  return ponerRadio(id || radioElegida());
}
