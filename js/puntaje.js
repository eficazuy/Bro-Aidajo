/**
 * EL PUNTAJE
 *
 * No se escribe: se DERIVA del libro, igual que la existencia. Cada movimiento
 * viene firmado con uid, nombre y número de Bro, así que el puntaje es una suma
 * sobre movimientos que ya existen y que nadie puede tocar: el libro es
 * append-only y las reglas impiden modificarlo o borrarlo. Nadie puede escribir
 * un puntaje, ni el admin. Para cambiar uno habría que cambiar el libro.
 *
 * Eso es lo que lo vuelve defendible el día que alguien discuta un número: no
 * hay un campo "puntos" que alguien pudo haber tipeado. Hay movimientos
 * firmados, y la cuenta se rehace delante de quien pregunte.
 *
 * LO QUE NO SE PAGA, Y POR QUÉ
 *
 * Contar paga lo mismo haya diferencia o no. El inventario no es
 * responsabilidad del Bro: él cuenta, y la diferencia es de quien la hizo. Una
 * tabla que pagara menos por encontrar un faltante le estaría diciendo al Bro,
 * con números, que le conviene contar rápido y poner que dio bien. Mientras el
 * puntaje lo veía sólo él era un juego; con el admin mirando la pantalla, es
 * plata.
 *
 * Y no se paga la línea del libro, se paga EL ACTO. El libro escribe un
 * movimiento por producto, así que recibir un pallet de cinco productos son
 * cinco movimientos y un solo viaje. Pagar por línea premiaría partir el
 * trabajo en pedacitos y haría que recibir un pallet mixto valga cinco veces
 * más que recibir uno de un solo producto, habiendo hecho lo mismo.
 *
 * CONTAR NO ESTÁ EN EL LIBRO, Y NO ES UN OLVIDO.
 *
 * Un conteo no mueve mercadería, así que no deja movimiento: por eso
 * `TIPOS.conteo` nace con suma y resta en false y nunca lo escribió nadie. El
 * libro explica las existencias; el conteo no tiene nada que explicarle.
 *
 * El registro firmado del conteo es la línea contada: `contadoPor` y
 * `contadoEl`, que escribe `contarLinea`. De ahí sale el puntaje de contar, y
 * de ahí sale firmado por EL QUE CONTÓ, no por el que apretó cerrar. Si el
 * encargado abre el conteo, el Bro recorre los veinte huecos y el encargado lo
 * cierra desde la PC, los puntos son del Bro.
 *
 * Y acá sí se paga la línea, porque acá la línea ES el trabajo: contar veinte
 * huecos es caminar veinte veces, mirar veinte veces y anotar veinte veces. No
 * es lo mismo que un pallet partido en cinco renglones por el libro.
 */

// ------------------------------------------------------------- lo que paga
/**
 * Lo que paga cada acto. Esta tabla es la ÚNICA que manda: la pantalla del Bro
 * y la del admin la leen de acá, así que no puede haber dos lugares diciendo
 * cuánto vale mover un pallet. Si algún día cambia, cambia para los dos.
 */
export const PAGA = {
  recepcion: { puntos: 10, dice: 'recibió' },
  ubicacion: { puntos: 20, dice: 'guardó' },
  traslado:  { puntos: 20, dice: 'movió' },
  armado:    { puntos: 15, dice: 'armó' },
  desarme:   { puntos: 15, dice: 'desarmó' },
  picking:   { puntos: 25, dice: 'preparó' },
  despacho:  { puntos: 10, dice: 'despachó' },
  ajuste:    { puntos: 15, dice: 'ajustó' },
  conteo:    { puntos: 40, dice: 'contó' }   // no lo escribe nadie; queda por si algún día el libro lo lleva
};

/**
 * Lo que paga una línea contada.
 *
 * Cuatro, y no es un número al azar: un rack se cuenta en unas diez líneas, y
 * diez por cuatro son los cuarenta que el conteo valía de una pieza. Así un
 * conteo corriente paga lo mismo que antes, y un inventario de doscientas
 * líneas paga lo que de verdad costó, que es veinte veces más caminata.
 *
 * Paga IGUAL haya diferencia o no. El inventario no es responsabilidad del
 * Bro: él cuenta, y la diferencia es de quien la hizo.
 */
export const POR_LINEA_CONTADA = 4;

// ------------------------------------------------------------- el acto
/**
 * Qué acto es un movimiento. Los que comparten una referencia —el mismo conteo,
 * el mismo pedido, la misma carga— son UN acto, por más productos que tengan
 * adentro. Los que no traen referencia se agrupan por lo que tienen en común
 * cuando son la misma caminata: el tipo, el pallet y el minuto. Un minuto es
 * suficiente: nadie hace dos viajes con el autoelevador en sesenta segundos, y
 * un pallet de quince productos se escribe en un par de segundos.
 */
export function actoDe(m) {
  const r = m.ref || {};
  const propia = r.conteoId || r.pedidoId || r.cargaId || r.ajusteId || r.tareaId;
  if (propia) return `${m.tipo}·${propia}`;

  const cuando = m.cuando?.toMillis ? m.cuando.toMillis() : Date.parse(m.cuando) || 0;
  const minuto = Math.floor(cuando / 60000);
  const donde = m.hacia?.ubicacion || m.desde?.ubicacion || '';
  const pallet = m.hacia?.pallet || m.desde?.pallet || '';

  // EL PALLET ES EL ACTO. Un pallet mixto de cinco productos es un solo viaje,
  // por más que el libro lo escriba en cinco renglones.
  const tienePallet = pallet && pallet !== 'SIN-PALLET';
  if (tienePallet) return `${m.tipo}·${pallet}·${donde}·${minuto}`;

  // SIN PALLET, EL LOTE. Es el caso de la mercadería suelta, y sin esto dos
  // pallets distintos del mismo producto descargados en el mismo minuto, en el
  // mismo rack, se veían iguales y pagaban uno solo: la plataforma le comía al
  // Bro el segundo viaje. Lo encontró la prueba, no el ojo.
  return `${m.tipo}·${m.loteId || ''}·${donde}·${minuto}`;
}

// ------------------------------------------------------------- la cuenta
/**
 * Suma el puntaje de una lista de movimientos, persona por persona.
 *
 * Lo que no está firmado NO se reparte entre la gente: va junto en una sola
 * línea, que es lo honesto. Repartirlo sería inventar quién lo hizo, y un
 * puntaje inventado rompe el personaje igual que un stock inventado. Pasa con
 * los movimientos de antes de que el equipo tuviera nombres.
 */
export function contar(movimientos, lineasContadas = []) {
  const actos = new Map();   // un acto se paga una vez
  for (const m of movimientos) {
    const paga = PAGA[m.tipo];
    if (!paga) continue;     // un tipo que no paga no rompe la cuenta: no suma
    const llave = actoDe(m);
    // El primero que llega es el dueño del acto. Los movimientos vienen del más
    // nuevo al más viejo, así que es el último renglón que se escribió; en un
    // acto los firma la misma persona, y donde no -dos personas descargando el
    // mismo pallet- el acto se paga una vez y no dos.
    if (actos.has(llave)) continue;
    actos.set(llave, m);
  }

  const gente = new Map();
  for (const m of actos.values()) {
    const uid = m.quien?.uid || null;
    const llave = uid || '(sin firmar)';
    if (!gente.has(llave)) gente.set(llave, {
      uid,
      nombre: m.quien?.nombre || null,
      numeroBro: m.quien?.numeroBro ?? null,
      puntos: 0,
      actos: 0,
      hizo: {}     // tipo → cuántos actos
    });
    const p = gente.get(llave);
    // El nombre y el número se toman del movimiento más nuevo que los traiga:
    // si alguien cambió de nombre, el libro viejo guarda el de entonces.
    if (!p.nombre && m.quien?.nombre) p.nombre = m.quien.nombre;
    if (p.numeroBro == null && m.quien?.numeroBro != null) p.numeroBro = m.quien.numeroBro;
    p.puntos += PAGA[m.tipo].puntos;
    p.actos += 1;
    p.hizo[m.tipo] = (p.hizo[m.tipo] || 0) + 1;
  }

  // Las líneas contadas, que no están en el libro porque contar no mueve nada.
  // Una línea contada dos veces -un recuento- se paga una sola: el recuento es
  // volver sobre lo mismo, no trabajo nuevo.
  // Una línea es un documento, así que recontar NO crea otra: el recuento pisa
  // la misma línea y por eso no paga de nuevo. La cuenta igual descarta
  // repetidas, porque lo que la protege hoy es la forma del dato y no una
  // decisión, y el día que alguien junte las líneas de otra manera esto es lo
  // único que queda en el medio.
  const yaContadas = new Set();
  for (const l of lineasContadas) {
    if (l.contado === null || l.contado === undefined) continue;   // una línea sin contar no es cero
    const llave = `${l.conteoId || ''}·${l.lineaId || l.id || ''}`;
    if (yaContadas.has(llave)) continue;
    yaContadas.add(llave);
    const uid = l.contadoPor?.uid || null;
    const clave = uid || '(sin firmar)';
    if (!gente.has(clave)) gente.set(clave, {
      uid, nombre: l.contadoPor?.nombre || null,
      numeroBro: l.contadoPor?.numeroBro ?? null,
      puntos: 0, actos: 0, hizo: {}
    });
    const p = gente.get(clave);
    if (!p.nombre && l.contadoPor?.nombre) p.nombre = l.contadoPor.nombre;
    if (p.numeroBro == null && l.contadoPor?.numeroBro != null) p.numeroBro = l.contadoPor.numeroBro;
    p.puntos += POR_LINEA_CONTADA;
    p.actos += 1;
    p.hizo.conteo = (p.hizo.conteo || 0) + 1;
  }

  // De mayor a menor, y el sin firmar siempre último: no es una persona.
  return [...gente.values()].sort((a, b) =>
    (a.uid ? 0 : 1) - (b.uid ? 0 : 1) || b.puntos - a.puntos);
}

/** El puntaje de una sola persona, de la misma cuenta. */
export function puntosDe(movimientos, uid, lineasContadas = []) {
  const fila = contar(movimientos, lineasContadas).find((p) => p.uid === uid);
  return fila ? fila.puntos : 0;
}

/** Lo que hizo, en palabras, para ponerlo al lado del número. */
export function enPalabras(hizo) {
  return Object.entries(hizo)
    .sort((a, b) => b[1] - a[1])
    .map(([tipo, veces]) => ({ veces, dice: PAGA[tipo]?.dice || tipo }));
}
