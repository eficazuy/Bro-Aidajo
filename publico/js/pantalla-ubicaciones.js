// El maestro de ubicaciones.

import {
  listarUbicaciones, guardarUbicacion, hayLugar, TIPOS_DE_LUGAR,
  componerCodigo, nombresDelRango, crearUbicacionesEnRango,
  queHayEn, borrarUbicacion, renombrarUbicacion
} from './maestros.js';
import { modeloDeUbicaciones, mirarPlanilla, importarUbicaciones, exportarUbicaciones } from './importar.js';
import { bajarCSV } from './planilla.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga, hojaAlCostado } from './ui.js';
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
        <button id="rango" class="boton" disabled>Crear un rack entero</button>
        <button id="nueva" class="boton callado" disabled>Una sola</button>
        <button id="importar" class="boton callado" disabled>Subir planilla</button>
        <button id="bajar" class="boton callado" disabled>Bajar planilla</button>
      </div>
    </div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 22px"></div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por nombre, zona o pasillo"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#nueva').onclick = () => editar(null, donde);
  donde.querySelector('#rango').onclick = () => porRango(donde);
  donde.querySelector('#bajar').onclick = async () => bajarCSV('posiciones.csv', await exportarUbicaciones());
  donde.querySelector('#importar').onclick = () => pantallaDeImportar({
    cual: 'ubicaciones',
    titulo: 'Subir el maestro de posiciones',
    modelo: () => bajarCSV('modelo-posiciones.csv', modeloDeUbicaciones()),
    mirar: (texto, comoSeLee) => mirarPlanilla(texto, 'ubicaciones', null, comoSeLee),
    importar: importarUbicaciones,
    alTerminar: () => pintarUbicaciones(donde)
  });
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  const yaCargo = mientrasCarga(donde);
  todas = await listarUbicaciones();
  yaCargo();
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
  const tapa = hojaAlCostado(donde, `
    <h2>${esAlta ? 'Nueva posición' : esc(u.codigo)}</h2>
    <p class="bajada">Si decís que ese lugar existe, existe. Lo único que no entra es un nombre de más de 24 caracteres, porque no entra en una etiqueta.</p>
    <label class="interruptor" style="margin-bottom:14px">
      <input type="checkbox" id="libre" ${esAlta ? '' : (u.pasillo ? '' : 'checked')}>
      <span>Nombre libre: es un muelle, una cámara, un lugar con nombre propio</span>
    </label>
    <label class="campo" id="campo-libre" hidden><span>Nombre</span>
      <input id="codigo" placeholder="MUELLE 1" maxlength="24" value="${esAlta ? '' : esc(u.codigo)}">
    </label>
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
      <label class="campo"><span>Nivel</span><input id="nivel" value="${esc(u?.nivelTexto ?? (u?.nivel ?? ''))}" placeholder="0 es el piso, o A"></label>
      <label class="campo"><span>Hueco</span><input id="hueco" value="${esc(u?.hueco || '')}"></label>
    </div>
    <div id="preview" class="aviso" style="margin:-4px 0 16px"></div>
    <div class="dos">
      <label class="campo"><span>Pallets que entran</span><input id="capacidad" value="${u?.capacidadPallets ?? 1}" inputmode="numeric"></label>
      <label class="campo"><span>Orden de recorrido</span><input id="secuencia" value="${u?.secuenciaPicking ?? ''}" inputmode="numeric"></label>
    </div>
    <p class="al-margen" style="margin:-6px 0 16px">
      El orden de recorrido es por dónde se pasa primero. Es lo que hace que preparar un pedido sea una sola vuelta y no ir y volver tres veces.
    </p>
    <h3 class="titulito">Qué aguanta este hueco</h3>
    <p class="al-margen" style="margin:-6px 0 14px">
      Lo que se cargue acá se respeta al poner mercadería: el peso y la capacidad frenan, la altura avisa. Vacío es "no me lo dijeron", y entonces no se controla.
    </p>
    <div class="dos">
      <label class="campo"><span>Peso máximo (kg)</span><input id="peso-max" value="${u?.pesoMax ?? ''}" inputmode="decimal" placeholder="Sin tope"></label>
      <label class="campo"><span>Altura libre (cm)</span><input id="altura-max" value="${u?.alturaMax ?? ''}" inputmode="numeric" placeholder="Sin tope"></label>
    </div>
    <div class="dos">
      <label class="campo"><span>De qué lado del pasillo</span>
        <select id="lado">
          <option value="">No me lo dijeron</option>
          ${['izquierdo', 'derecho'].map((x) => `<option ${u?.lado === x ? 'selected' : ''}>${x}</option>`).join('')}
        </select>
      </label>
    </div>
    <label class="interruptor"><input type="checkbox" id="mezcla-sku" ${u?.permiteMezclaSku ? 'checked' : ''}><span>Acepta más de un producto adentro</span></label>
    <label class="interruptor"><input type="checkbox" id="mezcla-lote" ${u?.permiteMezclaLote ? 'checked' : ''}><span>Acepta más de un lote del mismo producto</span></label>
    <p class="al-margen" style="margin:6px 0 16px">
      Un hueco de picking con dos productos adentro es un error de preparación esperando, y dos lotes en un hueco hacen imposible decir cuál salió.
    </p>
    <label class="interruptor"><input type="checkbox" id="bloqueada" ${u?.estado === 'bloqueada' ? 'checked' : ''}><span>Bloqueada: no recibe mercadería</span></label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Guardar posición</button>
    ${esAlta ? '' : `
      <button id="etiqueta" class="boton callado ancho" style="margin-top:10px">Ver la etiqueta</button>
      <button id="borrar" class="boton callado ancho peligro" style="margin-top:10px">Borrar la posición</button>`}
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  // EL NOMBRE SE ARMA SOLO y se ve mientras se escribe, para que nadie tenga
  // que adivinar si va a quedar 3-12-B-2 o 03-12-B-02.
  const libre = tapa.querySelector('#libre');
  const campoLibre = tapa.querySelector('#campo-libre');
  const preview = tapa.querySelector('#preview');
  const partes = () => ({
    pasillo: tapa.querySelector('#pasillo').value,
    modulo: tapa.querySelector('#modulo').value,
    nivel: tapa.querySelector('#nivel').value,
    hueco: tapa.querySelector('#hueco').value
  });
  // EL NOMBRE NO CAMBIA SI NADIE TOCÓ LO QUE LO ARMA. Una posición cargada por
  // planilla puede llamarse 03-12-B-02 y tener anotado el nivel 2: corregirle
  // la zona la rebautizaba 03-12-02-02, y la etiqueta del rack quedaba mal.
  const comoVino = componerCodigo(partes());
  const nombreQueQueda = () => {
    if (libre.checked) return tapa.querySelector('#codigo').value.trim().toUpperCase();
    const armado = componerCodigo(partes());
    return !esAlta && armado === comoVino ? u.codigo : armado;
  };
  const refrescarNombre = () => {
    campoLibre.hidden = !libre.checked;
    const n = nombreQueQueda();
    preview.hidden = libre.checked;
    preview.innerHTML = n
      ? `Se va a llamar <strong>${esc(n)}</strong>${!esAlta && n !== u.codigo ? ` (ahora se llama ${esc(u.codigo)})` : ''}`
      : 'Llená al menos el pasillo, o marcá nombre libre.';
  };
  ['#pasillo', '#modulo', '#nivel', '#hueco', '#codigo'].forEach((sel) => {
    tapa.querySelector(sel).oninput = refrescarNombre;
  });
  libre.onchange = refrescarNombre;
  refrescarNombre();

  tapa.querySelector('#borrar')?.addEventListener('click', async () => {
    const dicho = tapa.querySelector('#dicho');
    const { conMercaderia, conPallets } = await queHayEn(u.codigo);
    if (conMercaderia || conPallets) {
      avisar(dicho, conMercaderia
        ? `${u.codigo} tiene mercadería adentro. Sacala o movela primero: borrar la posición no haría desaparecer el stock, lo dejaría escondido.`
        : `${u.codigo} tiene un pallet parado ahí. Movelo o desarmalo primero.`, 'malo');
      return;
    }
    // Se pregunta una sola vez y se dice qué pasa con lo que ya ocurrió ahí.
    avisar(dicho, `Se borra ${u.codigo}. Lo que pasó ahí queda en el libro, porque el libro guarda el nombre y no el documento.`, '');
    dicho.innerHTML += '<div style="margin-top:12px"><button id="va" class="boton">Borrarla</button></div>';
    dicho.querySelector('#va').onclick = async () => {
      try {
        await borrarUbicacion(u.codigo);
        tapa.remove();
        pintarUbicaciones(donde);
      } catch (e) { avisar(dicho, e.message, 'malo'); }
    };
  });

  tapa.querySelector('#etiqueta')?.addEventListener('click', () => verEtiqueta(u));

  const v = (id) => tapa.querySelector(`#${id}`)?.value?.trim() ?? '';
  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const nombre = nombreQueQueda();
      if (!nombre) throw new Error('Llená al menos el pasillo, o marcá nombre libre y escribí el nombre.');
      // Renombrar es crear la nueva y borrar la vieja, y sólo se puede con la
      // posición vacía: se hace primero y si falla no se tocó nada más.
      if (!esAlta && nombre !== u.codigo) await renombrarUbicacion(u.codigo, nombre);
      await guardarUbicacion({
        codigo: nombre,
        zona: v('zona'),
        pasillo: v('pasillo'),
        modulo: v('modulo'),
        nivel: /^\d+$/.test(v('nivel')) ? Number(v('nivel')) : null,
        nivelTexto: v('nivel') || null,
        hueco: v('hueco'),
        tipo: tapa.querySelector('#tipo').value,
        capacidadPallets: Math.trunc(Number(v('capacidad') || 1)),
        secuenciaPicking: v('secuencia') === '' ? null : Number(v('secuencia')),
        // Vacío es null, que no es cero: sin tope de peso no se controla el
        // peso, y poner cero no dejaría entrar nada.
        pesoMax: v('peso-max') === '' ? null : Number(v('peso-max')),
        alturaMax: v('altura-max') === '' ? null : Number(v('altura-max')),
        lado: tapa.querySelector('#lado').value || null,
        permiteMezclaSku: tapa.querySelector('#mezcla-sku').checked,
        permiteMezclaLote: tapa.querySelector('#mezcla-lote').checked,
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

// --------------------------------------------------------- un rack de una vez
/**
 * NADIE CARGA UN RACK DE 240 HUECOS DE A UNO.
 *
 * Un rack es un producto cartesiano: pasillos por módulos por niveles por
 * huecos. Dicho en seis campos sale en diez segundos, y es la diferencia
 * entre que el encargado cargue el depósito entero el primer día o que
 * abandone en el hueco veinte.
 *
 * Antes de escribir nada muestra cuántas son y cómo se van a llamar las tres
 * primeras y la última, porque un alta de doscientas posiciones mal armada se
 * descubre tarde y se limpia a mano.
 */
function porRango(donde) {
  const tapa = hoja(`
    <h2>Crear un rack entero</h2>
    <p class="bajada">
      Decí de dónde a dónde va cada cosa y las creo todas. Lo que ya exista no se pisa.
      Un rango puede ser de números (1 a 10) o de letras sueltas (A a F).
    </p>
    <div class="dos">
      <label class="campo"><span>Zona</span><input id="zona" placeholder="Almacén"></label>
      <label class="campo"><span>Clase de lugar</span>
        <select id="tipo">${TIPOS_DE_LUGAR.map((t) => `<option ${t === 'rack' ? 'selected' : ''}>${t}</option>`).join('')}</select>
      </label>
    </div>
    ${[['pasillos', 'Pasillos', '1', '10'], ['modulos', 'Módulos o bahías', '1', '12'],
       ['niveles', 'Niveles', 'A', 'D'], ['huecos', 'Huecos por nivel', '1', '2']]
      .map(([id, rotulo, a, b]) => `
        <div class="dos">
          <label class="campo"><span>${rotulo}: desde</span><input id="${id}-desde" placeholder="${a}"></label>
          <label class="campo"><span>hasta</span><input id="${id}-hasta" placeholder="${b}"></label>
        </div>`).join('')}
    <div class="dos">
      <label class="campo"><span>Pallets por hueco</span><input id="capacidad" value="1" inputmode="numeric"></label>
      <label class="campo"><span>Orden de recorrido desde</span><input id="secuencia" placeholder="10" inputmode="numeric"></label>
    </div>
    <p class="al-margen" style="margin:-6px 0 16px">
      El orden de recorrido se numera en el orden en que se crean, que es caminando el depósito:
      pasillo por pasillo y módulo por módulo. Después se corrige a mano el que haga falta.
    </p>
    <div id="cuenta" class="aviso" style="margin:14px 0"></div>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Crearlas</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const v = (id) => tapa.querySelector(`#${id}`).value.trim();
  const rango = () => ({
    zona: v('zona'),
    tipo: tapa.querySelector('#tipo').value,
    pasillos: { desde: v('pasillos-desde'), hasta: v('pasillos-hasta') },
    modulos: { desde: v('modulos-desde'), hasta: v('modulos-hasta') },
    niveles: { desde: v('niveles-desde'), hasta: v('niveles-hasta') },
    huecos: { desde: v('huecos-desde'), hasta: v('huecos-hasta') },
    capacidadPallets: Math.trunc(Number(v('capacidad') || 1)),
    secuenciaDesde: v('secuencia') === '' ? null : Number(v('secuencia'))
  });

  const contar = () => {
    const cuenta = tapa.querySelector('#cuenta');
    try {
      const n = nombresDelRango(rango());
      if (!n.length) { cuenta.textContent = 'Todavía no alcanza: llená al menos el pasillo.'; return; }
      const muestra = n.length <= 4
        ? n.map((x) => x.codigo).join(', ')
        : `${n.slice(0, 3).map((x) => x.codigo).join(', ')} … ${n[n.length - 1].codigo}`;
      cuenta.innerHTML = `Son <strong>${numero(n.length)}</strong> posiciones: ${esc(muestra)}`;
    } catch (e) {
      cuenta.textContent = e.message;
    }
  };
  tapa.querySelectorAll('input, select').forEach((x) => { x.oninput = contar; x.onchange = contar; });
  contar();

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    b.textContent = 'Creándolas…';
    try {
      const r = await crearUbicacionesEnRango(rango());
      tapa.remove();
      await pintarUbicaciones(donde);
      // El resultado se dice en la pantalla que quedó, no en un cartel del
      // navegador que hay que ir a cerrar.
      const banda = document.createElement('div');
      banda.className = 'aviso';
      banda.style.margin = '0 0 18px';
      banda.textContent = r.creadas
        ? `Listo: ${r.creadas} posiciones nuevas${r.salteadas ? `, y ${r.salteadas} que ya existían y quedaron como estaban` : ''}.`
        : 'Ya existían todas: no se tocó ninguna.';
      donde.querySelector('#lista').before(banda);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
      b.textContent = 'Crearlas';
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
