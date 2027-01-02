// EL RECREO.
//
// Diez minutos de descanso, adentro de la misma app. No es un adorno: la app
// del depósito es la que el Bro tiene abierta ocho horas, y si el recreo está
// en otro lado, en el recreo cierra Bro° y se olvida de volver.
//
// Tres reglas de este archivo:
//
// 1. NADA DE CLAVES EN EL CELULAR. El fútbol, la Fórmula 1 y las noticias los
//    trae `recreo.php`, que vive en el hosting del cliente. Si ese archivo no
//    está, o el hosting no tiene PHP, el recreo pierde esas tres cosas y lo
//    DICE; la radio y los ambientes andan igual.
// 2. NO SE INVENTA UN RESULTADO. Si la fuente no contestó, se muestra lo
//    último que se supo y se avisa desde cuándo es. Un marcador viejo sin
//    avisar es peor que no mostrar nada.
// 3. LA RADIO NO FRENA EL TRABAJO. Sigue sonando cuando se sale del recreo, y
//    se corta desde la misma pantalla o apagando la app.

import { AMBIENTES, ambientePuesto, ponerAmbiente, fotoDe } from './ambiente.js';
import { relojEnVivo } from './reloj.js';
import { esc } from './ui.js';
import { alSalirDeAca, ir } from './terminal.js';

// Las emisoras son las de la Bro° anterior: suenan en el navegador, sin app de
// por medio y sin cuenta de nadie.
const RADIOS = [
  { id: 'pipicucu', nombre: 'Radio Pipí Cucú', donde: 'Montevideo · De todo un poco', url: 'https://comodin.uy/radio/8000/320.mp3' },
  { id: 'babel', nombre: 'Babel FM', donde: 'Montevideo · Música del mundo', url: 'https://streaming.babelfm.uy/babel.mp3' },
  { id: 'fip', nombre: 'FIP', donde: 'París · Jazz y soul', url: 'https://icecast.radiofrance.fr/fip-hifi.aac' },
  { id: 'paradise', nombre: 'Radio Paradise', donde: 'California · Rock sin cortes', url: 'https://stream.radioparadise.com/aac-320' }
];

// El audio vive fuera de la pantalla a propósito: si lo creara la pantalla, al
// salir del recreo se iría con ella y la radio se cortaría sola.
let audio = null;
let sonando = null;

function ponerRadio(id) {
  const r = RADIOS.find((x) => x.id === id) || RADIOS[0];
  if (!audio) audio = new Audio();
  audio.src = r.url;
  audio.play().then(() => { sonando = r.id; }).catch(() => { sonando = null; });
  sonando = r.id;
  try { localStorage.setItem('bro-radio', r.id); } catch { /* da igual */ }
  return r;
}
function cortarRadio() { if (audio) { audio.pause(); audio.src = ''; } sonando = null; }
const radioElegida = () => {
  try { return localStorage.getItem('bro-radio') || RADIOS[0].id; } catch { return RADIOS[0].id; }
};

/** Lo que trae el hosting. Nunca tira: devuelve null y la pantalla lo dice. */
async function traer(tipo) {
  try {
    const r = await fetch(`recreo.php?tipo=${encodeURIComponent(tipo)}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const d = await r.json();
    return d && !d.error ? d : null;
  } catch {
    return null;
  }
}

const laFecha = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dias = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  return `${dias[d.getDay()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export async function pintarRecreo(pantalla) {
  const puesto = ambientePuesto();
  pantalla.innerHTML = `
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>Recreo</strong><span class="al-pie">Diez minutos y volvemos</span></span>
      <span class="reloj" id="reloj"></span>
    </header>
    <main class="pagina-bro con-barra-abajo">

      <section class="tarjeta-recreo">
        <div class="rotulo">La radio</div>
        <div class="radio">
          <div class="disco-grande ${sonando ? 'girando' : ''}" id="disco"><i></i></div>
          <div class="crece">
            <strong id="nombre-radio"></strong>
            <span class="al-pie" id="donde-radio"></span>
          </div>
          <button class="redondo" id="sonar" aria-label="Prender o parar la radio"></button>
        </div>
        <div class="chips" id="emisoras">
          ${RADIOS.map((r) => `<button class="chip" data-radio="${r.id}">${esc(r.nombre.replace('Radio ', ''))}</button>`).join('')}
        </div>
      </section>

      <section class="tarjeta-recreo"><div class="rotulo">Fútbol</div><div id="futbol"><p class="al-margen">Buscando…</p></div></section>
      <section class="tarjeta-recreo"><div class="rotulo">Fórmula 1</div><div id="f1"><p class="al-margen">Buscando…</p></div></section>
      <section class="tarjeta-recreo"><div class="rotulo">Noticias</div><div id="noticias"><p class="al-margen">Buscando…</p></div></section>

      <section class="tarjeta-recreo">
        <div class="rotulo">El ambiente</div>
        <div class="ambientes">
          ${AMBIENTES.map((a) => `
            <button class="ambiente" data-ambiente="${a.id}" aria-pressed="${a.id === puesto}" aria-label="Ambiente ${esc(a.nombre)}">
              <img src="${fotoDe(a.id)}" alt=""><span>${esc(a.nombre)}</span>
            </button>`).join('')}
        </div>
      </section>
    </main>
    <nav class="barra-abajo">
      <button data-abajo="turno"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg>Hoy</button>
      <button data-abajo="escanear"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3"/><path d="M8 12h8"/></svg>Escanear</button>
      <button data-abajo="recreo" aria-current="true"><span class="disco"><i></i></span>Recreo</button>
    </nav>`;

  const $ = (sel) => pantalla.querySelector(sel);
  $('#volver').onclick = () => ir('turno');
  pantalla.querySelectorAll('[data-abajo]').forEach((b) => { b.onclick = () => ir(b.dataset.abajo); });
  pantalla.querySelectorAll('[data-ambiente]').forEach((b) => {
    b.onclick = () => { ponerAmbiente(b.dataset.ambiente); ir('recreo'); };
  });

  const pararElReloj = relojEnVivo($('#reloj'), { corto: true });

  // ------------------------------------------------------------- la radio
  const dibujarRadio = () => {
    const r = RADIOS.find((x) => x.id === (sonando || radioElegida())) || RADIOS[0];
    $('#nombre-radio').textContent = r.nombre;
    $('#donde-radio').textContent = r.donde;
    $('#sonar').innerHTML = sonando
      ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5l11 7-11 7z"/></svg>';
    $('#disco').classList.toggle('girando', !!sonando);
    pantalla.querySelectorAll('[data-radio]').forEach((b) => {
      b.classList.toggle('viva', b.dataset.radio === (sonando || radioElegida()));
    });
  };
  $('#sonar').onclick = () => { if (sonando) cortarRadio(); else ponerRadio(radioElegida()); dibujarRadio(); };
  pantalla.querySelectorAll('[data-radio]').forEach((b) => {
    b.onclick = () => { ponerRadio(b.dataset.radio); dibujarRadio(); };
  });
  dibujarRadio();

  // --------------------------------------------------- lo que trae el hosting
  const sinFuente = (que) => `
    <p class="al-margen">No pude traer ${que}. Si recién se instaló la plataforma,
    puede faltar el archivo <code>recreo.php</code> en el servidor.</p>`;
  const viejo = (d) => (d?.viejo
    ? '<p class="al-margen" style="margin-top:10px">Esto es lo último que se supo: la fuente no contestó recién.</p>' : '');

  traer('futbol').then((d) => {
    const donde = $('#futbol');
    if (!donde) return;
    if (!d) { donde.innerHTML = sinFuente('los partidos'); return; }
    if (d.partidos?.length) {
      donde.innerHTML = d.partidos.slice(0, 6).map((p) => `
        <div class="partido">
          <span class="equipo">${esc(p.local)}</span>
          ${p.estado === 'post'
            ? `<span class="marcador">${esc(String(p.golesLocal))} · ${esc(String(p.golesVisita))}</span>`
            : `<span class="marcador pre">${esc(laFecha(p.fecha))}</span>`}
          <span class="equipo v">${esc(p.visita)}</span>
        </div>`).join('') + viejo(d);
      return;
    }
    // La AUF no contestó pero sí el diario: titulares de fútbol, y se dice que
    // son titulares y no resultados.
    donde.innerHTML = (d.noticias || []).slice(0, 3).map((n) => `
      <a class="noticia" href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">
        <strong>${esc(n.titulo)}</strong><span>${esc(n.resumen || '')}</span></a>`).join('')
      + '<p class="al-margen" style="margin-top:10px">Los marcadores no estaban: esto es lo que dice el diario.</p>';
  });

  traer('f1').then((d) => {
    const donde = $('#f1');
    if (!donde) return;
    if (!d) { donde.innerHTML = sinFuente('la Fórmula 1'); return; }
    const carrera = d.proxima
      ? `<div class="f1-proxima">
           <span class="ronda">R${esc(String(d.proxima.ronda || '?'))}</span>
           <span><strong>${esc(d.proxima.nombre)}</strong>
           <span class="al-pie">${esc(d.proxima.circuito || '')}${d.proxima.fecha ? ` · ${esc(laFecha(d.proxima.fecha))}` : ''}</span></span>
         </div>` : '';
    const tabla = (d.campeonato || []).slice(0, 5).map((c, i) => `
      <div class="puesto"><span class="p">${i + 1}</span><span class="n">${esc(c.piloto)}</span><span class="pt">${esc(String(c.puntos))}</span></div>`).join('');
    const ultima = d.ultima?.podio?.length
      ? `<p class="al-margen" style="margin-top:10px">${esc(d.ultima.nombre)}: ganó ${esc(d.ultima.podio[0])}.</p>` : '';
    donde.innerHTML = (carrera + (tabla ? `<div class="tabla-f1">${tabla}</div>` : '') + ultima) || sinFuente('la Fórmula 1');
    donde.innerHTML += viejo(d);
  });

  traer('noticias').then((d) => {
    const donde = $('#noticias');
    if (!donde) return;
    if (!d?.noticias?.length) { donde.innerHTML = sinFuente('las noticias'); return; }
    donde.innerHTML = d.noticias.slice(0, 4).map((n) => `
      <a class="noticia" href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">
        <strong>${esc(n.titulo)}</strong><span>${esc(n.resumen || '')}</span></a>`).join('') + viejo(d);
  });

  alSalirDeAca(() => { pararElReloj(); });
  return () => pararElReloj();
}
