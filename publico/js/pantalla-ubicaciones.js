// El maestro de ubicaciones.

import { listarUbicaciones, guardarUbicacion, hayLugar, TIPOS_DE_LUGAR } from './maestros.js';
import { modeloDeUbicaciones, mirarPlanilla, importarUbicaciones, exportarUbicaciones } from './importar.js';
import { bajarCSV } from './planilla.js';
import { esc, numero, avisar, hoja, vacio, filtrar } from './ui.js';
import { dibujar as dibujarQR } from './qr.js';
import { direccionDeUbicacion } from './buscar.js';
import { pantallaDeImportar } from './pantalla-importar.js';

let todas = [];

export async function pintarUbicaciones(donde) {
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Posiciones</h1>
        <p class="bajada">
          El formato lo ponés vos: <code>03-12-B-02</code>, <code>1C2</code>, <code>MUELLE 1</code> o <code>CÁMARA</code>.
          Las vacías también se cargan, porque son las que dicen dónde hay lugar.
        </p>
      </div>
      <div class="acciones">
        <button id="nueva" class="boton">Nueva posición</button>
        <button id="importar" class="boton callado">Subir planilla</button>
        <button id="bajar" class="boton callado">Bajar planilla</button>
      </div>
    </div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 22px"></div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por nombre, zona o pasillo"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#nueva').onclick = () => editar(null, donde);
  donde.querySelector('#bajar').onclick = async () => bajarCSV('posiciones.csv', await exportarUbicaciones());
  donde.querySelector('#importar').onclick = () => pantallaDeImportar({
    cual: 'ubicaciones',
    titulo: 'Subir el maestro de posiciones',
    modelo: () => bajarCSV('modelo-posiciones.csv', modeloDeUbicaciones()),
    mirar: (texto) => mirarPlanilla(texto, 'ubicaciones'),
    importar: importarUbicaciones,
    alTerminar: () => pintarUbicaciones(donde)
  });
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  todas = await listarUbicaciones();
  dibujar(donde, '');
}

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  const resumen = donde.querySelector('#resumen');

  if (!todas.length) {
    resumen.innerHTML = '';
    lista.innerHTML = vacio('Todavía no hay posiciones. Subí tu planilla de ubicaciones; si no tenés el formato, bajate el modelo.');
    return;
  }

  const libres = todas.filter(hayLugar).length;
  const bloqueadas = todas.filter((u) => u.estado === 'bloqueada').length;
  resumen.innerHTML = [
    ['Posiciones', todas.length],
    ['Con lugar', libres],
    ['Bloqueadas', bloqueadas]
  ].map(([t, n]) => `<div class="tarjeta cifra"><span class="dato">${numero(n)}</span><span class="rotulo">${t}</span></div>`).join('');

  const vistas = filtrar(todas, texto, ['codigo', 'zona', 'pasillo', 'tipo']);
  if (!vistas.length) { lista.innerHTML = vacio('No hay ninguna posición que diga eso.'); return; }

  lista.innerHTML = vistas.slice(0, 300).map((u) => {
    const pie = [
      u.zona,
      u.tipo,
      u.capacidadPallets > 1 ? `${u.capacidadPallets} pallets` : '1 pallet',
      u.nivel === 0 ? (u.tipo === 'piso' ? null : 'en el piso') : u.nivel ? `nivel ${u.nivel}` : null,
      u.secuenciaPicking !== null && u.secuenciaPicking !== undefined ? `recorrido ${u.secuenciaPicking}` : null,
      u.estado === 'bloqueada' ? 'BLOQUEADA' : null
    ].filter(Boolean).join(' · ');
    return `
      <button class="renglon tocable" data-codigo="${esc(u.codigo)}">
        <span class="numero ${hayLugar(u) ? '' : 'propio'}">${u.ocupados || 0}/${u.capacidadPallets}</span>
        <span class="crece">
          <span class="nombre">${esc(u.codigo)}</span>
          <div class="al-pie">${esc(pie)}</div>
        </span>
      </button>`;
  }).join('') + (vistas.length > 300 ? `<p class="al-margen">Se muestran las primeras 300 de ${numero(vistas.length)}. Buscá para achicar la lista.</p>` : '');

  lista.querySelectorAll('[data-codigo]').forEach((b) => {
    b.onclick = () => editar(todas.find((u) => u.codigo === b.dataset.codigo), donde);
  });
}

function editar(u, donde) {
  const esAlta = !u;
  const tapa = hoja(`
    <h2>${esAlta ? 'Nueva posición' : esc(u.codigo)}</h2>
    <p class="bajada">Si decís que ese lugar existe, existe. Lo único que no entra es un nombre de más de 24 caracteres, porque no entra en una etiqueta.</p>
    ${esAlta ? `<label class="campo"><span>Nombre</span><input id="codigo" placeholder="03-12-B-02 o MUELLE 1" maxlength="24"></label>` : ''}
    <div class="dos">
      <label class="campo"><span>Zona</span><input id="zona" value="${esc(u?.zona || '')}" placeholder="Almacén"></label>
      <label class="campo"><span>Clase de lugar</span>
        <select id="tipo">${TIPOS_DE_LUGAR.map((t) => `<option ${u?.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
      </label>
    </div>
    <div class="dos">
      <label class="campo"><span>Pasillo</span><input id="pasillo" value="${esc(u?.pasillo || '')}"></label>
      <label class="campo"><span>Módulo o bahía</span><input id="modulo" value="${esc(u?.modulo || '')}"></label>
    </div>
    <div class="dos">
      <label class="campo"><span>Nivel</span><input id="nivel" value="${u?.nivel ?? ''}" inputmode="numeric" placeholder="0 es el piso"></label>
      <label class="campo"><span>Hueco</span><input id="hueco" value="${esc(u?.hueco || '')}"></label>
    </div>
    <div class="dos">
      <label class="campo"><span>Pallets que entran</span><input id="capacidad" value="${u?.capacidadPallets ?? 1}" inputmode="numeric"></label>
      <label class="campo"><span>Orden de recorrido</span><input id="secuencia" value="${u?.secuenciaPicking ?? ''}" inputmode="numeric"></label>
    </div>
    <p class="al-margen" style="margin:-6px 0 16px">
      El orden de recorrido es por dónde se pasa primero. Es lo que hace que preparar un pedido sea una sola vuelta y no ir y volver tres veces.
    </p>
    <label class="interruptor"><input type="checkbox" id="bloqueada" ${u?.estado === 'bloqueada' ? 'checked' : ''}><span>Bloqueada: no recibe mercadería</span></label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Guardar posición</button>
    ${esAlta ? '' : '<button id="etiqueta" class="boton callado ancho" style="margin-top:10px">Ver la etiqueta</button>'}
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#etiqueta')?.addEventListener('click', () => verEtiqueta(u));

  const v = (id) => tapa.querySelector(`#${id}`)?.value?.trim() ?? '';
  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      await guardarUbicacion({
        codigo: esAlta ? v('codigo') : u.codigo,
        zona: v('zona'),
        pasillo: v('pasillo'),
        modulo: v('modulo'),
        nivel: v('nivel') === '' ? null : Math.trunc(Number(v('nivel'))),
        hueco: v('hueco'),
        tipo: tapa.querySelector('#tipo').value,
        capacidadPallets: Math.trunc(Number(v('capacidad') || 1)),
        secuenciaPicking: v('secuencia') === '' ? null : Number(v('secuencia')),
        estado: tapa.querySelector('#bloqueada').checked ? 'bloqueada' : 'activa'
      }, { esAlta });
      tapa.remove();
      pintarUbicaciones(donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// ------------------------------------------------------- la etiqueta del hueco
/**
 * La etiqueta que se pega en el rack. El código va grande arriba de todo
 * porque a tres metros de altura el QR no se escanea: se lee el código. El QR
 * es para cuando el Bro está parado al lado, que es cuando lo va a usar.
 */
function verEtiqueta(u) {
  const tapa = hoja(`
    <div class="qr-hoja etiqueta">
      <h2 style="font-size:40px;letter-spacing:-.03em">${esc(u.codigo)}</h2>
      <div class="qr-marco"><canvas id="lienzo"></canvas></div>
      <p class="al-margen" style="margin-top:14px">${esc([u.zona, u.tipo].filter(Boolean).join(' · '))}</p>
    </div>
    <button id="imprimir" class="boton ancho" style="margin-top:22px">Imprimirla</button>
    <button id="cerrar-etiqueta" class="boton callado ancho" style="margin-top:10px">Cerrar</button>`);
  dibujarQR(tapa.querySelector('#lienzo'), direccionDeUbicacion(u.codigo), { escala: 7, margen: 4 });
  tapa.querySelector('#imprimir').onclick = () => print();
  // Id propio: la etiqueta se abre ARRIBA de otra hoja que también tiene un
  // "Cerrar", y dos botones con el mismo nombre es un botón que no se sabe
  // cuál cierra.
  tapa.querySelector('#cerrar-etiqueta').onclick = () => tapa.remove();
}
