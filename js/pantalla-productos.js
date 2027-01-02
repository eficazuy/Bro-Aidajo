// El maestro de productos, y la ficha de cada uno.
//
// LA FICHA ES UNA PANTALLA, NO UNA VENTANITA. Con doce campos entraba en un
// panel al costado; con la ficha de verdad -identificación, embalajes,
// almacenamiento, lote, reposición y precio- mide más de mil pixeles de alto, y
// una ventana de mil pixeles es una ventana donde el botón de guardar no se ve.
// Así que la ficha ocupa la pantalla, se abre en modo lectura, tiene solapas, y
// el botón de guardar vive en el encabezado, que queda fijo arriba.

import { MODULOS } from './nube.js';
import {
  listarProductos, guardarProducto, darDeBajaProducto, volverAActivarProducto,
  UNIDADES_BASE, CAMPOS_DEL_PRODUCTO, loQueLeFalta
} from './maestros.js';
import { existencias, libro } from './stock.js';
import { modeloDeProductos, mirarPlanilla, importarProductos, exportarProductos } from './importar.js';
import { bajarCSV } from './planilla.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga, preguntar } from './ui.js';
import { pantallaDeImportar } from './pantalla-importar.js';
import { exigirCantidad } from './numeros.js';

let todos = [];
let filtro = 'activos';

const FILTROS = [
  ['activos', 'Activos'],
  ['baja', 'Dados de baja'],
  ['incompletos', 'Incompletos'],
  ['todos', 'Todos']
];

export async function pintarProductos(donde, sku = null) {
  donde.innerHTML = '<div id="aca"></div>';
  const yaCargo = mientrasCarga(donde.querySelector('#aca'));
  todos = await listarProductos();
  yaCargo();
  if (sku) return verFicha(donde, sku);
  return laLista(donde);
}

// --------------------------------------------------------------- la lista
function laLista(donde) {
  turno++;
  marcarLaDireccion(null);
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Productos</h1>
        <p class="bajada">El SKU es la llave y no se cambia nunca: todos los movimientos lo nombran. Uno mal cargado se da de baja y se crea de nuevo.</p>
      </div>
      <div class="acciones">
        <button id="nuevo" class="boton">Nuevo producto</button>
        <button id="importar" class="boton callado">Subir planilla</button>
        <button id="bajar" class="boton callado">Bajar planilla</button>
      </div>
    </div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 18px"></div>
    <div class="filtros" id="filtros" style="margin-bottom:14px">
      ${FILTROS.map(([id, t]) => `<button class="pildora" data-filtro="${id}" aria-pressed="${filtro === id}">${t}</button>`).join('')}
    </div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por SKU, descripción, marca o código de barras"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#nuevo').onclick = () => verFicha(donde, null);
  donde.querySelector('#bajar').onclick = async () => bajarCSV('productos.csv', await exportarProductos());
  donde.querySelector('#importar').onclick = () => pantallaDeImportar({
    cual: 'productos',
    titulo: 'Subir el maestro de productos',
    modelo: () => bajarCSV('modelo-productos.csv', modeloDeProductos()),
    mirar: (texto, comoSeLee) => mirarPlanilla(texto, 'productos', null, comoSeLee),
    importar: importarProductos,
    alTerminar: () => pintarProductos(donde)
  });
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);
  donde.querySelectorAll('[data-filtro]').forEach((b) => {
    b.onclick = () => {
      filtro = b.dataset.filtro;
      donde.querySelectorAll('[data-filtro]').forEach((o) => o.setAttribute('aria-pressed', String(o.dataset.filtro === filtro)));
      dibujar(donde, donde.querySelector('#buscar').value);
    };
  });
  dibujar(donde, '');
}

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  const resumen = donde.querySelector('#resumen');

  // Un producto sin código de barras es un producto que el Bro no puede
  // escanear: lo va a tener que buscar por descripción con el celular en una
  // mano. Por eso es una de las cifras y no un detalle de la ficha.
  const enPie = todos.filter((p) => p.activo !== false);
  const incompletos = enPie.filter((p) => loQueLeFalta(p).length);
  // LAS TARJETAS SON EL FILTRO. Decían un número y no se podían tocar, que es
  // justo lo que uno hace cuando lee "14 sin código de barras".
  resumen.innerHTML = !todos.length ? '' : [
    ['Productos', enPie.length, false, 'activos'],
    ['Fichas incompletas', incompletos.length, incompletos.length > 0, 'incompletos'],
    ['Dados de baja', todos.length - enPie.length, false, 'baja']
  ].map(([t, n, mal, cual]) =>
    `<button class="tarjeta cifra" data-filtro="${cual}" aria-pressed="${filtro === cual}">
       <span class="dato${mal ? ' cuidado' : ''}">${numero(n)}</span><span class="rotulo">${t}</span>
     </button>`).join('');
  resumen.querySelectorAll('[data-filtro]').forEach((b) => {
    b.onclick = () => {
      filtro = b.dataset.filtro;
      donde.querySelectorAll('#filtros [data-filtro]').forEach((o) => o.setAttribute('aria-pressed', String(o.dataset.filtro === filtro)));
      dibujar(donde, donde.querySelector('#buscar').value);
    };
  });

  if (!todos.length) {
    lista.innerHTML = vacio('Todavía no hay productos. Podés cargar el primero a mano o subir tu planilla; si no tenés el formato, bajate el modelo.');
    return;
  }

  const delFiltro = todos.filter((p) => {
    if (filtro === 'todos') return true;
    if (filtro === 'baja') return p.activo === false;
    if (filtro === 'incompletos') return p.activo !== false && loQueLeFalta(p).length > 0;
    return p.activo !== false;
  });
  const vistos = filtrar(delFiltro, texto, ['sku', 'descripcion', 'marca', 'familia', 'proveedor', 'barcodes']);
  if (!vistos.length) {
    lista.innerHTML = vacio(texto ? 'No hay ningún producto que diga eso.' : 'No hay ninguno acá. Probá con otro filtro.');
    return;
  }
  lista.innerHTML = vistos.map((p) => {
    const otra = (p.presentaciones || []).find((x) => !x.esBase);
    const falta = loQueLeFalta(p);
    const pie = [
      p.marca || null,
      otra ? `${esc(otra.nombre)}${otra.unidades ? ` · ${numero(otra.unidades)} ${p.unidadBase}` : ' · no dice cuántas trae'}` : null,
      (p.barcodes || []).length ? `${p.barcodes.length} ${p.barcodes.length === 1 ? 'código' : 'códigos'}` : 'sin código de barras',
      p.controlaLote ? 'lleva lote' : null,
      p.activo === false ? `dado de baja${p.motivoDeBaja ? `: ${esc(p.motivoDeBaja)}` : ''}` : null,
      p.activo !== false && falta.length ? `falta ${falta.join(', ')}` : null
    ].filter(Boolean).join(' · ');
    return `
      <button class="renglon tocable${p.activo === false ? ' apagado' : ''}" data-sku="${esc(p.sku)}">
        <span class="numero">${esc(p.unidadBase)}</span>
        <span class="crece">
          <span class="nombre">${esc(p.descripcion)}${p.activo === false ? ' <span class="etiqueta">baja</span>' : ''}</span>
          <div class="al-pie">${esc(p.sku)} · ${pie}</div>
        </span>
      </button>`;
  }).join('');

  lista.querySelectorAll('[data-sku]').forEach((b) => {
    b.onclick = () => irA(donde, b.dataset.sku);
  });
}

// ---------------------------------------------------------------- la ficha
const campo = (c, p, editando) => {
  const valor = p?.[c.campo] ?? '';
  if (c.como === 'lista') {
    return `<label class="campo"><span>${c.rotulo}</span>
      <select id="${c.campo}" ${editando ? '' : 'disabled'}>
        <option value="">Sin definir</option>
        ${c.opciones.map((o) => `<option ${valor === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
      </select></label>`;
  }
  const modo = c.como === 'texto' ? '' : 'inputmode="decimal"';
  return `<label class="campo"><span>${c.rotulo}</span>
    <input id="${c.campo}" value="${esc(String(valor))}" ${modo} ${editando ? '' : 'disabled'}></label>`;
};

/**
 * LA DIRECCIÓN ES UNA ETIQUETA, NO UNA ORDEN.
 *
 * La ficha tiene dirección propia -productos/CER-473-, así que se puede
 * compartir y abrir de una. Pero acá se escribe con `replaceState`, que NO
 * avisa a nadie: pintamos nosotros, en el acto.
 *
 * El primer intento fue al revés -cambiar el hash y dejar que el tablero
 * pintara- y salían las dos a la vez: la pantalla se dibujaba dos veces y la
 * segunda le arrancaba de abajo los botones a la primera, así que un toque
 * caía en un botón que ya no estaba en la página. Una pantalla, un dibujante.
 */
/**
 * EL QUE LLEGA TARDE NO DIBUJA.
 *
 * Abrir una ficha o la lista toma su tiempo -hay que leer la base-, y en ese
 * rato la persona puede haberse ido a otro lado. Cada vez que se pide una
 * pantalla se toma un número; cuando por fin está lista, dibuja sólo si el
 * número sigue siendo el suyo. Sin esto, el que volvía de guardar le pisaba
 * la pantalla al que ya estaba cargando el producto siguiente, y el toque
 * caía en un botón que ya no estaba.
 */
let turno = 0;

const marcarLaDireccion = (sku) => {
  const donde = sku ? `#productos/${encodeURIComponent(sku)}` : '#productos';
  if (location.hash !== donde) history.replaceState(null, '', donde);
};
const irA = (donde, sku) => { marcarLaDireccion(sku); return sku ? verFicha(donde, sku) : laLista(donde); };

async function verFicha(donde, sku) {
  const esAlta = !sku;
  const miTurno = ++turno;
  const esMiTurno = () => miTurno === turno;
  marcarLaDireccion(sku);
  const p = esAlta ? null : todos.find((x) => x.sku === sku);
  if (!esAlta && !p) return laLista(donde);
  // Se abre en modo lectura: la ficha se mira muchas más veces de las que se
  // corrige, y un formulario abierto invita a tocar lo que no se quería tocar.
  let editando = esAlta;
  let solapa = 'ficha';

  const grupos = [...new Set(CAMPOS_DEL_PRODUCTO
    .filter((c) => !(c.soloConLotes && !MODULOS.lotes) && !(c.soloConPrecios && !MODULOS.precios)
      && !(c.soloConPicking && !MODULOS.picking))
    .map((c) => c.de))];

  const pintar = async () => {
    if (!esMiTurno()) return;
    const base = (p?.presentaciones || []).find((x) => x.esBase) || { nombre: 'Unidad', barcode: '', unidades: 1, esBase: true };
    const otras = (p?.presentaciones || []).filter((x) => !x.esBase);
    const falta = p ? loQueLeFalta(p) : [];

    donde.innerHTML = `
      <div class="ficha">
        <header class="ficha-encabezado">
          <button id="volver" class="boton callado chico">Volver</button>
          <div class="ficha-quien">
            <div class="ficha-foto">${p?.imagen ? `<img src="${esc(p.imagen)}" alt="">` : esc(p?.unidadBase || 'UN')}</div>
            <div>
              <h1>${esc(p?.descripcion || 'Nuevo producto')}</h1>
              <p class="al-pie" id="elSubtitulo">${esAlta ? 'El SKU que pongas no se va a poder cambiar.' : `${esc(p.sku)}${p.activo === false ? ' · dado de baja' : ''}${falta.length ? ` · falta ${falta.join(', ')}` : ''}`}</p>
            </div>
          </div>
          <div class="ficha-cifras" id="cifras"><span class="al-pie">Contando lo que hay…</span></div>
          <div class="acciones">
            ${editando
              ? `<button id="guardar" class="boton">Guardar</button>
                 <button id="cancelar" class="boton callado">Cancelar</button>`
              : `<button id="editar" class="boton">Editar</button>
                 ${p?.activo === false
                   ? '<button id="reactivar" class="boton callado">Volver a activar</button>'
                   : '<button id="baja" class="boton callado">Dar de baja</button>'}`}
          </div>
        </header>

        <nav class="solapas">
          ${[['ficha', 'Ficha'], ['stock', 'Stock y posiciones'], ['movimientos', 'Movimientos']]
            .map(([id, t]) => `<button data-solapa="${id}" aria-pressed="${solapa === id}"${esAlta && id !== 'ficha' ? ' disabled' : ''}>${t}</button>`).join('')}
        </nav>

        <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
        <div id="cuerpo" class="ficha-cuerpo"></div>
      </div>`;

    const cuerpo = donde.querySelector('#cuerpo');
    if (solapa === 'ficha') {
      cuerpo.innerHTML = `
        <section class="tarjeta">
          <h3>Identificación</h3>
          ${esAlta ? '<label class="campo"><span>SKU</span><input id="sku" placeholder="CER-473"></label>' : ''}
          <label class="campo"><span>Descripción</span>
            <input id="descripcion" value="${esc(p?.descripcion || '')}" placeholder="Lo que el Bro lee con la caja en la mano" ${editando ? '' : 'disabled'}></label>
          <label class="campo"><span>El stock se guarda en</span>
            <select id="unidadBase" ${editando ? '' : 'disabled'}>${UNIDADES_BASE.map((u) => `<option ${p?.unidadBase === u ? 'selected' : ''}>${u}</option>`).join('')}</select>
          </label>
          ${CAMPOS_DEL_PRODUCTO.filter((c) => c.de === 'Identificación').map((c) => campo(c, p, editando)).join('')}
        </section>

        <section class="tarjeta">
          <h3>Unidades y embalajes</h3>
          <p class="al-margen" style="margin-bottom:14px">
            Cada nivel tiene su propio código: si el Bro escanea el de la caja, la plataforma suma lo que la caja trae.
          </p>
          <label class="campo"><span>Código de barras de la unidad</span>
            <input id="barcode" value="${esc(base.barcode || '')}" inputmode="numeric" ${editando ? '' : 'disabled'}></label>
          <div id="embalajes">
            ${(otras.length ? otras : [{ nombre: '', barcode: '', unidades: null }]).map((x, i) => unEmbalaje(x, i, editando)).join('')}
          </div>
          ${editando ? '<button id="masEmbalaje" class="boton callado chico" style="margin-top:8px">Agregar otro nivel</button>' : ''}
          <div class="dos" style="margin-top:14px">
            ${CAMPOS_DEL_PRODUCTO.filter((c) => c.de === 'Embalajes').map((c) => campo(c, p, editando)).join('')}
          </div>
          <label class="campo"><span>Peso de la unidad, en kilos</span>
            <input id="peso" value="${p?.peso ?? ''}" inputmode="decimal" ${editando ? '' : 'disabled'}></label>
        </section>

        ${grupos.filter((g) => !['Identificación', 'Embalajes'].includes(g)).map((g) => `
          <section class="tarjeta">
            <h3>${esc(g)}</h3>
            ${g === 'Lote y vencimiento' && MODULOS.lotes ? `
              <label class="interruptor"><input type="checkbox" id="controlaLote" ${p?.controlaLote ? 'checked' : ''} ${editando ? '' : 'disabled'}><span>Lleva lote</span></label>
              <label class="interruptor"><input type="checkbox" id="controlaVencimiento" ${p?.controlaVencimiento ? 'checked' : ''} ${editando ? '' : 'disabled'}><span>Lleva vencimiento</span></label>` : ''}
            <div class="dos">${CAMPOS_DEL_PRODUCTO.filter((c) => c.de === g).map((c) => campo(c, p, editando)).join('')}</div>
          </section>`).join('')}`;

      cuerpo.querySelector('#masEmbalaje')?.addEventListener('click', () => {
        const caja = cuerpo.querySelector('#embalajes');
        const i = caja.querySelectorAll('[data-embalaje]').length;
        caja.insertAdjacentHTML('beforeend', unEmbalaje({ nombre: '', barcode: '', unidades: null }, i, true));
      });
    } else if (solapa === 'stock') {
      cuerpo.innerHTML = '<p class="al-margen">Buscando dónde está…</p>';
      const hay = await existencias({ sku: p.sku });
      cuerpo.innerHTML = hay.length ? `
        <div class="lista">${hay.map((e) => `
          <div class="renglon">
            <span class="numero">${numero(e.cantidad)}</span>
            <span class="crece"><span class="nombre">${esc(e.ubicacion)}</span>
              <div class="al-pie">
                ${e.palletId && e.palletId !== 'SIN-PALLET' ? `${esc(e.palletId)} · ` : ''}
                ${MODULOS.lotes && e.loteId !== 'SIN-LOTE' ? `lote ${esc(String(e.loteId).split('__').pop())} · ` : ''}
                ${e.reservado ? `${numero(e.reservado)} comprometidas para un pedido` : 'todo libre'}
              </div></span>
          </div>`).join('')}</div>`
        : vacio('De este producto no hay nada cargado en ninguna posición.');
    } else {
      cuerpo.innerHTML = '<p class="al-margen">Buscando en el libro…</p>';
      const movs = await libro({ sku: p.sku, cuantos: 40 });
      cuerpo.innerHTML = movs.length ? `
        <div class="lista">${movs.map((m) => `
          <div class="renglon">
            <span class="numero">${numero(m.cantidad)}</span>
            <span class="crece"><span class="nombre">${esc(m.tipo)}</span>
              <div class="al-pie">
                ${m.desde ? `de ${esc(m.desde.ubicacion)}` : ''} ${m.hacia ? `a ${esc(m.hacia.ubicacion)}` : ''}
                ${m.quien?.nombre ? ` · ${esc(m.quien.nombre)}` : ''}
              </div></span>
          </div>`).join('')}</div>`
        : vacio('Este producto todavía no tiene movimientos.');
    }

    donde.querySelector('#volver').onclick = () => irA(donde, null);
    donde.querySelectorAll('[data-solapa]').forEach((b) => {
      b.onclick = () => { solapa = b.dataset.solapa; pintar(); };
    });
    donde.querySelector('#editar')?.addEventListener('click', () => { editando = true; pintar(); });
    donde.querySelector('#cancelar')?.addEventListener('click', () => {
      if (esAlta) return laLista(donde);
      editando = false; pintar();
    });
    donde.querySelector('#baja')?.addEventListener('click', () => laBaja(donde, p));
    donde.querySelector('#reactivar')?.addEventListener('click', async () => {
      try {
        await volverAActivarProducto(p.sku);
        await pintarProductos(donde, p.sku);
      } catch (e) { avisar(donde.querySelector('#dicho'), e.message, 'malo'); }
    });
    donde.querySelector('#guardar')?.addEventListener('click', () => guardar(donde, p, esAlta, esMiTurno));

    // El stock del encabezado se busca aparte: que tarde no puede frenar la
    // ficha, que es lo que el que la abrió vino a mirar.
    if (!esAlta) {
      existencias({ sku: p.sku }).then((hay) => {
        if (!esMiTurno()) return;
        const total = hay.reduce((t, e) => t + (e.cantidad || 0), 0);
        const libre = hay.reduce((t, e) => t + (e.cantidad || 0) - (e.reservado || 0), 0);
        const c = donde.querySelector('#cifras');
        if (c) {
          c.innerHTML = `
            <div><span class="dato">${numero(total)}</span><span class="rotulo">en el depósito</span></div>
            <div><span class="dato">${numero(libre)}</span><span class="rotulo">disponible</span></div>
            <div><span class="dato">${numero(hay.length)}</span><span class="rotulo">${hay.length === 1 ? 'posición' : 'posiciones'}</span></div>`;
        }
      }).catch(() => null);
    } else {
      donde.querySelector('#cifras').innerHTML = '';
    }
  };

  await pintar();
}

const unEmbalaje = (x, i, editando) => `
  <div class="tres" data-embalaje="${i}">
    <label class="campo"><span>Nivel ${i + 1}</span>
      <input id="emb-nombre-${i}" value="${esc(x.nombre || '')}" placeholder="Caja x12" ${editando ? '' : 'disabled'}></label>
    <label class="campo"><span>Su código</span>
      <input id="emb-barcode-${i}" value="${esc(x.barcode || '')}" inputmode="numeric" ${editando ? '' : 'disabled'}></label>
    <label class="campo"><span>Cuántas unidades trae</span>
      <input id="emb-unidades-${i}" value="${x.unidades ?? ''}" inputmode="numeric" placeholder="Si no se sabe, vacío" ${editando ? '' : 'disabled'}></label>
  </div>`;

async function guardar(donde, p, esAlta, esMiTurno = () => true) {
  const b = donde.querySelector('#guardar');
  b.disabled = true;
  const dicho = donde.querySelector('#dicho');
  const v = (id) => donde.querySelector(`#${id}`)?.value?.trim() ?? '';
  const num = (id) => (v(id) === '' ? null : exigirCantidad(v(id), 'KG'));
  const marcado = (id) => !!donde.querySelector(`#${id}`)?.checked;

  try {
    const presentaciones = [{ nombre: 'Unidad', barcode: v('barcode') || null, unidades: 1, esBase: true }];
    donde.querySelectorAll('[data-embalaje]').forEach((caja) => {
      const i = caja.dataset.embalaje;
      if (!v(`emb-nombre-${i}`)) return;
      presentaciones.push({
        nombre: v(`emb-nombre-${i}`),
        barcode: v(`emb-barcode-${i}`) || null,
        unidades: v(`emb-unidades-${i}`) === '' ? null : exigirCantidad(v(`emb-unidades-${i}`), 'UN'),
        esBase: false
      });
    });

    const datos = {
      sku: esAlta ? v('sku') : p.sku,
      descripcion: v('descripcion'),
      unidadBase: donde.querySelector('#unidadBase').value,
      presentaciones,
      peso: num('peso')
    };
    if (MODULOS.lotes) {
      datos.controlaLote = marcado('controlaLote');
      datos.controlaVencimiento = marcado('controlaVencimiento');
    }
    for (const c of CAMPOS_DEL_PRODUCTO) {
      if (!donde.querySelector(`#${c.campo}`)) continue;
      datos[c.campo] = c.como === 'texto' || c.como === 'lista' ? (v(c.campo) || null) : num(c.campo);
    }

    const guardado = await guardarProducto(datos, { esAlta });

    // SE ACTUALIZA LO QUE YA ESTÁ EN LA MANO, NO SE VUELVE A BAJAR TODO.
    //
    // Antes, guardar volvía a pedir el maestro entero y a dibujar al volver la
    // respuesta. Si para entonces la persona ya había tocado otra cosa, ese
    // dibujo tardío le pisaba la pantalla: quedaba mirando una ficha cuyos
    // botones eran de la anterior. Es la misma falla que costó el lienzo
    // nuevo por visita en el tablero, y acá volvía por la puerta de atrás.
    const suSku = datos.sku.toUpperCase();
    const esteYaEstaba = todos.findIndex((x) => x.sku === suSku);
    const alDia = { ...(esteYaEstaba >= 0 ? todos[esteYaEstaba] : {}), ...guardado, sku: suSku };
    if (esteYaEstaba >= 0) todos[esteYaEstaba] = alDia; else todos.push(alDia);

    // Se queda en la ficha recién guardada, que es donde uno sigue
    // completando: la lista es el paso de atrás. Salvo que mientras la base
    // contestaba la persona se haya ido a otro lado: lo guardado, guardado
    // está, pero su pantalla no se toca.
    if (!esMiTurno()) return;
    await verFicha(donde, suSku);
  } catch (e) {
    if (!esMiTurno()) return;
    avisar(dicho, e.message, 'malo');
    b.disabled = false;
  }
}

/**
 * LA BAJA PIDE MOTIVO, Y DICE QUÉ PASA CON EL CÓDIGO.
 *
 * Antes era un toque, aunque el producto tuviera mercadería cargada. El motor
 * ahora lo frena y dice dónde está; acá se pregunta el porqué, que es lo que
 * va a leer el que abra la ficha dentro de seis meses.
 */
function laBaja(donde, p) {
  const tapa = hoja(`
    <h2>Dar de baja ${esc(p.descripcion)}</h2>
    <p class="bajada">
      No se borra: los movimientos viejos lo nombran y tienen que seguir contando la historia.
      Deja de aparecer en las listas y no se puede pedir ni cargar.
    </p>
    <label class="campo"><span>¿Por qué?</span>
      <input id="motivo" placeholder="Lo discontinuó el proveedor" autocomplete="off"></label>
    <label class="interruptor"><input type="checkbox" id="liberar" checked>
      <span>Liberar sus códigos de barras</span></label>
    <p class="al-margen" style="margin:6px 0 14px">
      Dejalo tildado si lo vas a volver a crear con otro SKU: el código no puede ser de dos.
    </p>
    <div id="dicho-baja" class="aviso" style="margin:14px 0" hidden></div>
    <button id="confirmar" class="boton ancho">Darlo de baja</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`);

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#confirmar').onclick = async () => {
    const b = tapa.querySelector('#confirmar');
    b.disabled = true;
    try {
      await darDeBajaProducto(p.sku, {
        motivo: tapa.querySelector('#motivo').value,
        liberarCodigos: tapa.querySelector('#liberar').checked
      });
      tapa.remove();
      await pintarProductos(donde, p.sku);
    } catch (e) { avisar(tapa.querySelector('#dicho-baja'), e.message, 'malo'); b.disabled = false; }
  };
}
