import { leerCantidad } from './numeros.js';
// Las planillas: leer la del cliente y escribir las nuestras.
//
// ESTO YA SE ROMPIÓ UNA VEZ Y CONVIENE SABER CÓMO, porque son los dos errores
// que vuelven:
//
// 1. Leer con un `split` del separador. Un producto que se llama
//    "Clavos; de 2 pulgadas" parte la fila al medio, el lote pasa a ser
//    " de 2 pulgadas" y todo lo que sigue se corre un lugar, sin avisar. Acá se
//    lee con un parser que respeta las comillas, y se prueba de ida y vuelta.
//
// 2. Adivinar las columnas recorriendo las COLUMNAS por fuera y las palabras
//    por dentro. Así gana la primera columna que suene parecida a cualquier
//    cosa: en una planilla donde "rack" viene antes que "ubicacion", el número
//    de rack se leía como si fuera la posición y todos los pallets volvían sin
//    saber dónde estaban. Acá se recorren los CAMPOS por fuera, cada campo se
//    queda con la columna que mejor le calza, y una columna no se usa dos veces.

// ------------------------------------------------------------------ escribir
function entrecomillar(valor, separador) {
  const t = valor === null || valor === undefined ? '' : String(valor);
  return /["\n\r]/.test(t) || t.includes(separador) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function armarCSV(encabezados, filas, separador = ';') {
  const lineas = [encabezados.map((h) => entrecomillar(h, separador)).join(separador)];
  for (const fila of filas) {
    lineas.push(encabezados.map((h) => entrecomillar(fila[h], separador)).join(separador));
  }
  // Con BOM para que Excel en castellano abra los acentos bien.
  return '\ufeff' + lineas.join('\r\n') + '\r\n';
}

export function bajarCSV(nombre, texto) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// --------------------------------------------------------------------- leer
function adivinarSeparador(texto) {
  // Se cuentan sólo los que están fuera de comillas, en la primera línea.
  const candidatos = [';', ',', '\t', '|'];
  const cuenta = Object.fromEntries(candidatos.map((c) => [c, 0]));
  let dentro = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (c === '"') { dentro = !dentro; continue; }
    if (!dentro && (c === '\n')) break;
    if (!dentro && candidatos.includes(c)) cuenta[c]++;
  }
  return candidatos.reduce((a, b) => (cuenta[b] > cuenta[a] ? b : a), ';');
}

/** Devuelve un array de arrays. Respeta comillas, comillas dobladas y saltos de línea adentro de una celda. */
export function leerCSV(texto, separador) {
  let t = String(texto).replace(/^\ufeff/, '');
  const sep = separador || adivinarSeparador(t);
  const filas = [];
  let fila = [];
  let celda = '';
  let dentro = false;

  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dentro) {
      if (c === '"') {
        if (t[i + 1] === '"') { celda += '"'; i++; }
        else dentro = false;
      } else celda += c;
      continue;
    }
    if (c === '"') { dentro = true; continue; }
    if (c === sep) { fila.push(celda); celda = ''; continue; }
    if (c === '\r') continue;
    if (c === '\n') { fila.push(celda); filas.push(fila); fila = []; celda = ''; continue; }
    celda += c;
  }
  if (celda !== '' || fila.length) { fila.push(celda); filas.push(fila); }
  return filas.filter((f) => f.some((x) => String(x).trim() !== ''));
}

// ------------------------------------------------------- adivinar las columnas
// Las palabras de pegamento se sacan enteras, nunca por pedazo: "Detalle" tiene
// un "de" adentro y si se saca a ciegas queda "talle", que no es nada.
const PEGAMENTO = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'por', 'para', 'en', 'un', 'una']);

const sinAdornos = (t) =>
  String(t || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((x) => x && !PEGAMENTO.has(x))
    .join('');

/**
 * @param encabezados las celdas de la primera fila de la planilla
 * @param campos      [{ campo, palabras: [...] }] EN ORDEN DE PRIORIDAD
 * @returns { campo: índice de columna }
 *
 * Los campos van por fuera a propósito, y los más específicos primero: así
 * "ubicacion" se queda con su columna antes de que "rack" se la lleve.
 */
export function adivinarColumnas(encabezados, campos) {
  const limpios = encabezados.map(sinAdornos);
  const tomadas = new Set();
  const mapa = {};

  for (const { campo, palabras } of campos) {
    let elegida = -1;
    // Primero el que dice exactamente la palabra; recién después el parecido.
    for (const exacto of [true, false]) {
      if (elegida >= 0) break;
      for (const palabra of palabras) {
        const p = sinAdornos(palabra);
        const i = limpios.findIndex((h, k) => !tomadas.has(k) && h !== '' && (exacto ? h === p : h.includes(p)));
        if (i >= 0) { elegida = i; break; }
      }
    }
    if (elegida >= 0) { mapa[campo] = elegida; tomadas.add(elegida); }
  }
  return mapa;
}

/** Convierte las filas en objetos usando el mapa de columnas. */
export function enFilas(filas, mapa) {
  const cuerpo = filas.slice(1);
  return cuerpo.map((f) => {
    const o = {};
    for (const [campo, i] of Object.entries(mapa)) o[campo] = String(f[i] ?? '').trim();
    return o;
  });
}

/**
 * La planilla lee los números con la misma regla que el celular y que los
 * formularios: `leerCantidad`. Tenía la suya propia, parecida pero no igual, y
 * dos reglas parecidas es como se termina con una planilla que entiende 1.000
 * de una manera y una pantalla de otra.
 */
export function numeroDe(texto, unidadBase = 'KG', puntoEsDecimal = false) {
  return conDuda(texto, unidadBase, puntoEsDecimal).cantidad;
}

/**
 * LO MISMO, PERO DEVOLVIENDO LA DUDA.
 *
 * Acá el punto separa los miles, así que "1.250" kilos son mil doscientos
 * cincuenta. Y a veces lo son: un pallet de mil doscientos cincuenta kilos
 * existe. Pero una caja de un kilo y cuarto escrita así por un proveedor que
 * usa la coma al revés también existe, y entra mil veces más pesada. Las dos
 * lecturas son plausibles y NINGUNA SE ADIVINA DESDE EL NÚMERO.
 *
 * `leerCantidad` ya sabía dudar desde la Etapa 1, pero acá la duda se tiraba a
 * la basura y se guardaba la primera lectura en silencio, que es la peor de
 * las dos salidas: un peso mil veces más grande no rompe nada hasta el día que
 * alguien arma un pallet con él.
 *
 * Con `puntoEsDecimal` en true se lee al revés, que es lo que se hace cuando
 * la persona ya contestó: el punto pasa a coma y lo lee el mismo lector de
 * siempre, porque acá hay UNA SOLA forma de leer un número.
 */
export function conDuda(texto, unidadBase = 'KG', puntoEsDecimal = false) {
  const t = String(texto ?? '').trim();
  if (t === '') return { cantidad: null, pregunta: null }; // null no es cero: es "no me lo dijeron"
  if (puntoEsDecimal && /^-?\d+\.\d+$/.test(t)) {
    const { cantidad } = leerCantidad(t.replace('.', ','), unidadBase);
    return { cantidad, pregunta: null };
  }
  const { cantidad, pregunta } = leerCantidad(t, unidadBase);
  return { cantidad, pregunta: pregunta || null };
}
