// Carga masiva de los maestros, y el archivo modelo que se baja de la pantalla.
//
// El archivo modelo existe para no tener cuarenta consultas el primer día de un
// cliente: se lo baja, lo llena con sus datos y lo sube. Y las columnas se
// adivinan igual, porque la planilla que manda un cliente nunca viene con
// nuestros encabezados.
//
// UNA ACLARACIÓN QUE IMPORTA: esta importación SÍ crea posiciones, porque es el
// maestro de ubicaciones y para eso está. Lo que no va a crear posiciones nunca
// es la importación de stock o de pallets: ahí, una celda que diga cualquier
// cosa se volvería una posición del depósito y en cuatrocientas filas nadie
// mira fila por fila.

import { MODULOS } from './nube.js';
import { armarCSV, leerCSV, adivinarColumnas, enFilas, numeroDe, conDuda } from './planilla.js';
import { guardarProducto, guardarUbicacion, listarProductos, listarUbicaciones, UNIDADES_BASE } from './maestros.js';

// ------------------------------------------------------------- qué columnas
// EL ORDEN IMPORTA: los campos más específicos van primero, así
// "unidades_por_presentacion" se queda con su columna antes de que "unidad" se
// la lleve por parecido.
const COLUMNAS_PRODUCTO = [
  { campo: 'unidadesPorPresentacion', rotulo: 'Unidades que trae el bulto', palabras: ['unidades_por_presentacion', 'unidadesporpresentacion', 'unidades por bulto', 'unidades', 'contenido'] },
  { campo: 'barcodePresentacion', rotulo: 'Código de barras del bulto', palabras: ['codigo_barras_presentacion', 'codigo de barras caja', 'barcode caja', 'ean caja', 'dun'] },
  { campo: 'presentacion', rotulo: 'Cómo viene embalado', palabras: ['presentacion', 'bulto', 'embalaje'] },
  // "CÓDIGO" A SECAS ES EL SKU, NO EL CÓDIGO DE BARRAS.
  //
  // Estaba entre las palabras del código de barras, y arriba del SKU en esta
  // lista, así que la planilla más común que existe -"Código; Descripción"-
  // entraba con el código del artículo tomado como código de barras, y la
  // plataforma contestaba que faltaba el SKU. El que escribe una columna de
  // códigos de barras la escribe con todas las letras, o la llama EAN o DUN.
  { campo: 'barcode', rotulo: 'Código de barras de la unidad', palabras: ['codigo_barras', 'codigo de barras', 'barcode', 'ean'] },
  { campo: 'unidadBase', rotulo: 'Unidad', palabras: ['unidad_base', 'unidad base', 'unidad', 'um'] },
  { campo: 'descripcion', rotulo: 'Descripción', palabras: ['descripcion', 'detalle', 'nombre', 'articulo', 'producto'] },
  { campo: 'sku', rotulo: 'SKU', palabras: ['sku', 'codigo_articulo', 'cod articulo', 'codart', 'codigo', 'articulo', 'item', 'referencia'] },
  { campo: 'controlaLote', rotulo: 'Lleva lote', palabras: ['controla_lote', 'lleva lote', 'lote'] },
  { campo: 'controlaVencimiento', rotulo: 'Lleva vencimiento', palabras: ['controla_vencimiento', 'vencimiento', 'vence'] },
  { campo: 'peso', rotulo: 'Peso', palabras: ['peso_kg', 'peso'], conDecimales: true },
  // EL HUECO DE PICKING ENTRA POR LA PLANILLA.
  //
  // Sin estas tres columnas el hueco se cargaba de a un producto por vez, en su
  // ficha. Para los quince que más se mueven va; para doscientos no lo hace
  // nadie, y un módulo que nadie carga es un módulo que no existe. El camino de
  // verdad es el que ya usa todo lo demás acá: bajar el maestro, llenar tres
  // columnas en la planilla y volver a subirlo.
  //
  // VAN ARRIBA DEL STOCK MÍNIMO, y el orden es el arreglo, no un gusto: acá la
  // primera columna cuya palabra encaja se lleva el dato, y "minimo" a secas es
  // del stock mínimo. Puestas abajo, el stock mínimo se quedaba con la columna
  // "minimo_picking" y el mínimo del hueco entraba vacío, sin que nadie avisara
  // nada. Es el mismo tropiezo que el del código a secas, doce líneas más abajo.
  //
  // Y son dos cosas distintas: el de acá dice cuándo BAJAR mercadería al hueco;
  // el stock mínimo, cuándo pedirle al proveedor.
  { campo: 'posicionDePicking', rotulo: 'Hueco de picking', palabras: ['hueco_picking', 'hueco de picking', 'posicion_picking', 'posicion de picking', 'picking'] },
  { campo: 'minimoEnPicking', rotulo: 'Mínimo en el hueco', palabras: ['minimo_picking', 'minimo en el hueco', 'minimo hueco'] },
  { campo: 'maximoEnPicking', rotulo: 'Cuánto entra en el hueco', palabras: ['maximo_picking', 'entra_en_el_hueco', 'maximo hueco', 'capacidad hueco'] },
  { campo: 'stockMinimo', rotulo: 'Stock mínimo', palabras: ['stock_minimo', 'minimo'] },
  { campo: 'precio', rotulo: 'Precio', palabras: ['precio', 'importe'], conDecimales: true },
  { campo: 'marca', rotulo: 'Marca', palabras: ['marca'] },
  { campo: 'familia', rotulo: 'Familia', palabras: ['familia', 'rubro', 'categoria'] },
  { campo: 'proveedor', rotulo: 'Proveedor', palabras: ['proveedor'] },
  // SIN ESTA COLUMNA, LA PLANILLA NO CAMBIA EL ESTADO DE NADIE. Bajar el
  // maestro y volver a subirlo resucitaba a todos los dados de baja, en
  // silencio y de a cientos.
  { campo: 'estado', rotulo: 'Estado', palabras: ['estado', 'activo', 'baja'] }
];

const COLUMNAS_UBICACION = [
  { campo: 'capacidadPallets', rotulo: 'Pallets que entran', palabras: ['pallets_por_posicion', 'pallets', 'capacidad'] },
  { campo: 'secuenciaPicking', rotulo: 'Orden de recorrido', palabras: ['secuencia_recorrido', 'secuencia', 'orden', 'recorrido'] },
  { campo: 'codigo', rotulo: 'Nombre de la posición', palabras: ['codigo', 'posicion', 'ubicacion', 'locacion'] },
  { campo: 'zona', rotulo: 'Zona', palabras: ['zona', 'sector', 'area'] },
  { campo: 'pasillo', rotulo: 'Pasillo', palabras: ['pasillo', 'calle'] },
  { campo: 'modulo', rotulo: 'Módulo o bahía', palabras: ['modulo', 'bahia', 'rack', 'estanteria'] },
  { campo: 'nivel', rotulo: 'Nivel', palabras: ['nivel', 'altura', 'piso'] },
  { campo: 'hueco', rotulo: 'Hueco', palabras: ['hueco', 'posicion_en_nivel'] },
  { campo: 'lado', rotulo: 'Lado', palabras: ['lado', 'mano'] },
  { campo: 'tipo', rotulo: 'Clase de lugar', palabras: ['tipo', 'clase'] },
  { campo: 'pesoMax', rotulo: 'Peso máximo', palabras: ['peso_max', 'peso maximo'], conDecimales: true },
  { campo: 'alturaMax', rotulo: 'Altura máxima', palabras: ['altura_max', 'altura maxima'], conDecimales: true },
  { campo: 'estado', rotulo: 'Estado', palabras: ['estado'] }
];

const COLUMNAS_CLIENTE = [
  { campo: 'clienteId', rotulo: 'Código del cliente', palabras: ['codigo', 'cliente', 'cuenta', 'id'] },
  { campo: 'nombre', rotulo: 'Nombre', palabras: ['nombre', 'razon', 'razón'] },
  { campo: 'rut', rotulo: 'RUT', palabras: ['rut', 'ruc', 'cuit', 'documento'] },
  { campo: 'direcciones', rotulo: 'Direcciones de entrega', palabras: ['direccion', 'direcciones', 'entrega', 'domicilio'] },
  { campo: 'telefono', rotulo: 'Teléfono', palabras: ['telefono', 'teléfono', 'celular'] },
  { campo: 'mail', rotulo: 'Correo', palabras: ['mail', 'correo', 'email'] },
  { campo: 'diasEntrega', rotulo: 'Días de entrega', palabras: ['dias', 'días', 'reparto'] },
  { campo: 'horarioRecepcion', rotulo: 'Horario de recepción', palabras: ['horario', 'hora', 'recepcion', 'recepción'] },
  { campo: 'observacion', rotulo: 'Observación', palabras: ['observacion', 'observación', 'nota'] }
];

const siNo = (t) => /^(si|sí|s|yes|y|1|true|x|verdadero)$/i.test(String(t || '').trim());

// ------------------------------------------------------- los archivos modelo
export function modeloDeProductos() {
  const enc = ['sku', 'descripcion', 'unidad_base', 'marca', 'familia', 'proveedor', 'codigo_barras', 'presentacion', 'codigo_barras_presentacion', 'unidades_por_presentacion', 'peso_kg', 'stock_minimo', 'estado'];
  if (MODULOS.lotes) enc.push('controla_lote', 'controla_vencimiento');
  if (MODULOS.precios) enc.push('precio');
  // Las tres del hueco sólo si el módulo está prendido: al que no hace picking
  // no se le muestran tres columnas que no va a llenar nunca. Van en el archivo
  // modelo Y en la exportación: si faltaran en una, la planilla que baja no
  // traería el hueco, y el que la corrige y la vuelve a subir lo borraría.
  if (MODULOS.picking) enc.push('hueco_picking', 'minimo_picking', 'maximo_picking');

  const ejemplo = [
    { sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidad_base: 'UN', marca: 'Nativa', familia: 'Bebidas', proveedor: 'Cervecera del Sur', estado: 'activo', codigo_barras: '7730123456789', presentacion: 'Caja x12', codigo_barras_presentacion: '17730123456786', unidades_por_presentacion: 12, peso_kg: 0.5, stock_minimo: 240, controla_lote: 'si', controla_vencimiento: 'si', precio: 48, hueco_picking: 'PICK-01', minimo_picking: 48, maximo_picking: 240 },
    { sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidad_base: 'UN', marca: 'Fuente', familia: 'Bebidas', proveedor: 'Aguas del Este', estado: 'activo', codigo_barras: '7730987654321', presentacion: 'Pack x6', codigo_barras_presentacion: '', unidades_por_presentacion: 6, peso_kg: 2, stock_minimo: '', controla_lote: 'no', controla_vencimiento: 'si', precio: 62, hueco_picking: '', minimo_picking: '', maximo_picking: '' }
  ];
  return armarCSV(enc, ejemplo);
}

export function modeloDeUbicaciones() {
  const enc = ['codigo', 'zona', 'pasillo', 'modulo', 'nivel', 'hueco', 'lado', 'tipo', 'pallets_por_posicion', 'secuencia_recorrido', 'peso_max', 'altura_max', 'estado'];
  const ejemplo = [
    // El nivel se escribe igual que en el nombre: B si el rack va por letras,
    // 1 o 2 si va por números. El 0 es el piso, y existe a propósito.
    { codigo: '03-12-B-02', zona: 'Almacén', pasillo: '03', modulo: '12', nivel: 'B', hueco: '02', lado: 'par', tipo: 'rack', pallets_por_posicion: 1, secuencia_recorrido: 120, peso_max: 900, altura_max: 180, estado: 'activa' },
    { codigo: '03-12-B-00', zona: 'Almacén', pasillo: '03', modulo: '12', nivel: 'B', hueco: '00', lado: 'par', tipo: 'piso', pallets_por_posicion: 2, secuencia_recorrido: 118, peso_max: '', altura_max: '', estado: 'activa' },
    { codigo: 'MUELLE 1', zona: 'Recepción', pasillo: '', modulo: '', nivel: '', hueco: '', lado: '', tipo: 'muelle', pallets_por_posicion: 12, secuencia_recorrido: 10, peso_max: '', altura_max: '', estado: 'activa' }
  ];
  return armarCSV(enc, ejemplo);
}

export function modeloDeClientes() {
  const enc = ['codigo', 'nombre', 'rut', 'direcciones', 'telefono', 'mail', 'dias_entrega', 'horario_recepcion', 'observacion'];
  const ejemplo = [
    // Las direcciones van en una sola celda separadas por barra: UN CLIENTE
    // ENTREGA EN MÁS DE UN LADO, y esa es la columna que todos se olvidan.
    { codigo: 'SUPER-01', nombre: 'Supermercados del Centro', rut: '210123450011', direcciones: 'Casa central, Av. Italia 1234 | Sucursal Norte, Camino Maldonado 5500', telefono: '099 123 456', mail: 'compras@delcentro.uy', dias_entrega: 'Lunes y jueves', horario_recepcion: '7 a 11', observacion: 'Entregar por el fondo' },
    { codigo: 'ALM-RIVERA', nombre: 'Almacén Rivera', rut: '', direcciones: 'Rivera 2890', telefono: '2 487 1122', mail: '', dias_entrega: '', horario_recepcion: '', observacion: '' }
  ];
  return armarCSV(enc, ejemplo);
}

// ------------------------------------------------------------------- mirar
/** Lee la planilla y dice qué entendió, SIN tocar nada. Lo que no se entiende se dice antes. */
export function mirarPlanilla(texto, cual, correcciones = null, comoSeLee = null) {
  const filas = leerCSV(texto);
  if (filas.length < 2) throw new Error('La planilla no tiene filas debajo del encabezado.');
  const columnas = cual === 'productos' ? COLUMNAS_PRODUCTO
    : cual === 'clientes' ? COLUMNAS_CLIENTE : COLUMNAS_UBICACION;
  const mapa = adivinarColumnas(filas[0], columnas);

  // LO QUE ADIVINÓ SE PUEDE CORREGIR A MANO.
  //
  // Adivinar por el nombre de la columna acierta casi siempre y se equivoca
  // justo donde más duele: la planilla de un proveedor que llama "Código" al
  // código de barras, o "Artículo" a la descripción. Antes la única salida era
  // editar la planilla afuera y volver a empezar; ahora la persona dice qué es
  // cada columna y la plataforma la escucha, incluso para sacar una: pasar
  // `null` deja esa columna sin usar.
  if (correcciones) {
    for (const [campo, i] of Object.entries(correcciones)) {
      if (!columnas.some((c) => c.campo === campo)) continue;
      if (i === null || i === undefined || i === '') { delete mapa[campo]; continue; }
      const n = Number(i);
      if (!Number.isInteger(n) || n < 0 || n >= filas[0].length) {
        throw new Error(`La planilla no tiene una columna número ${i}: tiene ${filas[0].length}.`);
      }
      // Dos campos no pueden salir de la misma columna: el que la toma, la toma.
      for (const [otro, j] of Object.entries(mapa)) if (otro !== campo && j === n) delete mapa[otro];
      mapa[campo] = n;
    }
  }
  const obligatorias = cual === 'productos' ? ['sku', 'descripcion']
    : cual === 'clientes' ? ['clienteId', 'nombre', 'direcciones'] : ['codigo'];
  const faltan = obligatorias.filter((c) => !(c in mapa));
  return {
    encabezados: filas[0],
    mapa,
    rotulos: Object.fromEntries(columnas.map((c) => [c.campo, c.rotulo])),
    faltan: faltan.map((c) => columnas.find((x) => x.campo === c).rotulo),
    filas: enFilas(filas, mapa),
    cuantas: filas.length - 1,
    dudas: dudasDeLaPlanilla(enFilas(filas, mapa), mapa, columnas, comoSeLee)
  };
}

/**
 * LAS FILAS CUYO NÚMERO SE PUEDE LEER DE DOS MANERAS.
 *
 * Se junta POR COLUMNA y no fila por fila, y es a propósito: en cuatrocientas
 * filas nadie contesta cuatrocientas veces, y el que contesta cuatrocientas
 * veces deja de mirar a la tercera. Una planilla viene de UN proveedor con UNA
 * forma de escribir, así que la pregunta de verdad es de la columna. Las filas
 * igual se listan, porque son la prueba de qué se está decidiendo: sin verlas,
 * contestar es firmar a ciegas.
 *
 * Sólo se duda donde los decimales existen (las columnas marcadas con
 * `conDecimales`). En unidades enteras no hay nada que preguntar: nadie pide
 * uno coma cero cero cero unidades de nada, así que "1.000" son mil y punto.
 */
function dudasDeLaPlanilla(filas, mapa, columnas, comoSeLee) {
  const dudas = [];
  for (const col of columnas) {
    if (!col.conDecimales || !(col.campo in mapa)) continue;
    // Ya contestada: no se vuelve a preguntar.
    if (comoSeLee && comoSeLee[col.campo]) continue;
    const tocadas = [];
    for (const [i, f] of filas.entries()) {
      const escrito = String(f[col.campo] ?? '').trim();
      const { cantidad, pregunta } = conDuda(escrito, 'KG');
      if (!pregunta) continue;
      const otra = conDuda(escrito, 'KG', true).cantidad;
      tocadas.push({ fila: i + 1, escrito, comoMiles: cantidad, comoDecimal: otra });
    }
    if (tocadas.length) dudas.push({ campo: col.campo, rotulo: col.rotulo, filas: tocadas });
  }
  return dudas;
}

// ---------------------------------------------------------------- importar
export async function importarProductos(filas, comoSeLee = null) {
  const leeDecimal = (campo) => (comoSeLee || {})[campo] === 'decimal';
  const resultado = { creados: 0, actualizados: 0, rechazadas: [] };
  const existentes = new Set((await listarProductos()).map((p) => p.sku));

  for (const [i, f] of filas.entries()) {
    const sku = String(f.sku || '').trim().toUpperCase();
    try {
      if (!sku) throw new Error('la fila no trae SKU');
      // UNA UNIDAD QUE NO SE CONOCE RECHAZA LA FILA.
      //
      // Antes cualquier cosa que no fuera KG caía en UN sin decir una palabra:
      // una columna que dice CJ -cajón, que es como lo escriben medio país-
      // entraba como unidad, y de ahí en adelante todos los números de ese
      // producto estaban contados en otra cosa. Sale más barato rechazar
      // cincuenta filas que descubrirlo en el primer inventario.
      const dijo = String(f.unidadBase ?? '').trim().toUpperCase();
      const unidadBase = !dijo ? 'UN'
        : dijo.slice(0, 2) === 'KG' ? 'KG'
          : UNIDADES_BASE.includes(dijo) ? dijo
            : null;
      if (!unidadBase) {
        throw new Error(`no se entiende la unidad "${f.unidadBase}". Las que la plataforma maneja son ${UNIDADES_BASE.join(', ')}. Si ese producto se mueve por bulto, la unidad es UN y el bulto va en la columna del embalaje.`);
      }

      const presentaciones = [{ nombre: 'Unidad', barcode: f.barcode || null, unidades: 1, esBase: true }];
      if (String(f.presentacion || '').trim()) {
        presentaciones.push({
          nombre: String(f.presentacion).trim(),
          barcode: f.barcodePresentacion || null,
          // Si no dice cuántas trae, queda vacío. null no es cero: es "no me lo
          // dijeron", y la plataforma muestra bultos y se calla.
          unidades: numeroDe(f.unidadesPorPresentacion),
          esBase: false
        });
      }

      const esAlta = !existentes.has(sku);
      // SÓLO LO QUE LA PLANILLA TRAE. Una columna que no está no es un dato
      // vacío: es un dato del que la planilla no habla, y pisarlo con null le
      // borra al producto lo que alguien cargó a mano.
      const datos = { sku, descripcion: f.descripcion, unidadBase, presentaciones };
      const siTrae = (columna, campo, como) => {
        if (f[columna] === undefined || f[columna] === null || String(f[columna]).trim() === '') return;
        datos[campo] = como(f[columna]);
      };
      siTrae('controlaLote', 'controlaLote', siNo);
      siTrae('controlaVencimiento', 'controlaVencimiento', siNo);
      siTrae('peso', 'peso', (t) => numeroDe(t, 'KG', leeDecimal('peso')));
      siTrae('stockMinimo', 'stockMinimo', numeroDe);
      // El hueco en mayúsculas y sin espacios de los costados: una posición se
      // nombra igual en toda la plataforma, y "pick-01" con minúsculas apuntaría
      // a un hueco que no existe y nadie entendería por qué.
      siTrae('posicionDePicking', 'posicionDePicking', (x) => String(x).trim().toUpperCase());
      siTrae('minimoEnPicking', 'minimoEnPicking', numeroDe);
      siTrae('maximoEnPicking', 'maximoEnPicking', numeroDe);
      siTrae('precio', 'precio', (t) => numeroDe(t, 'KG', leeDecimal('precio')));
      siTrae('marca', 'marca', String);
      siTrae('familia', 'familia', String);
      siTrae('proveedor', 'proveedor', String);
      // El estado se toca únicamente si la columna vino: sin ella, el que
      // estaba dado de baja sigue dado de baja.
      siTrae('estado', 'activo', (x) => !/baja|inactiv|no/i.test(String(x).trim()));
      await guardarProducto(datos, { esAlta });

      existentes.add(sku);
      resultado[esAlta ? 'creados' : 'actualizados']++;
    } catch (e) {
      resultado.rechazadas.push({ fila: i + 2, que: sku || '(sin SKU)', porque: e.message });
    }
  }
  return resultado;
}

export async function importarUbicaciones(filas, comoSeLee = null) {
  const leeDecimal = (campo) => (comoSeLee || {})[campo] === 'decimal';
  const resultado = { creados: 0, actualizados: 0, rechazadas: [] };
  const existentes = new Set((await listarUbicaciones()).map((u) => u.codigo));

  for (const [i, f] of filas.entries()) {
    const codigo = String(f.codigo || '').trim().toUpperCase();
    try {
      if (!codigo) throw new Error('la fila no trae el nombre de la posición');
      const tipo = String(f.tipo || '').trim().toLowerCase();
      const nivelTexto = String(f.nivel ?? '').trim().toUpperCase() || null;
      const nivel = /^\d+$/.test(nivelTexto || '') ? Number(nivelTexto) : null;
      const esAlta = !existentes.has(codigo);
      await guardarUbicacion({
        codigo,
        zona: f.zona,
        pasillo: f.pasillo,
        modulo: f.modulo,
        nivel,
        nivelTexto,
        hueco: f.hueco,
        lado: String(f.lado || '').trim() || null,
        tipo: tipo || 'rack',
        // Si la planilla no lo dice, entra un pallet: es el rack selectivo, que
        // es casi todo el mercado. El que tenga doble profundidad lo escribe.
        capacidadPallets: Math.max(1, Math.trunc(numeroDe(f.capacidadPallets) ?? 1)),
        secuenciaPicking: numeroDe(f.secuenciaPicking),
        pesoMax: numeroDe(f.pesoMax, 'KG', leeDecimal('pesoMax')),
        alturaMax: numeroDe(f.alturaMax, 'KG', leeDecimal('alturaMax')),
        estado: String(f.estado || '').trim().toLowerCase() === 'bloqueada' ? 'bloqueada' : 'activa'
      }, { esAlta });

      existentes.add(codigo);
      resultado[esAlta ? 'creados' : 'actualizados']++;
    } catch (e) {
      resultado.rechazadas.push({ fila: i + 2, que: codigo || '(sin nombre)', porque: e.message });
    }
  }
  return resultado;
}

// ----------------------------------------------------------------- exportar
// La planilla que sale tiene que poder volver a entrar. Por eso usa los mismos
// encabezados que el archivo modelo, y por eso hay una prueba de ida y vuelta.
export async function exportarProductos() {
  const productos = await listarProductos();
  // La exportación trae el estado para que la planilla que baja y vuelve a
  // subir no resucite a nadie: el archivo dice qué está dado de baja.
  const enc = ['sku', 'descripcion', 'unidad_base', 'marca', 'familia', 'proveedor', 'codigo_barras', 'presentacion', 'codigo_barras_presentacion', 'unidades_por_presentacion', 'peso_kg', 'stock_minimo', 'estado'];
  if (MODULOS.lotes) enc.push('controla_lote', 'controla_vencimiento');
  if (MODULOS.precios) enc.push('precio');
  // Las tres del hueco sólo si el módulo está prendido: al que no hace picking
  // no se le muestran tres columnas que no va a llenar nunca. Van en el archivo
  // modelo Y en la exportación: si faltaran en una, la planilla que baja no
  // traería el hueco, y el que la corrige y la vuelve a subir lo borraría.
  if (MODULOS.picking) enc.push('hueco_picking', 'minimo_picking', 'maximo_picking');

  const filas = productos.map((p) => {
    const base = (p.presentaciones || []).find((x) => x.esBase) || {};
    const otra = (p.presentaciones || []).find((x) => !x.esBase) || {};
    return {
      sku: p.sku,
      descripcion: p.descripcion,
      unidad_base: p.unidadBase,
      marca: p.marca || '',
      familia: p.familia || '',
      proveedor: p.proveedor || '',
      estado: p.activo === false ? 'baja' : 'activo',
      codigo_barras: base.barcode || '',
      presentacion: otra.nombre || '',
      codigo_barras_presentacion: otra.barcode || '',
      unidades_por_presentacion: otra.unidades ?? '',
      peso_kg: p.peso ?? '',
      stock_minimo: p.stockMinimo ?? '',
      hueco_picking: p.posicionDePicking || '',
      minimo_picking: p.minimoEnPicking ?? '',
      maximo_picking: p.maximoEnPicking ?? '',
      controla_lote: p.controlaLote ? 'si' : 'no',
      controla_vencimiento: p.controlaVencimiento ? 'si' : 'no',
      precio: p.precio ?? ''
    };
  });
  return armarCSV(enc, filas);
}

export async function exportarUbicaciones() {
  const ubicaciones = await listarUbicaciones();
  const enc = ['codigo', 'zona', 'pasillo', 'modulo', 'nivel', 'hueco', 'lado', 'tipo', 'pallets_por_posicion', 'secuencia_recorrido', 'peso_max', 'altura_max', 'estado'];
  // Las vacías también salen, y es a propósito: son las que dicen dónde hay lugar.
  const filas = ubicaciones.map((u) => ({
    codigo: u.codigo,
    zona: u.zona ?? '',
    pasillo: u.pasillo ?? '',
    modulo: u.modulo ?? '',
    nivel: u.nivelTexto ?? u.nivel ?? '',
    hueco: u.hueco ?? '',
    lado: u.lado ?? '',
    tipo: u.tipo,
    pallets_por_posicion: u.capacidadPallets,
    secuencia_recorrido: u.secuenciaPicking ?? '',
    peso_max: u.pesoMax ?? '',
    altura_max: u.alturaMax ?? '',
    estado: u.estado
  }));
  return armarCSV(enc, filas);
}

// ------------------------------------------------------------- los clientes
export async function importarClientes(filas) {
  const { guardarCliente, listarClientes, filaAcliente, limpiarId } = await import('./clientes.js');
  const resultado = { creados: 0, actualizados: 0, rechazadas: [] };
  const existentes = new Set((await listarClientes()).map((c) => c.clienteId));

  for (const [i, f] of filas.entries()) {
    const id = limpiarId(f.clienteId);
    try {
      if (!id) throw new Error('la fila no trae código de cliente');
      const esAlta = !existentes.has(id);
      await guardarCliente(filaAcliente({ ...f, clienteId: id }), { esAlta });
      if (esAlta) { resultado.creados++; existentes.add(id); } else resultado.actualizados++;
    } catch (e) {
      resultado.rechazadas.push({ fila: i + 2, que: id || '(sin código)', porque: e.message });
    }
  }
  return resultado;
}

export async function exportarClientes() {
  const { listarClientes } = await import('./clientes.js');
  const clientes = await listarClientes();
  const enc = ['codigo', 'nombre', 'rut', 'direcciones', 'telefono', 'mail', 'dias_entrega', 'horario_recepcion', 'observacion'];
  const filas = clientes.map((c) => ({
    codigo: c.clienteId,
    nombre: c.nombre ?? '',
    rut: c.rut ?? '',
    direcciones: (c.direcciones || []).join(' | '),
    telefono: c.contacto?.telefono ?? '',
    mail: c.contacto?.mail ?? '',
    dias_entrega: c.condiciones?.diasEntrega ?? '',
    horario_recepcion: c.condiciones?.horarioRecepcion ?? '',
    observacion: c.condiciones?.observacion ?? ''
  }));
  return armarCSV(enc, filas);
}
