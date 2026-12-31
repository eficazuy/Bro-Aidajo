// El maestro de productos.

import { MODULOS } from './nube.js';
import { listarProductos, guardarProducto, darDeBajaProducto, UNIDADES_BASE } from './maestros.js';
import { modeloDeProductos, mirarPlanilla, importarProductos, exportarProductos } from './importar.js';
import { bajarCSV } from './planilla.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga, hojaAlCostado } from './ui.js';
import { pantallaDeImportar } from './pantalla-importar.js';

let todos = [];

export async function pintarProductos(donde) {
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Productos</h1>
        <p class="bajada">El SKU es la llave y no se cambia nunca: todos los movimientos lo nombran. Uno mal cargado se da de baja y se crea de nuevo.</p>
      </div>
      <div class="acciones">
        <button id="nuevo" class="boton" disabled>Nuevo producto</button>
        <button id="importar" class="boton callado" disabled>Subir planilla</button>
        <button id="bajar" class="boton callado" disabled>Bajar planilla</button>
      </div>
    </div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 22px"></div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por SKU, descripción o código de barras"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#nuevo').onclick = () => editar(null, donde);
  donde.querySelector('#bajar').onclick = async () => bajarCSV('productos.csv', await exportarProductos());
  donde.querySelector('#importar').onclick = () => pantallaDeImportar({
    cual: 'productos',
    titulo: 'Subir el maestro de productos',
    modelo: () => bajarCSV('modelo-productos.csv', modeloDeProductos()),
    mirar: (texto) => mirarPlanilla(texto, 'productos'),
    importar: importarProductos,
    alTerminar: () => pintarProductos(donde)
  });
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  const yaCargo = mientrasCarga(donde);
  todos = await listarProductos();
  yaCargo();
  dibujar(donde, '');
}

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  const resumen = donde.querySelector('#resumen');

  // Un producto sin código de barras es un producto que el Bro no puede
  // escanear: lo va a tener que buscar por descripción con el celular en una
  // mano. Por eso es una de las tres cifras y no un detalle de la ficha.
  const enPie = todos.filter((p) => p.activo !== false);
  const sinCodigo = enPie.filter((p) => !(p.barcodes || []).length).length;
  resumen.innerHTML = !todos.length ? '' : [
    ['Productos', enPie.length, false],
    ['Sin código de barras', sinCodigo, sinCodigo > 0],
    ['Dados de baja', todos.length - enPie.length, false]
  ].map(([t, n, mal]) =>
    `<div class="tarjeta cifra"><span class="dato${mal ? ' cuidado' : ''}">${numero(n)}</span><span class="rotulo">${t}</span></div>`).join('');

  if (!todos.length) {
    lista.innerHTML = vacio('Todavía no hay productos. Podés cargar el primero a mano o subir tu planilla; si no tenés el formato, bajate el modelo.');
    return;
  }
  const vistos = filtrar(todos, texto, ['sku', 'descripcion']).filter((p) => p.activo !== false || texto);
  if (!vistos.length) {
    lista.innerHTML = vacio('No hay ningún producto que diga eso.');
    return;
  }
  lista.innerHTML = vistos.map((p) => {
    const otra = (p.presentaciones || []).find((x) => !x.esBase);
    const pie = [
      otra ? `${esc(otra.nombre)}${otra.unidades ? ` · ${numero(otra.unidades)} ${p.unidadBase}` : ' · no dice cuántas trae'}` : null,
      (p.barcodes || []).length ? `${p.barcodes.length} ${p.barcodes.length === 1 ? 'código' : 'códigos'}` : 'sin código de barras',
      p.controlaLote ? 'lleva lote' : null,
      p.activo === false ? 'dado de baja' : null
    ].filter(Boolean).join(' · ');
    return `
      <button class="renglon tocable" data-sku="${esc(p.sku)}">
        <span class="numero">${esc(p.unidadBase)}</span>
        <span class="crece">
          <span class="nombre">${esc(p.descripcion)}</span>
          <div class="al-pie">${esc(p.sku)} · ${pie}</div>
        </span>
      </button>`;
  }).join('');

  lista.querySelectorAll('[data-sku]').forEach((b) => {
    b.onclick = () => editar(todos.find((p) => p.sku === b.dataset.sku), donde);
  });
}

function editar(p, donde) {
  const esAlta = !p;
  const base = (p?.presentaciones || []).find((x) => x.esBase) || { nombre: 'Unidad', barcode: '', unidades: 1, esBase: true };
  const otra = (p?.presentaciones || []).find((x) => !x.esBase) || { nombre: '', barcode: '', unidades: null };

  const tapa = hojaAlCostado(donde, `
    <h2>${esAlta ? 'Nuevo producto' : esc(p.descripcion)}</h2>
    <p class="bajada">${esAlta ? 'El SKU que pongas acá no se va a poder cambiar.' : `SKU ${esc(p.sku)}. No se cambia.`}</p>
    ${esAlta ? `<label class="campo"><span>SKU</span><input id="sku" placeholder="CER-473"></label>` : ''}
    <label class="campo"><span>Descripción</span><input id="descripcion" value="${esc(p?.descripcion || '')}" placeholder="Lo que el Bro lee con la caja en la mano"></label>
    <label class="campo"><span>El stock se guarda en</span>
      <select id="unidadBase">${UNIDADES_BASE.map((u) => `<option ${p?.unidadBase === u ? 'selected' : ''}>${u}</option>`).join('')}</select>
    </label>
    <label class="campo"><span>Código de barras de la unidad</span><input id="barcode" value="${esc(base.barcode || '')}" inputmode="numeric"></label>

    <div class="tarjeta" style="margin:8px 0 18px">
      <h3 style="margin-bottom:6px">Cómo viene embalado</h3>
      <p class="al-margen" style="margin-bottom:14px">
        La caja tiene su propio código, distinto al de la unidad. Si el Bro escanea el de la caja, la plataforma suma lo que la caja trae.
      </p>
      <label class="campo"><span>Nombre</span><input id="presentacion" value="${esc(otra.nombre || '')}" placeholder="Caja x12"></label>
      <label class="campo"><span>Código de barras de la caja</span><input id="barcodePres" value="${esc(otra.barcode || '')}" inputmode="numeric"></label>
      <label class="campo"><span>Cuántas unidades trae</span><input id="unidades" value="${otra.unidades ?? ''}" inputmode="numeric" placeholder="Si no lo sabés, dejalo vacío"></label>
    </div>

    ${MODULOS.lotes ? `
    <label class="interruptor"><input type="checkbox" id="controlaLote" ${p?.controlaLote ? 'checked' : ''}><span>Lleva lote</span></label>
    <label class="interruptor"><input type="checkbox" id="controlaVencimiento" ${p?.controlaVencimiento ? 'checked' : ''}><span>Lleva vencimiento</span></label>` : ''}
    ${MODULOS.precios ? `<label class="campo"><span>Precio de venta, sin IVA</span><input id="precio" value="${p?.precio ?? ''}" inputmode="decimal"></label>` : ''}

    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Guardar producto</button>
    ${!esAlta && p.activo !== false ? `<button id="baja" class="boton callado ancho" style="margin-top:10px">Dar de baja</button>` : ''}
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const v = (id) => tapa.querySelector(`#${id}`)?.value?.trim() ?? '';
  const marcado = (id) => !!tapa.querySelector(`#${id}`)?.checked;

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#baja')?.addEventListener('click', async () => {
    await darDeBajaProducto(p.sku);
    tapa.remove();
    pintarProductos(donde);
  });

  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const presentaciones = [{ nombre: 'Unidad', barcode: v('barcode') || null, unidades: 1, esBase: true }];
      if (v('presentacion')) {
        presentaciones.push({
          nombre: v('presentacion'),
          barcode: v('barcodePres') || null,
          unidades: v('unidades') === '' ? null : Number(v('unidades')),
          esBase: false
        });
      }
      await guardarProducto({
        sku: esAlta ? v('sku') : p.sku,
        descripcion: v('descripcion'),
        unidadBase: tapa.querySelector('#unidadBase').value,
        presentaciones,
        controlaLote: marcado('controlaLote'),
        controlaVencimiento: marcado('controlaVencimiento'),
        precio: v('precio') === '' ? null : Number(v('precio')),
        activo: p?.activo !== false
      }, { esAlta });
      tapa.remove();
      pintarProductos(donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}
