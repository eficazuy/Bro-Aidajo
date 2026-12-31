// Las solicitudes de ajuste, desde el tablero del encargado.
//
// Un ajuste es el único movimiento donde el stock cambia sin que entre ni salga
// mercadería: con esa herramienta se tapa cualquier diferencia, así que no la
// maneja el que cuenta. Pero la rotura existe, y el único que la ve es el que
// está parado frente al rack: él la reporta y acá se resuelve.
//
// El que pide y el que aprueba son dos personas distintas a propósito. No es
// desconfianza: es que el encargado puede mirar el remito, la carga y el
// reclamo al proveedor, y el Bro con los guantes puestos no.

import { listarProductos } from './maestros.js';
import { solicitudesDeAjuste, aprobarAjuste, rechazarAjuste } from './stock.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga, preguntar } from './ui.js';

let todas = [];
let productos = [];
let filtro = 'pedido';

const FILTROS = [['pedido', 'Esperando'], ['aprobado', 'Aprobados'], ['rechazado', 'Rechazados'], ['todas', 'Todas']];
const DICEN = { pedido: 'esperando', aprobado: 'aprobado', rechazado: 'rechazado' };

const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;
const fecha = (t) => (t?.toDate
  ? t.toDate().toLocaleString('es-UY', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  : '—');

export async function pintarAjustes(donde) {
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Ajustes a resolver</h1>
        <p class="bajada">
          Lo que el piso reportó y todavía nadie resolvió. <strong>Aprobar mueve el stock</strong>
          y queda firmado por vos, con la solicitud colgada: el libro contesta quién lo vio y
          quién lo aprobó.
        </p>
      </div>
    </div>
    <div class="filtros" id="filtros" style="margin:22px 0 0">
      ${FILTROS.map(([id, t]) => `<button class="pildora" data-filtro="${id}" aria-pressed="${filtro === id}">${t}</button>`).join('')}
    </div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por producto, posición o motivo"></label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <div id="lista" class="lista"></div>`;

  donde.querySelectorAll('[data-filtro]').forEach((b) => {
    b.onclick = () => {
      filtro = b.dataset.filtro;
      donde.querySelectorAll('[data-filtro]').forEach((o) => o.setAttribute('aria-pressed', String(o.dataset.filtro === filtro)));
      dibujar(donde, donde.querySelector('#buscar').value);
    };
  });
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  const yaCargo = mientrasCarga(donde);
  [todas, productos] = await Promise.all([
    solicitudesDeAjuste({ soloPendientes: false }),
    listarProductos()
  ]);
  yaCargo();
  dibujar(donde, '');
}

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  if (!todas.length) {
    lista.innerHTML = vacio('No hay ninguna solicitud. Cuando alguien del piso reporte una rotura o un faltante, aparece acá.');
    return;
  }
  const delFiltro = filtro === 'todas' ? todas : todas.filter((a) => a.estado === filtro);
  // Se busca por lo que el encargado tiene en la cabeza: el producto que vio en
  // el reclamo, el hueco del que le hablaron, o el motivo.
  const conDescripcion = delFiltro.map((a) => ({ ...a, descripcion: describir(a.sku) }));
  const vistos = filtrar(conDescripcion, texto, ['sku', 'descripcion', 'ubicacion', 'motivo']);
  if (!vistos.length) {
    lista.innerHTML = vacio(texto
      ? 'No hay ninguna solicitud que diga eso.'
      : filtro === 'pedido'
        ? 'No hay nada esperando. Lo que el piso reporte va a aparecer acá.'
        : 'No hay ninguna acá. Probá con otro filtro.');
    return;
  }

  lista.innerHTML = vistos.map((a) => `
    <div class="renglon${a.estado === 'rechazado' ? ' apagado' : ''}">
      <span class="numero">${a.haciaArriba ? '+' : '−'}</span>
      <span class="crece">
        <span class="nombre">
          ${esc(a.descripcion)}${a.estado !== 'pedido' ? ` <span class="etiqueta">${DICEN[a.estado]}</span>` : ''}
        </span>
        <div class="al-pie">
          ${a.haciaArriba ? 'Sobran' : 'Faltan'} ${numero(a.cantidad)} en ${esc(a.ubicacion)}
          · ${esc(a.motivo)}
          · ${esc(a.pedidoPor?.nombre || 'el piso')}${a.pedidoPor?.numeroBro ? ` (Bro ${a.pedidoPor.numeroBro})` : ''}
          · ${fecha(a.pedidoEl)}
        </div>
        ${a.observacion ? `<div class="al-pie">“${esc(a.observacion)}”</div>` : ''}
        ${a.porque ? `<div class="al-pie">No se hizo: ${esc(a.porque)}</div>` : ''}
      </span>
      ${a.estado === 'pedido' ? `
        <span class="acciones-chicas">
          <button class="boton chico" data-aprobar="${esc(a.ajusteId)}">Aprobar</button>
          <button class="boton chico callado" data-rechazar="${esc(a.ajusteId)}">No</button>
        </span>` : ''}
    </div>`).join('');

  lista.querySelectorAll('[data-aprobar]').forEach((b) => {
    b.onclick = () => resolverQueSi(donde, todas.find((x) => x.ajusteId === b.dataset.aprobar), b);
  });
  lista.querySelectorAll('[data-rechazar]').forEach((b) => {
    b.onclick = () => decirQueNo(donde, todas.find((x) => x.ajusteId === b.dataset.rechazar));
  });
}

/** Aprobar mueve el stock, así que la pregunta dice el número y el lugar. */
async function resolverQueSi(donde, a, boton) {
  if (!a) return;
  const vale = await preguntar(
    `${a.haciaArriba ? 'Sumar' : 'Descontar'} ${numero(a.cantidad)} de ${describir(a.sku)} en ${a.ubicacion}, por "${a.motivo}". Esto mueve el stock y queda firmado por vos.`,
    [{ valor: 'si', texto: a.haciaArriba ? `Sumar ${numero(a.cantidad)}` : `Descontar ${numero(a.cantidad)}` }]
  );
  if (vale !== 'si') return;
  boton.disabled = true;
  try {
    await aprobarAjuste(a.ajusteId);
    avisar(donde.querySelector('#dicho'), `Listo. ${describir(a.sku)} en ${a.ubicacion} quedó ajustado.`, 'bien');
    await pintarAjustes(donde);
  } catch (e) {
    avisar(donde.querySelector('#dicho'), e.message, 'malo');
    boton.disabled = false;
  }
}

/**
 * Rechazar SIN decir por qué no sirve de nada: la misma solicitud vuelve
 * mañana, y el que la pidió sigue mirando la rotura sin saber qué hacer.
 */
function decirQueNo(donde, a) {
  if (!a) return;
  const tapa = hoja(`
    <h2>No ajustar</h2>
    <p class="bajada">
      ${esc(describir(a.sku))} en ${esc(a.ubicacion)}, por “${esc(a.motivo)}”.
      Escribí qué hacer con eso: lo va a leer el que lo reportó.
    </p>
    <label class="campo"><span>Por qué no</span>
      <textarea id="porque" rows="3" placeholder="Dejalo donde está, lo reclamo al proveedor y la semana que viene lo resolvemos"></textarea>
    </label>
    <div id="dicho-hoja" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Guardar</button>
    <button id="cancelar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`);

  tapa.querySelector('#cancelar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    try {
      await rechazarAjuste(a.ajusteId, tapa.querySelector('#porque').value);
      tapa.remove();
      avisar(donde.querySelector('#dicho'), 'Quedó anotado, y el que lo pidió lo va a ver desde el celular.', 'bien');
      await pintarAjustes(donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho-hoja'), e.message, 'malo');
    }
  };
}
