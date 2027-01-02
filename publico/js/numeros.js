// Cómo se lee un número escrito a mano. UN SOLO LUGAR.
//
// Acá el punto separa los miles: "1.000" es mil, no uno. La plataforma lo
// tomaba como decimal, guardaba 1 y no decía nada, así que el Bro escribía mil
// unidades y entraba una. En la planilla de importación pasaba lo mismo.
//
// Tres reglas, y ninguna adivina sola:
//  1. Si el texto trae coma, la coma es el decimal y el punto son miles.
//  2. Si trae sólo puntos, son miles -salvo que el último grupo no tenga tres
//     cifras, que entonces no puede ser miles y es un decimal-.
//  3. Si queda una duda real -"1.5", que puede ser uno y medio o un error de
//     tipeo-, no se decide por el usuario: se pregunta.
//
// Y siempre se muestra lo entendido: "Son 1.000 unidades". Un número que se
// guarda sin que la persona lo haya leído es un número que va a estar mal.

/** 1000 -> "1.000". Como se escribe acá, no como lo escribe el navegador por defecto. */
export function comoSeEscribe(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '';
  const [entero, decimal] = String(Number(n)).split('.');
  const conPuntos = entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decimal ? `${conPuntos},${decimal}` : conPuntos;
}

/**
 * Lee lo que escribió la persona.
 *
 * Devuelve { cantidad, comoSeLee, pregunta }. `pregunta` viene con texto
 * cuando hay una duda que la plataforma no se puede tomar sola: la pantalla la
 * muestra y no guarda hasta que la persona conteste.
 */
export function leerCantidad(texto, unidadBase = 'UN') {
  const crudo = String(texto ?? '').trim().replace(/\s/g, '');
  if (!crudo) return { cantidad: null, comoSeLee: '', pregunta: null, porque: 'Falta la cantidad.' };
  if (!/^-?[\d.,]+$/.test(crudo)) {
    return { cantidad: null, comoSeLee: '', pregunta: null, porque: `"${texto}" no es un número.` };
  }

  const negativo = crudo.startsWith('-');
  const cuerpo = negativo ? crudo.slice(1) : crudo;
  let cantidad = null;
  let pregunta = null;

  if (/,\d{3}\.\d/.test(cuerpo)) {
    // 1,234.5 está escrito a la americana: acá no se adivina, se pregunta.
    return { cantidad: null, comoSeLee: '', pregunta: null, porque: `"${texto}" no se entiende: escribí los decimales con coma, como 1.234,5.` };
  }
  if (/^0\.\d+$/.test(cuerpo)) {
    // 0.500 no puede ser quinientos: nadie escribe un millar que empieza en cero.
    cantidad = Number(cuerpo);
  } else if (cuerpo.includes(',')) {
    // La coma manda: es el decimal.
    cantidad = Number(cuerpo.replace(/\./g, '').replace(',', '.'));
  } else if (cuerpo.includes('.')) {
    const grupos = cuerpo.split('.');
    const ultimo = grupos[grupos.length - 1];
    if (grupos.length > 2 || ultimo.length === 3) {
      // 1.000 y 1.000.000 son miles. Es lo que escribe cualquiera en Uruguay.
      cantidad = Number(grupos.join(''));
      // La duda existe sólo donde los decimales existen: en kilos o litros,
      // "1.500" puede ser mil quinientos o uno y medio. En unidades no hay
      // duda posible, así que no se pregunta al pedo.
      if (grupos.length === 2 && ultimo.length === 3 && String(unidadBase).toUpperCase() !== 'UN') {
        pregunta = `¿${comoSeEscribe(cantidad)} o ${grupos[0]},${ultimo}?`;
      }
    } else {
      // 1.5 no puede ser miles: le falta una cifra. Se lee como decimal.
      cantidad = Number(cuerpo);
    }
  } else {
    cantidad = Number(cuerpo);
  }

  if (!Number.isFinite(cantidad)) return { cantidad: null, comoSeLee: '', pregunta: null, porque: `"${texto}" no es un número.` };
  if (negativo) cantidad = -cantidad;

  // UNIDADES ENTERAS. Media botella no existe: lo que existe es un error de
  // tipeo, y es mejor frenarlo en la mano del que lo escribe.
  if (String(unidadBase).toUpperCase() === 'UN' && !Number.isInteger(cantidad)) {
    return {
      cantidad: null, comoSeLee: '', pregunta: null,
      porque: `Esto se cuenta por unidades enteras. ¿Quisiste poner ${comoSeEscribe(Math.round(cantidad))}?`
    };
  }

  return {
    cantidad,
    comoSeLee: `${comoSeEscribe(cantidad)} ${String(unidadBase).toUpperCase() === 'UN' ? 'unidades' : unidadBase}`,
    pregunta,
    porque: null
  };
}

/**
 * Para los formularios: devuelve el número o tira el error que la persona
 * tiene que leer. La duda, si la hay, se pregunta antes de llegar acá.
 */
export function exigirCantidad(texto, unidadBase = 'UN') {
  const { cantidad, porque } = leerCantidad(texto, unidadBase);
  if (porque) throw new Error(porque);
  if (!(cantidad > 0)) throw new Error('La cantidad tiene que ser mayor que cero.');
  return cantidad;
}
