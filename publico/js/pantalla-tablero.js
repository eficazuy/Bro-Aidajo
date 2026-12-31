// El tablero en vivo: lo que está pasando en el depósito, ahora.
//
// Es la primera pantalla que ve el encargado a la mañana, y la pregunta que
// contesta es una sola: ¿qué está pasando y qué me falta mirar? No es un
// informe. Un informe se pide; esto se mira de parado, con el teléfono en la
// otra mano, antes de bajar al piso.
//
// SE ACTUALIZA SOLO, con onSnapshot. No hay botón de refrescar porque un
// botón de refrescar es una manera de decir que lo que estás mirando puede
// estar viejo y no sabés cuánto.

import { db, EMPRESA, MODULOS, collection, query, orderBy, limit, where, onSnapshot } from './nube.js';
import { listarProductos, listarUbicaciones } from './maestros.js';
import { existencias, TIPOS } from './stock.js';
import { esc, numero, vacio } from './ui.js';

const hora = (t) => (t?.toDate
  ? t.toDate().toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false })
  : 'recién');

const arranqueDelDia = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

export async function pintarTablero(donde) {
  donde.innerHTML = `
    <h1>Hoy</h1>
    <p class="bajada">
      Lo que está pasando en el depósito, ahora mismo. Se actualiza solo: lo que ves es lo que hay.
    </p>
    <div id="cifras" class="tarjetas" style="margin:24px 0 26px"></div>
    <div class="dos-columnas">
      <section>
        <h2>Lo último que se movió</h2>
        <div id="movimientos" class="lista"><p class="al-margen">Un segundo…</p></div>
      </section>
      <section>
        <h2>Para mirar</h2>
        <div id="pendientes" class="lista"><p class="al-margen">Un segundo…</p></div>
      </section>
    </div>`;

  const estado = {
    movimientos: [], tareas: [], cargas: [], conteos: [],
    productos: [], huecos: null, ocupados: null
  };
  const sueltos = [];

  const repintar = () => {
    if (!donde.isConnected) return;
    cifras(donde, estado);
    movimientos(donde, estado);
    pendientes(donde, estado);
  };

  // Lo que se mira en vivo: poco y chico. El libro entero no se sigue en vivo
  // porque nadie mira el libro entero de parado; para eso está su pantalla.
  const vivo = (consulta, campo) => sueltos.push(onSnapshot(consulta, (r) => {
    estado[campo] = r.docs.map((d) => ({ id: d.id, ...d.data() }));
    repintar();
  }, () => { /* sin señal se muestra lo último que haya */ }));

  const de = (c) => collection(db, 'empresas', EMPRESA.id, c);
  vivo(query(de('movimientos'), orderBy('cuando', 'desc'), limit(20)), 'movimientos');
  if (MODULOS.tareas) vivo(query(de('tareas'), where('estado', 'in', ['pendiente', 'en curso'])), 'tareas');
  if (MODULOS.importaciones) vivo(query(de('importaciones'), orderBy('creadaEl', 'desc'), limit(20)), 'cargas');
  if (MODULOS.conteos) vivo(query(de('conteos'), where('estado', 'in', ['abierto', 'pausado', 'cerrado'])), 'conteos');

  // Esto no va en vivo a propósito: son dos colecciones que pueden ser
  // grandes, y la ocupación del depósito no cambia de un segundo al otro.
  (async () => {
    try {
      const [ubis, hay, prods] = await Promise.all([listarUbicaciones(), existencias(), listarProductos()]);
      const conAlgo = new Set(hay.filter((e) => (e.cantidad || 0) > 0).map((e) => e.ubicacion));
      estado.huecos = ubis.filter((u) => u.activa !== false).length;
      estado.ocupados = [...conAlgo].filter((u) => ubis.some((x) => x.codigo === u)).length;
      estado.productos = prods;
      repintar();
    } catch { /* se muestra el resto */ }
  })();

  repintar();
  // Al irse de la pantalla se cortan los oyentes: si no, el tablero sigue
  // escuchando por detrás de cada pantalla que se abra después.
  return () => sueltos.forEach((s) => { try { s(); } catch { /* ya estaba suelto */ } });
}

function cifras(donde, e) {
  const desde = arranqueDelDia();
  const deHoy = e.movimientos.filter((m) => !m.cuando?.toDate || m.cuando.toDate() >= desde);
  const abiertas = e.tareas.length;
  const vencidas = e.tareas.filter((t) => t.vence?.toDate && t.vence.toDate() < new Date()).length;
  const esperando = e.cargas.filter((c) => c.estado === 'anunciada' || c.estado === 'en control').length;
  const porIngresar = e.cargas.filter((c) => String(c.estado || '').startsWith('cerrada')).length;
  const contando = e.conteos.filter((c) => c.estado === 'abierto').length;

  const tarjeta = (dato, rotulo, mal = false) =>
    `<div class="tarjeta cifra"><span class="dato${mal ? ' cuidado' : ''}">${dato}</span><span class="rotulo">${rotulo}</span></div>`;

  donde.querySelector('#cifras').innerHTML = [
    tarjeta(numero(deHoy.length), deHoy.length === 1 ? 'movimiento hoy' : 'movimientos hoy'),
    MODULOS.tareas ? tarjeta(numero(abiertas), 'tareas sin hacer', vencidas > 0) : '',
    MODULOS.importaciones ? tarjeta(numero(esperando), esperando === 1 ? 'carga esperando' : 'cargas esperando') : '',
    MODULOS.importaciones && porIngresar ? tarjeta(numero(porIngresar), 'controladas sin ingresar', true) : '',
    MODULOS.conteos && contando ? tarjeta(numero(contando), contando === 1 ? 'inventario contándose' : 'inventarios contándose') : '',
    e.huecos !== null
      ? tarjeta(`${numero(e.ocupados)}<span class="de">/${numero(e.huecos)}</span>`, 'huecos con algo adentro')
      : ''
  ].filter(Boolean).join('');
}

function movimientos(donde, e) {
  const caja = donde.querySelector('#movimientos');
  if (!e.movimientos.length) {
    caja.innerHTML = vacio('Todavía no se movió nada. Apenas alguien cargue o mueva algo, aparece acá solo.');
    return;
  }
  caja.innerHTML = e.movimientos.slice(0, 12).map((m) => {
    const p = e.productos.find((x) => x.sku === m.sku);
    const donde2 = [m.desde?.ubicacion, m.hacia?.ubicacion].filter(Boolean).join(' → ');
    return `
      <div class="renglon">
        <span class="numero ${m.tipo === 'ajuste' ? 'cuidado' : ''}">${numero(m.cantidad)}</span>
        <span class="crece">
          <span class="nombre">${esc(TIPOS[m.tipo]?.dice || m.tipo)} · ${esc(p?.descripcion || m.sku)}</span>
          <div class="al-pie">
            ${donde2 ? `${esc(donde2)} · ` : ''}${esc(m.quien?.nombre || (m.quien?.numeroBro ? `Bro ${m.quien.numeroBro}` : 'alguien'))}
            · ${esc(hora(m.cuando))}
          </div>
        </span>
      </div>`;
  }).join('');
}

function pendientes(donde, e) {
  const caja = donde.querySelector('#pendientes');
  const cosas = [];

  for (const c of e.cargas) {
    if (String(c.estado || '').startsWith('cerrada')) {
      cosas.push(['Controlada sin ingresar', `${c.id} · ${c.proveedor || ''}`,
        'La diferencia ya está firmada; falta que apruebes el ingreso al stock.', true]);
    } else if (c.estado === 'en control') {
      cosas.push(['Se está controlando', `${c.id} · ${c.proveedor || ''}`, 'Alguien está contando en el muelle.', false]);
    } else if (c.estado === 'anunciada') {
      cosas.push(['Carga anunciada', `${c.id} · ${c.proveedor || ''}`, 'Esperando el camión.', false]);
    }
  }

  for (const c of e.conteos) {
    if (c.estado === 'abierto') {
      cosas.push(['Inventario contándose', c.id, `${c.alcance || ''}${c.frenado ? ' · con los movimientos frenados' : ''}`, !!c.frenado]);
    } else if (c.estado === 'pausado') {
      cosas.push(['Inventario pausado', c.id, 'Quedó a medio contar.', false]);
    } else if (c.estado === 'cerrado') {
      cosas.push(['Inventario con diferencias sin resolver', c.id, 'Contado y cerrado; falta decidir qué se ajusta.', true]);
    }
  }

  const vencidas = e.tareas.filter((t) => t.vence?.toDate && t.vence.toDate() < new Date());
  for (const t of vencidas) {
    cosas.push(['Tarea pasada de hora', t.instruccion || t.id,
      t.paraBro === null ? 'Sin dueño: la puede agarrar cualquiera.' : `Bro ${t.paraBro}`, true]);
  }

  if (!cosas.length) {
    caja.innerHTML = vacio('No hay nada esperándote. El depósito está al día.');
    return;
  }
  caja.innerHTML = cosas.map(([que, cual, porque, mal]) => `
    <div class="renglon">
      <span class="numero ${mal ? 'cuidado' : ''}">${mal ? '!' : '·'}</span>
      <span class="crece">
        <span class="nombre">${esc(que)} · ${esc(cual)}</span>
        <div class="al-pie">${esc(porque)}</div>
      </span>
    </div>`).join('');
}
