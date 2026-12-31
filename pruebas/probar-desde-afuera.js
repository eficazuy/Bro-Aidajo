// El banco que mira la plataforma desde afuera, sin pasar por la aplicación.
//
// La regla de la casa dice que una prueba tiene que entrar por la misma puerta
// que el usuario. ESTA PRUEBA LA ROMPE A PROPÓSITO, y por eso existe: el que
// quiere los datos tampoco entra por esa puerta. Abre la página, se queda con
// la dirección de la base y le pide las colecciones a mano, una por una.
//
// Lo que encontró el día que se escribió, probando contra la Firebase de
// verdad, fueron dos agujeros que ningún otro banco podía ver, porque todos
// tocan botones y ninguna pantalla pide estas cosas:
//
//   1. La lista de usuarios de la empresa se bajaba entera, con nombres, roles
//      y uid, desde una sesión anónima recién creada.
//   2. La lista de invitaciones también, y eso es peor: con un código vigente
//      cualquiera se daba de alta como Bro del depósito. Todo el sentido del
//      QR es que el código lo tenga sólo quien lo escaneó.
//
// La sesión anónima no es un descuido: es la que necesita el Bro para entrar
// con el QR, así que la tiene cualquiera que abra la página.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const DUENIO = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

let bien = 0, mal = 0;
const fallas = [];
const afirmar = (ok, que) => { if (ok) bien++; else { mal++; fallas.push(que); } };

const valor = (v) => {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valor(x)])) } };
  return { stringValue: String(v) };
};
const sembrar = (camino, datos) => fetch(`${FIRESTORE}/${camino}`, {
  method: 'PATCH', headers: DUENIO,
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, valor(v)])) })
});
const limpiar = () => fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
// Las cuentas también: el emulador borra la base cuando se le pide, pero las
// cuentas quedan de la corrida anterior, y entonces el alta de la prueba falla
// por correo repetido y las comprobaciones salen con un token vacío. Pasó: dio
// tres fallas que no eran de la plataforma sino de la prueba.
const limpiarCuentas = () => fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROYECTO}/accounts`, { method: 'DELETE' });

// --------------------------------------------------------------- el depósito
await limpiar();
await limpiarCuentas();
await sembrar('empresas/empresa', { nombre: 'Acme', plan: 'propio', config: { brosDanAltas: false } });
await sembrar('usuarios/uid-del-jefe', { empresaId: 'empresa', rol: 'admin', activo: true, nombre: 'Jefe' });
await sembrar('empresas/empresa/miembros/bro-1', { numeroBro: 1, nombre: 'Pedro', activo: true, rol: 'bro' });
await sembrar('empresas/empresa/miembros/bro-1/privado/invitacion', { codigo: 'CODIGO-VIVO' });
await sembrar('empresas/empresa/miembros/vend-1', { nombre: 'Silvana', activo: true, rol: 'vendedor' });
await sembrar('invitaciones/CODIGO-VIVO', { empresaId: 'empresa', depositoId: 'principal', rol: 'bro', miembroId: 'bro-1', numeroBro: 1, nombre: 'Pedro', reutilizable: true, revocada: false, usos: 0, ultimoUso: null, expira: null });
await sembrar('empresas/empresa/productos/CER-473', { sku: 'CER-473', descripcion: 'Cerveza' });
await sembrar('empresas/empresa/existencias/03-12-B-01__P-1__CER-473__', { sku: 'CER-473', cantidad: 120, ubicacion: '03-12-B-01' });
await sembrar('empresas/empresa/movimientos/m1', { sku: 'CER-473', cantidad: 10, cuando: '2026-12-30T10:00:00Z' });
await sembrar('empresas/empresa/pallets/P-1', { numero: 1, estado: 'armado' });
await sembrar('empresas/empresa/ubicaciones/03-12-B-01', { codigo: '03-12-B-01', zona: '03' });
await sembrar('empresas/empresa/conteos/C-1', { estado: 'abierto', iniciadoEl: '2026-12-30T10:00:00Z' });
await sembrar('empresas/empresa/tareas/T-1', { estado: 'pendiente', creadaEl: '2026-12-30T10:00:00Z', paraBro: 1 });
await sembrar('empresas/empresa/clientes/SUPER-01', { nombre: 'Supermercado', activo: true });
await sembrar('empresas/empresa/pedidos/PED-00001', { numero: 1, estado: 'borrador', importe: 9060 });
await sembrar('empresas/empresa/importaciones/IMP-1', { estado: 'anunciada', creadaEl: '2026-12-30T10:00:00Z' });

// ------------------------------------------------- el que abre la página
const r = await fetch(`${AUTH}/accounts:signUp?key=cualquiera`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true })
});
const { idToken, localId } = await r.json();
afirmar(!!idToken, 'no se pudo entrar como anónimo, que es como entra el Bro con el QR: sin eso esta prueba no mide nada');
const comoCualquiera = { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' };

const pedir = async (camino, opciones = {}) =>
  (await fetch(`${FIRESTORE}/${camino}`, { headers: comoCualquiera, ...opciones })).status;

// ------------------------------------------- 1. nada se baja en lista
const listasCerradas = [
  ['usuarios', 'la gente de la empresa, con nombres, roles y uid'],
  ['invitaciones', 'los códigos vigentes: con uno se da de alta como Bro del depósito'],
  ['empresas', 'las empresas de la instalación'],
  ['empresas/empresa/miembros', 'quiénes trabajan en el depósito'],
  ['empresas/empresa/productos', 'el maestro de productos'],
  ['empresas/empresa/ubicaciones', 'el mapa del depósito'],
  ['empresas/empresa/existencias', 'dónde está cada cosa y cuánta hay'],
  ['empresas/empresa/movimientos', 'el libro entero'],
  ['empresas/empresa/pallets', 'los pallets'],
  ['empresas/empresa/conteos', 'los inventarios'],
  ['empresas/empresa/tareas', 'el trabajo del depósito'],
  ['empresas/empresa/clientes', 'la cartera de clientes'],
  ['empresas/empresa/pedidos', 'los pedidos, con sus importes'],
  ['empresas/empresa/importaciones', 'lo que está por llegar']
];
for (const [camino, que] of listasCerradas) {
  const codigo = await pedir(camino);
  afirmar(codigo === 403, `cualquiera que abra la página se baja ${que} (${camino}: HTTP ${codigo})`);
}

// ------------------------------------------ 2. ni de a un documento
const sueltos = [
  ['empresas/empresa', 'la empresa'],
  ['usuarios/uid-del-jefe', 'el usuario del jefe'],
  ['empresas/empresa/pedidos/PED-00001', 'un pedido con su importe'],
  ['empresas/empresa/existencias/03-12-B-01__P-1__CER-473__', 'una existencia']
];
for (const [camino, que] of sueltos) {
  const codigo = await pedir(camino);
  afirmar(codigo === 403, `cualquiera lee ${que} (${camino}: HTTP ${codigo})`);
}

// ------------------------------------------------------ 3. ni escribe nada
const escrituras = [
  ['empresas/empresa/movimientos/trucho', { sku: 'CER-473', cantidad: 999 }, 'inventa un movimiento'],
  ['empresas/empresa/existencias/03-12-B-01__P-1__CER-473__', { cantidad: 0 }, 'pone una existencia en cero'],
  ['empresas/empresa/productos/CER-473', { descripcion: 'otra cosa' }, 'le cambia el nombre a un producto'],
  ['empresas/empresa/pedidos/PED-00001', { importe: 1 }, 'le cambia el importe a un pedido'],
  ['empresas/empresa', { nombre: 'mía' }, 'le cambia el nombre a la empresa']
];
for (const [camino, datos, que] of escrituras) {
  const codigo = await pedir(camino, {
    method: 'PATCH',
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, valor(v)])) })
  });
  afirmar(codigo === 403, `cualquiera ${que} (${camino}: HTTP ${codigo})`);
}

// --------------------------- 4. y sin embargo el QR tiene que seguir andando
// Esto es lo que hace que lo de arriba sea un equilibrio y no un portón
// cerrado: el Bro que escaneó SU código lee esa invitación, de a una.
const laSuya = await pedir('invitaciones/CODIGO-VIVO');
afirmar(laSuya === 200, `el Bro que escanea su QR tiene que poder leer esa invitación y no pudo (HTTP ${laSuya})`);

const alta = await pedir(`usuarios/${localId}`, {
  method: 'PATCH',
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries({
    empresaId: 'empresa', rol: 'bro', activo: true, codigo: 'CODIGO-VIVO', miembroId: 'bro-1', numeroBro: 1
  }).map(([k, v]) => [k, valor(v)])) })
});
afirmar(alta === 200, `el alta por QR tiene que funcionar y no funcionó (HTTP ${alta})`);

// Pero no se da de alta como jefe.
const r2 = await fetch(`${AUTH}/accounts:signUp?key=cualquiera`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true })
});
const otro = await r2.json();
const comoOtro = { Authorization: `Bearer ${otro.idToken}`, 'Content-Type': 'application/json' };
const comoJefe = await fetch(`${FIRESTORE}/usuarios/${otro.localId}`, {
  method: 'PATCH', headers: comoOtro,
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries({
    empresaId: 'empresa', rol: 'admin', activo: true, codigo: 'CODIGO-VIVO', miembroId: 'bro-1', numeroBro: 1
  }).map(([k, v]) => [k, valor(v)])) })
});
afirmar(comoJefe.status === 403, `alguien se dio de alta como ADMIN con un código de Bro (HTTP ${comoJefe.status})`);

// Y con un código que no existe, nada.
const inventado = await fetch(`${FIRESTORE}/usuarios/${otro.localId}`, {
  method: 'PATCH', headers: comoOtro,
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries({
    empresaId: 'empresa', rol: 'bro', activo: true, codigo: 'ME-LO-INVENTE', miembroId: 'bro-1', numeroBro: 1
  }).map(([k, v]) => [k, valor(v)])) })
});
afirmar(inventado.status === 403, `alguien entró con un código inventado (HTTP ${inventado.status})`);

// ------------------------------------------------- 5. y el Bro que ya entró
// tampoco ve de más: la invitación de otro no se la lleva.
await sembrar('invitaciones/OTRO-CODIGO', { empresaId: 'empresa', miembroId: 'bro-2', numeroBro: 2, nombre: 'Ana', usos: 0, revocada: false, expira: null });
const listaDeBro = await pedir('invitaciones');
afirmar(listaDeBro === 403, `un Bro ya dado de alta se baja la lista de invitaciones (HTTP ${listaDeBro})`);
const usuariosDeBro = await pedir('usuarios');
afirmar(usuariosDeBro === 403, `un Bro ya dado de alta se baja la lista de usuarios (HTTP ${usuariosDeBro})`);

// ------------------------------- 6. y el de adentro tampoco se pasa de largo
// Este caso no es de un desconocido: es de alguien que YA trabaja en la
// empresa. El vendedor y los otros Bros leen la lista de la gente, porque la
// necesitan, y ahí estaba guardado el código de alta de cada uno. Con el de
// Pedro, cualquiera de ellos abría una sesión nueva y entraba COMO PEDRO.
// Después movía mercadería firmada con el nombre de Pedro, y la firma es lo
// único que esta plataforma promete que no se puede falsear.
async function entrarComo(correo, rol, mas = {}) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=cualquiera`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: correo, password: 'una-clave-larga', returnSecureToken: true })
  });
  const u = await r.json();
  afirmar(!!u.idToken, `no se pudo crear la sesión de ${correo} para la prueba: ${u.error?.message || ''}`);
  await sembrar(`usuarios/${u.localId}`, { empresaId: 'empresa', rol, activo: true, nombre: correo, ...mas });
  return { Authorization: `Bearer ${u.idToken}`, 'Content-Type': 'application/json' };
}

for (const [correo, rol] of [['vende@acme.uy', 'vendedor'], ['otro@acme.uy', 'bro']]) {
  const como = await entrarComo(correo, rol);
  const mirando = await fetch(`${FIRESTORE}/empresas/empresa/miembros/bro-1`, { headers: como });
  const miembro = mirando.status === 200 ? await mirando.json() : { fields: {} };
  afirmar(!('codigo' in (miembro.fields || {})),
    `un ${rol} lee el código de alta de otro en el documento de la persona, y con eso entra como él`);

  const bajoLlave = await fetch(`${FIRESTORE}/empresas/empresa/miembros/bro-1/privado/invitacion`, { headers: como });
  afirmar(bajoLlave.status === 403,
    `un ${rol} se lleva el código de alta de otro del rincón privado (HTTP ${bajoLlave.status})`);
}

// Y el admin sí tiene que poder, porque el QR vive en su pantalla.
const comoJefeDeVerdad = await entrarComo('jefe@acme.uy', 'admin');
const elQR = await fetch(`${FIRESTORE}/empresas/empresa/miembros/bro-1/privado/invitacion`, { headers: comoJefeDeVerdad });
afirmar(elQR.status === 200, `el admin tiene que poder mostrar el QR de su gente y no pudo (HTTP ${elQR.status})`);

// --------------------------------- 7. al que le dieron la baja no vuelve solo
// El Bro dado de baja se guarda su código: lo tiene en su propio documento y
// puede leerlo. Con una sesión nueva se daba de alta otra vez, con activo en
// true, y volvía a entrar al depósito como si nada.
//
// Se prueba dejando la invitación SIN revocar a propósito, apagando sólo a la
// persona. Si lo único que frena el regreso es que la pantalla se acuerde de
// revocar, no es una puerta: es una costumbre. La puerta tiene que estar en la
// regla.
await sembrar('empresas/empresa/miembros/bro-9', { numeroBro: 9, nombre: 'Fede', activo: false, rol: 'bro' });
await sembrar('invitaciones/CODIGO-DE-FEDE', {
  empresaId: 'empresa', depositoId: 'principal', rol: 'bro', miembroId: 'bro-9', numeroBro: 9,
  nombre: 'Fede', reutilizable: true, revocada: false, usos: 0, ultimoUso: null, expira: null
});

const r3 = await fetch(`${AUTH}/accounts:signUp?key=cualquiera`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true })
});
const deBaja = await r3.json();
const vuelta = await fetch(`${FIRESTORE}/usuarios/${deBaja.localId}`, {
  method: 'PATCH',
  headers: { Authorization: `Bearer ${deBaja.idToken}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries({
    empresaId: 'empresa', rol: 'bro', activo: true, codigo: 'CODIGO-DE-FEDE', miembroId: 'bro-9', numeroBro: 9
  }).map(([k, v]) => [k, valor(v)])) })
});
afirmar(vuelta.status === 403,
  `el Bro al que le dieron la baja volvió a entrar solo con su código viejo (HTTP ${vuelta.status})`);

console.log(`\n  ${bien} bien, ${mal} mal`);
if (mal) {
  console.log('\n  Lo que falló:');
  for (const f of fallas) console.log(`   · ${f}`);
}
process.exit(mal ? 1 : 0);
