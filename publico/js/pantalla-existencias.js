// Lo que hay, dónde está, y lo que se puede hacer con eso.

import { leerCantidad, exigirCantidad } from './numeros.js';
import { MODULOS } from './nube.js';
import { listarProductos, listarUbicaciones, hayLugar } from './maestros.js';
import {
  porProducto, existencias, registrarMovimiento, sacarDeAhi, enNegativo,
  MOTIVOS_DE_AJUSTE, SIN_LOTE, loteDe
} from './stock.js';
import { campoConLista, exigir, loQueEligio } from './elegir.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga } from './ui.js';

let productos = [];
let ubicaciones = [];
let lineas = [];
let negativas = [];

export async function pintarExistencias(donde) {
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Lo que hay</h1>
        <p class="bajada">
          El stock no se escribe: es el saldo del libro. Cada número de acá salió de un movimiento
          que alguien firmó, y se puede ir a ver cuál.
        </p>
      </div>
      <div class="acciones">
        <button id="cargar" class="boton" disabled>Cargar mercadería</button>
      </div>
    </div>
    <div id="alarma"></div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 22px"></div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por SKU o descripción"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#cargar').onclick = () => cargarMercaderia(donde);
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  const yaCargo = mientrasCarga(donde);
  [productos, ubicaciones, lineas, negativas] = await Promise.all([
    listarProductos(), listarUbicaciones(), porProducto(), enNegativo()
  ]);
  yaCargo();
  dibujar(donde, '');
}

const describir = (sku) => productos.find((p) => p.sku === sku)?.descripcion || sku;
const unidadDe = (sku) => productos.find((p) => p.sku === sku)?.unidadBase || 'UN';

function dibujar(donde, texto) {
  const alarma = donde.querySelector('#alarma');
  const resumen = donde.querySelector('#resumen');
  const lista = donde.querySelector('#lista');

  // Una existencia en negativo no se arregla sola NUNCA: se muestra arriba de
  // todo hasta que alguien la mire. Un ajuste automático taparía un faltante.
  alarma.innerHTML = negativas.length ? `
    <div class="aviso malo" style="margin-top:20px">
      Hay ${numero(negativas.length)} ${negativas.length === 1 ? 'posición' : 'posiciones'} en negativo:
      ${negativas.slice(0, 4).map((e) => `${esc(e.sku)} en ${esc(e.ubicacion)} (${numero(e.cantidad)})`).join(', ')}.
      Salió más de lo que había cargado. Se arregla con un ajuste y su motivo.
    </div>` : '';

  if (!lineas.length) {
    resumen.innerHTML = '';
    lista.innerHTML = vacio(productos.length
      ? 'Todavía no hay mercadería cargada. Empezá por "Cargar mercadería" y entrá el inventario que ya tenés.'
      : 'Primero cargá el maestro de productos y el de posiciones; después entra la mercadería.');
    return;
  }

  const unidades = lineas.reduce((a, b) => a + b.cantidad, 0);
  const posiciones = new Set(lineas.flatMap((l) => l.posiciones.map((p) => p.ubicacion))).size;
  resumen.innerHTML = [
    ['Productos con stock', lineas.length],
    ['Unidades', unidades],
    ['Posiciones ocupadas', posiciones]
  ].map(([t, n]) => `<div class="tarjeta cifra"><span class="dato">${numero(n)}</span><span class="rotulo">${t}</span></div>`).join('');

  const conNombre = lineas.map((l) => ({ ...l, descripcion: describir(l.sku) }));
  const vistos = filtrar(conNombre, texto, ['sku', 'descripcion']);
  if (!vistos.length) { lista.innerHTML = vacio('No hay stock de nada que diga eso.'); return; }

  lista.innerHTML = vistos.map((l) => `
    <div class="renglon abierto">
      <span class="numero propio">${numero(l.cantidad)}</span>
      <span class="crece">
        <span class="nombre">${esc(l.descripcion)}</span>
        <div class="al-pie">${esc(l.sku)} · ${esc(unidadDe(l.sku))} · en ${l.posiciones.length} ${l.posiciones.length === 1 ? 'posición' : 'posiciones'}</div>
        <div class="donde">
          ${l.posiciones.map((e) => `
            <button class="chip" data-llave="${esc(e.llave)}">
              ${esc(e.ubicacion)} <strong>${numero(e.cantidad)}</strong>${MODULOS.lotes && e.loteId !== SIN_LOTE ? ` · ${esc(String(e.loteId).split('__').pop())}` : ''}
            </button>`).join('')}
        </div>
      </span>
    </div>`).join('');

  lista.querySelectorAll('[data-llave]').forEach((b) => {
    b.onclick = () => {
      const e = lineas.flatMap((l) => l.posiciones).find((x) => x.llave === b.dataset.llave);
      queHacemosConEsto(e, donde);
    };
  });
}

// ------------------------------------------------------- cargar mercadería
function cargarMercaderia(donde) {
  const libres = ubicaciones.filter(hayLugar);
  const tapa = hoja(`
    <h2>Cargar mercadería</h2>
    <p class="bajada">Esto suma stock. Queda firmado con tu nombre y la hora, y se puede ver en el libro.</p>
    ${campoConLista({ id: 'sku', rotulo: 'Producto', ayuda: 'Escribí el SKU o parte del nombre',
      opciones: productos.filter((p) => p.activo !== false).map((p) => ({ valor: p.sku, dice: p.descripcion })) })}
    ${campoConLista({ id: 'ubicacion', rotulo: 'A qué posición', ayuda: 'Escribí el nombre de la posición',
      opciones: libres.map((u) => ({ valor: u.codigo, dice: `${u.zona || ''} ${u.capacidadPallets - (u.ocupados || 0)} libre(s)` })) })}
    <div class="dos">
      <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal" placeholder="120"></label>
      <label class="campo"><span>De qué</span><select id="presentacion"></select></label>
    </div>
    <p class="al-margen" id="cuenta" style="margin:-6px 0 16px"></p>
    ${MODULOS.lotes ? `<div class="dos">
      <label class="campo"><span>Lote</span><input id="lote" placeholder="Si no lleva, dejalo vacío"></label>
      <label class="campo"><span>Vencimiento</span><input id="vencimiento" type="date"></label>
    </div>` : ''}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Cargar</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const v = (id) => tapa.querySelector(`#${id}`)?.value?.trim() ?? '';
  const productoElegido = () => productos.find((p) => p.sku === loQueEligio(tapa.querySelector('#sku')).valor);

  // Las presentaciones son las de ESE producto: si se cargan cajas, la
  // plataforma guarda las unidades que la caja trae, no las cajas.
  const refrescarPresentaciones = () => {
    const p = productoElegido();
    const sel = tapa.querySelector('#presentacion');
    const lista = p?.presentaciones?.length ? p.presentaciones : [{ nombre: 'Unidad', unidades: 1, esBase: true }];
    sel.innerHTML = lista.map((x, i) => `<option value="${i}">${esc(x.nombre)}${x.unidades && !x.esBase ? ` (${x.unidades})` : ''}</option>`).join('');
    contar();
  };
  const contar = () => {
    const p = productoElegido();
    const pres = p?.presentaciones?.[Number(tapa.querySelector('#presentacion').value || 0)];
    const n = leerCantidad(v('cantidad'), 'UN').cantidad;
    const cuenta = tapa.querySelector('#cuenta');
    if (!p || !n || !pres) { cuenta.textContent = ''; return; }
    if (pres.esBase || !pres.unidades) {
      cuenta.textContent = pres.unidades ? '' : `No está cargado cuántas unidades trae "${pres.nombre}": se va a guardar tal cual, sin multiplicar.`;
      return;
    }
    cuenta.textContent = `Son ${numero(n * pres.unidades)} ${p.unidadBase} en total.`;
  };
  tapa.querySelector('#sku').oninput = refrescarPresentaciones;
  tapa.querySelector('#cantidad').oninput = contar;
  tapa.querySelector('#presentacion').onchange = contar;
  refrescarPresentaciones();

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const p = productoElegido();
      if (!p) throw new Error('Ese producto no está en el maestro. Cargalo primero, así todo lo que se mueva queda con su nombre.');
      const ubicacion = exigir(tapa.querySelector('#ubicacion'), 'la posición');
      if (!ubicaciones.some((u) => u.codigo === ubicacion)) {
        throw new Error(`La posición ${ubicacion || '(vacía)'} no existe. Una posición no se inventa acá: se carga en el maestro.`);
      }
      const pres = p.presentaciones?.[Number(tapa.querySelector('#presentacion').value || 0)] || { nombre: 'Unidad', unidades: 1 };
      const bultos = exigirCantidad(v('cantidad'), 'UN');
      const cantidad = bultos * (pres.unidades || 1);

      // NO SE ESPERA AL SERVIDOR. Apenas entró en la cola del teléfono ya está
      // guardado: si se esperara la respuesta, el Bro sin señal se quedaría
      // mirando el botón girar para siempre. Lo que falle después se avisa
      // arriba de todo, con nombre y apellido.
      registrarMovimiento({
        tipo: 'recepcion',
        sku: p.sku,
        cantidad,
        bultos,
        presentacion: pres.nombre,
        loteId: loteDe({ sku: p.sku, lote: v('lote'), vencimiento: v('vencimiento') }),
        vencimiento: v('vencimiento') || null,
        hacia: { ubicacion }
      }).promesa.catch(() => {});

      tapa.remove();
      pintarExistencias(donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// -------------------------------------------------- mover y ajustar lo que hay
function queHacemosConEsto(e, donde) {
  const tapa = hoja(`
    <h2>${esc(describir(e.sku))}</h2>
    <p class="bajada">
      ${numero(e.cantidad)} ${esc(unidadDe(e.sku))} en <strong>${esc(e.ubicacion)}</strong>${MODULOS.lotes && e.loteId !== SIN_LOTE ? `, lote ${esc(String(e.loteId).split('__').pop())}` : ''}.
    </p>
    <button id="mover" class="boton ancho">Moverlo a otra posición</button>
    <button id="ajustar" class="boton callado ancho" style="margin-top:10px">Ajustar la cantidad</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cerrar</button>`);
  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#mover').onclick = () => { tapa.remove(); mover(e, donde); };
  tapa.querySelector('#ajustar').onclick = () => { tapa.remove(); ajustar(e, donde); };
}

function mover(e, donde) {
  const tapa = hoja(`
    <h2>Mover</h2>
    <p class="bajada">${esc(describir(e.sku))}, ${numero(e.cantidad)} ${esc(unidadDe(e.sku))} en ${esc(e.ubicacion)}.</p>
    <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal" value="${e.cantidad}"></label>
    ${campoConLista({ id: 'ubicacion', rotulo: 'A qué posición', ayuda: 'Escribí el nombre de la posición',
      opciones: ubicaciones.filter((u) => hayLugar(u) && u.codigo !== e.ubicacion).map((u) => ({ valor: u.codigo, dice: u.zona || '' })) })}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Moverlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const v = (id) => tapa.querySelector(`#${id}`).value.trim();
  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const cantidad = exigirCantidad(v('cantidad'), 'UN');
      const ubicacion = exigir(tapa.querySelector('#ubicacion'), 'la posición');
      if (!ubicaciones.some((u) => u.codigo === ubicacion)) throw new Error(`La posición ${ubicacion || '(vacía)'} no existe.`);
      await sacarDeAhi({ ...e, cantidad });
      registrarMovimiento({
        tipo: 'traslado', sku: e.sku, cantidad, loteId: e.loteId,
        desde: { ubicacion: e.ubicacion, palletId: e.palletId },
        hacia: { ubicacion },
        vencimiento: e.vencimiento ?? null
      }).promesa.catch(() => {});
      tapa.remove();
      pintarExistencias(donde);
    } catch (err) {
      avisar(tapa.querySelector('#dicho'), err.message, 'malo');
      b.disabled = false;
    }
  };
}

function ajustar(e, donde) {
  // El motivo se elige de un toque. Si el único camino fuera tipear, el
  // encargado pondría un punto y seguiría: se contesta con guantes y de parado.
  const tapa = hoja(`
    <h2>Ajustar</h2>
    <p class="bajada">
      Hoy figuran ${numero(e.cantidad)} ${esc(unidadDe(e.sku))} de ${esc(describir(e.sku))} en ${esc(e.ubicacion)}.
      Es el único movimiento donde el stock cambia sin que entre ni salga mercadería, así que pide motivo.
    </p>
    <label class="campo"><span>Cuántos hay de verdad</span><input id="cantidad" inputmode="decimal" value="${e.cantidad}"></label>
    <span class="campo"><span>Por qué</span></span>
    <div class="motivos">${MOTIVOS_DE_AJUSTE.map((m) => `<button class="chip motivo" data-motivo="${esc(m)}">${esc(m)}</button>`).join('')}</div>
    <label class="campo" id="otro" hidden style="margin-top:14px"><span>Contá qué pasó</span><input id="detalle"></label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Ajustar</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  let motivo = null;
  tapa.querySelectorAll('[data-motivo]').forEach((b) => {
    b.onclick = () => {
      motivo = b.dataset.motivo;
      tapa.querySelectorAll('[data-motivo]').forEach((x) => x.classList.toggle('elegido', x === b));
      tapa.querySelector('#otro').hidden = motivo !== 'Otro';
    };
  });

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const hay = leerCantidad(tapa.querySelector('#cantidad').value, 'UN').cantidad;
      if (!Number.isFinite(hay) || hay < 0) throw new Error('Poné cuántos hay de verdad.');
      const diferencia = hay - e.cantidad;
      if (!diferencia) throw new Error('No hay nada que ajustar: ese es el número que ya figura.');
      if (!motivo) throw new Error('Elegí el motivo. Un ajuste sin motivo es un faltante tapado.');
      const detalle = tapa.querySelector('#detalle')?.value?.trim();
      if (motivo === 'Otro' && !detalle) throw new Error('Contá qué pasó.');

      registrarMovimiento({
        tipo: 'ajuste',
        sku: e.sku,
        cantidad: Math.abs(diferencia),
        loteId: e.loteId,
        motivo: motivo === 'Otro' ? `Otro: ${detalle}` : motivo,
        desde: diferencia < 0 ? { ubicacion: e.ubicacion, palletId: e.palletId } : null,
        hacia: diferencia > 0 ? { ubicacion: e.ubicacion, palletId: e.palletId } : null,
        vencimiento: e.vencimiento ?? null
      }).promesa.catch(() => {});
      tapa.remove();
      pintarExistencias(donde);
    } catch (err) {
      avisar(tapa.querySelector('#dicho'), err.message, 'malo');
      b.disabled = false;
    }
  };
}
