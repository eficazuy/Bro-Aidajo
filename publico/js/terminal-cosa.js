// Lo que la cámara tenga adelante: una posición, un pallet o un producto.
//
// Es UNA sola pantalla porque en el depósito es una sola pregunta: "qué es
// esto y qué puedo hacerle". Lo que cambia es la respuesta.

import { MODULOS, configDeLaEmpresa } from './nube.js';
import { listarProductos, listarUbicaciones, guardarProducto, limpiarCodigo, hayLugar } from './maestros.js';
import { resolver } from './buscar.js';
import { mirarPorLaCamara } from './camara.js';
import { existencias, registrarMovimiento, pedirAjuste, loteDe, SIN_LOTE, SIN_PALLET, MOTIVOS_DE_AJUSTE } from './stock.js';
import {
  traerPallet, loQueTiene, subirAlPallet, bajarDelPallet, ubicarPallet,
  desarmarPallet, cerrarPallet, abrirPallet, armarPallet
} from './pallets.js';
import { esc, numero, avisar, hoja, vacio } from './ui.js';
import { leerCantidad, exigirCantidad } from './numeros.js';
import { laQueSirvePara } from './tareas.js';
import { ir } from './terminal.js';

let productos = [];
let ubicaciones = [];
let puedoTocarElMaestro = false;
let tareasConPermiso = [];

const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;

export async function pintarCosa(pantalla, { arg, yo }) {
  if (!productos.length) [productos, ubicaciones] = await Promise.all([listarProductos(), listarUbicaciones()]);
  // El interruptor del admin: en muchos depósitos el maestro lo toca sólo la
  // oficina. Si no se pudo leer, se asume que no: más vale no ofrecer un botón
  // que las reglas van a rechazar.
  const config = await configDeLaEmpresa();

  // MANDAR LA TAREA ES DAR EL PERMISO: aunque el interruptor general esté
  // apagado, el Bro da de alta lo que el encargado le pidió por una tarea. Si
  // no fuera así, el encargado manda "dale de alta el código de la caja" y al
  // Bro le salta que las altas las hace el encargado, que es justo lo que el
  // encargado acaba de decidir que no.
  tareasConPermiso = MODULOS.tareas
    ? await (await import('./tareas.js')).tareasQueDejanAltas(yo?.numeroBro ?? null)
    : [];
  puedoTocarElMaestro = yo?.rol === 'admin' || config.brosDanAltas === true || tareasConPermiso.length > 0;

  const r = await resolver(arg, { productos, ubicaciones });

  if (r.que === 'ubicacion') return verUbicacion(pantalla, r.ubicacion, yo);
  if (r.que === 'pallet') return verPallet(pantalla, r.pallet.palletId || r.pallet.id, yo);
  if (r.que === 'producto') return verProducto(pantalla, r.producto, r.porDondeVino, yo);
  if (r.que === 'varios') return verVarios(pantalla, r);
  return verNada(pantalla, r);
}

function cabecera(titulo, abajo) {
  return `
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>${esc(titulo)}</strong><span class="al-pie">${abajo}</span></span>
      <button id="otra" class="boton callado chico">Escanear</button>
    </header>`;
}

function engancharCabecera(pantalla) {
  pantalla.querySelector('#volver').onclick = () => ir('turno');
  pantalla.querySelector('#otra').onclick = () => ir('escanear');
}

const refrescar = (pantalla, texto) => ir(`cosa/${encodeURIComponent(texto)}`);

// ------------------------------------------------------------- una posición
async function verUbicacion(pantalla, u, yo) {
  const hay = await existencias({ ubicacion: u.codigo });
  // Si hay un inventario contando acá, la base va a rechazar cualquier
  // movimiento. Se avisa ANTES: nadie tiene que cargar veinte cajas para
  // enterarse recién al final de que no se podía.
  const { queEstaCongelado, estaCongelada } = await import('./conteos.js');
  const freno = MODULOS.conteos ? await queEstaCongelado() : null;
  const congelada = estaCongelada(freno, u.codigo);
  const pallets = [...new Set(hay.map((e) => e.palletId).filter((p) => p && p !== SIN_PALLET))];
  const sueltas = hay.filter((e) => !e.palletId || e.palletId === SIN_PALLET);

  pantalla.innerHTML = `
    ${cabecera(u.codigo, `${esc(u.zona || 'Posición')} · ${numero(u.ocupados || 0)}/${numero(u.capacidadPallets ?? 1)} pallets`)}
    <main class="pagina-bro">
      ${pallets.length ? `<div class="lista">${pallets.map((p) => `
        <button class="renglon tocable" data-pallet="${esc(p)}">
          <span class="numero propio">P</span>
          <span class="crece"><span class="nombre">${esc(p)}</span>
            <div class="al-pie">${numero(hay.filter((e) => e.palletId === p).reduce((a, b) => a + b.cantidad, 0))} unidades arriba</div></span>
        </button>`).join('')}</div>` : ''}

      ${sueltas.length ? `<div class="lista" style="margin-top:14px">${sueltas.map((e) => `
        <div class="renglon">
          <span class="numero">${numero(e.cantidad)}</span>
          <span class="crece"><span class="nombre">${esc(describir(e.sku))}</span>
            <div class="al-pie">${esc(e.sku)}${MODULOS.lotes && e.loteId !== SIN_LOTE ? ` · lote ${esc(String(e.loteId).split('__').pop())}` : ''}</div></span>
          ${congelada ? '' : `<button class="boton callado chico" data-sacar="${esc(e.llave)}">Sacar</button>`}
        </div>`).join('')}</div>` : ''}

      ${!hay.length ? vacio('Acá no hay nada cargado.') : ''}

      ${congelada
        ? '<div class="aviso malo" style="margin-top:18px">Esta posición está contando inventario: hasta que termine, de acá no sale ni entra nada.</div>'
        : `<button id="poner" class="boton ancho" style="margin-top:18px">Poner algo acá</button>
           <button id="armar" class="boton callado ancho" style="margin-top:10px">Armar un pallet acá</button>`}
    </main>`;

  engancharCabecera(pantalla);
  pantalla.querySelectorAll('[data-pallet]').forEach((b) => { b.onclick = () => refrescar(pantalla, b.dataset.pallet); });
  if (congelada) return;
  pantalla.querySelector('#poner').onclick = () => ponerAlgo(pantalla, u, yo);
  pantalla.querySelector('#armar').onclick = async () => {
    try {
      const nuevo = await armarPallet({ ubicacion: u.codigo });
      refrescar(pantalla, nuevo.palletId);
    } catch (e) { avisar(pantalla.querySelector('#dicho') || pantalla, e.message, 'malo'); }
  };
  pantalla.querySelectorAll('[data-sacar]').forEach((b) => {
    b.onclick = () => sacarDeAhi(pantalla, u, hay.find((x) => x.llave === b.dataset.sacar));
  });
}

/**
 * EL CAMPO DE PRODUCTO, QUE ESCANEA DE VERDAD.
 *
 * Decía "Escaneá o escribí el SKU" y sólo comparaba contra el SKU, así que el
 * código de barras de la caja -que es justo lo que el Bro tiene adelante- no
 * lo reconocía. Ahora pasa por el mismo buscador que la cámara: etiqueta
 * nuestra, SKU, código de barras y recién después parecido. Y si lo que entró
 * fue el código de la caja, elige la caja: si no, se cargan 1 donde entraron
 * 12, que es un faltante de once que aparece recién en el inventario.
 *
 * El botón de la cámara está acá adentro porque salir a escanear a otra
 * pantalla y volver borra lo que ya se había escrito.
 */
function campoDeProducto(id = 'sku') {
  return `
    <label class="campo"><span>Producto</span>
      <div class="campo-con-boton">
        <input id="${id}" list="todos-los-productos" placeholder="Escaneá, pasá el lector o escribí" autocomplete="off">
        <button type="button" id="con-camara" class="boton callado" aria-label="Escanear con la cámara">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" width="22" height="22"><path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3"/><path d="M8 12h8"/></svg>
        </button>
      </div>
    </label>
    <p id="que-es" class="al-margen" style="margin:-8px 0 12px"></p>
    <div id="camara-del-campo" hidden></div>
    <datalist id="todos-los-productos">
      ${productos.filter((x) => x.activo !== false).map((x) => `<option value="${esc(x.sku)}">${esc(x.descripcion)}</option>`).join('')}
    </datalist>`;
}

/**
 * Engancha ese campo: resuelve lo que entre, llena los embalajes y dice qué
 * entendió. Devuelve `elegido()`, que es el producto que quedó puesto.
 *
 * Lo mismo para las dos hojas que lo usan, y para la que venga: el campo es uno
 * solo y se comporta igual en todas, que es lo que se vino a arreglar.
 */
function engancharElProducto(tapa) {
  const campo = tapa.querySelector('#sku');
  const pres = tapa.querySelector('#presentacion');
  const dicho = tapa.querySelector('#que-es');
  let elegido = null;
  let ojo = null;

  // LO QUE LA PERSONA ELIGIÓ A MANO NO SE PISA.
  //
  // La lista de embalajes se rearma cuando el producto cambia, y sólo entonces:
  // rearmarla de nuevo con el mismo producto la devuelve a "Unidad" y se lleva
  // puesta la caja que la persona acababa de elegir. Pasó al revisar antes de
  // guardar -una comprobación de más que entraba 20 unidades donde iban 20
  // cajas de doce-, y es la misma falla de la etapa 3 mirando para el otro lado.
  let queProductoEsta = null;

  const llenarEmbalajes = (sku, unidadesQueVinieron = null) => {
    if (!pres) return;
    if (queProductoEsta === sku && !unidadesQueVinieron) return;
    queProductoEsta = sku;
    const lista = presentacionesDe(sku);
    pres.innerHTML = lista.length
      ? lista.map((x) => `<option value="${x.unidades}">${esc(x.nombre)} (${x.unidades})</option>`).join('')
      : '<option value="1">Unidad (1)</option>';
    // El código escaneado manda sobre lo que estaba elegido: el que escanea la
    // caja está diciendo "esto es una caja", y es el dato más confiable que hay.
    if (unidadesQueVinieron && [...pres.options].some((o) => Number(o.value) === Number(unidadesQueVinieron))) {
      pres.value = String(unidadesQueVinieron);
    }
  };

  const contar = (texto, clase = '') => {
    dicho.textContent = texto || '';
    dicho.className = `al-margen${clase ? ` ${clase}` : ''}`;
  };

  const mirar = async (texto) => {
    const t = String(texto || '').trim();
    elegido = null;
    if (!t) { contar(''); llenarEmbalajes(''); return null; }

    const r = await resolver(t, { productos, ubicaciones });
    if (r.que === 'producto') {
      elegido = r.producto;
      campo.value = r.producto.sku;
      const vino = r.porDondeVino;
      llenarEmbalajes(r.producto.sku, vino?.unidades ?? null);
      contar(vino?.codigo && (vino.unidades ?? 1) > 1
        ? `${r.producto.descripcion}. Escaneaste el código de ${esc(nombreDelEmbalaje(r.producto, vino.unidades))}, así que cada bulto son ${numero(vino.unidades)}.`
        : r.producto.descripcion);
      return elegido;
    }
    // LO QUE SE ESCANEÓ SE DICE. "No conozco el producto" deja al Bro mirando
    // el lector sin saber qué hizo mal; decirle que eso era una posición le
    // dice qué apuntar.
    if (r.que === 'ubicacion') contar(`Escaneaste la posición ${r.ubicacion.codigo} y acá va un producto.`, 'malo');
    else if (r.que === 'pallet') contar(`Escaneaste el pallet ${r.pallet.palletId} y acá va un producto.`, 'malo');
    else if (r.que === 'varios') contar(`Hay ${r.candidatos.length} que dicen eso. Escribí un poco más o escaneá el código.`, 'malo');
    else contar(r.porque || `No encontré ningún producto que diga "${t}".`, 'malo');
    llenarEmbalajes('');
    return null;
  };

  campo.addEventListener('change', () => mirar(campo.value));
  campo.addEventListener('blur', () => mirar(campo.value));
  // Un lector de pistola escribe y manda Enter: eso es un escaneo, no un envío.
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); mirar(campo.value); }
  });

  tapa.querySelector('#con-camara')?.addEventListener('click', async () => {
    const caja = tapa.querySelector('#camara-del-campo');
    if (ojo) { ojo.apagar(); ojo = null; caja.hidden = true; caja.innerHTML = ''; return; }
    caja.hidden = false;
    try {
      ojo = await mirarPorLaCamara(caja, async ({ texto }) => {
        navigator.vibrate?.(60);
        ojo?.apagar(); ojo = null;
        caja.hidden = true; caja.innerHTML = '';
        campo.value = texto;
        await mirar(texto);
      });
    } catch (e) {
      caja.hidden = true;
      contar(`${e.message} Escribí lo que diga la etiqueta.`, 'malo');
    }
  });

  // Si se cierra la hoja con la cámara prendida, se apaga: una cámara olvidada
  // se come la batería y lee lo que pase por delante.
  const sacar = tapa.remove.bind(tapa);
  tapa.remove = () => { ojo?.apagar(); sacar(); };

  return { mirar, elegido: () => elegido };
}

/**
 * El campo de posición, con el mismo criterio que el de producto: la etiqueta
 * del hueco es justo lo que se escanea, así que tiene que entrar tal cual. Lo
 * que el lector devuelve es la dirección entera del terminal; sin esto quedaba
 * escrita como texto y la plataforma contestaba que esa posición no existe.
 */
function engancharLaPosicion(tapa) {
  const campo = tapa.querySelector('#desde');
  if (!campo) return { mirar: async () => null };
  const dicho = tapa.querySelector('#que-posicion');
  const caja = tapa.querySelector('#camara-del-hueco');
  let ojo = null;

  const contar = (t, clase = '') => { if (dicho) { dicho.textContent = t || ''; dicho.className = `al-margen${clase ? ` ${clase}` : ''}`; } };

  const mirar = async (texto) => {
    const t = String(texto || '').trim();
    if (!t) { contar(''); return null; }
    const r = await resolver(t, { productos, ubicaciones });
    if (r.que === 'ubicacion') { campo.value = r.ubicacion.codigo; contar(r.ubicacion.zona || 'Posición'); return r.ubicacion; }
    if (r.que === 'producto') { contar(`Eso es el producto ${r.producto.sku} y acá va una posición.`, 'malo'); return null; }
    if (r.que === 'pallet') { contar(`Eso es el pallet ${r.pallet.palletId} y acá va una posición.`, 'malo'); return null; }
    contar(r.porque || `No encontré ninguna posición que diga "${t}".`, 'malo');
    return null;
  };

  campo.addEventListener('change', () => mirar(campo.value));
  campo.addEventListener('blur', () => mirar(campo.value));
  tapa.querySelector('#camara-de-posicion')?.addEventListener('click', async () => {
    if (ojo) { ojo.apagar(); ojo = null; caja.hidden = true; caja.innerHTML = ''; return; }
    caja.hidden = false;
    try {
      ojo = await mirarPorLaCamara(caja, async ({ texto }) => {
        navigator.vibrate?.(60);
        ojo?.apagar(); ojo = null;
        caja.hidden = true; caja.innerHTML = '';
        campo.value = texto;
        await mirar(texto);
      });
    } catch (e) { caja.hidden = true; contar(`${e.message} Escribí lo que diga la etiqueta.`, 'malo'); }
  });
  const sacar = tapa.remove.bind(tapa);
  tapa.remove = () => { ojo?.apagar(); sacar(); };
  return { mirar };
}

const nombreDelEmbalaje = (p, unidades) => (p?.presentaciones || [])
  .find((x) => Number(x.unidades) === Number(unidades))?.nombre || `${unidades} unidades`;

/**
 * LA UNIDAD VA PRIMERO Y SIEMPRE ESTÁ.
 *
 * Si el producto tenía cargada sólo "Caja x24", la lista arrancaba en la caja:
 * el Bro escribía 10 pensando en diez unidades y la plataforma subía 240 sin
 * decirle nada. La unidad base es la que no se puede equivocar, así que es la
 * que queda elegida de entrada; la caja se elige a propósito.
 */
/**
 * LO ENTENDIDO, A LA VISTA. Debajo del campo de cantidad se escribe lo que la
 * plataforma leyó -"Son 1.000 unidades"- mientras la persona escribe. Un
 * número que nadie leyó es un número que algún día va a estar mal.
 */
function mostrarLoEntendido(tapa, unidadBase = 'UN') {
  const campo = tapa.querySelector('#cantidad');
  if (!campo) return;
  const dicho = document.createElement('p');
  dicho.className = 'al-margen lo-entendido';
  campo.closest('.campo')?.appendChild(dicho);
  const pintar = () => {
    const { comoSeLee, porque, pregunta } = leerCantidad(campo.value, unidadBase);
    dicho.textContent = campo.value.trim() ? (pregunta ? `${comoSeLee}. ${pregunta}` : (comoSeLee || porque || '')) : '';
  };
  campo.addEventListener('input', pintar);
  pintar();
}

function presentacionesDe(sku) {
  const p = productos.find((x) => x.sku === sku);
  const unidad = { nombre: (p?.unidadBase || 'Unidad'), unidades: 1 };
  const otras = (p?.presentaciones || []).filter((x) => (x.unidades ?? 0) > 1);
  return [unidad, ...otras];
}

function ponerAlgo(pantalla, u, yo) {
  const tapa = hoja(`
    <h2>Poner algo en ${esc(u.codigo)}</h2>
    <p class="bajada">Si la mercadería recién entra al depósito, dejá vacío de dónde sale.</p>
    ${campoDeProducto()}
    <div class="dos">
      <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal"></label>
      <label class="campo"><span>De qué</span><select id="presentacion"><option value="1">Unidad (1)</option></select></label>
    </div>
    <label class="campo"><span>De qué posición sale</span>
      <div class="campo-con-boton">
        <input id="desde" list="todas-las-posiciones" placeholder="Vacío si recién entra" autocomplete="off">
        <button type="button" id="camara-de-posicion" class="boton callado" aria-label="Escanear la etiqueta del hueco">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" width="22" height="22"><path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3"/><path d="M8 12h8"/></svg>
        </button>
      </div>
    </label>
    <p id="que-posicion" class="al-margen" style="margin:-8px 0 12px"></p>
    <div id="camara-del-hueco" hidden></div>
    <datalist id="todas-las-posiciones">${ubicaciones.map((x) => `<option value="${esc(x.codigo)}">${esc(x.zona || '')}</option>`).join('')}</datalist>
    ${MODULOS.lotes ? `
    <div class="dos">
      <label class="campo"><span>Lote</span><input id="lote" autocomplete="off" placeholder="El que dice la caja"></label>
      <label class="campo"><span>Vence</span><input id="vence" type="date"></label>
    </div>` : ''}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Ponerlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const sku = tapa.querySelector('#sku');
  mostrarLoEntendido(tapa);
  const pres = tapa.querySelector('#presentacion');
  const elProducto = engancharElProducto(tapa);
  const laPosicion = engancharLaPosicion(tapa);

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    try {
      const codigo = sku.value.trim();
      // Lo que el campo resolvió manda: ya pasó por el buscador y ya dijo en
      // pantalla qué entendió. Si no resolvió nada, el aviso de abajo del campo
      // explica por qué -que eso era una posición, por ejemplo- y repetirlo acá
      // con otras palabras sólo confunde.
      await elProducto.mirar(codigo);
      const prod = elProducto.elegido();
      if (!prod) throw new Error(tapa.querySelector('#que-es')?.textContent
        || `No encontré ningún producto que diga "${codigo}".`);
      const porBulto = Number(pres.value) || 1;
      const bultos = exigirCantidad(tapa.querySelector('#cantidad').value, porBulto > 1 ? 'UN' : prod.unidadBase);
      await laPosicion.mirar(tapa.querySelector('#desde').value);
      const desde = tapa.querySelector('#desde').value.trim();

      // El lote y el vencimiento viajan si el producto los lleva: el motor los
      // exige, y mandarlos vacíos era lo que dejaba entrar como SIN-LOTE la
      // mercadería de un producto que sí lo lleva.
      const elLote = tapa.querySelector('#lote')?.value.trim() || null;
      const vence = tapa.querySelector('#vence')?.value || null;

      registrarMovimiento({
        tipo: desde ? 'traslado' : 'recepcion',
        sku: prod.sku,
        cantidad: bultos * porBulto,
        loteId: loteDe({ sku: prod.sku, lote: elLote, vencimiento: vence }),
        vencimiento: vence || null,
        presentacion: porBulto > 1 ? `x${porBulto}` : null,
        bultos,
        desde: desde ? { ubicacion: desde, palletId: SIN_PALLET } : null,
        hacia: { ubicacion: u.codigo, palletId: SIN_PALLET },
        producto: prod
      });
      // No se espera al servidor a propósito: sin señal no contesta nunca.
      tapa.remove();
      refrescar(pantalla, u.codigo);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
    }
  };
}

function sacarDeAhi(pantalla, u, e) {
  const tapa = hoja(`
    <h2>Sacar ${esc(describir(e.sku))}</h2>
    <p class="bajada">Hay ${numero(e.cantidad)} en ${esc(u.codigo)}. Decí a dónde va; si es una rotura o un faltante, elegí el motivo y lo resuelve el encargado.</p>
    <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal" value="${e.cantidad}"></label>
    <label class="campo"><span>A qué posición va</span>
      <input id="hacia" list="todas-las-posiciones" placeholder="A qué hueco lo llevás" autocomplete="off">
    </label>
    <datalist id="todas-las-posiciones">${ubicaciones.map((x) => `<option value="${esc(x.codigo)}">${esc(x.zona || '')}</option>`).join('')}</datalist>
    <label class="campo"><span>Motivo</span>
      <select id="motivo"><option value="">Lo estoy moviendo</option>${MOTIVOS_DE_AJUSTE.map((m) => `<option>${m}</option>`).join('')}</select>
    </label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Sacarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  mostrarLoEntendido(tapa, productos.find((x) => x.sku === e.sku)?.unidadBase || 'UN');
  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = () => {
    try {
      const cuantos = exigirCantidad(tapa.querySelector('#cantidad').value, productos.find((x) => x.sku === e.sku)?.unidadBase || 'UN');
      const hacia = tapa.querySelector('#hacia').value.trim();
      const motivo = tapa.querySelector('#motivo').value;
      if (cuantos > e.cantidad) throw new Error(`Acá hay ${numero(e.cantidad)}. No se puede sacar más de lo que hay.`);

      // UNA ROTURA SE REPORTA, NO SE AJUSTA. El que está frente al rack es el
      // único que la ve, así que la anota él; cambiar el stock por eso es
      // decisión del encargado, que es el que puede mirar la carga, el remito y
      // el reclamo al proveedor.
      if (motivo) {
        pedirAjuste({
          sku: e.sku, cantidad: cuantos, loteId: e.loteId,
          ubicacion: u.codigo, palletId: e.palletId || SIN_PALLET, motivo
        }).then(() => {
          tapa.remove();
          avisar(pantalla.querySelector('#dicho') || pantalla,
            `Quedó anotado: ${numero(cuantos)} de ${describir(e.sku)} por "${motivo}". Lo resuelve el encargado.`, 'bien');
          refrescar(pantalla, u.codigo);
        }).catch((err) => avisar(tapa.querySelector('#dicho'), err.message, 'malo'));
        return;
      }
      if (!hacia) {
        throw new Error('Decí a qué posición va. Sacar mercadería del depósito sin un pedido lo hace el encargado.');
      }

      registrarMovimiento({
        tipo: 'traslado',
        sku: e.sku,
        cantidad: cuantos,
        loteId: e.loteId,
        desde: { ubicacion: u.codigo, palletId: e.palletId || SIN_PALLET },
        hacia: { ubicacion: hacia, palletId: SIN_PALLET }
      });
      tapa.remove();
      refrescar(pantalla, u.codigo);
    } catch (err) {
      avisar(tapa.querySelector('#dicho'), err.message, 'malo');
    }
  };
}

// ---------------------------------------------------------------- un pallet
async function verPallet(pantalla, palletId, yo) {
  const p = await traerPallet(palletId);
  const lineas = await loQueTiene(palletId);
  const DICEN = { abierto: 'Abierto, se le puede cargar', cerrado: 'Cerrado, estiba terminada', liberado: 'Desarmado' };

  pantalla.innerHTML = `
    ${cabecera(palletId, `${esc(DICEN[p.estado] || p.estado)}${p.ubicacion ? ` · ${esc(p.ubicacion)}` : ''}`)}
    <main class="pagina-bro">
      <div class="lista">
        ${lineas.length ? lineas.map((e) => `
          <div class="renglon">
            <span class="numero">${numero(e.cantidad)}</span>
            <span class="crece"><span class="nombre">${esc(describir(e.sku))}</span>
              <div class="al-pie">${esc(e.sku)}</div></span>
            ${p.estado !== 'liberado' ? `<button class="boton callado chico" data-bajar="${esc(e.llave)}">Bajar</button>` : ''}
          </div>`).join('') : vacio('Todavía no tiene nada arriba.')}
      </div>
      ${p.estado !== 'liberado' ? `
        <button id="subir" class="boton ancho" style="margin-top:18px">Subirle mercadería</button>
        <button id="mover" class="boton callado ancho" style="margin-top:10px">Moverlo a otra posición</button>
        <button id="estado" class="boton callado ancho" style="margin-top:10px">${p.estado === 'abierto' ? 'Cerrarlo' : 'Abrirlo para seguir cargando'}</button>
        <button id="desarmar" class="boton callado ancho" style="margin-top:10px">Desarmarlo del todo</button>` : ''}
    </main>`;

  engancharCabecera(pantalla);
  const devuelta = () => refrescar(pantalla, palletId);

  pantalla.querySelector('#subir')?.addEventListener('click', () => subirAca(pantalla, p));
  pantalla.querySelector('#mover')?.addEventListener('click', () => moverPallet(pantalla, p));
  pantalla.querySelector('#estado')?.addEventListener('click', async () => {
    try {
      await (p.estado === 'abierto' ? cerrarPallet(palletId) : abrirPallet(palletId));
      devuelta();
    } catch (e) { avisar(pantalla.querySelector('#dicho') || pantalla, e.message, 'malo'); }
  });
  pantalla.querySelector('#desarmar')?.addEventListener('click', () => desarmarAca(pantalla, p));
  pantalla.querySelectorAll('[data-bajar]').forEach((b) => {
    b.onclick = () => bajarDeAca(pantalla, p, lineas.find((x) => x.llave === b.dataset.bajar));
  });
}

function subirAca(pantalla, p) {
  const tapa = hoja(`
    <h2>Subir a ${esc(p.palletId)}</h2>
    ${campoDeProducto()}
    <div class="dos">
      <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal"></label>
      <label class="campo"><span>De qué</span><select id="presentacion"><option value="1">Unidad (1)</option></select></label>
    </div>
    <label class="campo"><span>De qué posición sale</span>
      <div class="campo-con-boton">
        <input id="desde" list="todas-las-posiciones" placeholder="Vacío si recién entra" autocomplete="off">
        <button type="button" id="camara-de-posicion" class="boton callado" aria-label="Escanear la etiqueta del hueco">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" width="22" height="22"><path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3"/><path d="M8 12h8"/></svg>
        </button>
      </div>
    </label>
    <p id="que-posicion" class="al-margen" style="margin:-8px 0 12px"></p>
    <div id="camara-del-hueco" hidden></div>
    <datalist id="todas-las-posiciones">${ubicaciones.map((x) => `<option value="${esc(x.codigo)}">${esc(x.zona || '')}</option>`).join('')}</datalist>
    ${MODULOS.lotes ? `<div class="dos">
      <label class="campo"><span>Lote</span><input id="lote" placeholder="Si no tiene, dejalo vacío" autocomplete="off"></label>
      <label class="campo"><span>Vence</span><input id="vence" type="date"></label>
    </div>` : ''}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Subirlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const sku = tapa.querySelector('#sku');
  mostrarLoEntendido(tapa);
  const pres = tapa.querySelector('#presentacion');
  const elProducto = engancharElProducto(tapa);
  const laPosicion = engancharLaPosicion(tapa);

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    try {
      await elProducto.mirar(sku.value.trim());
      const prod = elProducto.elegido();
      if (!prod) throw new Error(tapa.querySelector('#que-es')?.textContent
        || `No encontré ningún producto que diga "${sku.value.trim()}".`);
      const porBulto = Number(pres.value) || 1;
      const bultos = exigirCantidad(tapa.querySelector('#cantidad').value, porBulto > 1 ? 'UN' : prod.unidadBase);
      await laPosicion.mirar(tapa.querySelector('#desde').value);
      const deDonde = tapa.querySelector('#desde').value.trim();
      const elLote = tapa.querySelector('#lote')?.value.trim() || null;
      const vence = tapa.querySelector('#vence')?.value || null;
      await subirAlPallet({
        palletId: p.palletId,
        sku: prod.sku,
        cantidad: bultos * porBulto,
        bultos,
        presentacion: porBulto > 1 ? `x${porBulto}` : null,
        loteId: loteDe({ sku: prod.sku, lote: elLote, vencimiento: vence }),
        vencimiento: vence || null,
        desde: deDonde ? { ubicacion: deDonde, palletId: SIN_PALLET } : null
      });
      tapa.remove();
      refrescar(pantalla, p.palletId);
    } catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); }
  };
}

function bajarDeAca(pantalla, p, e) {
  const tapa = hoja(`
    <h2>Bajar ${esc(describir(e.sku))}</h2>
    <p class="bajada">Arriba del pallet hay ${numero(e.cantidad)}.</p>
    <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal" value="${e.cantidad}"></label>
    <label class="campo"><span>A qué posición</span>
      <input id="hacia" list="todas-las-posiciones" value="${esc(p.ubicacion || '')}" autocomplete="off">
    </label>
    <datalist id="todas-las-posiciones">${ubicaciones.map((x) => `<option value="${esc(x.codigo)}">${esc(x.zona || '')}</option>`).join('')}</datalist>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Bajarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  mostrarLoEntendido(tapa, productos.find((x) => x.sku === e.sku)?.unidadBase || 'UN');
  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    try {
      await bajarDelPallet({
        palletId: p.palletId,
        sku: e.sku, loteId: e.loteId, vencimiento: e.vencimiento ?? null,
        cantidad: exigirCantidad(tapa.querySelector('#cantidad').value, productos.find((x) => x.sku === e.sku)?.unidadBase || 'UN'),
        hacia: tapa.querySelector('#hacia').value.trim() || p.ubicacion
      });
      tapa.remove();
      refrescar(pantalla, p.palletId);
    } catch (err) { avisar(tapa.querySelector('#dicho'), err.message, 'malo'); }
  };
}

function moverPallet(pantalla, p) {
  const libres = ubicaciones.filter(hayLugar);
  const tapa = hoja(`
    <h2>Mover ${esc(p.palletId)}</h2>
    <p class="bajada">Se lleva todo lo que tiene arriba.</p>
    <label class="campo"><span>A qué posición</span>
      <input id="ubicacion" list="posiciones-libres" placeholder="Escaneá la etiqueta del hueco" autocomplete="off">
    </label>
    <datalist id="posiciones-libres">${libres.map((x) => `<option value="${esc(x.codigo)}">${esc(x.zona || '')}</option>`).join('')}</datalist>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Moverlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    try {
      await ubicarPallet({ palletId: p.palletId, ubicacion: tapa.querySelector('#ubicacion').value.trim() });
      tapa.remove();
      refrescar(pantalla, p.palletId);
    } catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); }
  };
}

function desarmarAca(pantalla, p) {
  const tapa = hoja(`
    <h2>Desarmar ${esc(p.palletId)}</h2>
    <p class="bajada">Lo que tenga arriba baja a la posición que digas. El número no se vuelve a usar.</p>
    <label class="campo"><span>A qué posición baja</span>
      <input id="hacia" list="todas-las-posiciones" value="${esc(p.ubicacion || '')}" autocomplete="off">
    </label>
    <datalist id="todas-las-posiciones">${ubicaciones.map((x) => `<option value="${esc(x.codigo)}">${esc(x.zona || '')}</option>`).join('')}</datalist>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Desarmarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    try {
      await desarmarPallet({ palletId: p.palletId, hacia: tapa.querySelector('#hacia').value.trim() || p.ubicacion });
      tapa.remove();
      refrescar(pantalla, p.palletId);
    } catch (e) { avisar(tapa.querySelector('#dicho'), e.message, 'malo'); }
  };
}

// -------------------------------------------------------------- un producto
async function verProducto(pantalla, prod, porDondeVino, yo) {
  const hay = await existencias({ sku: prod.sku });
  const total = hay.reduce((a, b) => a + b.cantidad, 0);
  const vencen = MODULOS.lotes ? hay.filter((e) => e.vencimiento) : [];

  pantalla.innerHTML = `
    ${cabecera(prod.descripcion, `${esc(prod.sku)} · ${numero(total)} en total`)}
    <main class="pagina-bro">
      ${porDondeVino?.codigo ? `<p class="al-margen">Escaneaste el código ${esc(porDondeVino.codigo)}${porDondeVino.unidades > 1 ? `, que son ${numero(porDondeVino.unidades)} unidades` : ''}.</p>` : ''}
      <div class="lista" style="margin-top:14px">
        ${hay.length ? hay.map((e) => `
          <button class="renglon tocable" data-ubi="${esc(e.palletId && e.palletId !== SIN_PALLET ? e.palletId : e.ubicacion)}">
            <span class="numero">${numero(e.cantidad)}</span>
            <span class="crece"><span class="nombre">${esc(e.ubicacion)}</span>
              <div class="al-pie">
                ${e.palletId && e.palletId !== SIN_PALLET ? `en el ${esc(e.palletId)}` : 'suelto'}
                ${MODULOS.lotes && e.loteId !== SIN_LOTE ? ` · lote ${esc(String(e.loteId).split('__').pop())}` : ''}
                ${e.vencimiento ? ` · vence ${esc(String(e.vencimiento).slice(0, 10))}` : ''}
              </div></span>
          </button>`).join('') : vacio('De este producto no hay nada cargado en ninguna posición.')}
      </div>

      <div class="lista" style="margin-top:18px">
        ${(prod.presentaciones || []).map((x) => `
          <div class="renglon">
            <span class="numero">${numero(x.unidades ?? 1)}</span>
            <span class="crece"><span class="nombre">${esc(x.nombre)}</span>
              <div class="al-pie">${x.barcode ? esc(x.barcode) : 'sin código de barras'}</div></span>
          </div>`).join('')}
      </div>

      ${puedoTocarElMaestro
        ? `<button id="sumarcodigo" class="boton ancho" style="margin-top:18px">Sumarle un código de barras</button>
           <button id="renombrar" class="boton callado ancho" style="margin-top:10px">Cambiarle el nombre</button>`
        : `<div class="aviso" style="margin-top:18px">Los códigos y los nombres de los productos los toca el encargado. Si falta uno, avisale.</div>`}
    </main>`;

  engancharCabecera(pantalla);
  pantalla.querySelectorAll('[data-ubi]').forEach((b) => { b.onclick = () => refrescar(pantalla, b.dataset.ubi); });
  pantalla.querySelector('#sumarcodigo')?.addEventListener('click', () => sumarCodigo(pantalla, prod));
  pantalla.querySelector('#renombrar')?.addEventListener('click', () => renombrar(pantalla, prod));
}

function sumarCodigo(pantalla, prod) {
  const tapa = hoja(`
    <h2>Sumarle un código</h2>
    <p class="bajada">
      Es para cuando la caja trae un código que no está cargado. El de la unidad y el de la caja
      son distintos, y tienen que serlo: si escaneás el de la caja, la plataforma suma la caja entera.
    </p>
    <label class="campo"><span>Cómo se llama</span><input id="nombre" placeholder="Caja x12"></label>
    <div class="dos">
      <label class="campo"><span>Cuántas unidades trae</span><input id="unidades" inputmode="numeric" value="1"></label>
      <label class="campo"><span>Código</span><input id="codigo" inputmode="numeric" placeholder="Escaneá o escribí"></label>
    </div>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Sumarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const codigo = limpiarCodigo(tapa.querySelector('#codigo').value);
      if (!codigo) throw new Error('Falta el código.');
      const nombre = tapa.querySelector('#nombre').value.trim() || `Código ${codigo}`;
      const unidades = Number(tapa.querySelector('#unidades').value) || 1;

      await guardarProducto({
        ...prod,
        presentaciones: [...(prod.presentaciones || []), { nombre, barcode: codigo, unidades, esBase: false }]
      }, { esAlta: false, porTarea: laQueSirvePara(tareasConPermiso, prod.sku) });

      productos = await listarProductos();
      tapa.remove();
      refrescar(pantalla, prod.sku);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

function renombrar(pantalla, prod) {
  const tapa = hoja(`
    <h2>Cambiarle el nombre</h2>
    <p class="bajada">
      El nombre sí se cambia: sirve para que se entienda en el pasillo. El SKU no, nunca: cada
      movimiento viejo lo nombra, y si cambiara se rompería la trazabilidad hacia atrás.
    </p>
    <label class="campo"><span>Nombre</span><input id="descripcion" value="${esc(prod.descripcion)}"></label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Guardarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      await guardarProducto({ ...prod, descripcion: tapa.querySelector('#descripcion').value },
        { esAlta: false, porTarea: laQueSirvePara(tareasConPermiso, prod.sku) });
      productos = await listarProductos();
      tapa.remove();
      refrescar(pantalla, prod.sku);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// ------------------------------------------------------- varios, o ninguno
function verVarios(pantalla, r) {
  pantalla.innerHTML = `
    ${cabecera(`"${r.texto}"`, `${r.candidatos.length} cosas dicen eso`)}
    <main class="pagina-bro">
      <div class="lista">
        ${r.candidatos.map((c) => `
          <button class="renglon tocable" data-ir-a="${esc(c.id)}">
            <span class="numero ${c.que === 'ubicacion' ? 'propio' : ''}">${c.que === 'ubicacion' ? 'P' : '#'}</span>
            <span class="crece"><span class="nombre">${esc(c.titulo)}</span><div class="al-pie">${esc(c.abajo)}</div></span>
          </button>`).join('')}
      </div>
    </main>`;
  engancharCabecera(pantalla);
  pantalla.querySelectorAll('[data-ir-a]').forEach((b) => { b.onclick = () => refrescar(pantalla, b.dataset.irA); });
}

function verNada(pantalla, r) {
  pantalla.innerHTML = `
    ${cabecera('No lo encontré', 'Probá de nuevo')}
    <main class="pagina-bro">
      <div class="aviso malo">${esc(r.porque || `No encontré nada que diga "${r.texto}".`)}</div>
      <button id="dnuevo" class="boton ancho" style="margin-top:18px">Escanear otra vez</button>
    </main>`;
  engancharCabecera(pantalla);
  pantalla.querySelector('#dnuevo').onclick = () => ir('escanear');
}
