// Los pedidos, en el celular del que los prepara.
//
// La pantalla es el recorrido: las líneas vienen ordenadas por el camino del
// depósito y cada una dice de dónde sacar. Pero LA SUGERENCIA SE PROPONE, NO
// SE IMPONE: el Bro escanea lo que de verdad sacó, porque el pallet sugerido
// puede estar atrás de otro y él lo está viendo.

import { MODULOS } from './nube.js';
import { listarProductos } from './maestros.js';
import { traerCliente } from './clientes.js';
import { listarPedidos, traerPedido, lineasDelPedido, tomarDeLaLinea, terminarPreparacion } from './pedidos.js';
import { esc, numero, avisar, hoja, vacio } from './ui.js';
import { exigirCantidad } from './numeros.js';
import { SIN_LOTE } from './stock.js';
import { ir } from './terminal.js';

let productos = [];

const cabecera = (titulo, abajo) => `
  <header class="barra-bro">
    <button id="volver" class="boton callado chico">Volver</button>
    <span class="crece"><strong>${esc(titulo)}</strong><span class="al-pie">${abajo}</span></span>
  </header>`;

export async function pintarPedidos(pantalla, { arg, yo }) {
  if (!productos.length) productos = await listarProductos();
  if (arg) return verPedido(pantalla, arg, yo);

  const todos = (await listarPedidos({ cuantos: 50 }))
    .filter((p) => p.estado === 'en preparación' || p.estado === 'confirmado')
    .filter((p) => p.asignadoA === null || p.asignadoA === undefined || p.asignadoA === (yo?.numeroBro ?? null))
    .sort((a, b) => (a.prioridad === 'urgente' ? -1 : 0) - (b.prioridad === 'urgente' ? -1 : 0));

  pantalla.innerHTML = `
    ${cabecera('Pedidos', 'Lo que hay que preparar')}
    <main class="pagina-bro">
      <div class="lista">
        ${todos.length ? todos.map((p) => `
          <button class="renglon tocable" data-pedido="${esc(p.pedidoId)}">
            <span class="numero ${p.prioridad === 'urgente' ? 'cuidado' : ''}">${esc(String(p.numero))}</span>
            <span class="crece"><span class="nombre">${esc(p.nombreCliente || p.clienteId)}</span>
              <div class="al-pie">
                ${p.estado === 'en preparación' ? 'Para preparar' : 'Todavía sin reservar'}
                ${p.prioridad === 'urgente' ? ' · urgente' : ''}
                ${p.asignadoA ? ` · te lo asignaron` : ' · lo puede agarrar cualquiera'}
              </div></span>
          </button>`).join('') : vacio('No hay pedidos para preparar. Cuando el encargado mande uno, aparece acá.')}
      </div>
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('turno');
  pantalla.querySelectorAll('[data-pedido]').forEach((b) => {
    b.onclick = () => ir(`pedidos/${encodeURIComponent(b.dataset.pedido)}`);
  });
}

async function verPedido(pantalla, id, yo) {
  const p = await traerPedido(id);
  const lineas = (await lineasDelPedido(id)).filter((l) => l.cantidadPedida > 0);
  const cliente = await traerCliente(p.clienteId).catch(() => null);
  const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;

  if (p.estado !== 'en preparación') {
    pantalla.innerHTML = `
      ${cabecera(`Pedido ${p.numero}`, esc(p.estado))}
      <main class="pagina-bro">
        <div class="aviso">Este pedido todavía no está para preparar. El encargado lo tiene que reservar primero: es ahí donde la plataforma decide de dónde sacar cada cosa.</div>
      </main>`;
    pantalla.querySelector('#volver').onclick = () => ir('pedidos');
    return;
  }

  const falta = (l) => l.cantidadPedida - (l.cantidadPreparada || 0);
  pantalla.innerHTML = `
    ${cabecera(`Pedido ${p.numero}`, `${esc(p.nombreCliente || cliente?.nombre || p.clienteId)} · dejalo en ${esc(p.ubicacionDeSalida || 'el muelle')}`)}
    <main class="pagina-bro">
      <div class="lista">
        ${lineas.map((l) => `
          <button class="renglon tocable" data-linea="${esc(l.sku)}">
            <span class="numero ${falta(l) <= 0 ? '' : 'propio'}">${falta(l) <= 0 ? '✓' : numero(falta(l))}</span>
            <span class="crece"><span class="nombre">${esc(describir(l.sku))}</span>
              <div class="al-pie">
                ${(l.sugerencias || []).length
                  ? (l.sugerencias || []).map((s) => `${esc(s.ubicacion)}${s.palletId && s.palletId !== 'SIN-PALLET' ? ` · ${esc(s.palletId)}` : ''}${MODULOS.lotes && s.loteId !== 'SIN-LOTE' ? ` · lote ${esc(String(s.loteId).split('__').pop())}` : ''} · ${numero(s.cantidad)}`).join(' | ')
                  : 'sin stock para sugerir'}
                ${l.cantidadPreparada ? ` · sacaste ${numero(l.cantidadPreparada)}` : ''}
              </div></span>
          </button>`).join('')}
      </div>
      <div id="dicho" class="aviso" style="margin-top:14px" hidden></div>
      <button id="terminar" class="boton ancho" style="margin-top:18px">Terminé de prepararlo</button>
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('pedidos');
  pantalla.querySelectorAll('[data-linea]').forEach((b) => {
    b.onclick = () => tomar(pantalla, p, lineas.find((l) => l.sku === b.dataset.linea), yo);
  });
  pantalla.querySelector('#terminar').onclick = async () => {
    const boton = pantalla.querySelector('#terminar');
    boton.disabled = true;
    try {
      const r = await terminarPreparacion(id);
      await ir('pedidos');
      if (!r.completo) {
        // Lo que faltó se dice, no se esconde: el que atiende al cliente tiene
        // que enterarse ahora y no cuando llegue el camión.
        setTimeout(() => avisar(document.querySelector('#dicho'), 'Quedó anotado lo que faltó. El encargado lo va a ver en el pedido.'), 300);
      }
    } catch (e) { avisar(pantalla.querySelector('#dicho'), e.message, 'malo'); boton.disabled = false; }
  };
}

/**
 * EL LOTE QUE SACÓ, NO EL QUE SE LE SUGIRIÓ.
 *
 * Se anotaba siempre el de la primera sugerencia, sacara el Bro el que
 * sacara. El día que haya que retirar un producto del mercado, la pregunta es
 * "a qué clientes les fue este lote", y esa respuesta sale de acá: si está
 * mal, se retira de más o, peor, se retira de menos.
 */
function lotesParaElegir(linea) {
  const vistos = new Map();
  for (const s of linea.sugerencias || []) {
    if (!vistos.has(s.loteId)) {
      vistos.set(s.loteId, {
        loteId: s.loteId,
        comoSeLee: s.loteId === SIN_LOTE
          ? 'Sin lote'
          : `${String(s.loteId).split('__').pop()}${s.vencimiento ? ` · vence ${s.vencimiento}` : ''}`
      });
    }
  }
  if (!vistos.size) vistos.set(SIN_LOTE, { loteId: SIN_LOTE, comoSeLee: 'Sin lote' });
  return [...vistos.values()];
}

function elLoteElegido(tapa, sugerencia) {
  const elegido = tapa.querySelector('#lote')?.value;
  if (!elegido) return sugerencia.loteId || undefined;
  if (elegido !== '__otro') return elegido;
  const escrito = tapa.querySelector('#otro-lote')?.value.trim();
  if (!escrito) throw new Error('Escribí el número del lote que sacaste, o elegí uno de la lista.');
  return escrito;
}

function tomar(pantalla, pedido, linea, yo) {
  const falta = linea.cantidadPedida - (linea.cantidadPreparada || 0);
  const s = (linea.sugerencias || [])[0] || {};
  const tapa = hoja(`
    <h2>${esc(productos.find((x) => x.sku === linea.sku)?.descripcion || linea.sku)}</h2>
    <p class="bajada">
      Faltan ${numero(falta)}. Anotá <strong>de dónde lo sacaste de verdad</strong>: si el pallet
      sugerido estaba atrás de otro y agarraste otro, está bien, queda anotado así.
    </p>
    <label class="campo"><span>De qué posición</span>
      <input id="ubicacion" value="${esc(s.ubicacion || '')}" autocomplete="off">
    </label>
    <div class="dos">
      <label class="campo"><span>De qué pallet</span><input id="pallet" value="${esc(s.palletId && s.palletId !== 'SIN-PALLET' ? s.palletId : '')}" placeholder="Si es suelto, vacío"></label>
      <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal" value="${falta > 0 ? falta : ''}"></label>
    </div>
    ${MODULOS.lotes ? `<label class="campo"><span>De qué lote</span>
      <select id="lote">
        ${lotesParaElegir(linea).map((x) => `<option value="${esc(x.loteId)}"${x.loteId === s.loteId ? ' selected' : ''}>${esc(x.comoSeLee)}</option>`).join('')}
        <option value="__otro">Otro lote, lo escribo</option>
      </select>
    </label>
    <label class="campo" id="campo-otro-lote" hidden><span>Número del lote que sacaste</span>
      <input id="otro-lote" autocomplete="off" placeholder="El que dice la caja">
    </label>` : ''}
    <div id="dicho-tomar" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Anotarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const elLote = tapa.querySelector('#lote');
  if (elLote) {
    elLote.onchange = () => {
      tapa.querySelector('#campo-otro-lote').hidden = elLote.value !== '__otro';
    };
  }

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      await tomarDeLaLinea(pedido.pedidoId, linea.sku, {
        ubicacion: tapa.querySelector('#ubicacion').value.trim(),
        palletId: tapa.querySelector('#pallet').value.trim() || undefined,
        loteId: elLoteElegido(tapa, s),
        cantidad: exigirCantidad(tapa.querySelector('#cantidad').value,
          productos.find((x) => x.sku === linea.sku)?.unidadBase || 'UN')
      });
      tapa.remove();
      await verPedido(pantalla, pedido.pedidoId, yo);
    } catch (e) { avisar(tapa.querySelector('#dicho-tomar'), e.message, 'malo'); b.disabled = false; }
  };
}
