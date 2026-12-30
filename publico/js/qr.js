// Generador de códigos QR, escrito acá y sin ninguna dependencia.
//
// Por qué no una librería de un CDN: el QR del alta de un Bro se muestra en la
// pantalla del admin, y una librería que un día no carga es una librería que no
// carga justo el día que el encargado está dando un alta. Esto se sube por FTP
// con el resto y no depende de nadie.
//
// Modo byte, corrección M, versiones 1 a 6 (hasta 106 caracteres), que es de
// sobra para una dirección web de alta.

// ---------------------------------------------------------------- campo GF(256)
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(function () {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

function polinomioGenerador(n) {
  let p = [1];
  for (let i = 0; i < n; i++) {
    const np = new Array(p.length + 1).fill(0);
    for (let j = 0; j < p.length; j++) {
      np[j] ^= p[j];
      np[j + 1] ^= mul(p[j], EXP[i]);
    }
    p = np;
  }
  return p;
}

function correccion(datos, n) {
  const g = polinomioGenerador(n);
  const buf = datos.concat(new Array(n).fill(0));
  for (let i = 0; i < datos.length; i++) {
    const f = buf[i];
    if (f === 0) continue;
    for (let j = 0; j < g.length; j++) buf[i + j] ^= mul(g[j], f);
  }
  return buf.slice(datos.length);
}

// ------------------------------------------------------------------ versiones
// Nivel M. Entre la 1 y la 6 todos los bloques de una misma versión miden igual,
// así que el intercalado es una vuelta pareja y no hay dos grupos.
const VERSIONES = [
  null,
  { datos: 16, bloques: 1, ec: 10 },
  { datos: 28, bloques: 1, ec: 16 },
  { datos: 44, bloques: 1, ec: 26 },
  { datos: 64, bloques: 2, ec: 18 },
  { datos: 86, bloques: 2, ec: 24 },
  { datos: 108, bloques: 4, ec: 16 }
];

const CAPACIDAD = VERSIONES.map((v) => (v ? v.datos - 2 : 0)); // 4 bits de modo + 8 de largo

function elegirVersion(largo) {
  for (let v = 1; v <= 6; v++) if (largo <= CAPACIDAD[v]) return v;
  return 0;
}

// --------------------------------------------------------------- bits de datos
function armarDatos(bytes, version) {
  const info = VERSIONES[version];
  const bits = [];
  const poner = (valor, cuantos) => {
    for (let i = cuantos - 1; i >= 0; i--) bits.push((valor >> i) & 1);
  };

  poner(0b0100, 4);        // modo byte
  poner(bytes.length, 8);  // largo, 8 bits en las versiones 1 a 9
  for (const b of bytes) poner(b, 8);

  const tope = info.datos * 8;
  for (let i = 0; i < 4 && bits.length < tope; i++) bits.push(0); // terminador
  while (bits.length % 8 !== 0) bits.push(0);

  const codigos = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    codigos.push(b);
  }
  const relleno = [0xec, 0x11];
  let k = 0;
  while (codigos.length < info.datos) codigos.push(relleno[k++ % 2]);

  // Un bloque por vez, y después se intercalan: así lo pide el estándar y así
  // una mancha en el papel arruina un pedazo de cada bloque y no un bloque entero.
  const porBloque = info.datos / info.bloques;
  const datos = [];
  const ec = [];
  for (let b = 0; b < info.bloques; b++) {
    const trozo = codigos.slice(b * porBloque, (b + 1) * porBloque);
    datos.push(trozo);
    ec.push(correccion(trozo, info.ec));
  }

  const salida = [];
  for (let i = 0; i < porBloque; i++) for (const d of datos) salida.push(d[i]);
  for (let i = 0; i < info.ec; i++) for (const e of ec) salida.push(e[i]);
  return salida;
}

// ------------------------------------------------------------------- la matriz
function nuevaMatriz(lado) {
  const m = [];
  for (let i = 0; i < lado; i++) m.push(new Array(lado).fill(null));
  return m;
}

function ponerBuscador(m, fila, col) {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = fila + r;
      const cc = col + c;
      if (rr < 0 || cc < 0 || rr >= m.length || cc >= m.length) continue;
      const borde = r === -1 || r === 7 || c === -1 || c === 7;
      const anillo = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6));
      const centro = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      m[rr][cc] = borde ? 0 : anillo || centro ? 1 : 0;
    }
  }
}

function ponerAlineacion(m, version) {
  if (version < 2) return; // la versión 1 no lleva
  const p = 4 * version + 10; // entre la 2 y la 6 hay una sola, en (p, p)
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const anillo = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
      m[p + r][p + c] = anillo ? 1 : 0;
    }
  }
}

function ponerFijos(m, version) {
  const lado = m.length;
  ponerBuscador(m, 0, 0);
  ponerBuscador(m, 0, lado - 7);
  ponerBuscador(m, lado - 7, 0);
  ponerAlineacion(m, version);

  for (let i = 8; i < lado - 8; i++) {
    const v = i % 2 === 0 ? 1 : 0;
    if (m[6][i] === null) m[6][i] = v;
    if (m[i][6] === null) m[i][6] = v;
  }
  m[lado - 8][8] = 1; // el módulo oscuro, siempre encendido

  // Se reservan las casillas del formato para que los datos no caigan ahí.
  for (let i = 0; i < 9; i++) {
    if (m[8][i] === null) m[8][i] = 2;
    if (m[i][8] === null) m[i][8] = 2;
  }
  for (let i = 0; i < 8; i++) {
    if (m[8][lado - 1 - i] === null) m[8][lado - 1 - i] = 2;
    if (m[lado - 1 - i][8] === null) m[lado - 1 - i][8] = 2;
  }
}

function ponerDatos(m, codigos) {
  const lado = m.length;
  const bits = [];
  for (const b of codigos) for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);

  let n = 0;
  let subiendo = true;
  for (let col = lado - 1; col > 0; col -= 2) {
    if (col === 6) col--; // la columna del reloj no cuenta
    for (let k = 0; k < lado; k++) {
      const fila = subiendo ? lado - 1 - k : k;
      for (const c of [col, col - 1]) {
        if (m[fila][c] !== null) continue;
        m[fila][c] = n < bits.length ? bits[n] : 0;
        n++;
      }
    }
    subiendo = !subiendo;
  }
}

const MASCARAS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
];

function esFijo(version, fila, col) {
  const lado = 17 + 4 * version;
  if (fila === 6 || col === 6) return true;
  if (fila < 9 && col < 9) return true;
  if (fila < 9 && col >= lado - 8) return true;
  if (fila >= lado - 8 && col < 9) return true;
  if (version >= 2) {
    const p = 4 * version + 10;
    if (Math.abs(fila - p) <= 2 && Math.abs(col - p) <= 2) return true;
  }
  return false;
}

function aplicarMascara(m, version, cual) {
  const f = MASCARAS[cual];
  const out = m.map((fila) => fila.slice());
  for (let r = 0; r < m.length; r++) {
    for (let c = 0; c < m.length; c++) {
      if (esFijo(version, r, c)) continue;
      if (f(r, c)) out[r][c] = out[r][c] ^ 1;
    }
  }
  return out;
}

function ponerFormato(m, cual) {
  const lado = m.length;
  const datos = (0b00 << 3) | cual; // 00 = nivel M
  let bch = datos << 10;
  for (let i = 4; i >= 0; i--) if (bch & (1 << (i + 10))) bch ^= 0b10100110111 << i;
  const bits = ((datos << 10) | bch) ^ 0b101010000010010;

  const leer = (i) => (bits >> (14 - i)) & 1;
  for (let i = 0; i <= 5; i++) m[8][i] = leer(i);
  m[8][7] = leer(6);
  m[8][8] = leer(7);
  m[7][8] = leer(8);
  for (let i = 9; i <= 14; i++) m[14 - i][8] = leer(i);

  for (let i = 0; i <= 7; i++) m[lado - 1 - i][8] = leer(i);
  for (let i = 8; i <= 14; i++) m[8][lado - 15 + i] = leer(i);
  m[lado - 8][8] = 1;
}

// Las cuatro reglas de penalización del estándar. Sin esto el QR se genera
// igual y se lee igual en pantalla, pero se lee peor tapado o sucio, que es
// como se lee en la vida real.
function penalidad(m) {
  const n = m.length;
  let p = 0;

  const corrida = (get) => {
    for (let a = 0; a < n; a++) {
      let largo = 1;
      for (let b = 1; b < n; b++) {
        if (get(a, b) === get(a, b - 1)) {
          largo++;
        } else {
          if (largo >= 5) p += 3 + (largo - 5);
          largo = 1;
        }
      }
      if (largo >= 5) p += 3 + (largo - 5);
    }
  };
  corrida((a, b) => m[a][b]);
  corrida((a, b) => m[b][a]);

  for (let r = 0; r < n - 1; r++)
    for (let c = 0; c < n - 1; c++)
      if (m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3;

  const patron = [1, 0, 1, 1, 1, 0, 1];
  const buscar = (get) => {
    for (let a = 0; a < n; a++) {
      for (let b = 0; b <= n - 7; b++) {
        let ok = true;
        for (let k = 0; k < 7; k++) if (get(a, b + k) !== patron[k]) { ok = false; break; }
        if (!ok) continue;
        const antes = b - 4 < 0 || [0, 1, 2, 3].every((k) => get(a, b - 1 - k) === 0);
        const despues = b + 10 >= n || [0, 1, 2, 3].every((k) => get(a, b + 7 + k) === 0);
        if (antes || despues) p += 40;
      }
    }
  };
  buscar((a, b) => m[a][b]);
  buscar((a, b) => m[b][a]);

  let oscuros = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) oscuros++;
  const porciento = (oscuros * 100) / (n * n);
  p += Math.floor(Math.abs(porciento - 50) / 5) * 10;

  return p;
}

// ------------------------------------------------------------------- la puerta
/** Devuelve la matriz del QR: un array de arrays de 0 y 1. */
export function matriz(texto) {
  const bytes = Array.from(new TextEncoder().encode(String(texto)));
  const version = elegirVersion(bytes.length);
  if (!version) {
    throw new Error(`El texto no entra en un QR de hasta la versión 6: ${bytes.length} bytes, el tope es ${CAPACIDAD[6]}.`);
  }

  const lado = 17 + 4 * version;
  const base = nuevaMatriz(lado);
  ponerFijos(base, version);
  ponerDatos(base, armarDatos(bytes, version));
  for (let r = 0; r < lado; r++) for (let c = 0; c < lado; c++) if (base[r][c] === 2) base[r][c] = 0;

  let mejor = null;
  let mejorP = Infinity;
  for (let k = 0; k < 8; k++) {
    const m = aplicarMascara(base, version, k);
    ponerFormato(m, k);
    const p = penalidad(m);
    if (p < mejorP) {
      mejorP = p;
      mejor = m;
    }
  }
  return mejor;
}

/**
 * Dibuja el QR en un canvas.
 * El margen va en módulos y son cuatro por norma: sin margen, muchos lectores
 * no lo encuentran.
 */
export function dibujar(canvas, texto, opciones = {}) {
  const m = matriz(texto);
  const margen = opciones.margen ?? 4;
  const escala = opciones.escala ?? 8;
  const claro = opciones.claro ?? '#ffffff';
  const oscuro = opciones.oscuro ?? '#000000';
  const lado = (m.length + margen * 2) * escala;

  canvas.width = lado;
  canvas.height = lado;
  const g = canvas.getContext('2d');
  g.fillStyle = claro;
  g.fillRect(0, 0, lado, lado);
  g.fillStyle = oscuro;
  for (let r = 0; r < m.length; r++) {
    for (let c = 0; c < m.length; c++) {
      if (m[r][c]) g.fillRect((c + margen) * escala, (r + margen) * escala, escala, escala);
    }
  }
  return canvas;
}

export const TOPE_DE_CARACTERES = CAPACIDAD[6];
