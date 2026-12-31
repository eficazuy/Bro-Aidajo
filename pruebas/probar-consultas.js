// La guarda de las consultas: lo que ni el emulador ni la Firebase real avisan.
//
// Hay dos fallas que no se ven NUNCA en una corrida, porque no rompen nada:
// devuelven vacío y se callan.
//
// 1. Firestore deja afuera de una consulta ordenada a todo documento que no
//    tenga ese campo. Si la pantalla pide orderBy('creada') y el documento
//    guarda 'creadaEl', la lista queda vacía para siempre y nadie se entera:
//    no hay error, no hay aviso, hay cero resultados. Pasó de verdad en el
//    tablero (las cargas esperando) y en el equipo (los vendedores no tienen
//    número de Bro, así que ordenar por ese campo los borraba de la lista).
//
// 2. El emulador inventa los índices al vuelo y la Firebase real NO. Una
//    consulta que mezcla filtros y orden pasa todas las pruebas de acá y
//    falla recién el día de la instalación, en lo del cliente.
//
// Esta prueba lee el código como texto, que es lo único que puede hacer
// alguien que no tiene el proyecto Firebase delante, y por eso vale: corre
// sin señal, sin emulador y sin credenciales.

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const acá = dirname(fileURLToPath(import.meta.url));
const js = join(acá, '..', 'publico', 'js');
const archivos = readdirSync(js).filter((f) => f.endsWith('.js'));
const texto = new Map(archivos.map((f) => [f, readFileSync(join(js, f), 'utf8')]));
const indices = JSON.parse(readFileSync(join(acá, '..', 'firebase', 'firestore.indexes.json'), 'utf8')).indexes;

let bien = 0;
let mal = 0;
const fallas = [];
function afirmar(condicion, que) {
  if (condicion) { bien++; } else { mal++; fallas.push(que); }
}

// ------------------------------------------- los campos que el código escribe
// POR COLECCIÓN, y acá está la parte que importa. La primera versión de esta
// prueba juntaba los campos de todos los archivos en una sola bolsa, y pasó en
// verde la rotura a propósito: `creada` existe, pero en el documento de la
// empresa, no en el de las importaciones. Una bolsa sola no prueba nada.
//
// Así que para cada colección se miran sólo los archivos que la nombran: los
// campos de las importaciones salen de los archivos que dicen 'importaciones',
// y nada más.
function camposDe(coleccion) {
  const fuera = new Set(['tocado', 'creadoPor', 'cuando']); // los que pone el servidor
  for (const [archivo, t] of texto) {
    if (!new RegExp(`['\"\`]${coleccion}['\"\`]`).test(t)) continue;
    if (!/setDoc\(|addDoc\(|updateDoc\(|\.set\(|\.update\(/.test(t)) continue;
    for (const m of t.matchAll(/(?:^|[{,\s])([a-zA-ZáéíóúñÁÉÍÓÚÑ_][\w]*)\s*:/gm)) fuera.add(m[1]);
    for (const m of t.matchAll(/['"`]([a-zA-Z_][\w]*(?:\.[a-zA-Z_][\w]*)+)['"`]\s*:/g)) fuera.add(m[1].split('.')[0]);
    // Y la forma corta, que es la que más se usa: { numero, ubicacion } en vez
    // de { numero: numero }. Sin esto la prueba grita por campos que sí están.
    for (const m of t.matchAll(/^\s{2,}([a-zA-ZáéíóúñÁÉÍÓÚÑ_][\w]*),\s*$/gm)) fuera.add(m[1]);
    void archivo;
  }
  return fuera;
}
const porColeccion = new Map();

// ------------------------------------------------------ las consultas que hay
/** Saca el texto de adentro de cada `query(` ... `)`, con los paréntesis balanceados. */
function consultasDe(t) {
  const fuera = [];
  for (const m of t.matchAll(/\bquery\(/g)) {
    let i = m.index + m[0].length;
    let hondo = 1;
    const desde = i;
    while (i < t.length && hondo > 0) {
      if (t[i] === '(') hondo++;
      else if (t[i] === ')') hondo--;
      i++;
    }
    fuera.push(t.slice(desde, i - 1));
  }
  // Y las que se arman de a pedazos: `const partes = [la colección]` y después
  // `partes.push(where(...))` según lo que se haya pedido. Se las mira ENTERAS,
  // con todos los filtros puestos a la vez, porque el día que alguien llame a
  // la función con los dos argumentos va a necesitar ese índice.
  for (const m of t.matchAll(/const partes = \[([\s\S]*?)\];?\n/g)) {
    const hasta = t.indexOf('query(...partes)', m.index);
    if (hasta < 0) continue;
    fuera.push(t.slice(m.index, hasta));
  }
  return fuera;
}

/** De qué colección es la consulta, resolviendo los ayudantes de cada archivo. */
function coleccionDe(consulta, t) {
  const directo = consulta.match(/collection\(\s*db\s*,[^)]*['"`]([\w]+)['"`]\s*\)/);
  if (directo) return directo[1];
  const ayudante = consulta.match(/(?:^\s*(?:await\s+)?|const partes = \[\s*)([\w.]+)\(\s*([^)]*)\)/);
  if (!ayudante) return null;
  const [, nombre, args] = ayudante;
  if (nombre.endsWith('.miembros')) return 'miembros';
  // de('movimientos') → el nombre viene en el argumento
  const porArgumento = args.match(/^['"`]([\w]+)['"`]$/);
  const corto = nombre.split('.').pop();
  const definido = t.match(new RegExp(`const ${corto} = \\([^)]*\\) =>\\s*collection\\([^;]*?['"\`]([\\w]+)['"\`]\\s*\\)`));
  if (definido) return definido[1];
  if (porArgumento) return porArgumento[1];
  return null;
}

const necesitanIndice = [];
for (const [archivo, t] of texto) {
  for (const consulta of consultasDe(t)) {
    const coleccion = coleccionDe(consulta, t) || '(sin resolver)';
    const filtros = [...consulta.matchAll(/where\(\s*['"`]([\w.]+)['"`]\s*,\s*['"`]([^'"`]+)['"`]/g)]
      .map((m) => ({ campo: m[1], operador: m[2] }));
    const ordenes = [...consulta.matchAll(/orderBy\(\s*['"`]([\w.]+)['"`](?:\s*,\s*['"`](asc|desc)['"`])?/g)]
      .map((m) => ({ campo: m[1], sentido: m[2] || 'asc' }));
    const dinamicos = /where\(\s*`/.test(consulta);

    // 1. cada campo que se pide tiene que existir en los documentos DE ESA
    //    colección, no en cualquiera
    if (!porColeccion.has(coleccion)) porColeccion.set(coleccion, camposDe(coleccion));
    const escritos = porColeccion.get(coleccion);
    for (const { campo } of [...filtros, ...ordenes]) {
      afirmar(escritos.has(campo.split('.')[0]),
        `${archivo}: la consulta a ${coleccion} ordena o filtra por "${campo}", que el código no escribe en ningún lado. Firestore no va a dar error: va a devolver vacío para siempre`);
    }

    // 2. la mezcla de filtros y orden que la Firebase real exige declarar
    const iguales = filtros.filter((f) => ['==', 'in'].includes(f.operador)).map((f) => f.campo);
    const rangos = filtros.filter((f) => !['==', 'in'].includes(f.operador)).map((f) => f.campo);
    const distintos = new Set([...iguales, ...rangos, ...ordenes.map((o) => o.campo)]);
    const hacefalta = (iguales.length + rangos.length + ordenes.length) > 1 && distintos.size > 1
      && !(iguales.length > 1 && rangos.length === 0 && ordenes.length === 0);
    if (hacefalta && !dinamicos) necesitanIndice.push({ archivo, coleccion, iguales, rangos, ordenes, consulta });
  }
}

// -------------------------------------------------- ¿está declarado el índice?
for (const q of necesitanIndice) {
  const pedido = [...q.iguales, ...q.rangos, ...q.ordenes.map((o) => o.campo)];
  const hay = indices.some((i) => {
    if (i.collectionGroup !== q.coleccion) return false;
    const campos = i.fields.map((f) => f.fieldPath);
    // los de igualdad primero, en cualquier orden, y después el que ordena
    if (!q.iguales.every((c) => campos.includes(c))) return false;
    for (const o of q.ordenes) {
      const j = campos.indexOf(o.campo);
      if (j < 0) return false;
      const sentido = (i.fields[j].order || 'ASCENDING') === 'DESCENDING' ? 'desc' : 'asc';
      if (sentido !== o.sentido) return false;
    }
    return q.rangos.every((c) => campos.includes(c));
  });
  afirmar(hay, `${q.archivo}: la consulta a ${q.coleccion} por [${pedido.join(', ')}] necesita un índice declarado en firebase/firestore.indexes.json. El emulador se lo inventa, la Firebase real no: esto falla recién en lo del cliente`);
}

// Y que las haya encontrado de verdad: si el día de mañana alguien le cambia
// el nombre a un ayudante y esto deja de ver las consultas, no avisa de nada y
// queda en verde para siempre. Así que se nombran tres que tienen que estar.
// (La consulta de tareas por paraBro + estado NO está en esta lista a
// propósito: dos filtros de igualdad sin orden los resuelve Firestore sola,
// cruzando dos índices de un solo campo, y no necesita uno declarado.)
for (const [coleccion, campo] of [['pedidos', 'numero'], ['movimientos', 'sku'], ['existencias', 'cantidad']]) {
  afirmar(necesitanIndice.some((q) => q.coleccion === coleccion
      && [...q.iguales, ...q.rangos, ...q.ordenes.map((o) => o.campo)].includes(campo)),
    `la prueba dejó de ver la consulta a ${coleccion} por ${campo}: no está leyendo lo que dice leer`);
  afirmar(necesitanIndice.every((q) => q.coleccion !== '(sin resolver)'),
    'hay una consulta cuya colección no se pudo resolver: así no se puede saber si su índice está declarado');
}

// ------------------------- 3. el archivo de cada cliente tiene todo lo que el
//                              código le pide
// `clientes/<cliente>.js` se sube como config.js y es lo único que cambia de
// una instalación a otra. Si le falta un campo, no falla nada: queda
// `undefined` escrito en cada movimiento, cada pallet y cada conteo. Faltaba
// `deposito`, y se habría ido así a la primera instalación.
const pedidosAlConfig = new Set();
for (const [, t] of texto) {
  for (const m of t.matchAll(/\bEMPRESA\.([a-zA-Z_][\w]*)/g)) pedidosAlConfig.add(m[1]);
  for (const m of t.matchAll(/\bMODULOS\.([a-zA-Z_][\w]*)/g)) pedidosAlConfig.add('modulo:' + m[1]);
}
for (const archivo of readdirSync(join(acá, '..', 'clientes')).filter((f) => f.endsWith('.js'))) {
  const t = readFileSync(join(acá, '..', 'clientes', archivo), 'utf8');
  for (const campo of pedidosAlConfig) {
    const [, modulo] = campo.split(':');
    const nombre = modulo || campo;
    afirmar(new RegExp(`(^|[\\s{,])${nombre}\\s*:`, 'm').test(t),
      `clientes/${archivo} no tiene "${nombre}", y el código lo pide: esa instalación lo escribiría vacío sin avisar`);
  }
}

// ------ 4. el config que se sube y el archivo del cliente dicen lo mismo
// publico/js/config.js es el que viaja al FTP, y clientes/bro-sofisticado.js
// es el registro de esa instalación. Si se separan, uno de los dos miente y
// nadie se entera hasta que la plataforma apunta a la Firebase equivocada.
{
  const sube = readFileSync(join(acá, '..', 'publico', 'js', 'config.js'), 'utf8');
  const guardado = readFileSync(join(acá, '..', 'clientes', 'bro-sofisticado.js'), 'utf8');
  const soloLoQueImporta = (t) => t.split('\n').filter((l) => !l.trim().startsWith('//') && l.trim()).join('\n');
  afirmar(soloLoQueImporta(sube) === soloLoQueImporta(guardado),
    'publico/js/config.js y clientes/bro-sofisticado.js dejaron de decir lo mismo: uno de los dos miente');
}

// ----------------------------------- 5. la prueba al revés, contra sí misma
// Si esto pasara igual con un campo inventado, no estaría midiendo nada.
afirmar(!camposDe('movimientos').has('campo-que-no-existe-en-ningun-lado'),
  'la lista de campos escritos acepta cualquier cosa: la prueba se está dando la razón sola');
afirmar(!camposDe('importaciones').has('iniciadoEl'),
  'los campos de una colección se están mezclando con los de otra: así la prueba no agarra un campo mal escrito, que es para lo que está');

console.log(`\n${bien} bien, ${mal} mal`);
if (mal) console.log('\nLo que falló:');
for (const f of fallas) console.log(`  · ${f}`);
console.log(`\n(${necesitanIndice.length} consultas mezclan filtros y orden, y todas tienen que estar declaradas)`);
process.exit(mal ? 1 : 0);
