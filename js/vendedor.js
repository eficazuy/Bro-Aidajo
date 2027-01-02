// La pantalla del vendedor.
//
// Es una pantalla aparte a propósito, y eso es lo que hace que el módulo se
// pueda entregar a alguien que no es del depósito. El vendedor:
//
//   VE sus clientes, sus pedidos, el estado de cada uno, el DISPONIBLE por
//   producto y el precio.
//   NO VE ubicaciones, pallets, lotes, conteos, ajustes, trazabilidad ni el
//   equipo. No es una pantalla que se le esconde: se lo niegan las reglas.
//
// Y el número que ve es el disponible, nunca el total. Un vendedor que ve el
// inventario completo termina prometiendo mercadería que está bloqueada o
// comprometida; mostrarle sólo el disponible no es desconfianza, es lo que
// hace que su promesa se pueda cumplir.

import { operativa, MODULOS } from './nube.js';
import { alCambiarLaSesion, entrarConCorreo, pedirContraseniaNueva, quienSoy, salir } from './sesion.js';
import { listarClientes } from './clientes.js';
import { listarProductos } from './maestros.js';
import {
  ESTADOS, listarPedidos, traerPedido, lineasDelPedido, crearPedido, ponerLinea, sacarLinea,
  confirmarPedido, cancelarPedido, quienPuedeEditar, disponiblePorProducto
} from './pedidos.js';
import { esc, numero, avisar, hoja, vacio, filtrar, preguntar } from './ui.js';
import { exigirCantidad } from './numeros.js';

const pantalla = document.getElementById('pantalla');
const $ = (sel) => pantalla.querySelector(sel);

let yo = null;
let clientes = [];
let productos = [];
let disponible = new Map();
let pedidos = [];

const plata = (n) => (n === null || n === undefined ? '—' : `$ ${numero(n)}`);
// El nombre que vale es el que el pedido guardó el día que se hizo.
const nombreDe = (p) => (typeof p === 'object'
  ? p.nombreCliente || clientes.find((c) => c.clienteId === p.clienteId)?.nombre || p.clienteId
  : clientes.find((c) => c.clienteId === p)?.nombre || p);

function puerta(mensaje = '') {
  pantalla.innerHTML = `
    <div class="centro"><div class="hoja">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <h2 style="margin:22px 0 24px">Tus pedidos</h2>
      <label class="campo"><span>Correo</span><input id="correo" type="email" autocomplete="username" inputmode="email"></label>
      <label class="campo"><span>Contraseña</span><input id="clave" type="password" autocomplete="current-password"></label>
      <div id="dicho" class="aviso ${/no coinciden|no se pudo/i.test(mensaje) ? 'malo' : ''}" ${mensaje ? '' : 'hidden'}>${esc(mensaje)}</div>
      <button id="entrar" class="boton ancho" style="margin-top:18px">Entrar</button>
      <button id="olvide" class="boton callado ancho" style="margin-top:12px">Me olvidé la contraseña</button>
    </div></div>`;
  const intentar = async () => {
    const b = $('#entrar');
    b.disabled = true; b.textContent = 'Entrando…';
    const r = await entrarConCorreo($('#correo').value, $('#clave').value);
    if (!r.bien) puerta(r.porque);
  };
  $('#entrar').onclick = intentar;
  $('#clave').onkeydown = (e) => { if (e.key === 'Enter') intentar(); };
  $('#olvide').onclick = async () => {
    const correo = $('#correo').value.trim();
    if (!correo) { puerta('Escribí tu correo y volvé a tocar.'); return; }
    puerta(await pedirContraseniaNueva(correo));
  };
}

function noEsTuPantalla() {
  pantalla.innerHTML = `
    <div class="centro"><div class="hoja">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <h2 style="margin:22px 0 12px">Esta pantalla es la de los vendedores</h2>
      <p class="al-pie" style="color:var(--tinta-suave)">
        Si dirigís la operación, entrá por el tablero. Si trabajás en el depósito, por el terminal.
      </p>
      <button id="salir" class="boton callado ancho" style="margin-top:20px">Salir</button>
    </div></div>`;
  $('#salir').onclick = () => salir();
}

async function tablero() {
  pantalla.innerHTML = `
    <header class="barra">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <nav class="nav">
        <button data-ir="pedidos" aria-current="true">Mis pedidos</button>
        <button data-ir="disponible">Qué hay</button>
      </nav>
      <span class="crece"></span>
      <span class="al-margen">${esc(yo.nombre || 'Vendedor')}</span>
      <button id="salir" class="boton callado">Salir</button>
    </header>
    <main class="pagina" id="donde"></main>`;

  $('#salir').onclick = () => salir();
  pantalla.querySelectorAll('[data-ir]').forEach((b) => {
    b.onclick = () => {
      pantalla.querySelectorAll('[data-ir]').forEach((x) => x.setAttribute('aria-current', String(x === b)));
      (b.dataset.ir === 'pedidos' ? misPedidos : queHay)();
    };
  });

  [clientes, productos, disponible] = await Promise.all([listarClientes(), listarProductos(), disponiblePorProducto()]);
  await misPedidos();
}

// --------------------------------------------------------------- pedidos
async function misPedidos() {
  const donde = $('#donde');
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Mis pedidos</h1>
        <p class="bajada">Los que tomaste vos. Mientras nadie empezó a prepararlos, los podés editar.</p>
      </div>
      <div class="acciones"><button id="nuevo" class="boton">Nuevo pedido</button></div>
    </div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por número, cliente o su orden de compra"></label>
    <div id="lista" class="lista"><p class="al-margen">Un segundo…</p></div>`;

  donde.querySelector('#nuevo').onclick = () => nuevoPedido();
  donde.querySelector('#buscar').oninput = (e) => pintarLista(e.target.value);

  // SÓLO LOS SUYOS, y no porque la pantalla los filtre: la consulta pide los
  // suyos y las reglas no le dejarían pedir otra cosa.
  pedidos = await listarPedidos({ vendedorUid: yo.uid });
  pintarLista('');
}

function pintarLista(texto) {
  const lista = $('#lista');
  if (!pedidos.length) {
    lista.innerHTML = vacio('Todavía no tomaste ningún pedido. El botón de arriba arma el primero.');
    return;
  }
  const plano = pedidos.map((p) => ({ ...p, cliente: nombreDe(p) }));
  const vistos = filtrar(plano, texto, ['pedidoId', 'cliente', 'referencia', 'estado']);
  if (!vistos.length) { lista.innerHTML = vacio('No hay pedidos que digan eso.'); return; }

  lista.innerHTML = vistos.map((p) => `
    <button class="renglon tocable" data-pedido="${esc(p.pedidoId)}">
      <span class="numero ${p.prioridad === 'urgente' && p.estado !== 'despachado' ? 'cuidado' : ''}">${esc(String(p.numero))}</span>
      <span class="crece">
        <span class="nombre">${esc(p.cliente)}</span>
        <div class="al-pie">
          ${esc(ESTADOS[p.estado] || p.estado)}
          ${p.referencia ? ` · ${esc(p.referencia)}` : ''}
          ${MODULOS.precios && p.importe !== null ? ` · ${esc(plata(p.importe))} + IVA` : ''}
          ${p.completo === false ? ' · <strong>salió incompleto</strong>' : ''}
        </div>
      </span>
    </button>`).join('');

  lista.querySelectorAll('[data-pedido]').forEach((b) => { b.onclick = () => verPedido(b.dataset.pedido); });
}

async function verPedido(id) {
  const p = await traerPedido(id);
  const lineas = (await lineasDelPedido(id)).filter((l) => l.cantidadPedida > 0);
  const puede = quienPuedeEditar(p, yo);
  const cliente = clientes.find((c) => c.clienteId === p.clienteId);

  const tapa = hoja(`
    <h2>Pedido ${esc(String(p.numero))} · ${esc(nombreDe(p))}</h2>
    <p class="bajada">
      ${esc(ESTADOS[p.estado] || p.estado)} · se entrega en ${esc(p.direccionEntrega || 'sin dirección')}
      ${cliente?.condiciones?.horarioRecepcion ? ` · recibe ${esc(cliente.condiciones.horarioRecepcion)}` : ''}
    </p>
    <div class="lista">
      ${lineas.length ? lineas.map((l) => {
        const prod = productos.find((x) => x.sku === l.sku);
        return `
        <div class="renglon">
          <span class="numero">${numero(l.cantidadPedida)}</span>
          <span class="crece">
            <span class="nombre">${esc(prod?.descripcion || l.sku)}</span>
            <div class="al-pie">
              ${esc(l.sku)}
              ${l.faltante ? ` · <strong>faltaron ${numero(l.faltante)}</strong>` : ''}
              ${MODULOS.precios && l.importe !== null && l.importe !== undefined ? ` · ${esc(plata(l.importe))}` : ''}
            </div>
          </span>
          ${puede.puede ? `<button class="boton callado chico" data-sacar="${esc(l.sku)}">Sacar</button>` : ''}
        </div>`;
      }).join('') : vacio('El pedido no tiene líneas todavía.')}
    </div>
    ${MODULOS.precios && p.importe !== null ? `<p class="al-margen" style="margin-top:14px">Total ${esc(plata(p.importe))} <strong>+ IVA</strong>.</p>` : ''}
    ${puede.puede
      ? '<button id="agregar" class="boton callado ancho" style="margin-top:16px">Agregar una línea</button>'
      : `<div class="aviso" style="margin-top:16px">${esc(puede.porque)}</div>`}
    <div id="dicho" class="aviso" style="margin:16px 0" hidden></div>
    ${p.estado === 'borrador' ? '<button id="confirmar" class="boton ancho">Confirmar el pedido</button>' : ''}
    ${puede.puede && p.estado !== 'borrador' ? '<button id="cancelar" class="boton callado ancho">Cancelarlo</button>' : ''}
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cerrar</button>`, { ancha: true });

  const refrescar = async () => { tapa.remove(); await misPedidos(); await verPedido(id); };
  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelectorAll('[data-sacar]').forEach((b) => {
    b.onclick = async () => {
      try { await sacarLinea(id, b.dataset.sacar); await refrescar(); }
      catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); }
    };
  });
  tapa.querySelector('#agregar')?.addEventListener('click', () => agregarLinea(id, refrescar));
  tapa.querySelector('#confirmar')?.addEventListener('click', async () => {
    const b = tapa.querySelector('#confirmar');
    b.disabled = true;
    try { await confirmarPedido(id); await refrescar(); }
    catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); b.disabled = false; }
  });
  tapa.querySelector('#cancelar')?.addEventListener('click', async () => {
    try { await cancelarPedido(id, { motivo: 'lo canceló el vendedor' }); await refrescar(); }
    catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); }
  });
}

function agregarLinea(id, refrescar) {
  const tapa = hoja(`
    <h2>Agregar una línea</h2>
    <p class="bajada">Lo que ves es el <strong>disponible</strong>: lo que hay menos lo que ya está comprometido por otro pedido.</p>
    <label class="campo"><span>Producto</span>
      <input id="sku" list="productos-vendedor" placeholder="SKU o nombre" autocomplete="off">
      <datalist id="productos-vendedor">
        ${productos.filter((p) => p.activo !== false).map((p) => `<option value="${esc(p.sku)}">${esc(p.descripcion)}</option>`).join('')}
      </datalist>
    </label>
    <div id="hay" class="aviso" style="margin:-4px 0 14px" hidden></div>
    <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal"></label>
    <div id="dicho2" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Agregarla</button>
    <button id="cerrar2" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const sku = tapa.querySelector('#sku');
  sku.oninput = () => {
    const p = productos.find((x) => x.sku === sku.value.trim());
    const caja = tapa.querySelector('#hay');
    if (!p) { caja.hidden = true; return; }
    const hay = disponible.get(p.sku) || 0;
    caja.textContent = hay > 0
      ? `Disponible: ${numero(hay)} ${p.unidadBase}${MODULOS.precios && p.precio ? ` · ${plata(p.precio)} + IVA` : ''}.`
      : 'No hay disponible. Lo podés pedir igual, pero puede salir incompleto.';
    caja.className = hay > 0 ? 'aviso' : 'aviso cuidado';
    caja.hidden = false;
  };

  tapa.querySelector('#cerrar2').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const puesto = await ponerLineaPreguntando(id, {
        sku: sku.value.trim(),
        cantidadPedida: exigirCantidad(tapa.querySelector('#cantidad').value, 'UN')
      });
      if (!puesto) { b.disabled = false; return; }
      tapa.remove();
      await refrescar();
    } catch (e) { avisar(tapa.querySelector('#dicho2'), e.message, 'malo'); b.disabled = false; }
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

function nuevoPedido() {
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
      <label class="campo"><span>Su orden de compra</span><input id="referencia"></label>
      <label class="campo"><span>Fecha de entrega</span><input id="fecha" type="date"></label>
    </div>
    <label class="campo"><span>Observación</span><input id="observacion"></label>
    <div id="dicho3" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Crear el pedido</button>
    <button id="cerrar3" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const cliente = tapa.querySelector('#cliente');
  cliente.onchange = () => {
    const c = clientes.find((x) => x.clienteId === cliente.value);
    tapa.querySelector('#direccion').innerHTML = (c?.direcciones || []).length
      ? c.direcciones.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('')
      : '<option value="">Este cliente no tiene direcciones cargadas</option>';
  };

  tapa.querySelector('#cerrar3').onclick = () => tapa.remove();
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
        observacion: tapa.querySelector('#observacion').value
      });
      tapa.remove();
      await misPedidos();
      await verPedido(id);
    } catch (e) { avisar(tapa.querySelector('#dicho3'), e.message, 'malo'); b.disabled = false; }
  };
}

// --------------------------------------------------------------- qué hay
async function queHay() {
  const donde = $('#donde');
  disponible = await disponiblePorProducto();
  donde.innerHTML = `
    <h1>Qué hay para vender</h1>
    <p class="bajada">
      Esto es el <strong>disponible</strong>: lo que hay en el depósito menos lo que ya está
      comprometido por pedidos en preparación. No es el inventario, es lo que podés prometer.
    </p>
    <label class="buscador"><input id="buscar2" placeholder="Buscá por nombre o SKU"></label>
    <div id="lista2" class="lista"></div>`;

  const dibujar = (texto) => {
    const vistos = filtrar(productos.filter((p) => p.activo !== false), texto, ['sku', 'descripcion']);
    const caja = donde.querySelector('#lista2');
    if (!vistos.length) { caja.innerHTML = vacio('No hay productos que digan eso.'); return; }
    caja.innerHTML = vistos.map((p) => {
      const hay = disponible.get(p.sku) || 0;
      return `
        <div class="renglon">
          <span class="numero ${hay > 0 ? '' : 'cuidado'}">${numero(hay)}</span>
          <span class="crece">
            <span class="nombre">${esc(p.descripcion)}</span>
            <div class="al-pie">
              ${esc(p.sku)} · ${esc(p.unidadBase)}
              ${MODULOS.precios && p.precio ? ` · ${esc(plata(p.precio))} + IVA` : ''}
              ${hay > 0 ? '' : ' · <strong>sin disponible</strong>'}
            </div>
          </span>
        </div>`;
    }).join('');
  };
  donde.querySelector('#buscar2').oninput = (e) => dibujar(e.target.value);
  dibujar('');
}

// ------------------------------------------------------------------ arranque
if (!operativa) {
  pantalla.innerHTML = '<div class="centro"><div class="hoja"><p class="marca">Bro<i>°</i> Aidajo</p><h2 style="margin:22px 0 12px">Falta conectar la base</h2></div></div>';
} else if (!MODULOS.pedidos) {
  // UN MÓDULO APAGADO NO EXISTE: ni siquiera su puerta.
  pantalla.innerHTML = `
    <div class="centro"><div class="hoja">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <h2 style="margin:22px 0 12px">Acá no hay pedidos</h2>
      <p class="al-pie" style="color:var(--tinta-suave)">Este depósito no tiene prendido el módulo de pedidos.</p>
    </div></div>`;
} else {
  alCambiarLaSesion(async (usuario) => {
    if (!usuario) { yo = null; puerta(); return; }
    yo = await quienSoy(usuario.uid);
    if (!yo || yo.rol !== 'vendedor') { noEsTuPantalla(); return; }
    await tablero();
  });
}
