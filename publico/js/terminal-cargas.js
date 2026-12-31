// Las cargas, desde el muelle.
//
// Es la misma máquina que usa el admin (importaciones.js), con otra pantalla:
// el que controla está parado al lado del camión, con una mano en la caja.
//
// Dos cosas que no se mueven de acá:
// - LO QUE DICE EL REMITO NO SE MUESTRA HASTA QUE SE ESCRIBE LO CONTADO.
// - CERRAR EL CONTROL NO INGRESA NADA AL STOCK. Eso lo aprueba el encargado.

import {
  ESTADOS, listarCargas, traerCarga, lineasParaControlar, contarLinea, cerrarControl, resumir
} from './importaciones.js';
import { listarProductos } from './maestros.js';
import { esc, numero, avisar, hoja, vacio } from './ui.js';
import { ir } from './terminal.js';

/** Cuántas son: la carga guarda un número, pero un documento viejo o
    importado puede traer el arreglo. Nunca mostrarle NaN al Bro. */
const cuantas = (x) => (Array.isArray(x) ? x.length : Number(x) || 0);

let productos = [];
const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;

export async function pintarCargas(pantalla, { arg, yo }) {
  if (!productos.length) productos = await listarProductos();
  if (arg) return verCarga(pantalla, arg, yo);

  const mias = await listarCargas({ paraBro: yo?.numeroBro ?? null });

  pantalla.innerHTML = `
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>Cargas</strong><span class="al-pie">Lo que hay para controlar</span></span>
    </header>
    <main class="pagina-bro">
      <div class="lista">
        ${mias.length ? mias.map((c) => `
          <button class="renglon tocable" data-carga="${esc(c.importacionId)}">
            <span class="numero ${c.estado === 'anunciada' ? 'propio' : ''}">${numero(cuantas(c.lineas))}</span>
            <span class="crece"><span class="nombre">${esc(c.proveedor)}</span>
              <div class="al-pie">${esc(ESTADOS[c.estado] || c.estado)}${c.referencia?.remito ? ` · remito ${esc(c.referencia.remito)}` : ''}</div></span>
          </button>`).join('') : vacio('No hay ninguna carga esperando. Cuando el encargado anuncie una, te aparece acá.')}
      </div>
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('turno');
  pantalla.querySelectorAll('[data-carga]').forEach((b) => {
    b.onclick = () => ir(`cargas/${encodeURIComponent(b.dataset.carga)}`);
  });
}

async function verCarga(pantalla, id, yo) {
  const c = await traerCarga(id);
  const ls = await lineasParaControlar(id);
  const r = resumir(ls);
  const cerrada = String(c.estado).startsWith('cerrada') || c.estado === 'ingresada';

  pantalla.innerHTML = `
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>${esc(c.proveedor)}</strong>
        <span class="al-pie">${numero(r.contadas)} de ${numero(r.lineas)} contadas${c.referencia?.remito ? ` · remito ${esc(c.referencia.remito)}` : ''}</span></span>
    </header>
    <main class="pagina-bro">
      <div class="lista">
        ${ls.length ? ls.map((l) => `
          <button class="renglon tocable" data-linea="${esc(l.lineaId)}" ${cerrada ? 'disabled' : ''}>
            <span class="numero ${l.cerrada ? (l.diferencia === 0 ? '' : 'cuidado') : 'propio'}">${l.cerrada ? numero(l.cantidadContada) : '·'}</span>
            <span class="crece"><span class="nombre">${esc(describir(l.sku))}</span>
              <div class="al-pie">
                ${esc(l.sku)}
                ${l.cerrada
                  ? (l.diferencia === 0 ? ' · llegó completo' : ` · <strong>${l.diferencia > 0 ? 'sobran' : 'faltan'} ${numero(Math.abs(l.diferencia))}</strong>`)
                  : ' · tocá para contar'}
              </div></span>
          </button>`).join('') : vacio('Esta carga todavía no tiene líneas. El encargado las sube desde la computadora.')}
      </div>
      ${!cerrada && ls.length ? '<button id="terminar" class="boton ancho" style="margin-top:18px">Terminar el control</button>' : ''}
      ${cerrada ? '<div class="aviso" style="margin-top:18px">El control está cerrado. La mercadería entra al stock cuando el encargado lo apruebe.</div>' : ''}
      <div id="dicho" class="aviso" style="margin-top:14px" hidden></div>
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('cargas');
  pantalla.querySelectorAll('[data-linea]').forEach((b) => {
    b.onclick = () => contar(pantalla, c, ls.find((x) => x.lineaId === b.dataset.linea), yo);
  });
  pantalla.querySelector('#terminar')?.addEventListener('click', async () => {
    try {
      const fin = await cerrarControl(id);
      await verCarga(pantalla, id, yo);
      avisar(pantalla.querySelector('#dicho'),
        fin.diferencias
          ? `Listo. Quedaron ${fin.diferencias} ${fin.diferencias === 1 ? 'diferencia' : 'diferencias'} anotadas para que las vea el encargado.`
          : 'Listo, llegó todo completo.',
        fin.diferencias ? 'malo' : '');
    } catch (e) {
      avisar(pantalla.querySelector('#dicho'), e.message, 'malo');
    }
  });
}

function contar(pantalla, c, l, yo) {
  if (!l) return;
  const tapa = hoja(`
    <h2>${esc(describir(l.sku))}</h2>
    <p class="bajada">
      ${esc(l.sku)}${l.descripcionProveedor ? ` · el remito le dice "${esc(l.descripcionProveedor)}"` : ''}.
      ${l.cerrada ? `Ya contaste ${numero(l.cantidadContada)}.` : 'Contá lo que bajó y escribilo. El número del remito aparece recién cuando guardes.'}
    </p>
    <label class="campo"><span>Cuántos contaste</span>
      <input id="cantidad" inputmode="decimal" enterkeyhint="done" autofocus>
    </label>
    <label class="campo"><span>Algo para avisar</span><input id="observacion" placeholder="Caja rota, mal etiquetado"></label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Guardarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const volver = () => { tapa.remove(); ir(`cargas/${encodeURIComponent(c.importacionId)}`); };
  tapa.querySelector('#cerrar').onclick = volver;

  let yaPidioRecuento = false;
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const fin = await contarLinea(c.importacionId, l.lineaId, {
        cantidadContada: tapa.querySelector('#cantidad').value,
        observacion: tapa.querySelector('#observacion').value.trim() || null,
        recontada: yaPidioRecuento
      });
      if (fin.pedirRecuento && !yaPidioRecuento) {
        // Sin decirle cuánto tendría que dar: si se lo decís, el segundo
        // conteo no es un conteo, es copiar el número.
        yaPidioRecuento = true;
        navigator.vibrate?.([40, 60, 40]);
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
