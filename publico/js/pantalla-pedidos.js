// Los pedidos, desde el tablero del admin.
//
// La pantalla está ordenada por el único eje que importa en la salida: en qué
// parte del camino está cada pedido. Primero lo que espera que alguien haga
// algo, después lo que ya salió.

import { leerCantidad, exigirCantidad } from './numeros.js';
import { MODULOS } from './nube.js';
import { listarClientes } from './clientes.js';
import { listarProductos } from './maestros.js';
import {
  ESTADOS, listarPedidos, traerPedido, lineasDelPedido, crearPedido, ponerLinea, sacarLinea,
  confirmarPedido, aPreparacion, terminarPreparacion, despachar, cancelarPedido,
  quienPuedeEditar, disponiblePorProducto
} from './pedidos.js';
import { listarMiembros } from './equipo.js';
import { quienSoy } from './sesion.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga, hojaAlCostado, preguntar } from './ui.js';

let pedidos = [];
let clientes = [];
let productos = [];
let bros = [];
let disponible = new Map();
let yo = null;

const plata = (n) => (n === null || n === undefined ? '—' : `$ ${numero(n)}`);
const fecha = (t) => {
  // Un día guardado como texto (2027-01-15) se muestra tal cual, sin pasarlo
  // por Date: pasarlo por Date es justo lo que lo corría un día para atrás.
  if (typeof t === 'string' && /^\d{4}-\d{2}-\d{2}/.test(t)) {
    const [, mes, dia] = t.slice(0, 10).split('-');
    return `${dia}/${mes}`;
  }
  return t?.toDate ? t.toDate().toLocaleDateString('es-UY', { day: '2-digit', month: '2-digit' }) : '—';
};
// El nombre que vale es el que el pedido se guardó el día que se hizo. La
// lista de clientes es sólo el respaldo, por los pedidos viejos que no lo
// tienen anotado.
const nombreDe = (p) => (typeof p === 'object'
  ? p.nombreCliente || clientes.find((c) => c.clienteId === p.clienteId)?.nombre || p.clienteId
  : clientes.find((c) => c.clienteId === p)?.nombre || p);

export async function pintarPedidos(donde, quienSoyYo) {
  yo = quienSoyYo || quienSoy.cache || { rol: 'admin' };
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Pedidos</h1>
        <p class="bajada">
          Un pedido se edita libremente hasta que alguien empieza a caminar el depósito. De ahí
          en adelante cada cambio es un viaje más de una persona, así que lo autorizás vos y
          queda firmado.
        </p>
      </div>
      <div class="acciones"><button id="nuevo" class="boton" disabled>Nuevo pedido</button></div>
    </div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 22px"></div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por número, cliente o referencia"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);
  donde.querySelector('#nuevo').onclick = () => nuevoPedido(donde);

  const yaCargo = mientrasCarga(donde);
  [pedidos, clientes, productos, bros, disponible] = await Promise.all([
    listarPedidos(), listarClientes(), listarProductos(), listarMiembros(), disponiblePorProducto()
  ]);
  bros = bros.filter((m) => m.rol === 'bro' && m.activo !== false);
  donde.querySelector('#nuevo').disabled = false;
  yaCargo();
  dibujar(donde, '');
}

function dibujar(donde, texto) {
  const resumen = donde.querySelector('#resumen');
  const lista = donde.querySelector('#lista');

  const cuantos = (e) => pedidos.filter((p) => p.estado === e).length;
  resumen.innerHTML = [
    ['Sin confirmar', cuantos('borrador'), false],
    ['Para preparar', cuantos('confirmado'), cuantos('confirmado') > 0],
    ['Preparándose', cuantos('en preparación'), false],
    ['Listos para salir', cuantos('preparado'), cuantos('preparado') > 0]
  ].map(([t, n, mal]) => `<div class="tarjeta cifra"><span class="dato${mal ? ' cuidado' : ''}">${numero(n)}</span><span class="rotulo">${t}</span></div>`).join('');

  if (!pedidos.length) {
    lista.innerHTML = vacio('Todavía no hay pedidos. El primero lo podés armar vos o puede entrar por un vendedor.');
    return;
  }
  const plano = pedidos.map((p) => ({ ...p, cliente: nombreDe(p) }));
  const vistos = filtrar(plano, texto, ['pedidoId', 'cliente', 'referencia', 'estado']);
  if (!vistos.length) { lista.innerHTML = vacio('No hay pedidos que digan eso.'); return; }

  lista.innerHTML = vistos.map((p) => `
    <button class="renglon tocable" data-pedido="${esc(p.pedidoId)}">
      <span class="numero ${p.prioridad === 'urgente' && p.estado !== 'despachado' ? 'cuidado' : ''}">${esc(String(p.numero))}</span>
      <span class="crece">
        <span class="nombre">${esc(p.cliente)}${p.prioridad === 'urgente' ? ' · <strong>urgente</strong>' : ''}</span>
        <div class="al-pie">
          ${esc(ESTADOS[p.estado] || p.estado)}
          ${p.referencia ? ` · ${esc(p.referencia)}` : ''}
          · entrega ${esc(fecha(p.fechaEntrega))}
          ${p.asignadoA ? ` · lo prepara el Bro ${esc(String(p.asignadoA))}` : ''}
          ${MODULOS.precios && p.importe !== null ? ` · ${esc(plata(p.importe))} + IVA` : ''}
          ${p.completo === false ? ' · <strong>salió incompleto</strong>' : ''}
        </div>
      </span>
    </button>`).join('');

  lista.querySelectorAll('[data-pedido]').forEach((b) => {
    b.onclick = () => verPedido(b.dataset.pedido, donde);
  });
}

// ------------------------------------------------------------- uno abierto
async function verPedido(id, donde) {
  const p = await traerPedido(id);
  const lineas = (await lineasDelPedido(id)).filter((l) => l.cantidadPedida > 0);
  const puede = quienPuedeEditar(p, yo);
  const cliente = clientes.find((c) => c.clienteId === p.clienteId);

  const tapa = hojaAlCostado(donde, `
    <h2>Pedido ${esc(String(p.numero))} · ${esc(nombreDe(p))}</h2>
    <p class="bajada">
      ${esc(ESTADOS[p.estado] || p.estado)} · entrega en ${esc(p.direccionEntrega || 'sin dirección')}
      ${p.referencia ? ` · su orden de compra ${esc(p.referencia)}` : ''}
      ${p.creadoPor?.rol === 'vendedor' ? ` · lo tomó ${esc(p.creadoPor.nombre || 'un vendedor')}` : ''}
    </p>
    ${cliente?.condiciones?.horarioRecepcion || cliente?.condiciones?.observacion ? `
      <div class="aviso" style="margin-bottom:16px">
        ${cliente.condiciones.diasEntrega ? `Recibe ${esc(cliente.condiciones.diasEntrega)}. ` : ''}
        ${cliente.condiciones.horarioRecepcion ? `Horario ${esc(cliente.condiciones.horarioRecepcion)}. ` : ''}
        ${cliente.condiciones.observacion ? esc(cliente.condiciones.observacion) : ''}
      </div>` : ''}
    ${p.editadoEnPreparacion ? `
      <div class="aviso cuidado" style="margin-bottom:16px">
        Se cambió con el pedido ya en preparación: ${esc(p.editadoEnPreparacion.que || '')},
        por ${esc(p.editadoEnPreparacion.quien?.nombre || 'alguien')}.
      </div>` : ''}

    <div class="lista" id="lineas">
      ${lineas.length ? lineas.map((l) => {
        const prod = productos.find((x) => x.sku === l.sku);
        const falta = l.faltante || (l.faltaDesdeElVamos ?? null);
        return `
        <div class="renglon">
          <span class="numero ${falta ? 'cuidado' : ''}">${numero(l.cantidadPedida)}</span>
          <span class="crece">
            <span class="nombre">${esc(prod?.descripcion || l.sku)}</span>
            <div class="al-pie">
              ${esc(l.sku)}
              ${(l.sugerencias || []).length ? ` · de ${(l.sugerencias || []).map((s) => esc(s.ubicacion)).join(', ')}` : ''}
              ${l.cantidadPreparada ? ` · preparado ${numero(l.cantidadPreparada)}` : ''}
              ${falta ? ` · <strong>faltan ${numero(falta)}</strong>${l.motivoDelFaltante ? ` (${esc(l.motivoDelFaltante)})` : ''}` : ''}
              ${MODULOS.precios && l.importe !== null && l.importe !== undefined ? ` · ${esc(plata(l.importe))}` : ''}
            </div>
          </span>
          ${puede.puede ? `<button class="boton callado chico" data-sacar="${esc(l.sku)}">Sacar</button>` : ''}
        </div>`;
      }).join('') : vacio('El pedido no tiene líneas todavía.')}
    </div>

    ${MODULOS.precios && p.importe !== null ? `<p class="al-margen" style="margin-top:14px">Total ${esc(plata(p.importe))} + IVA. El precio queda congelado al confirmar.</p>` : ''}

    ${puede.puede ? `<button id="agregar" class="boton callado ancho" style="margin-top:16px">Agregar una línea</button>` : `
      <div class="aviso" style="margin-top:16px">${esc(puede.porque)}</div>`}
    ${puede.firmado ? '<p class="al-margen" style="margin-top:8px">Lo que cambies de acá en adelante queda firmado con tu nombre.</p>' : ''}

    <div id="dicho" class="aviso" style="margin:16px 0" hidden></div>
    ${p.estado === 'borrador' ? '<button id="confirmar" class="boton ancho">Confirmar el pedido</button>' : ''}
    ${p.estado === 'confirmado' ? '<button id="preparar" class="boton ancho">Mandarlo a preparar</button>' : ''}
    ${p.estado === 'preparado' ? '<button id="despachar" class="boton ancho">Despacharlo</button>' : ''}
    ${p.estado === 'en preparación' ? '<button id="terminar" class="boton callado ancho">Darlo por preparado</button>' : ''}
    ${p.estado !== 'despachado' && p.estado !== 'cancelado' ? '<button id="cancelar" class="boton callado ancho" style="margin-top:10px">Cancelar el pedido</button>' : ''}
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cerrar</button>`, { ancha: true });

  const refrescar = async () => { tapa.remove(); await pintarPedidos(donde, yo); await verPedido(id, donde); };
  const hacer = async (boton, f) => {
    const b = tapa.querySelector(boton);
    if (!b) return;
    b.onclick = async () => {
      b.disabled = true;
      try { await f(); await refrescar(); } catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); b.disabled = false; }
    };
  };

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelectorAll('[data-sacar]').forEach((b) => {
    b.onclick = async () => {
      try { await sacarLinea(id, b.dataset.sacar); await refrescar(); }
      catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); }
    };
  });
  tapa.querySelector('#agregar')?.addEventListener('click', () => agregarLinea(id, tapa, refrescar));

  await hacer('#confirmar', () => confirmarPedido(id));
  await hacer('#despachar', () => despachar(id));
  await hacer('#terminar', () => terminarPreparacion(id));
  await hacer('#cancelar', () => cancelarPedido(id, { motivo: 'cancelado desde el tablero' }));

  tapa.querySelector('#preparar')?.addEventListener('click', () => mandarAPreparar(id, tapa, refrescar));
}

function agregarLinea(id, tapa, refrescar) {
  const hoja2 = hoja(`
    <h2>Agregar una línea</h2>
    <p class="bajada">Lo que se muestra es el <strong>disponible</strong>: lo que hay menos lo que ya está comprometido por otro pedido.</p>
    <label class="campo"><span>Producto</span>
      <input id="sku" list="productos-pedido" placeholder="SKU o nombre" autocomplete="off">
      <datalist id="productos-pedido">
        ${productos.filter((p) => p.activo !== false).map((p) => `<option value="${esc(p.sku)}">${esc(p.descripcion)} · disponible ${disponible.get(p.sku) || 0}</option>`).join('')}
      </datalist>
    </label>
    <div id="hay" class="aviso" style="margin:-4px 0 14px" hidden></div>
    <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal"></label>
    <div id="dicho2" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar2" class="boton ancho">Agregarla</button>
    <button id="cerrar2" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const sku = hoja2.querySelector('#sku');
  sku.oninput = () => {
    const p = productos.find((x) => x.sku === sku.value.trim());
    const caja = hoja2.querySelector('#hay');
    if (!p) { caja.hidden = true; return; }
    const hay = disponible.get(p.sku) || 0;
    caja.textContent = hay > 0
      ? `Disponible: ${numero(hay)} ${p.unidadBase}.`
      : 'No hay disponible de este producto. Se puede pedir igual, y el faltante va a quedar anotado.';
    caja.className = hay > 0 ? 'aviso' : 'aviso cuidado';
    caja.hidden = false;
  };

  hoja2.querySelector('#cerrar2').onclick = () => hoja2.remove();
  hoja2.querySelector('#guardar2').onclick = async () => {
    const b = hoja2.querySelector('#guardar2');
    b.disabled = true;
    try {
      const puesto = await ponerLineaPreguntando(id, {
        sku: sku.value.trim(),
        cantidadPedida: exigirCantidad(hoja2.querySelector('#cantidad').value, 'UN')
      });
      if (!puesto) { b.disabled = false; return; }
      hoja2.remove();
      await refrescar();
    } catch (e) { avisar(hoja2.querySelector('#dicho2'), e.message, 'malo'); b.disabled = false; }
  };
}

/**
 * SI EL PRODUCTO YA ESTÁ EN EL PEDIDO, SE PREGUNTA.
 *
 * Agregarlo dos veces reemplazaba la cantidad en silencio: el que escribió 5
 * creyendo que pedía 15 se entera cuando llega el camión. El motor se niega a
 * decidir solo y acá se pregunta, con los dos números a la vista.
 */
async function ponerLineaPreguntando(id, datos, dicho) {
  try {
    await ponerLinea(id, datos);
    return true;
  } catch (e) {
    if (!e.yaEstaba) throw e;
    const suma = e.yaEstaba + datos.cantidadPedida;
    const elige = await preguntar(e.message, [
      { texto: `Sumar: queda en ${suma}`, valor: 'sumar' },
      { texto: `Dejarlo en ${datos.cantidadPedida}`, valor: 'reemplazar' }
    ]);
    if (!elige) return false;
    await ponerLinea(id, { ...datos, como: elige });
    return true;
  }
}

function mandarAPreparar(id, tapa, refrescar) {
  const hoja2 = hoja(`
    <h2>Mandarlo a preparar</h2>
    <p class="bajada">
      Acá se reserva la mercadería y se arma el recorrido: primero lo que vence antes, pallet
      entero antes que suelto, y las líneas ordenadas por el camino del depósito.
    </p>
    <label class="campo"><span>Quién lo prepara</span>
      <select id="bro"><option value="">El que esté libre</option>
        ${bros.map((m) => `<option value="${esc(String(m.numeroBro))}">Bro ${esc(String(m.numeroBro))} · ${esc(m.nombre || '')}</option>`).join('')}
      </select>
    </label>
    <div id="dicho3" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar3" class="boton ancho">Reservar y mandarlo</button>
    <button id="cerrar3" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  hoja2.querySelector('#cerrar3').onclick = () => hoja2.remove();
  hoja2.querySelector('#guardar3').onclick = async () => {
    const b = hoja2.querySelector('#guardar3');
    b.disabled = true;
    try {
      const bro = hoja2.querySelector('#bro').value;
      const r = await aPreparacion(id, { asignadoA: bro ? Number(bro) : null });
      hoja2.remove();
      await refrescar();
      if (r.sinStock.length) {
        avisar(tapa.querySelector('#dicho'),
          `Hay ${r.sinStock.length} ${r.sinStock.length === 1 ? 'línea' : 'líneas'} sin stock suficiente: ${r.sinStock.map((x) => `${x.sku} (faltan ${x.falta})`).join(', ')}. El pedido va igual y el faltante queda anotado.`,
          'cuidado');
      }
    } catch (e) { avisar(hoja2.querySelector('#dicho3'), e.message, 'malo'); b.disabled = false; }
  };
}

// ------------------------------------------------------------------- nuevo
function nuevoPedido(donde) {
  const tapa = hoja(`
    <h2>Nuevo pedido</h2>
    <label class="campo"><span>Cliente</span>
      <select id="cliente"><option value="">Elegí uno</option>
        ${clientes.filter((c) => c.activo !== false).map((c) => `<option value="${esc(c.clienteId)}">${esc(c.nombre)}</option>`).join('')}
      </select>
    </label>
    <label class="campo"><span>A cuál de sus direcciones</span>
      <select id="direccion"><option value="">Elegí el cliente primero</option></select>
    </label>
    <div class="dos">
      <label class="campo"><span>Su orden de compra</span><input id="referencia" placeholder="OC 4471"></label>
      <label class="campo"><span>Fecha de entrega</span><input id="fecha" type="date"></label>
    </div>
    <label class="tilde"><input type="checkbox" id="urgente"> Urgente</label>
    <p class="al-margen" style="margin:6px 0 14px">Lo urgente ordena la cola de preparación, no la saltea.</p>
    <label class="campo"><span>Observación</span><input id="observacion"></label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Crear el pedido</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const cliente = tapa.querySelector('#cliente');
  cliente.onchange = () => {
    const c = clientes.find((x) => x.clienteId === cliente.value);
    tapa.querySelector('#direccion').innerHTML = (c?.direcciones || []).length
      ? (c.direcciones || []).map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('')
      : '<option value="">Este cliente no tiene direcciones cargadas</option>';
  };

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const f = tapa.querySelector('#fecha').value;
      const id = await crearPedido({
        clienteId: cliente.value,
        direccionEntrega: tapa.querySelector('#direccion').value,
        referencia: tapa.querySelector('#referencia').value,
        // EL DÍA SE GUARDA COMO DÍA. `new Date('2026-12-31')` es medianoche en
        // hora universal, que acá son las nueve de la noche del 30: el pedido
        // se mostraba un día antes del que se había pedido. Una fecha de
        // entrega no es un instante, es un día del almanaque.
        fechaEntrega: f || null,
        prioridad: tapa.querySelector('#urgente').checked ? 'urgente' : 'normal',
        observacion: tapa.querySelector('#observacion').value
      });
      tapa.remove();
      await pintarPedidos(donde, yo);
      await verPedido(id, donde);
    } catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); b.disabled = false; }
  };
}
