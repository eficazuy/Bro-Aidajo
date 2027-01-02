// El gestor de tareas, desde el tablero del admin.
//
// Lo que el encargado manda a hacer, y lo que se hizo. No hay botón de
// "marcar como hecha" en casi ninguna: LA TAREA SE CIERRA CON EL TRABAJO. El
// encargado manda y después mira; tildar por él sería inventarle una verdad.

import { listarMiembros } from './equipo.js';
import { listarProductos, listarUbicaciones } from './maestros.js';
import {
  TIPOS_DE_TAREA, ESTADOS, mandarTarea, corregirTarea, listarTareas, cancelarTarea
} from './tareas.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga } from './ui.js';

let tareas = [];
let miembros = [];
let productos = [];
let ubicaciones = [];

const fecha = (t) => (t?.toDate
  ? t.toDate().toLocaleString('es-UY', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  : '—');

export async function pintarTareas(donde) {
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Tareas</h1>
        <p class="bajada">
          Lo que mandás a hacer. <strong>La tarea se cierra con el trabajo</strong>, no con un
          tilde: cuando el movimiento que la cumple se escribe, se cierra sola y firmada por
          quien la hizo. Las de "ir a mirar algo" son las únicas que se marcan a mano, porque
          mirar no deja rastro en el stock.
        </p>
      </div>
      <div class="acciones">
        <button id="mandar" class="boton" disabled>Mandar una tarea</button>
      </div>
    </div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 22px"></div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por instrucción, posición o producto"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#mandar').onclick = () => nuevaTarea(donde);
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  const yaCargo = mientrasCarga(donde);
  [tareas, miembros, productos, ubicaciones] = await Promise.all([
    listarTareas(), listarMiembros(), listarProductos(), listarUbicaciones()
  ]);
  donde.querySelector('#mandar').disabled = false;
  yaCargo();
  dibujar(donde, '');
}

const deQuien = (t) => (t.paraBro === null || t.paraBro === undefined
  ? 'el que esté libre'
  : `${miembros.find((m) => m.numeroBro === t.paraBro)?.nombre || `Bro ${t.paraBro}`}`);

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  const resumen = donde.querySelector('#resumen');

  if (!tareas.length) {
    resumen.innerHTML = '';
    lista.innerHTML = vacio('No mandaste ninguna tarea todavía. Una tarea es una orden corta con una cosa adentro: qué hay que hacer y dónde.');
    return;
  }

  const abiertas = tareas.filter((t) => t.estado === 'pendiente' || t.estado === 'en curso');
  const vencidas = abiertas.filter((t) => t.vence && t.vence.toDate && t.vence.toDate() < new Date());
  resumen.innerHTML = [
    ['Sin hacer', abiertas.length, false],
    ['Pasadas de hora', vencidas.length, vencidas.length > 0],
    ['Hechas', tareas.filter((t) => t.estado === 'cerrada').length, false]
  ].map(([t, n, mal]) => `<div class="tarjeta cifra"><span class="dato${mal ? ' cuidado' : ''}">${numero(n)}</span><span class="rotulo">${t}</span></div>`).join('');

  const plano = tareas.map((t) => ({
    ...t,
    quien: deQuien(t),
    donde: t.ref?.ubicacion || t.ref?.palletId || t.ref?.sku || ''
  }));
  const vistos = filtrar(plano, texto, ['instruccion', 'donde', 'quien', 'tipo']);
  if (!vistos.length) { lista.innerHTML = vacio('No hay tareas que digan eso.'); return; }

  lista.innerHTML = vistos.map((t) => `
    <div class="renglon">
      <span class="numero ${t.estado === 'cerrada' ? '' : (t.estado === 'cancelada' ? '' : 'propio')}">${
        t.estado === 'cerrada' ? '✓' : (t.estado === 'cancelada' ? '—' : esc(String(t.paraBro ?? '·')))}</span>
      <span class="crece">
        <span class="nombre">${esc(t.instruccion)}</span>
        <div class="al-pie">
          ${esc(TIPOS_DE_TAREA[t.tipo] || t.tipo)} · para ${esc(t.quien)}
          ${t.donde ? ` · ${esc(t.donde)}` : ''}
          · ${esc(ESTADOS[t.estado] || t.estado)}
          ${t.estado === 'cerrada' ? ` por ${esc(t.cerradaPor?.nombre || 'alguien')} ${esc(fecha(t.cerradaEl))}${t.cerradaCon === 'trabajo' ? ', con el trabajo' : ', a mano'}` : ''}
          ${t.vence && t.estado !== 'cerrada' ? ` · para ${esc(fecha(t.vence))}` : ''}
          ${t.dejaDarAltas ? ' · <strong>con permiso de dar altas</strong>' : ''}
        </div>
      </span>
      ${t.estado === 'pendiente'
        ? `<button class="boton callado chico" data-corregir="${esc(t.tareaId)}">Corregir</button>` : ''}
      ${t.estado === 'pendiente' || t.estado === 'en curso'
        ? `<button class="boton callado chico" data-cancelar="${esc(t.tareaId)}">Cancelar</button>` : ''}
    </div>`).join('');

  // Corregir, no cancelar y mandar de nuevo: dos tareas en la pantalla del
  // Bro, una cancelada y una buena, confunden más de lo que ayudan.
  lista.querySelectorAll('[data-corregir]').forEach((b) => {
    b.onclick = () => nuevaTarea(donde, tareas.find((t) => t.tareaId === b.dataset.corregir));
  });
  lista.querySelectorAll('[data-cancelar]').forEach((b) => {
    b.onclick = async () => {
      await cancelarTarea(b.dataset.cancelar);
      tareas = await listarTareas();
      dibujar(donde, texto);
    };
  });
}

function nuevaTarea(donde, vieja = null) {
  const bros = miembros.filter((m) => m.rol === 'bro' && m.activo !== false);
  const laFecha = (v) => {
    const d = v?.toDate ? v.toDate() : (v ? new Date(v) : null);
    if (!d || Number.isNaN(d.getTime())) return '';
    const dos = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}T${dos(d.getHours())}:${dos(d.getMinutes())}`;
  };
  const tapa = hoja(`
    <h2>${vieja ? 'Corregir la tarea' : 'Mandar una tarea'}</h2>
    <p class="bajada">
      Una cosa por tarea, dicha como se la dirías parado al lado: "contá el rack 03-12",
      "bajá el pallet P-0004 al muelle". Lo corto se entiende con guantes.
    </p>
    <div class="dos">
      <label class="campo"><span>Qué hay que hacer</span>
        <select id="tipo">${Object.entries(TIPOS_DE_TAREA).map(([k, v]) => `<option value="${k}" ${vieja?.tipo === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      </label>
      <label class="campo"><span>Quién</span>
        <select id="bro">
          <option value="">El que esté libre</option>
          ${bros.map((m) => `<option value="${esc(String(m.numeroBro))}" ${vieja?.paraBro === m.numeroBro ? 'selected' : ''}>Bro ${esc(String(m.numeroBro))} · ${esc(m.nombre || '')}</option>`).join('')}
        </select>
      </label>
    </div>
    <label class="campo"><span>La orden, en una línea</span>
      <input id="instruccion" value="${esc(vieja?.instruccion || '')}" placeholder="Bajá el pallet P-0004 al muelle" autofocus>
    </label>
    <div class="dos">
      <label class="campo"><span>Dónde</span>
        <input id="ubicacion" list="ubis-tarea" value="${esc(vieja?.ref?.ubicacion || '')}" placeholder="Una posición" autocomplete="off">
        <datalist id="ubis-tarea">${ubicaciones.map((u) => `<option value="${esc(u.codigo)}">${esc(u.zona || '')}</option>`).join('')}</datalist>
      </label>
      <label class="campo"><span>Qué producto</span>
        <input id="sku" list="skus-tarea" value="${esc(vieja?.ref?.sku || '')}" placeholder="Si es de uno solo" autocomplete="off">
        <datalist id="skus-tarea">${productos.map((p) => `<option value="${esc(p.sku)}">${esc(p.descripcion || '')}</option>`).join('')}</datalist>
      </label>
    </div>
    <div class="dos">
      <label class="campo"><span>Qué pallet</span><input id="pallet" value="${esc(vieja?.ref?.palletId || '')}" placeholder="P-0004"></label>
      <label class="campo"><span>Para cuándo</span><input id="vence" type="datetime-local" value="${laFecha(vieja?.vence)}"></label>
    </div>
    <label class="tilde" style="margin-top:4px">
      <input type="checkbox" id="altas" ${vieja?.dejaDarAltas ? 'checked' : ''}>
      Que pueda dar de alta productos o códigos para esta tarea
    </label>
    <p class="al-margen" style="margin:8px 0 0">
      Mandar la tarea es dar el permiso: vale para esta tarea y para quien se la mandaste,
      aunque el interruptor general de altas esté apagado.
    </p>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">${vieja ? 'Guardar la corrección' : 'Mandarla'}</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const bro = tapa.querySelector('#bro').value;
      const cuando = tapa.querySelector('#vence').value;
      const lo = {
        tipo: tapa.querySelector('#tipo').value,
        paraBro: bro ? Number(bro) : null,
        instruccion: tapa.querySelector('#instruccion').value,
        ref: {
          ubicacion: tapa.querySelector('#ubicacion').value.trim() || null,
          sku: tapa.querySelector('#sku').value.trim() || null,
          palletId: tapa.querySelector('#pallet').value.trim() || null
        },
        vence: cuando ? new Date(cuando) : null,
        dejaDarAltas: tapa.querySelector('#altas').checked
      };
      await (vieja ? corregirTarea(vieja.tareaId, lo) : mandarTarea(lo));
      tapa.remove();
      tareas = await listarTareas();
      dibujar(donde, '');
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}
