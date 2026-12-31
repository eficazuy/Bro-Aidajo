// El maestro de clientes, desde el tablero del admin.

import { listarClientes, guardarCliente, darDeBajaCliente, borrarCliente, partirDirecciones } from './clientes.js';
import { modeloDeClientes, mirarPlanilla, importarClientes, exportarClientes } from './importar.js';
import { bajarCSV } from './planilla.js';
import { esc, avisar, hoja, vacio, filtrar, mientrasCarga, hojaAlCostado } from './ui.js';
import { pantallaDeImportar } from './pantalla-importar.js';

let todos = [];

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
    <label class="buscador"><input id="buscar" placeholder="Buscá por nombre, código o RUT"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#nuevo').onclick = () => editar(null, donde);
  donde.querySelector('#bajar').onclick = async () => bajarCSV('clientes.csv', await exportarClientes());
  donde.querySelector('#importar').onclick = () => pantallaDeImportar({
    cual: 'clientes',
    titulo: 'Subir el maestro de clientes',
    modelo: () => bajarCSV('modelo-clientes.csv', modeloDeClientes()),
    mirar: (texto) => mirarPlanilla(texto, 'clientes'),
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
  const vistos = filtrar(todos, texto, ['clienteId', 'nombre', 'rut']).filter((c) => c.activo !== false || texto);
  if (!vistos.length) { lista.innerHTML = vacio('No hay ningún cliente que diga eso.'); return; }

  // El renglón entero abre el cliente, como en el resto de la plataforma. Un
  // botón "Abrir" al costado obliga a apuntar a un blanco chico para hacer lo
  // único que ese renglón hace.
  lista.innerHTML = vistos.map((c) => `
    <button class="renglon tocable" data-editar="${esc(c.clienteId)}">
      <span class="numero">${esc((c.nombre || '?').trim().charAt(0).toUpperCase())}</span>
      <span class="crece">
        <span class="nombre">${esc(c.nombre)}${c.activo === false ? ' · <em>dado de baja</em>' : ''}</span>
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
        <button id="baja" class="boton callado">Dar de baja</button>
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
    await darDeBajaCliente(cliente.clienteId);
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
