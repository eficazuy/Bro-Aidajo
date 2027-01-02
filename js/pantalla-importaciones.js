// El control de cargas, desde el tablero del admin.
//
// Tres pantallas en una, porque son tres actos distintos del mismo papel:
// anunciar lo que viene, controlarlo contra lo que llegó, y recién después
// ingresarlo al stock.

import { MODULOS } from './nube.js';
import { listarProductos, listarUbicaciones } from './maestros.js';
import { listarMiembros } from './equipo.js';
import {
  TIPOS_DE_CARGA, ESTADOS, anunciar, anotarLineas, agregarLinea, borrarLinea, borrarCarga,
  lineas, lineasParaControlar,
  contarLinea, cerrarControl, ingresarAlStock, traerCarga, listarCargas, resumir
} from './importaciones.js';
import { leerCSV, adivinarColumnas, enFilas, numeroDe, armarCSV, bajarCSV } from './planilla.js';
import { campoConLista, exigir } from './elegir.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga, hojaAlCostado } from './ui.js';

let cargas = [];
let productos = [];
let ubicaciones = [];
let miembros = [];

const fecha = (t) => (t?.toDate
  ? t.toDate().toLocaleString('es-UY', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  : '—');

export async function pintarImportaciones(donde) {
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Cargas</h1>
        <p class="bajada">
          Controlar una carga no es ingresarla. El Bro cuenta en el muelle y cierra; la mercadería
          entra al stock recién cuando vos lo aprobás, y entra <strong>lo que se contó</strong>,
          no lo que el proveedor dijo que mandaba.
        </p>
      </div>
      <div class="acciones">
        <button id="anunciar" class="boton" disabled>Anunciar una carga</button>
      </div>
    </div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 22px"></div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por proveedor, remito o contenedor"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#anunciar').onclick = () => anunciarCarga(donde);
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  const yaCargo = mientrasCarga(donde);
  [cargas, productos, ubicaciones, miembros] = await Promise.all([
    listarCargas(), listarProductos(), listarUbicaciones(), listarMiembros()
  ]);
  yaCargo();
  dibujar(donde, '');
}

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  const resumen = donde.querySelector('#resumen');

  if (!cargas.length) {
    resumen.innerHTML = '';
    lista.innerHTML = vacio('No hay ninguna carga anunciada. Anunciá la próxima antes de que llegue el camión y el Bro la controla desde el celular.');
    return;
  }

  resumen.innerHTML = [
    ['Por llegar', cargas.filter((c) => c.estado === 'anunciada').length],
    ['En el muelle', cargas.filter((c) => c.estado === 'en control').length],
    ['Esperando tu visto bueno', cargas.filter((c) => String(c.estado).startsWith('cerrada')).length],
    ['Con diferencias', cargas.filter((c) => c.estado === 'cerrada con diferencias').length]
  ].map(([t, n], i) => `<div class="tarjeta cifra"><span class="dato${i === 3 && cargas.some((c) => c.estado === 'cerrada con diferencias') ? ' cuidado' : ''}">${numero(n)}</span><span class="rotulo">${t}</span></div>`).join('');

  const plano = cargas.map((c) => ({ ...c, remito: c.referencia?.remito || '', contenedor: c.referencia?.contenedor || '' }));
  const vistos = filtrar(plano, texto, ['proveedor', 'remito', 'contenedor', 'importacionId']);
  if (!vistos.length) { lista.innerHTML = vacio('No hay ninguna carga que diga eso.'); return; }

  lista.innerHTML = vistos.map((c) => `
    <button class="renglon tocable" data-carga="${esc(c.importacionId)}">
      <span class="numero ${c.estado === 'cerrada con diferencias' ? 'cuidado' : (c.estado === 'ingresada' ? '' : 'propio')}">${esc(String(c.lineas ?? 0))}</span>
      <span class="crece">
        <span class="nombre">${esc(c.proveedor)}${c.referencia?.remito ? ` · remito ${esc(c.referencia.remito)}` : ''}</span>
        <div class="al-pie">
          ${esc(ESTADOS[c.estado] || c.estado)} · ${esc(c.tipo)}
          ${c.asignadaA !== null && c.asignadaA !== undefined ? ` · la controla el Bro ${esc(String(c.asignadaA))}` : ''}
          ${c.eta ? ` · llega ${esc(fecha(c.eta))}` : ''}
        </div>
      </span>
    </button>`).join('');

  lista.querySelectorAll('[data-carga]').forEach((b) => {
    b.onclick = () => verCarga(b.dataset.carga, donde);
  });
}

// ---------------------------------------------------------------- anunciar
function anunciarCarga(donde) {
  const bros = miembros.filter((m) => m.rol === 'bro' && m.activo !== false);
  const tapa = hoja(`
    <h2>Anunciar una carga</h2>
    <p class="bajada">Lo que el proveedor dice que manda. Se anota antes de que llegue el camión, así el Bro abre el celular y empieza a contar.</p>
    <div class="dos">
      <label class="campo"><span>Qué clase de carga</span>
        <select id="tipo">${TIPOS_DE_CARGA.map((t) => `<option>${t}</option>`).join('')}</select>
      </label>
      <label class="campo"><span>Quién la manda</span><input id="proveedor" placeholder="Proveedor"></label>
    </div>
    <div class="dos">
      <label class="campo"><span>Remito</span><input id="remito"></label>
      <label class="campo"><span>Factura</span><input id="factura"></label>
    </div>
    <div class="dos">
      <label class="campo"><span>Contenedor</span><input id="contenedor" placeholder="Sólo si viene de afuera"></label>
      <label class="campo"><span>Cuándo llega</span><input id="eta" type="date"></label>
    </div>
    <label class="campo"><span>Quién la controla</span>
      <select id="bro">
        <option value="">El que esté en el muelle</option>
        ${bros.map((m) => `<option value="${esc(String(m.numeroBro))}">Bro ${esc(String(m.numeroBro))} · ${esc(m.nombre || '')}</option>`).join('')}
      </select>
    </label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Anunciarla</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const eta = tapa.querySelector('#eta').value;
      const id = await anunciar({
        tipo: tapa.querySelector('#tipo').value,
        proveedor: tapa.querySelector('#proveedor').value,
        referencia: {
          remito: tapa.querySelector('#remito').value.trim() || null,
          factura: tapa.querySelector('#factura').value.trim() || null,
          contenedor: tapa.querySelector('#contenedor').value.trim() || null
        },
        eta: eta ? new Date(`${eta}T12:00:00`) : null,
        asignadaA: tapa.querySelector('#bro').value ? Number(tapa.querySelector('#bro').value) : null
      });
      tapa.remove();
      await pintarImportaciones(donde);
      verCarga(id, donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// --------------------------------------------------------------- ver una
async function verCarga(id, donde) {
  const c = await traerCarga(id);
  const ls = await lineas(id);
  const r = resumir(ls);
  const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;
  const cerrada = String(c.estado).startsWith('cerrada');

  const renglon = (l) => {
    const dif = l.cerrada ? l.diferencia : null;
    const clase = dif === null ? '' : (dif === 0 ? '' : 'cuidado');
    return `
      <div class="renglon">
        <span class="numero ${clase}">${l.cerrada ? numero(l.cantidadContada) : '·'}</span>
        <span class="crece">
          <span class="nombre">${esc(describir(l.sku))}</span>
          <div class="al-pie">
            ${esc(l.sku)} · dice el remito ${numero(l.cantidadEsperada)}
            ${l.cerrada
              ? (dif === 0
                  ? ' · llegó completo'
                  : ` · <strong>${dif > 0 ? 'sobran' : 'faltan'} ${numero(Math.abs(dif))}</strong>`)
              : ' · sin contar'}
            ${l.contadaPor?.nombre ? ` · contó ${esc(l.contadaPor.nombre)}` : ''}
            ${l.recontada ? ' · recontada' : ''}
            ${l.observacion ? ` · ${esc(l.observacion)}` : ''}
          </div>
        </span>
        ${c.estado !== 'ingresada' ? `<button class="boton callado" data-contar="${esc(l.lineaId)}">${l.cerrada ? 'Corregir' : 'Contar'}</button>` : ''}
        ${c.estado !== 'ingresada' && l.cantidadContada === null ? `<button class="boton callado peligro" data-borrar="${esc(l.lineaId)}" title="Borrar esta línea">×</button>` : ''}
      </div>`;
  };

  const tapa = hojaAlCostado(donde, `
    <h2>${esc(c.proveedor)}</h2>
    <p class="bajada">
      ${esc(ESTADOS[c.estado] || c.estado)}. Es una ${esc(c.tipo)}${c.referencia?.remito ? `, remito ${esc(c.referencia.remito)}` : ''}${c.referencia?.contenedor ? `, contenedor ${esc(c.referencia.contenedor)}` : ''}.
      ${c.cerradaEl ? `Cerró el control ${esc(c.cerradaPor?.nombre || 'alguien')} el ${esc(fecha(c.cerradaEl))}.` : ''}
      ${c.ingresadaEl ? `La ingresó al stock ${esc(c.ingresadaPor?.nombre || 'alguien')} el ${esc(fecha(c.ingresadaEl))}.` : ''}
    </p>

    ${ls.length ? `<div class="tarjetas" style="margin:0 0 18px">
      <div class="tarjeta cifra"><span class="dato">${numero(r.contadas)}/${numero(r.lineas)}</span><span class="rotulo">Contadas</span></div>
      <div class="tarjeta cifra"><span class="dato${r.faltantes.length ? ' cuidado' : ''}">${numero(r.faltantes.length)}</span><span class="rotulo">Con faltante</span></div>
      <div class="tarjeta cifra"><span class="dato${r.sobrantes.length ? ' cuidado' : ''}">${numero(r.sobrantes.length)}</span><span class="rotulo">Con sobrante</span></div>
    </div>` : ''}

    <div class="lista" style="margin-bottom:20px">
      ${ls.length ? ls.map(renglon).join('') : vacio('Todavía no tiene líneas: anotá lo que dice el remito, a mano o subiendo la planilla.')}
    </div>

    ${c.estado !== 'ingresada' ? `<button id="aMano" class="boton ancho">Anotar una línea del remito</button>` : ''}
    ${c.estado !== 'ingresada' ? `<button id="lineas" class="boton callado ancho" style="margin-top:10px">Subir el remito como planilla</button>` : ''}
    ${ls.length && !cerrada && c.estado !== 'ingresada' ? `<button id="cerrarcontrol" class="boton ancho" style="margin-top:10px">Terminar el control</button>` : ''}
    ${cerrada ? `<button id="ingresar" class="boton ancho" style="margin-top:10px">Ingresarla al stock</button>` : ''}
    ${ls.length ? `<button id="bajar" class="boton callado ancho" style="margin-top:10px">Bajar el control en planilla</button>` : ''}
    ${c.estado !== 'ingresada' ? `<button id="borrarcarga" class="boton callado ancho peligro" style="margin-top:10px">Borrar esta carga</button>` : ''}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="cerrarhoja" class="boton callado ancho" style="margin-top:10px">Cerrar</button>`, { ancha: true });

  const rehacer = async () => { tapa.remove(); await pintarImportaciones(donde); verCarga(id, donde); };
  const fallar = (e) => avisar(tapa.querySelector('#dicho'), e.message, 'malo');

  tapa.querySelector('#cerrarhoja').onclick = () => tapa.remove();
  tapa.querySelector('#lineas')?.addEventListener('click', () => { tapa.remove(); subirLineas(c, donde); });
  tapa.querySelector('#aMano')?.addEventListener('click', () => { tapa.remove(); lineaAMano(c, donde); });
  tapa.querySelectorAll('[data-borrar]').forEach((b) => {
    b.onclick = async () => {
      try { await borrarLinea(c.importacionId, b.dataset.borrar); await rehacer(); } catch (e) { fallar(e); }
    };
  });
  tapa.querySelector('#borrarcarga')?.addEventListener('click', async () => {
    const dicho = tapa.querySelector('#dicho');
    avisar(dicho, `Se borra la carga de ${c.proveedor} con sus ${ls.length} líneas. No hay stock tocado: todavía no entró.`, '');
    dicho.innerHTML += '<div style="margin-top:12px"><button id="va" class="boton">Borrarla</button></div>';
    dicho.querySelector('#va').onclick = async () => {
      try {
        await borrarCarga(c.importacionId);
        tapa.remove();
        await pintarImportaciones(donde);
      } catch (e) { fallar(e); }
    };
  });
  tapa.querySelectorAll('[data-contar]').forEach((b) => {
    b.onclick = () => { tapa.remove(); contar(c, b.dataset.contar, donde); };
  });
  tapa.querySelector('#cerrarcontrol')?.addEventListener('click', async () => {
    try {
      const fin = await cerrarControl(id);
      await rehacer();
      if (fin.diferencias) {
        avisar(document.querySelector('.hoja #dicho'),
          `Control cerrado con ${fin.diferencias} ${fin.diferencias === 1 ? 'diferencia' : 'diferencias'}. El stock no se tocó: revisá y aprobá el ingreso.`, 'malo');
      }
    } catch (e) { fallar(e); }
  });
  tapa.querySelector('#ingresar')?.addEventListener('click', () => { tapa.remove(); ingresar(c, donde); });
  tapa.querySelector('#bajar')?.addEventListener('click', () => {
    const filas = ls.map((l) => [l.sku, describir(l.sku), l.cantidadEsperada, l.cantidadContada ?? '', l.diferencia ?? '', l.contadaPor?.nombre || '', l.observacion || '']);
    bajarCSV(`control-${c.proveedor}-${id}.csv`,
      armarCSV(['SKU', 'Descripción', 'Dice el remito', 'Contado', 'Diferencia', 'Quién contó', 'Observación'], filas));
  });
}

// ------------------------------------------------- una línea del remito a mano
/**
 * El remito de tres renglones no tiene planilla: tiene un papel. Esta ventana
 * hace una cosa sola, anotar un producto de ese papel, y se queda abierta para
 * el siguiente: en un remito se anotan varios seguidos, y cerrar y volver a
 * abrir cinco veces es lo que hace que el encargado termine usando Excel.
 */
function lineaAMano(c, donde) {
  const tapa = hoja(`
    <h2>Anotar lo que dice el remito</h2>
    <p class="bajada">
      Esto es lo que el proveedor DIJO que manda, no lo que llegó. Lo que llegó lo cuenta
      el que recibe, y la diferencia entre los dos es el reclamo.
    </p>
    ${campoConLista({ id: 'sku', rotulo: 'Producto', ayuda: 'Escribí el nombre o el código',
      opciones: productos.filter((x) => x.activo !== false).map((x) => ({ valor: x.sku, dice: x.descripcion })) })}
    <label class="campo"><span>Cuántos dice el remito</span><input id="cantidad" inputmode="decimal"></label>
    ${MODULOS.lotes ? `<div class="dos">
      <label class="campo"><span>Lote</span><input id="lote"></label>
      <label class="campo"><span>Vencimiento</span><input id="vencimiento" type="date"></label>
    </div>` : ''}
    <label class="campo"><span>Cómo lo llama el proveedor</span>
      <input id="descripcion" placeholder="Opcional: el nombre que figura en su remito">
    </label>
    <div id="puestas" class="lista" style="margin:16px 0"></div>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Anotarla y seguir</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Listo</button>`, { ancha: true });

  const v = (id) => tapa.querySelector(`#${id}`)?.value?.trim() ?? '';
  const puestas = [];

  tapa.querySelector('#cerrar').onclick = () => { tapa.remove(); verCarga(c.importacionId, donde); };
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const sku = exigir(tapa.querySelector('#sku'), 'el producto');
      await agregarLinea(c.importacionId, {
        sku,
        cantidadEsperada: Number(v('cantidad')),
        loteEsperado: v('lote') || null,
        vencimientoEsperado: v('vencimiento') || null,
        descripcionProveedor: v('descripcion') || null
      });
      puestas.unshift(`${sku} · ${numero(Number(v('cantidad')))}`);
      tapa.querySelector('#puestas').innerHTML = puestas
        .map((t) => `<div class="renglon"><span class="crece"><span class="nombre">${esc(t)}</span></span></div>`).join('');
      // El producto y la cantidad se limpian; el resto no, porque en un remito
      // suele repetirse el lote y el vencimiento de toda la partida.
      tapa.querySelector('#sku').value = '';
      tapa.querySelector('#cantidad').value = '';
      tapa.querySelector('#descripcion').value = '';
      tapa.querySelector('#sku').focus();
      tapa.querySelector('#dicho').hidden = true;
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
    }
    b.disabled = false;
  };
}

// ----------------------------------------------------- las líneas del remito
// EN ORDEN DE PRIORIDAD, que es lo que hace que "Codigo de Articulo" se quede
// con el SKU antes de que "Detalle" se lo lleve por parecido.
const CAMPOS_DE_REMITO = [
  { campo: 'sku', rotulo: 'SKU', palabras: ['sku', 'codigo de articulo', 'codigo', 'articulo', 'producto', 'item'] },
  { campo: 'cantidadEsperada', rotulo: 'Cantidad', palabras: ['cantidad', 'cant', 'unidades', 'bultos', 'qty'] },
  { campo: 'descripcionProveedor', rotulo: 'Descripción del proveedor', palabras: ['descripcion', 'detalle', 'nombre'] },
  { campo: 'loteEsperado', rotulo: 'Lote', palabras: ['lote', 'batch', 'partida'] },
  { campo: 'vencimientoEsperado', rotulo: 'Vencimiento', palabras: ['vencimiento', 'vence', 'caducidad'] }
];

function subirLineas(c, donde) {
  const campos = CAMPOS_DE_REMITO.filter((x) => MODULOS.lotes || !['loteEsperado', 'vencimientoEsperado'].includes(x.campo));
  const tapa = hoja(`
    <h2>Las líneas del remito</h2>
    <p class="bajada">Subí el remito del proveedor como planilla. Antes de tocar nada te muestro qué entendí de cada columna.</p>
    <button id="modelo" class="boton callado ancho" style="margin-bottom:14px">Bajar el archivo modelo</button>
    <label class="elegir"><input id="archivo" type="file" accept=".csv,text/csv" hidden><span>Elegir la planilla</span></label>
    <div id="previa" style="margin:16px 0"></div>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho" hidden>Anotar las líneas</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  let filas = [];
  tapa.querySelector('#cerrar').onclick = () => { tapa.remove(); verCarga(c.importacionId, donde); };
  tapa.querySelector('#modelo').onclick = () => bajarCSV('modelo-remito.csv',
    armarCSV(campos.map((x) => x.rotulo), [['CER-473', 'Cerveza rubia 473 cc', '240'].concat(MODULOS.lotes ? ['L-2027-01', '2027-06-30'] : [])]));

  tapa.querySelector('#archivo').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const crudas = leerCSV(await f.text());
      if (crudas.length < 2) throw new Error('La planilla no tiene filas debajo del encabezado.');
      const encabezados = crudas[0];
      const mapa = adivinarColumnas(encabezados, campos);
      if (mapa.sku === undefined || mapa.cantidadEsperada === undefined) {
        throw new Error('No encuentro la columna del código ni la de la cantidad. Fijate que el encabezado esté en la primera fila.');
      }
      filas = enFilas(crudas, mapa).map((x) => ({ ...x, cantidadEsperada: numeroDe(x.cantidadEsperada) }))
        .filter((x) => x.sku && x.cantidadEsperada > 0);

      const sinMaestro = filas.filter((x) => !productos.some((p) => p.sku === x.sku));
      tapa.querySelector('#previa').innerHTML = `
        <div>
          <p><strong>${numero(filas.length)}</strong> ${filas.length === 1 ? 'línea' : 'líneas'} leídas.</p>
          <ul class="lectura">${campos.map((x) => `<li>${esc(x.rotulo)}: ${mapa[x.campo] !== undefined ? `columna <strong>${esc(encabezados[mapa[x.campo]])}</strong>` : 'no la encontré'}</li>`).join('')}</ul>
          ${sinMaestro.length ? `<p class="malo">${numero(sinMaestro.length)} ${sinMaestro.length === 1 ? 'SKU no está' : 'SKU no están'} en el maestro de productos: ${esc(sinMaestro.slice(0, 4).map((x) => x.sku).join(', '))}${sinMaestro.length > 4 ? '…' : ''}. Se anotan igual, pero no van a poder ingresar al stock hasta que los des de alta.</p>` : ''}
        </div>`;
      tapa.querySelector('#guardar').hidden = !filas.length;
    } catch (err) {
      avisar(tapa.querySelector('#dicho'), err.message, 'malo');
    }
  };

  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      await anotarLineas(c.importacionId, filas);
      tapa.remove();
      await pintarImportaciones(donde);
      verCarga(c.importacionId, donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// ---------------------------------------------------------------- contar
/**
 * LA PANTALLA NO TIENE EL NÚMERO ESPERADO mientras la línea no esté contada:
 * lineasParaControlar no se lo da. Así no hay forma de mostrarlo sin querer.
 */
async function contar(c, lineaId, donde) {
  const ls = await lineasParaControlar(c.importacionId);
  const l = ls.find((x) => x.lineaId === lineaId);
  if (!l) return;
  const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;

  const tapa = hoja(`
    <h2>${esc(describir(l.sku))}</h2>
    <p class="bajada">
      ${esc(l.sku)}${l.descripcionProveedor ? ` · el proveedor le dice "${esc(l.descripcionProveedor)}"` : ''}.
      ${l.cerrada
        ? `Ya se contaron ${numero(l.cantidadContada)} contra ${numero(l.cantidadEsperada)} del remito.`
        : 'Contá lo que bajó del camión. El número del remito aparece recién cuando guardes.'}
    </p>
    <label class="campo"><span>Cuántos contaste</span><input id="cantidad" inputmode="decimal" autofocus></label>
    <p class="al-margen" style="margin:-6px 0 14px">
      El total de lo que bajó del camión, esté como esté. Abajo se parte.
    </p>
    <div class="dos">
      <label class="campo"><span>Dañadas</span><input id="danadas" inputmode="numeric" placeholder="0"></label>
      <label class="campo"><span>Rechazadas</span><input id="rechazadas" inputmode="numeric" placeholder="0"></label>
    </div>
    <p class="al-margen" style="margin:-6px 0 16px">
      Lo dañado entra a <strong>cuarentena</strong>: existe y hay que reclamarlo, pero de ahí
      no se vende. Lo rechazado <strong>no entra</strong>: se vuelve con el chofer y queda
      anotado. Lo que no digas acá entra como bueno.
    </p>
    ${MODULOS.lotes ? `
      <h3 class="titulito">El lote que de verdad vino</h3>
      <p class="al-margen" style="margin:-6px 0 14px">
        ${l.loteEsperado ? `El remito anuncia <strong>${esc(l.loteEsperado)}</strong>${l.vencimientoEsperado ? ` con vencimiento ${esc(l.vencimientoEsperado)}` : ''}.` : 'El remito no anuncia ningún lote.'}
        Si la caja trae otro, escribilo: el día que haya que retirar un lote del mercado, los
        clientes se buscan por este número.
      </p>
      <div class="dos">
        <label class="campo"><span>Lote</span><input id="lote-real" value="${esc(l.loteReal || '')}" placeholder="${esc(l.loteEsperado || 'Como viene en la caja')}" autocomplete="off"></label>
        <label class="campo"><span>Vence</span><input id="vence-real" type="date" value="${esc(l.vencimientoReal || '')}"></label>
      </div>` : ''}
    <label class="campo"><span>Observación</span><input id="observacion" placeholder="Caja rota, mal etiquetado, lo que haga falta"></label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Guardar lo contado</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const volver = () => { tapa.remove(); verCarga(c.importacionId, donde); };
  tapa.querySelector('#cerrar').onclick = volver;

  let yaPidioRecuento = false;
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const fin = await contarLinea(c.importacionId, lineaId, {
        cantidadContada: tapa.querySelector('#cantidad').value,
        dañadas: tapa.querySelector('#danadas').value.trim() || null,
        rechazadas: tapa.querySelector('#rechazadas').value.trim() || null,
        loteReal: tapa.querySelector('#lote-real')?.value.trim() || null,
        vencimientoReal: tapa.querySelector('#vence-real')?.value || null,
        observacion: tapa.querySelector('#observacion').value.trim() || null,
        recontada: yaPidioRecuento
      });
      if (fin.pedirRecuento && !yaPidioRecuento) {
        // Sin decirle cuánto tendría que dar: si se lo decís, el segundo conteo
        // no es un conteo, es copiar el número.
        yaPidioRecuento = true;
        avisar(tapa.querySelector('#dicho'), 'Quedó guardado. Contalo una vez más, por favor, y escribí de nuevo lo que te dé.', 'malo');
        tapa.querySelector('#cantidad').value = '';
        tapa.querySelector('#cantidad').focus();
        b.disabled = false;
        b.textContent = 'Guardar el recuento';
        return;
      }
      volver();
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// --------------------------------------------------------------- ingresar
function ingresar(c, donde) {
  const tapa = hoja(`
    <h2>Ingresar al stock</h2>
    <p class="bajada">
      Entra <strong>lo que se contó</strong>, no lo que dice el remito. Lo que no llegó no entra, y
      la diferencia queda anotada en el control para reclamarle al proveedor.
    </p>
    ${campoConLista({ id: 'ubicacion', rotulo: 'A qué posición entra', ayuda: 'MUELLE 1',
      opciones: ubicaciones.map((u) => ({ valor: u.codigo, dice: u.zona || '' })) })}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Ingresarla</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cerrar').onclick = () => { tapa.remove(); verCarga(c.importacionId, donde); };
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const { aCuarentena } = await ingresarAlStock(c.importacionId, { ubicacion: exigir(tapa.querySelector('#ubicacion'), 'a qué posición entra') });
      tapa.remove();
      await pintarImportaciones(donde);
      verCarga(c.importacionId, donde);
      // Lo dañado no se nombra al pasar: alguien tiene que ir a buscarlo a
      // cuarentena y decidir qué se hace con eso.
      if (aCuarentena > 0) {
        avisar(donde.querySelector('#dicho') || donde,
          `Entró todo. ${numero(aCuarentena)} ${aCuarentena === 1 ? 'unidad quedó' : 'unidades quedaron'} en CUARENTENA, que no se vende: hay que reclamarlas y decidir qué hacer.`, 'malo');
      }
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}
