// Prueba del generador de QR.
//
// La regla de la casa dice que una prueba tiene que entrar por la misma puerta
// que el usuario y que no se puede dar la razón a sí misma. Un generador de QR
// probado contra su propio decodificador no prueba nada: las dos mitades
// pueden estar equivocadas de la misma manera. Así que acá lo lee jsQR, que es
// de otra gente (npm install --no-save jsqr, no se sube al FTP).
//
// Y se lee TAPADO, porque un QR perfecto se lee aunque su tabla de corrección
// esté mal calculada. Sólo tapándolo se nota.

import { matriz, TOPE_DE_CARACTERES } from '../publico/js/qr.js';
import jsQR from 'jsqr';

let bien = 0;
let mal = 0;
const fallas = [];

function afirmar(condicion, que) {
  if (condicion) { bien++; } else { mal++; fallas.push(que); }
}

// Pinta la matriz como un mapa de bits en blanco y negro, igual que el canvas.
function aImagen(m, escala = 4, margen = 4, tapar = null) {
  const lado = (m.length + margen * 2) * escala;
  const px = new Uint8ClampedArray(lado * lado * 4).fill(255);
  const pintar = (x, y) => {
    const i = (y * lado + x) * 4;
    px[i] = px[i + 1] = px[i + 2] = 0;
  };
  for (let r = 0; r < m.length; r++) {
    for (let c = 0; c < m.length; c++) {
      if (tapar && tapar(r, c)) continue;
      if (!m[r][c]) continue;
      for (let y = 0; y < escala; y++)
        for (let x = 0; x < escala; x++) pintar((c + margen) * escala + x, (r + margen) * escala + y);
    }
  }
  return { data: px, width: lado, height: lado };
}

const leer = (img) => {
  const r = jsQR(img.data, img.width, img.height);
  return r ? r.data : null;
};

// ------------------------------------------------- 1. lo escrito es lo que se lee
const textos = [
  'x',
  'hola',
  'https://deposito.sofisticado.uy/t/?e=acme&q=A1B2C3D4',
  'Muelle 1 · pallet P-04812',          // con espacios y punto medio
  'Cámara de frío — lote L-2411 ñ',     // acentos, raya y eñe: UTF-8 de verdad
  'y'.repeat(TOPE_DE_CARACTERES)        // el tope exacto
];

for (const t of textos) {
  const leido = leer(aImagen(matriz(t)));
  afirmar(leido === t, `se escribió ${JSON.stringify(t.slice(0, 40))} y se leyó ${JSON.stringify(String(leido).slice(0, 40))}`);
}

// Un byte más que el tope tiene que avisar, no generar algo roto.
try {
  matriz('z'.repeat(TOPE_DE_CARACTERES + 1));
  afirmar(false, 'pasarse del tope tendría que tirar un error y no lo tiró');
} catch (e) {
  afirmar(/versión 6/.test(e.message), 'el error del tope no explica cuál es el tope');
}

// --------------------------------------------- 2. cuánto aguanta tapado, medido
//
// Se ensucia SÓLO la zona de datos, nunca los tres cuadrados de las esquinas,
// el reloj, el formato ni la alineación. El motivo no es ser indulgente: si se
// tapa un cuadrado de esquina, el lector ni siquiera encuentra el código, y eso
// no mide la corrección de errores, mide otra cosa. Lo que se quiere medir acá
// es si la tabla de corrección está bien calculada.
function esFijo(n, r, c) {
  const version = (n - 17) / 4;
  if (r === 6 || c === 6) return true;
  if (r < 9 && c < 9) return true;
  if (r < 9 && c >= n - 8) return true;
  if (r >= n - 8 && c < 9) return true;
  if (version >= 2) {
    const p = 4 * version + 10;
    if (Math.abs(r - p) <= 2 && Math.abs(c - p) <= 2) return true;
  }
  return false;
}

// Un bloque, que es la mancha de un dedo o una etiqueta despegada.
function aguantaBloque(texto) {
  const m = matriz(texto);
  const n = m.length;
  const utiles = n * n - contarFijos(n);
  let ultimo = 0;
  for (let lado = 1; lado < n - 10; lado++) {
    const desde = n - 9 - lado; // pegado a la zona de datos de abajo a la derecha
    const tapa = (r, c) => r >= desde && r < desde + lado && c >= desde && c < desde + lado && !esFijo(n, r, c);
    let tapados = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (tapa(r, c)) tapados++;
    if (leer(aImagen(m, 4, 4, tapa)) !== texto) break;
    ultimo = Math.round((tapados * 100) / utiles);
  }
  return ultimo;
}

// Suciedad salpicada, que es peor que un bloque porque cada punto suelto
// arruina un byte distinto: con un 15% de corrección, un 2% de módulos sueltos
// ya puede alcanzar para arruinar un 16% de los bytes.
function aguantaSalpicado(texto, semilla = 7) {
  const m = matriz(texto);
  const n = m.length;
  const utiles = n * n - contarFijos(n);
  let ultimo = 0;
  for (let por = 1; por <= 20; por++) {
    let s = semilla;
    const azar = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const sucios = new Set();
    const cuantos = Math.round((por / 100) * utiles);
    let vueltas = 0;
    while (sucios.size < cuantos && vueltas++ < 100000) {
      const r = Math.floor(azar() * n);
      const c = Math.floor(azar() * n);
      if (!esFijo(n, r, c)) sucios.add(`${r},${c}`);
    }
    if (leer(aImagen(m, 4, 4, (r, c) => sucios.has(`${r},${c}`))) !== texto) break;
    ultimo = por;
  }
  return ultimo;
}

function contarFijos(n) {
  let k = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (esFijo(n, r, c)) k++;
  return k;
}

const direccion = 'https://deposito.sofisticado.uy/t/?e=acme&q=A1B2C3D4';
const bloque = aguantaBloque(direccion);
const salpicado = aguantaSalpicado(direccion);

console.log(`\nQR de la dirección de alta (${(matriz(direccion).length - 17) / 4}ª versión), ensuciando sólo la zona de datos:`);
console.log(`  tapado en bloque: aguanta hasta el ${bloque}% de los módulos de datos`);
console.log(`  suciedad salpicada: aguanta hasta el ${salpicado}%`);

// El nivel M corrige cerca del 15% de los BYTES. Un bloque tapado arruina bytes
// seguidos, así que se acerca a ese 15%; la suciedad salpicada arruina un byte
// por cada punto suelto, así que aguanta bastante menos. Si esto diera cero, la
// tabla de corrección estaría mal calculada aunque el QR se lea perfecto en
// pantalla, que es justo lo que no se nota mirándolo.
// El umbral está en 13 y no en 10 por algo medido: con el polinomio generador
// mal calculado a propósito, esto baja de 15 a 10 y los textos se siguen
// leyendo perfecto. O sea que un umbral de 10 deja pasar una corrección rota.
afirmar(bloque >= 13, `tapado en bloque aguanta sólo ${bloque}%, con la corrección M bien calculada da 15%`);
afirmar(salpicado >= 2, `salpicado aguanta sólo ${salpicado}%, demasiado poco para una corrección M`);

// Y se mide en una versión de un bloque y en una de cuatro, porque el
// intercalado entre bloques es otra cosa que puede estar mal sin que se note.
// Los pisos de cada una están medidos, no elegidos de memoria: con la
// corrección bien, la 1ª da 10% y la 6ª da 14%; con el polinomio roto a
// propósito, la 6ª baja a 12% y la 1ª no se mueve. O sea que la 6ª distingue y
// la 1ª sólo sirve de piso, para que una regresión no pase sin avisar.
for (const [etiqueta, texto, piso] of [
  ['1ª versión, 1 bloque', 'P-04812', 9],
  ['6ª versión, 4 bloques', 'y'.repeat(TOPE_DE_CARACTERES), 13]
]) {
  const b = aguantaBloque(texto);
  console.log(`  ${etiqueta}: aguanta hasta el ${b}% tapado en bloque`);
  afirmar(b >= piso, `${etiqueta} aguanta sólo ${b}% tapado, demasiado poco para una corrección M`);
}

// ------------------------------------------- 3. la prueba al revés, a propósito
// Si rompemos la corrección, lo de arriba tiene que caerse. Si no se cae, esta
// prueba no está midiendo nada.
{
  const m = matriz(direccion);
  const n = m.length;
  // Se da vuelta un tercio de los módulos: ninguna corrección aguanta eso.
  let s = 99;
  const azar = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const rotos = new Set();
  while (rotos.size < Math.round(0.33 * n * n)) rotos.add(`${Math.floor(azar() * n)},${Math.floor(azar() * n)}`);
  const img = aImagen(m, 4, 4, (r, c) => rotos.has(`${r},${c}`));
  afirmar(leer(img) !== direccion, 'con un tercio del QR tapado se siguió leyendo: la prueba no está mirando lo que dice mirar');
}

// ----------------------------------------------------------------- el resumen
console.log(`\n${bien} bien, ${mal} mal`);
for (const f of fallas) console.log(`  ✗ ${f}`);
process.exit(mal ? 1 : 0);
