// El maestro de clientes, desde el tablero del admin.

import { listarClientes, guardarCliente, darDeBajaCliente, volverAActivarCliente, borrarCliente, partirDirecciones } from './clientes.js';
import { modeloDeClientes, mirarPlanilla, importarClientes, exportarClientes } from './importar.js';
import { bajarCSV } from './planilla.js';
import { esc, avisar, hoja, vacio, filtrar, mientrasCarga, hojaAlCostado } from './ui.js';
import { pantallaDeImportar } from './pantalla-importar.js';

let todos = [];
let filtro = 'activos';

const FILTROS = [['activos', 'Activos'], ['baja', 'Dados de baja'], ['todos', 'Todos']];

/** La baja pide el porqué, igual que en productos: es la misma pregunta. */
function preguntarElMotivo(nombre) {
  return new Promise((resolver) => {
    const tapa = hoja(`
      <h2>Dar de baja a ${esc(nombre)}</h2>
      <p class="bajada">
        No se borra: sus pedidos lo nombran y tienen que seguir leyéndose. Deja de aparecer
        en las listas y no se le pueden cargar pedidos nuevos.
      </p>
      <label class="campo"><span>¿Por qué?</span><input id="motivo" placeholder="Cerró el local" autocomplete="off"></label>
      <button id="si" class="boton ancho" style="margin-top:14px">Darlo de baja</button>
      <button id="no" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`);
    tapa.querySelector('#no').onclick = () => { tapa.remove(); resolver(null); };
    tapa.querySelector('#si').onclick = () => {
      const m = tapa.querySelector('#motivo').value.trim();
      if (!m) return;
      tapa.remove();
      resolver(m);
    };
  });
}

export async function pintarClientes(donde) {
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Clientes</h1>
        <p class="bajada">
          A quién se le vende. Un cliente entrega en más de un lado -la casa central, la
          sucursal, la obra-, así que las direcciones son una lista y no una línea.
        </p>
      </div>
      <div class="acciones">
        <button id="nuevo" class="boton" disabled>Nuevo cliente</button>
        <button id="importar" class="boton callado" disabled>Subir planilla</button>
        <button id="bajar" class="boton callado" disabled>Bajar planilla</button>
      </div>
    </div>
    <div class="filtros" id="filtros" style="margin:22px 0 0">
      ${FILTROS.map(([id, t]) => `<button class="pildora" data-filtro="${id}" aria-pressed="${filtro === id}">${t}</button>`).join('')}
    </div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por nombre, código o RUT"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelectorAll('[data-filtro]').forEach((b) => {
    b.onclick = () => {
      filtro = b.dataset.filtro;
      donde.querySelectorAll('[data-filtro]').forEach((o) => o.setAttribute('aria-pressed', String(o.dataset.filtro === filtro)));
      dibujar(donde, donde.querySelector('#buscar').value);
    };
  });

  donde.querySelector('#nuevo').onclick = () => editar(null, donde);
  donde.querySelector('#bajar').onclick = async () => bajarCSV('clientes.csv', await exportarClientes());
  donde.querySelector('#importar').onclick = () => pantallaDeImportar({
    cual: 'clientes',
    titulo: 'Subir el maestro de clientes',
    modelo: () => bajarCSV('modelo-clientes.csv', modeloDeClientes()),
    mirar: (texto, comoSeLee) => mirarPlanilla(texto, 'clientes', null, comoSeLee),
    importar: importarClientes,
    alTerminar: () => pintarClientes(donde)
  });
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  const yaCargo = mientrasCarga(donde);
  todos = await listarClientes();
  yaCargo();
  dibujar(donde, '');
}

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  if (!todos.length) {
    lista.innerHTML = vacio('Todavía no hay clientes. Cargá el primero a mano o subí tu planilla; si no tenés el formato, bajate el modelo.');
    return;
  }
  // EL MISMO CRITERIO QUE EN PRODUCTOS: lo dado de baja se muestra cuando se
  // lo pide, no cuando uno adivina qué escribir en el buscador.
  const delFiltro = todos.filter((c) => (filtro === 'todos' ? true
    : filtro === 'baja' ? c.activo === false : c.activo !== false));
  const vistos = filtrar(delFiltro, texto, ['clienteId', 'nombre', 'rut']);
  if (!vistos.length) {
    lista.innerHTML = vacio(texto ? 'No hay ningún cliente que diga eso.' : 'No hay ninguno acá. Probá con otro filtro.');
    return;
  }

  // El renglón entero abre el cliente, como en el resto de la plataforma. Un
  // botón "Abrir" al costado obliga a apuntar a un blanco chico para hacer lo
  // único que ese renglón hace.
  lista.innerHTML = vistos.map((c) => `
    <button class="renglon tocable${c.activo === false ? ' apagado' : ''}" data-editar="${esc(c.clienteId)}">
      <span class="numero">${esc((c.nombre || '?').trim().charAt(0).toUpperCase())}</span>
      <span class="crece">
        <span class="nombre">${esc(c.nombre)}${c.activo === false ? ' <span class="etiqueta">baja</span>' : ''}</span>
        <div class="al-pie">
          ${esc(c.clienteId)}${c.rut ? ` · RUT ${esc(c.rut)}` : ''}
          · ${(c.direcciones || []).length} ${(c.direcciones || []).length === 1 ? 'dirección' : 'direcciones'}
          ${c.condiciones?.diasEntrega ? ` · entrega ${esc(c.condiciones.diasEntrega)}` : ''}
          ${c.condiciones?.horarioRecepcion ? ` · recibe ${esc(c.condiciones.horarioRecepcion)}` : ''}
        </div>
      </span>
    </button>`).join('');

  lista.querySelectorAll('[data-editar]').forEach((b) => {
    b.onclick = () => editar(todos.find((c) => c.clienteId === b.dataset.editar), donde);
  });
}

function editar(cliente, donde) {
  const esAlta = !cliente;
  const tapa = hojaAlCostado(donde, `
    <h2>${esAlta ? 'Nuevo cliente' : esc(cliente.nombre)}</h2>
    <div class="dos">
      <label class="campo"><span>Código</span>
        <input id="clienteId" value="${esc(cliente?.clienteId || '')}" ${esAlta ? '' : 'disabled'} placeholder="SUPER-01">
      </label>
      <label class="campo"><span>RUT</span><input id="rut" value="${esc(cliente?.rut || '')}"></label>
    </div>
    <label class="campo"><span>Nombre</span><input id="nombre" value="${esc(cliente?.nombre || '')}"></label>
    <label class="campo"><span>Direcciones de entrega</span>
      <textarea id="direcciones" rows="3" placeholder="Una por línea">${esc((cliente?.direcciones || []).join('\n'))}</textarea>
    </label>
    <p class="al-margen" style="margin:-6px 0 14px">Una por línea. El pedido elige a cuál se entrega.</p>
    <div class="dos">
      <label class="campo"><span>Teléfono</span><input id="telefono" value="${esc(cliente?.contacto?.telefono || '')}"></label>
      <label class="campo"><span>Correo</span><input id="mail" value="${esc(cliente?.contacto?.mail || '')}"></label>
    </div>
    <div class="dos">
      <label class="campo"><span>Días de entrega</span><input id="dias" value="${esc(cliente?.condiciones?.diasEntrega || '')}" placeholder="Lunes y jueves"></label>
      <label class="campo"><span>Horario de recepción</span><input id="horario" value="${esc(cliente?.condiciones?.horarioRecepcion || '')}" placeholder="7 a 11"></label>
    </div>
    <label class="campo"><span>Observación</span><input id="observacion" value="${esc(cliente?.condiciones?.observacion || '')}" placeholder="Entregar por el fondo"></label>
    <p class="al-margen" style="margin:-6px 0 14px">
      Los días y el horario son el dato que evita el camión que llega y no lo reciben.
    </p>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">${esAlta ? 'Crear el cliente' : 'Guardar'}</button>
    ${esAlta ? '' : `
      <div class="acciones-chicas">
        ${cliente?.activo === false
          ? '<button id="reactivar" class="boton callado">Volver a activar</button>'
          : '<button id="baja" class="boton callado">Dar de baja</button>'}
        <button id="borrar" class="boton callado peligro">Borrarlo</button>
      </div>`}
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  // Borrar es para el que se cargó por error; el que ya tiene pedidos se da
  // de baja, porque sus pedidos lo nombran y un pedido sin cliente no se lee.
  tapa.querySelector('#borrar')?.addEventListener('click', async () => {
    try {
      await borrarCliente(cliente.clienteId);
      tapa.remove();
      pintarClientes(donde);
    } catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); }
  });
  tapa.querySelector('#baja')?.addEventListener('click', async () => {
    const motivo = await preguntarElMotivo(cliente.nombre);
    if (!motivo) return;
    try {
      const r = await darDeBajaCliente(cliente.clienteId, { motivo });
      tapa.remove();
      await pintarClientes(donde);
      if (r.pedidosAbiertos) {
        avisar(donde.querySelector('#dicho-lista') || donde.querySelector('#lista'),
          `Quedó dado de baja, pero tiene ${r.pedidosAbiertos} ${r.pedidosAbiertos === 1 ? 'pedido abierto' : 'pedidos abiertos'}: esos se siguen pudiendo preparar y despachar.`);
      }
    } catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); }
  });
  tapa.querySelector('#reactivar')?.addEventListener('click', async () => {
    await volverAActivarCliente(cliente.clienteId);
    tapa.remove();
    pintarClientes(donde);
  });
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      await guardarCliente({
        clienteId: tapa.querySelector('#clienteId').value,
        nombre: tapa.querySelector('#nombre').value,
        rut: tapa.querySelector('#rut').value,
        direcciones: tapa.querySelector('#direcciones').value.split('\n').map((x) => x.trim()).filter(Boolean),
        contacto: { telefono: tapa.querySelector('#telefono').value, mail: tapa.querySelector('#mail').value },
        condiciones: {
          diasEntrega: tapa.querySelector('#dias').value,
          horarioRecepcion: tapa.querySelector('#horario').value,
          observacion: tapa.querySelector('#observacion').value
        }
      }, { esAlta });
      tapa.remove();
      pintarClientes(donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}
