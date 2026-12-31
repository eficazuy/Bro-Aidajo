# Modelo de datos — Plataforma de depósito (Admin + Bro)

Versión del documento: 1.2 · 30 de diciembre de 2026
Cambio de la 1.1: entró el módulo de pedidos (sección 4 bis), el perfil vendedor y los módulos activables.
Cambio de la 1.2: precio simple en el producto, importe en la línea del pedido, sin listas ni facturación.
Estado: **para revisar con Martín. Nada construido todavía.**

---

## 0. Las siete reglas de las que sale todo el modelo

Antes de la primera colección, esto es lo que el modelo tiene que garantizar. Cada decisión de
más abajo está acá explicada.

1. **El depósito es de la empresa, no de la persona.** La persona es un miembro con un rol.
   Si un Bro se va, su trabajo queda y el depósito sigue igual.
2. **El stock no se escribe: se deriva.** Nadie escribe "ahora hay 18". Se escribe un movimiento
   ("entraron 6", "se ajustaron −3 por rotura") y la existencia se mueve con un incremento.
   El libro de movimientos es la verdad y el stock es su saldo.
3. **Nada se pisa.** Cada Bro escribe sus propios documentos y usa incrementos, que son
   conmutativos. Tres personas trabajando en el mismo turno no se bloquean entre ellas.
   Esto mata el candado de un solo escritor que tiene Bro° hoy.
4. **Todo movimiento viene firmado.** Quién, cuándo, desde dónde, hacia dónde, y por qué
   cuando el stock cambia sin que entre ni salga mercadería.
5. **Offline es el estado normal, no la excepción.** En el fondo de un depósito no hay señal.
   Todas las escrituras son de un tipo que Firestore puede encolar en el teléfono y subir sola.
6. **Un código de barras tiene un solo dueño.** Un escaneo es una sola lectura y devuelve
   si eso es un producto, una ubicación o un pallet.
7. **El lote y la ubicación son entidades, no textos.** Es lo único que permite FEFO,
   trazabilidad hacia atrás y saber dónde hay lugar.

---

## 1. Identidades y acceso

### `usuarios/{uid}` — **el documento de autorización**
Dado un usuario de Firebase, quién es y qué puede hacer. **Las reglas de Firestore leen de acá
y no del documento del miembro**, y eso no es un detalle: un Bro entra con sesión anónima y
cambia de uid cada vez que cambia de celular o borra el navegador, pero sigue siendo la misma
persona y el mismo número de Bro. Así que la persona vive en `miembros` y cada uid suyo apunta
ahí desde este documento. Es un solo `get()` y no hace falta ninguna consulta.

| campo | tipo | para qué |
|---|---|---|
| `empresaId` | string | a qué empresa entra |
| `miembroId` | string | a qué persona corresponde este uid, p. ej. `bro-2` |
| `rol` | `admin` \| `bro` \| `vendedor` | **la fuente de verdad del permiso** |
| `numeroBro` | number \| null | para firmar sin tener que leer el miembro |
| `nombre` | string | con el que firma los movimientos |
| `activo` | bool | dar de baja corta el acceso de todos sus uid |
| `codigo` | string \| null | la invitación por la que entró, que es lo que las reglas verifican |
| `creado` | timestamp | |

**Nadie se cambia a sí mismo el rol ni la empresa.** Al entrar por el QR, el Bro crea este
documento él mismo, pero las reglas exigen que el rol, la empresa, el miembro y el número
coincidan con los de la invitación, y la invitación sólo la crea un admin. Modificarlo después
es cosa del admin.

### `empresas/{empresaId}`
Una instalación = una empresa. Como la app se clona con otra Firebase por cliente vendido,
en la práctica cada base tiene una sola empresa; igual el modelo la nombra, porque es lo que
permite que mañana una base tenga dos sin rehacer nada.

| campo | tipo | para qué |
|---|---|---|
| `nombre`, `rut`, `direccion` | string | encabezado de etiquetas y planillas |
| `plan` | `free` \| `demo` \| `vip` \| `monaco` | lo que habilita |
| `creada`, `vence` | timestamp | la demo de 60 días |
| `config` | mapa | ver abajo |

`config` reúne todo lo que un cliente cambia sin tocar código:

- `formatoUbicacion`: la máscara con la que se arman y se muestran los códigos (`ZZ-PP-N-HH`).
  El usuario la define; no hay formato impuesto.
- `conteoCiego`: `siempre` \| `opcional` \| `nunca`.
- `fefo`: `obligatorio` \| `sugerido` \| `apagado`.
- `diasAlertaVencimiento`: por defecto 30.
- `brosDanAltas`: interruptor, apagado de fábrica. Si está apagado, un Bro no crea productos
  ni ubicaciones; lo que modifica le queda al admin como aviso.
- `permiteStockNegativo`: siempre `false`, queda escrito para que nadie lo discuta dos veces.
- `modulos`: qué partes de la plataforma existen en esta instalación.

```
modulos: {
  importaciones: true,   // control de cargas a llegar
  conteos:       true,
  tareas:        true,
  lotes:         false,  // lote y vencimiento. Hay empresas que no los usan
  pedidos:       false,  // el módulo de salida, apagado de fábrica
  precios:       false   // sólo si el módulo de pedidos lleva importes
}
```

**Un módulo apagado no existe**: no aparece en la navegación, no se crean sus colecciones y
no se le muestra al cliente el hueco de una función que no compró. Es la palanca con la que se
arma cada clon y, el día que haya planes, la palanca con la que se arman los planes.

### `empresas/{e}/miembros/{miembroId}` — **la persona**
El id es estable y legible: `bro-2`, `admin-1`, `vend-3`. **No es el uid**, justamente para que
cambiar de celular no invente un empleado.

| campo | tipo | para qué |
|---|---|---|
| `uids` | array de string | todos los usuarios de Firebase de esta persona. Al volver a entrar por el mismo QR, el uid nuevo se suma acá |
| `rol` | `admin` \| `bro` \| `vendedor` | **tres oficios distintos, no tres rangos.** El admin manda, el Bro hace, el vendedor vende. Ver el módulo de pedidos |
| `numeroBro` | number \| null | Bro 1, Bro 2, Bro 3. **Nunca se reusa**: si el Bro 2 se va, el que entra es el Bro 4, porque reusar el número haría que los movimientos viejos aparezcan firmados por quien llegó después |
| `nombre` | string | con el que se firma |
| `activo` | bool | dar de baja no borra nada |
| `alta`, `baja` | timestamp | |
| `permisos` | mapa | excepciones puntuales por persona, sobre lo que da el rol |

### `invitaciones/{codigo}` *(colección raíz, no cuelga de la empresa)*
El QR de alta. Tiene que vivir en la raíz porque quien lo lee todavía no está autenticado
y por lo tanto no es miembro de ninguna empresa.

| campo | tipo | para qué |
|---|---|---|
| `empresaId`, `depositoId` | string | a dónde entra |
| `rol` | `bro` | |
| `miembroId`, `numeroBro` | string / number | **a qué persona corresponde.** El admin ya asignó el número al dar el alta; el QR sólo lo conecta |
| `nombre` | string | el nombre con el que el admin lo dio de alta |
| `miembroUid` | string \| null | se completa con el uid que entró por este QR |
| `reutilizable` | bool | **true.** Ver abajo |
| `revocada` | bool | el admin lo corta cuando quiere |
| `usos`, `ultimoUso` | number / timestamp | para que el admin vea si se usó y cuándo |
| `expira` | timestamp \| null | |
| `creadaPor` | uid | |

El QR lleva una dirección web, no un código para tipear: el Bro apunta con **la cámara del
celular**, el navegador abre la app ya dado de alta y no instala ni escribe nada antes.
Es lo que importa cuando eso pasa parado en un pasillo.

#### Con qué identidad entra un Bro — decisión de Martín del 2026-12-30

**Sin mail.** El QR abre una **sesión anónima de Firebase** y ese uid queda atado al miembro,
o sea a su número de Bro. El operario no necesita casilla —la mayoría no tiene mail de la
empresa—, no hay contraseña que olvidar, y el alta se hace de parado en el pasillo.

Tres consecuencias que el modelo tiene que sostener:

1. **El QR es por persona, reutilizable, y NO se entrega: vive en la pantalla del admin.**
   Decisión de Martín del 2026-12-30. No se imprime, no se manda por WhatsApp y no se pega en
   ningún lado: el Bro lo escanea de la pantalla de la PC del admin, parado ahí. Si cambia de
   terminal, vuelve y lo escanea de nuevo. Por eso `reutilizable`, y por eso `revocada`, que es
   la forma de cortarlo el día que esa persona se va.

   Eso resuelve de raíz la única contracara que tenía entrar sin mail: el QR nunca circula, así
   que no hay forma de que alguien entre como ese Bro sin estar físicamente frente a la PC del
   que lo dio de alta. **La presencia hace de contraseña**, y es una contraseña que no se olvida
   ni se anota en un papel pegado al monitor.
2. **Una sesión anónima nueva es una persona nueva para Firebase, pero no para la plataforma.**
   Al volver a entrar por el mismo QR, el uid nuevo se agrega al miembro que ya existe. El
   número de Bro no cambia, y los movimientos viejos siguen firmados por el mismo número.
   Si no fuera así, cada cambio de celular inventaría un empleado.
3. **La firma de un movimiento guarda el número de Bro y el nombre, no sólo el uid.** El uid
   puede ser nuevo; la persona es la misma.

Y lo que protege de verdad, además de eso, es que un Bro **no puede mandar tareas, ni cambiar el
plan, ni tocar los maestros si el interruptor está apagado**: eso lo niegan las reglas de
Firestore, no la pantalla.

### `empresas/{e}/depositos/{depositoId}`
Una empresa puede tener más de un depósito, y la mercadería no se mezcla entre ellos.

| campo | tipo |
|---|---|
| `nombre`, `direccion` | string |
| `activo` | bool |

---

## 2. Maestros

### `empresas/{e}/productos/{sku}`
**El id del documento es el SKU.** No se toca nunca, porque es la llave con la que lo nombran
todas las existencias y todos los movimientos. Si hay que cambiarlo, se da de baja y se crea otro.

| campo | tipo | para qué |
|---|---|---|
| `sku` | string | repetido adentro para poder exportarlo |
| `descripcion` | string | |
| `unidadBase` | `UN` \| `KG` \| `LT` \| `MT` | **en qué unidad se guarda el stock**. Todo lo demás convierte a ésta |
| `presentaciones` | array | ver abajo |
| `barcodes` | array de string | los códigos que apuntan a este producto (el índice real está en otra colección) |
| `imagen` | string | ruta en Storage, o `null` |
| `controlaLote` | bool | si es `true`, no se puede recibir ni ubicar sin lote |
| `controlaVencimiento` | bool | habilita FEFO y las alertas |
| `diasAlertaVencimiento` | number \| null | si es `null`, usa el de la empresa |
| `abc` | `A` \| `B` \| `C` \| null | se calcula solo con los movimientos; manda el conteo cíclico |
| `peso`, `volumen` | number \| null | para los topes de la ubicación |
| `stockMinimo` | number \| null | alerta de reposición |
| `precio` | number \| null | **precio simple de venta, sin IVA.** Sólo con `config.modulos.precios` prendido |
| `moneda` | `UYU` \| `USD` | una sola por empresa, elegida en `config` |
| `precioActualizado` | timestamp \| null | para que se vea cuándo se tocó por última vez |
| `activo` | bool | dar de baja nunca borra: hay movimientos viejos que lo nombran |

**`presentaciones`** es lo que resuelve el tipo de unidad y su conversión:

```
presentaciones: [
  { nombre: "Unidad",  barcode: "7730123456789", unidades: 1,  esBase: true },
  { nombre: "Caja x12", barcode: "17730123456786", unidades: 12 },
  { nombre: "Pallet",   barcode: null,             unidades: 480 }
]
```

Por qué así y no un solo campo `porUnidad`: en logística el mismo producto entra por caja,
se guarda por pallet y sale por unidad, y cada presentación tiene **su propio código de barras**
(el EAN-13 de la unidad y el DUN-14 de la caja son códigos distintos). Si el Bro escanea el
código de la caja, la app tiene que sumar 12, no 1. Ese es el error de conteo más caro que
existe en un depósito y se evita acá, en el maestro.

Si no se sabe cuántas unidades trae una presentación, el campo queda vacío: **`null` no es cero,
es "no me lo dijeron"**, y ahí la app muestra bultos y se calla la boca.

### `empresas/{e}/barcodes/{codigo}`
El id del documento **es el código escaneado**. Es la colección más importante de la operativa
diaria: un escaneo es **una sola lectura** y no una búsqueda.

| campo | tipo |
|---|---|
| `tipo` | `producto` \| `ubicacion` \| `pallet` \| `lote` |
| `ref` | string (el sku, el código de ubicación, el id de pallet) |
| `unidades` | number \| null (si es el código de una presentación, cuántas unidades base vale) |
| `creadoPor`, `creado` | |

Como el código es el id, **la base misma garantiza que tenga un solo dueño**: no hay forma de
que el mismo código quede apuntando a un producto y a una ubicación. Si se intenta, la app
dice de quién es, con nombre, en vez de pisarlo.

Los guiones de un código se sacan **sólo si lo que queda son puros números**: así un EAN tipeado
con guiones encuentra al producto, pero `P-04812` o `MUELLE-1` conservan el suyo.

### `empresas/{e}/ubicaciones/{codigo}`
El id es el código de la ubicación, tal como el usuario lo escribe (`03-12-B-02`, `1C2`,
`MUELLE 1`, `CÁMARA`). **El formato lo pone el usuario y la app no lo discute**: si el encargado
dice que ese lugar existe, existe, porque él está parado ahí y la app no. Lo único que se
rechaza es un nombre de más de 24 caracteres, porque no entra en una etiqueta, y uno sin una
sola letra ni número.

| campo | tipo | para qué |
|---|---|---|
| `zona` | string | Recepción, Almacén, Picking, Cámara, Despacho, Cuarentena |
| `pasillo`, `modulo`, `nivel`, `hueco` | string / number | las partes, cuando la ubicación es un rack. **El nivel se cuenta de abajo hacia arriba y el 0 es el piso**, para poder sumar niveles arriba sin renumerar nada |
| `lado` | `par` \| `impar` \| `A` \| `B` \| null | izquierda y derecha del pasillo |
| `tipo` | `rack` \| `piso` \| `muelle` \| `picking` \| `cuarentena` \| `transito` \| `nombrada` | cambia las reglas: a una de `transito` se puede mandar mercadería sin pallet, a una de `cuarentena` no se le hace picking |
| `capacidadPallets` | number | **cuántos pallets entran en ese hueco** (1 en un rack selectivo, 2 o 3 en doble profundidad, muchos en una zona de piso) |
| `ocupados` | number | contador que se mueve con incrementos, nunca escrito a mano |
| `estado` | `activa` \| `bloqueada` | una ubicación rota, en reparación o con una gotera no recibe mercadería y la app lo dice |
| `secuenciaPicking` | number | **el orden en que se recorre el depósito**. Es lo que hace que una lista de preparación no te mande a ir y volver tres veces por el mismo pasillo. Sin esto, el picking existe pero camina el doble |
| `pesoMax`, `alturaMax` | number \| null | los niveles altos de un rack no aguantan lo mismo que el piso |
| `permiteMezclaSku` | bool | en una ubicación de picking, sí; en una de almacén, normalmente no |
| `permiteMezclaLote` | bool | mezclar lotes en un hueco es lo que arruina la trazabilidad |

Las ubicaciones **vacías también se cargan y se guardan**, porque son las que dicen dónde hay lugar.
Un maestro que sólo trae las ocupadas no sirve para ubicar nada.

### `empresas/{e}/lotes/{loteId}` — **sólo con `modulos.lotes` prendido**

> **Advertencia de Martín, 2026-12-30: hay empresas que no usan lotes, y nada se ata a esto.**
> Con el módulo apagado, la colección no existe, no hay una sola pantalla que pida un lote, la
> columna no aparece en ninguna planilla modelo, el FEFO no se ofrece y la palabra «lote» no se
> escribe en ningún lado. Las existencias llevan `SIN-LOTE` y la plataforma se comporta como si
> el concepto no existiera. Un cliente de ferretería no tiene por qué enterarse de que esto está.
>
> Y con el módulo prendido sigue mandando `producto.controlaLote`, que es por producto: una misma
> empresa puede llevar lote en los alimentos y no en los descartables.

Cuando se usa, el lote es una entidad propia y no un texto adentro del pallet. Es lo único que
permite FEFO y responder "este lote, ¿dónde está y a quién se lo mandamos" el día de un retiro
de producto.

| campo | tipo | para qué |
|---|---|---|
| `sku` | string | |
| `codigo` | string | el número de lote del fabricante |
| `vencimiento` | date \| null | **la fecha que manda el FEFO** |
| `fabricacion` | date \| null | |
| `proveedor` | string \| null | |
| `importacionId` | string \| null | en qué embarque entró |
| `estado` | `liberado` \| `cuarentena` \| `bloqueado` \| `vencido` | mercadería que está pero no se puede usar. Un depósito real tiene bastante |
| `creado`, `creadoPor` | | |

`loteId` se arma como `{sku}__{codigo}` normalizado, así que el mismo lote del mismo producto
no se puede cargar dos veces por un espacio de más.

---

## 3. Pallets y existencias

### `empresas/{e}/pallets/{palletId}`
El pallet es la unidad de manejo: una etiqueta que agrupa mercadería y se mueve entera.

| campo | tipo | para qué |
|---|---|---|
| `codigo` | string | lo que dice la etiqueta. Máximo 24 caracteres |
| `ubicacion` | string \| null | dónde está. `null` = armado y todavía sin ubicar |
| `estado` | `abierto` \| `cerrado` \| `liberado` | abierto admite que le sumen; cerrado es una estiba terminada; liberado es la tarima vacía |
| `tipoTarima` | `chep` \| `blanco` \| `propio` \| null | |
| `armadoPor`, `armadoEl` | | **quién armó y cuándo** |
| `cerradoEl`, `desarmadoPor`, `desarmadoEl` | | |
| `importacionId` | string \| null | de qué carga salió |
| `alturaCm`, `pesoKg` | number \| null | contra los topes de la ubicación |
| `bultos`, `unidades` | number | resúmenes para no tener que leer las existencias al pintar una lista. Se mueven con incrementos |

### `empresas/{e}/existencias/{id}` — **el corazón del modelo**

Una existencia es *tanta cantidad de un producto, de un lote, en una ubicación, dentro de un pallet*.
El id se arma con esas cuatro cosas:

```
id = `${ubicacion}__${palletId}__${sku}__${loteId}`
```

`loteId` tiene tres formas posibles, y ninguna obliga al cliente a usar lotes:

| forma | cuándo | ejemplo |
|---|---|---|
| un lote real | el producto controla lote | `AZU-001__L-2411` |
| `SIN-LOTE` | **el módulo de lotes está apagado, o el producto no controla lote** | `SIN-LOTE` |
| un lote implícito por fecha | el producto controla vencimiento pero no lote | `AZU-001__V-20270315` |

El tercero existe porque en distribución es muy común querer la fecha de vencimiento sin llevar
el número de lote del fabricante. Se resuelve ahí, sin pedirle al cliente un dato que no tiene:
la fecha misma hace de lote y el FEFO funciona igual.

```
```

| campo | tipo |
|---|---|
| `depositoId`, `ubicacion`, `palletId`, `sku`, `loteId` | string (repetidos para poder filtrar) |
| `cantidad` | number — **siempre en la unidad base del producto** |
| `bultos` | number — cuántos bultos de la presentación con que se cargó |
| `estado` | `disponible` \| `reservado` \| `cuarentena` \| `bloqueado` |
| `reservado` | number — comprometido por un pedido, todavía en el hueco |
| `vencimiento` | date \| null — **copiado del lote a propósito**, para poder pedir FEFO con una sola consulta |
| `actualizado` | timestamp |

Por qué un documento por combinación y no una lista adentro del pallet:

- **Un producto puede estar en muchas ubicaciones** y una consulta por SKU tiene que ser barata.
- **Un pallet puede tener varios productos y varios lotes**, que era el caso que rompía el conteo
  en Bro° (el total daba bien con dos diferencias adentro).
- **Dos Bros tocando el mismo pallet no se pisan**, porque cada uno escribe el documento de su
  propia línea, no el pallet entero.
- `cantidad` se mueve **siempre con `FieldValue.increment()`**, que es conmutativo y además
  **funciona con el celular sin señal**: Firestore lo encola y lo aplica al llegar, sin importar
  en qué orden lleguen los de los demás. Una transacción, en cambio, no funciona offline.
  Esta sola decisión es la que hace que la app ande en el fondo del depósito.

El documento se borra cuando `cantidad` llega a cero. El rastro no se pierde: está en movimientos.

### `empresas/{e}/movimientos/{movId}` — **el libro**
Append-only. **Nunca se modifica ni se borra, y las reglas de Firestore lo impiden.**
El stock es el saldo de este libro; si alguna vez las existencias y el libro no coinciden,
**manda el libro** y las existencias se recalculan.

| campo | tipo | para qué |
|---|---|---|
| `tipo` | ver abajo | |
| `sku`, `loteId` | string | |
| `cantidad` | number | en unidad base, con signo según el tipo |
| `presentacion`, `bultos` | | con qué se contó, para poder auditarlo |
| `desde` | `{ deposito, ubicacion, pallet }` \| null | |
| `hacia` | `{ deposito, ubicacion, pallet }` \| null | |
| `motivo` | string \| null | **obligatorio en los ajustes** |
| `quien` | `{ uid, nombre, numeroBro }` | **la persona, no el aparato** |
| `aparato` | string | al lado de la persona, no en su lugar |
| `cuando` | timestamp | |
| `ref` | `{ tareaId, importacionId, conteoId, pedidoId }` | contra qué documento se hizo |
| `clave` | string | **clave de idempotencia** generada en el teléfono. Si el mismo movimiento se sube dos veces porque la señal se cortó, el segundo se descarta en vez de duplicar el stock |

Tipos de movimiento, que son los verbos del depósito:

| tipo | qué hace con el stock | de dónde sale |
|---|---|---|
| `recepcion` | suma | se cerró una línea de importación y se decidió ingresar |
| `ubicacion` | mueve | el Bro puso el pallet en un hueco |
| `traslado` | mueve | cambio de ubicación de un pallet o de parte de él |
| `armado` | mueve | se subió mercadería a un pallet |
| `desarme` | mueve o resta | se bajó mercadería, entera o parcial |
| `picking` | mueve | se sacó para un pedido |
| `despacho` | resta | salió del depósito |
| `ajuste` | suma o resta | **el único donde el stock cambia sin que entre ni salga mercadería**, o sea donde se tapa un faltante. Por eso exige motivo y queda más firmado que ninguno |
| `conteo` | no toca nada | deja constancia de lo contado; el ajuste que surja es un movimiento aparte |

El ajuste pide motivo de un toque entre seis — **Rotura, Faltante, Sobrante, Error al cargar,
Mal etiquetado, Otro** — y sólo *Otro* abre un campo para escribir. Eso se contesta con guantes
y de parado: si el único camino fuera tipear, el encargado pondría un punto y seguiría.

---

## 4. Procesos

### `empresas/{e}/importaciones/{impId}`
La carga que va a llegar. El admin la anota antes de que llegue el camión y se la manda a un Bro.

| campo | tipo |
|---|---|
| `tipo` | `importacion` \| `compra local` \| `devolucion` \| `transferencia` |
| `proveedor` | string |
| `referencia` | `{ remito, factura, embarque, contenedor, buque, bl }` |
| `eta`, `llegada` | timestamp |
| `estado` | `anunciada` \| `en control` \| `cerrada ok` \| `cerrada con diferencias` \| `ingresada` |
| `ingresadaPor`, `ingresadaEl` | **quién aprobó el ingreso al stock y cuándo.** Ver abajo |
| `asignadaA` | numeroBro \| null |
| `creadaPor`, `cerradaPor` | |
| `incoterm` | string \| null |

#### `.../importaciones/{impId}/lineas/{lineaId}`

| campo | tipo |
|---|---|
| `sku`, `descripcionProveedor` | |
| `loteEsperado`, `vencimientoEsperado` | |
| `cantidadEsperada`, `presentacion` | |
| `cantidadContada`, `contadaPor`, `contadaEl` | |
| `diferencia` | number (calculada al cerrar) |
| `observacion` | string |
| `cerrada` | bool |

Tres consecuencias de diseño que no son caprichos:

1. **Controlar no es ingresar.** El control compara lo que llegó contra lo que el proveedor dijo
   que mandaba, deja la diferencia firmada y **no toca el stock**. Si la mercadería entrara sola,
   el faltante de un proveedor se volvería stock de la empresa sin que nadie lo mirara.
   **El ingreso es un segundo acto y lo aprueba el admin** — decisión de Martín del 2026-12-30.
   El Bro controla y cierra; el stock se mueve recién cuando el admin lo aprueba desde la PC, y
   ahí queda firmado en `ingresadaPor`. El motivo es el mismo por el que existe la separación:
   el que recibe la mercadería no puede ser el único que decide que lo que falta ya es problema
   de la empresa.
2. **No se muestra lo esperado hasta que se escribe lo contado.** Acá el conteo a ciegas importa
   más que en el inventario, porque hay un proveedor a quien reclamarle.
3. **Se guarda de a una línea**, porque en una descarga interrumpen, y **no deja cerrar con una
   línea sin contar**.

### `empresas/{e}/conteos/{conteoId}`
El inventario como sesión: alguien lo empieza, sobre un alcance elegido, y se puede pausar.

| campo | tipo | para qué |
|---|---|---|
| `alcance` | `deposito` \| `zona` \| `pasillo` \| `ubicaciones` \| `productos` \| `listado` \| `abc` | el punto 5 de tu lista entero |
| `alcanceRef` | array | las zonas, pasillos, ubicaciones o SKU elegidos, o el listado importado |
| `modo` | `ciego` \| `abierto` | |
| `estado` | `abierto` \| `pausado` \| `cerrado` | |
| `asignadoA` | array de numeroBro | varios Bros contando la misma sesión |
| `iniciadoPor`, `cerradoPor` | | |
| `contadas` | number | para mostrar el avance sin leer las líneas |

| `frenado` | bool | el conteo congeló su alcance mientras dura |

**EL CONGELAMIENTO EXISTE, PERO VIENE APAGADO, Y NO ES LO QUE PROTEGE AL QUE CONTÓ BIEN.**

Lo que protege es otra cosa, que anda siempre y no para el depósito:

1. **La foto se saca al contar, no al abrir.** Lo esperado de una línea es lo que el sistema
   decía en el instante en que se escribió lo contado. (Sin señal, si la existencia no está en
   el teléfono, se compara contra la foto de apertura y la línea queda marcada diciéndolo.)
2. **Una línea que se movió después de contada no se ajusta.** Al ajustar se mira el stock otra
   vez: si no es el mismo que cuando se contó, alguien tocó esa posición, la plataforma lo dice
   y pide recontarla. No hace falta leer el libro ni un índice nuevo: si el número cambió, se
   movió.

Encima de eso, **el encargado puede tildar "frenar los movimientos" al abrir un conteo**, y
entonces frena de verdad: lo que decide es la regla de Firestore, no la pantalla. Se anota en
`empresas/{e}/estado/congelado` (`activo`, `conteoId`, `todo`, `ubicaciones`) y las reglas
rechazan cualquier movimiento o existencia que toque una posición de esa lista. El celular lo
avisa antes, para que nadie cargue veinte cajas y se entere al final.

**EL PRECIO ESTÁ A LA VISTA:** para que el freno frene hay que leer ese documento en cada
movimiento, siempre, esté prendido o apagado, porque leerlo es la única manera de saberlo. Es
una lectura más por movimiento. Se paga porque la alternativa es un candado que no cierra.

Se congela mientras se **cuenta**, no mientras se decide: pausar el conteo suelta el depósito,
reanudarlo lo vuelve a frenar, y terminar de contar lo suelta solo. Eso último lo puede hacer
el Bro, porque el que termina de contar suele ser él: la regla lo deja apagar el freno (y nada
más que eso) de un conteo que ya esté cerrado, y un conteo no se cierra con una línea sin
contar.

#### `.../conteos/{conteoId}/lineas/{lineaId}`

| campo | tipo |
|---|---|
| `ubicacion`, `palletId`, `sku`, `loteId` | |
| `esperadoAlAbrir` | number — la foto al abrir, sólo para el informe |
| `esperado` | number \| null — **la foto al contar, que es la que manda** |
| `contado` | number \| null |
| `aparecida` | bool — mercadería que estaba en el estante y no en la lista |
| `movida` | bool — alguien la tocó después de contarla, así que no se ajusta |
| `diferencia` | number |
| `contadoPor`, `contadoEl` | |
| `recuento` | number \| null — **el segundo conteo de las líneas con diferencia** |
| `ajustada` | bool — si se aplicó el ajuste |

Dos reglas de oficio que el modelo tiene que sostener:

- **El conteo reconcilia por SKU y por lote, no por total.** Un pallet mixto da bien el total
  con dos diferencias adentro, y es el error más caro de todos porque pasa inadvertido.
- **Una diferencia se recuenta antes de ajustar.** La mitad de las diferencias son de conteo,
  no de stock. El ajuste nunca es automático: la app no toca el inventario sola.

### Lo que quedó andando de los conteos

El inventario como sesión: el encargado elige el alcance, el piso cuenta caminando y las
diferencias se resuelven de a una. Seis alcances: todo el depósito, zonas, posiciones elegidas,
productos elegidos, un listado que se sube en CSV, y ABC.

1. **El ABC se calcula por movimiento, no por plata.** Un producto barato que sale todos los
   días se descuadra mucho más que uno caro que sale una vez por mes. A es el 20% con más
   movimientos, B el 30% que sigue, C el resto. Para eso sirve de verdad: los que más se mueven
   se cuentan seguido y los que duermen, una vez al año.

2. **El conteo se camina por posición, no por producto.** Nadie recorre un depósito en orden
   alfabético de SKU. La pantalla del celular agrupa por posición y dice cuántas líneas faltan
   en cada una.

3. **Lo que apareció también se cuenta.** Un conteo que sólo recorre lo que el sistema dice que
   hay nunca encuentra la mercadería de más, y esa es la mitad del valor de caminar el
   depósito: lo que falta se nota solo el día que se va a buscar, lo que sobra no se nota
   nunca. El Bro suma la línea desde el celular y nace con esperado cero.

4. **Antes de empezar se dice cuántas líneas son.** Contar 900 no es lo mismo que contar 12, y
   eso se decide antes de mandar a alguien a caminar.

5. **Contar no mueve un solo bulto**, y hay una prueba que cuenta los movimientos antes y
   después. El ajuste es un segundo acto que aprueba el admin, escribe un movimiento de ajuste
   con su motivo (Faltante o Sobrante), queda firmado y dice de qué inventario salió.

6. **Una diferencia se recuenta antes de ajustar**, y el recuento se pide sin soplar el número:
   si se lo decís, el segundo conteo no es un conteo, es copiar. Las reglas sostienen el
   reparto: un Bro cuenta y cierra, pero no puede marcar una línea como ajustada ni dejar el
   inventario en "ajustado", y eso está probado con su token, por fuera de la app.

**Y UNA QUE APARECIÓ CONSTRUYENDO, que vale para cualquier pantalla que liste algo:** una lista
vacía sin señal NO es una lista vacía. Firestore contesta con lo que el teléfono tiene
guardado, y de una colección que nunca leyó eso es nada; pero "nada" en un inventario se lee
como "ya está todo contado". Ahora, si la respuesta vino de la cache y vino vacía, la pantalla
dice que ese inventario todavía no se bajó a ese celular y que hay que abrirlo una vez con
señal.

### `empresas/{e}/tareas/{tareaId}`
Lo que la empresa le manda a una persona.

| campo | tipo |
|---|---|
| `tipo` | `contar` \| `mover` \| `cargar` \| `armar` \| `controlar carga` \| `preparar pedido` \| `revisar` |
| `paraBro` | numeroBro \| null (sin dueño la ve cualquiera, a propósito) |
| `ref` | a qué apunta: pallet, ubicación, producto, importación, pedido, conteo |
| `instruccion` | string |
| `vence` | timestamp \| null |
| `estado` | `pendiente` \| `en curso` \| `cerrada` \| `cancelada` |
| `creadaPor`, `cerradaPor`, `cerradaEl` | |
| `cerradaCon` | `trabajo` \| `mano` |

**La tarea se cierra con el trabajo, no con un tilde.** Cuando el movimiento que la cumple se
escribe, la tarea se cierra sola y firmada por quien la hizo. Un tilde aparte sería una segunda
verdad sobre lo mismo, y el primero que cuenta sin tildar deja al jefe mirando como pendiente
algo ya hecho. Sólo las de `revisar` se marcan a mano, porque revisar no deja rastro en el stock.

Y **mandar la tarea es dar el permiso**: si no, el jefe manda "armá el pallet P-900" y al Bro le
salta que las altas las hace el admin. La orden vale sólo para lo que dice y para quien se la mandaron.

### `empresas/{e}/contadores/{nombre}`
Numeradores que tienen que ser únicos: `numeroBro`, `numeroPallet`, `numeroConteo`.
Se mueven dentro de una transacción. Son los únicos lugares del modelo donde hace falta una
transacción, y están todos del lado del admin, que siempre tiene señal.

### `empresas/{e}/avisos/{avisoId}`
Lo que el admin tiene que ver arriba del tablero: un Bro modificó un producto, una carga cerró
con diferencias, un ajuste grande, un lote que vence. Es la bandeja del jefe, no un log.

---

## 4 bis. Módulo de pedidos — la salida

**Decisión de Martín del 2026-12-30: el módulo existe, pero va aparte y se puede apagar**, porque
cuánto se usa depende de cada cliente, y porque se lo puede dar a un vendedor sin abrirle el
resto de la plataforma. Vive detrás de `config.modulos.pedidos`. Con el módulo apagado, la
plataforma entera se comporta exactamente igual que sin él: `reservado` queda en cero y no hay
una sola pantalla que cambie. Eso es lo que lo hace seguro de apagar.

### `empresas/{e}/clientes/{clienteId}`
Si hay pedidos, hace falta a quién se le venden. Es un maestro chico y se carga igual que los
otros, por planilla con archivo modelo.

| campo | tipo | para qué |
|---|---|---|
| `nombre`, `rut` | string | |
| `direcciones` | array | **un cliente entrega en más de un lado**: la sucursal, el depósito, la obra |
| `contacto` | `{ nombre, telefono, mail }` | |
| `vendedorUid` | string \| null | quién lo atiende |
| `condiciones` | `{ diasEntrega, horarioRecepcion, observacion }` | el dato que evita el camión que llega y no lo reciben |
| `activo` | bool | |

### `empresas/{e}/pedidos/{pedidoId}`

| campo | tipo | para qué |
|---|---|---|
| `numero` | number | del contador, para nombrarlo por teléfono |
| `clienteId`, `direccionEntrega` | | |
| `referencia` | string | la orden de compra del cliente |
| `estado` | ver abajo | |
| `fechaPedido`, `fechaEntrega` | date | |
| `prioridad` | `normal` \| `urgente` | ordena la cola de preparación |
| `creadoPor` | `{ uid, nombre, rol }` | **un pedido sabe si lo creó el admin o el vendedor** |
| `asignadoA` | numeroBro \| null | quién lo prepara |
| `preparadoEl`, `despachadoEl` | timestamp | |
| `transporte` | `{ empresa, chofer, matricula }` \| null | |
| `observacion` | string | |
| `importe` | number \| null | sólo si `config.modulos.precios` está prendido |

#### `.../pedidos/{pedidoId}/lineas/{lineaId}`

| campo | tipo |
|---|---|
| `sku`, `presentacion` | |
| `cantidadPedida` | number (en unidad base) |
| `cantidadPreparada` | number |
| `faltante` | number — lo que no había, con su motivo |
| `sugerencias` | array de `{ loteId, ubicacion, cantidad }` — **lo que la plataforma propone sacar** |
| `tomado` | array de `{ loteId, ubicacion, palletId, cantidad }` — lo que el Bro sacó de verdad |
| `precio`, `importe` | number \| null — **el precio se copia acá al confirmar el pedido y después no se mueve** |

### Los cinco estados, y quién puede tocar qué en cada uno

| estado | quién lo mueve | se puede editar |
|---|---|---|
| `borrador` | vendedor o admin | **sí, entero.** Todavía no existe para el depósito |
| `confirmado` | vendedor o admin | sí: el stock todavía no se reservó |
| `en preparación` | admin o el Bro al empezar | **sólo el admin, y queda registrado.** El Bro ya caminó |
| `preparado` | el Bro, al terminar | no. Se cancela y se rehace |
| `despachado` | admin | no, nunca. Ya salió a la calle |

La regla de fondo es una sola y es de oficio: **un pedido se edita libremente hasta que alguien
empieza a caminar el depósito.** Después de eso, cada cambio es un viaje más de una persona, así
que lo autoriza el admin y queda firmado. Si no, el vendedor agrega una línea a las cuatro de la
tarde y el Bro se entera cuando ya cerró el camión.

### La reserva, que es la razón de ser del campo `reservado`

Al confirmar un pedido **no se reserva nada**. La reserva se hace cuando el pedido pasa a
preparación: se incrementa `reservado` en las existencias que se van a tocar. A partir de ahí:

```
disponible = cantidad − reservado
```

**Ese es el único número que ve un vendedor.** Nunca el total. Es lo que evita que dos vendedores
vendan el mismo pallet un viernes a la tarde, que es el problema más común y más caro de toda la
salida de mercadería. Al despachar, el movimiento resta `cantidad` y libera `reservado` a la vez.

### La preparación, que es donde el maestro de ubicaciones rinde

La plataforma arma las sugerencias de cada línea con tres criterios, en este orden:

1. **FEFO**: primero el lote que vence antes, y sólo entre los `disponible` y `liberado`.
2. **Pallet entero antes que suelto**: si el pedido se lleva un pallet completo, se saca completo
   y no se abre uno nuevo. Abrir un pallet para sacar dos cajas crea una ubicación de picking
   que nadie pidió.
3. **Secuencia de recorrido**: las líneas se ordenan por `secuenciaPicking`, así que el recorrido
   es una sola pasada. Sin esto el picking existe pero el Bro camina el doble.

El Bro puede no estar de acuerdo con la sugerencia, y tiene razón más veces de las que uno cree:
el pallet sugerido puede estar atrás de otro. Entonces **escanea lo que realmente sacó**, eso va a
`tomado`, y si el lote no es el sugerido la plataforma lo acepta y lo deja anotado en vez de
discutirle. Lo que no acepta nunca es sacar de un lote `bloqueado` o `vencido`.

### Los precios, con el criterio que eligió Martín el 2026-12-30

**Precio simple, y nada más que eso.** Un precio por producto en el maestro, el importe en la
línea del pedido, y el total del pedido. Sin listas de precios por cliente, sin descuentos, sin
moneda por línea, sin IVA discriminado y sin facturación. Todo eso es un ERP y no es lo que vendés;
el día que un cliente lo pida, se integra con el sistema que ya tiene.

Tres detalles del modelo que no son caprichos:

1. **El precio se congela en la línea al confirmar el pedido.** Se copia de `producto.precio` y
   después no se mueve nunca. Si no, el día que el admin actualiza la lista, los pedidos de la
   semana pasada cambian de importe solos y el vendedor queda contestando por un número que él
   nunca dijo.
2. **El precio lo edita sólo el admin.** El vendedor lo ve y lo usa, no lo escribe. Si no, el
   descuento se hace en el campo del precio y nadie se entera.
3. **El precio es sin IVA, y está escrito en la pantalla.** Un número que no dice si lleva impuesto
   adentro es un número que alguien va a leer al revés.

La moneda es una sola por empresa, en `config.moneda`. Mezclar monedas en el mismo depósito es el
tipo de cosa que parece gratis al diseñarla y después aparece en cada total de cada pantalla.

### Qué ve un vendedor, y qué no

Esto es lo que hace que el módulo se pueda entregar a alguien de afuera del depósito:

- **Ve**: sus clientes, sus pedidos, el estado de cada uno, el **disponible** por producto y el precio.
- **No ve**: ubicaciones, pallets, lotes, conteos, ajustes, trazabilidad, puntajes ni el equipo.
- **No escribe** una sola existencia ni un solo movimiento. Un vendedor no puede tocar el stock,
  ni siquiera por error, porque las reglas de Firestore no se lo permiten.

Dicho de frente: un vendedor que ve el inventario completo de un depósito termina prometiendo
mercadería que está bloqueada o comprometida. Mostrarle sólo el disponible no es desconfianza,
es lo que hace que su promesa se pueda cumplir.

---

## 5. Lo que se calcula y no se guarda

Nada de esto es una colección, y conviene que nunca lo sea, porque un dato guardado que se
calcula mal en algún lado se vuelve dos verdades:

- **Stock por producto**: suma de las existencias de ese SKU.
- **Puntaje de una persona**: suma de lo que la app paga por cada movimiento firmado por ella.
  Lo que no está firmado va junto en una fila "sin firmar", no se reparte.
- **Posiciones libres**: ubicaciones donde `ocupados < capacidadPallets` y `estado = activa`.
- **FEFO**: existencias de ese SKU ordenadas por `vencimiento`, estado `disponible`.
- **Disponible para vender**: `cantidad − reservado`, de las existencias en estado
  `disponible` y con el lote `liberado`. Es el único número que ve un vendedor.
- **Por vencer**: existencias con `vencimiento` dentro de los días de alerta.
- **ABC**: los SKU ordenados por cantidad de movimientos de los últimos 90 días.

---

## 6. Índices que hay que crear en Firestore

Sin estos, las consultas de la operativa diaria fallan en producción aunque anden en el emulador:

1. `existencias`: `sku` + `estado` + `vencimiento` → FEFO.
2. `existencias`: `ubicacion` + `sku` → qué hay en un hueco.
3. `existencias`: `palletId` → el contenido de un pallet.
4. `existencias`: `estado` + `vencimiento` → lo que está por vencer.
5. `movimientos`: `cuando` desc → el libro.
6. `movimientos`: `quien.uid` + `cuando` desc → el puntaje y la trazabilidad por persona.
7. `movimientos`: `sku` + `cuando` desc → la historia de un producto.
8. `movimientos`: `loteId` + `cuando` desc → **el retiro de producto**.
9. `ubicaciones`: `zona` + `secuenciaPicking` → el recorrido.
10. `tareas`: `paraBro` + `estado` + `vence` → el turno del Bro.
11. `pedidos`: `estado` + `fechaEntrega` → la cola de preparación *(sólo con el módulo prendido)*.
12. `pedidos`: `creadoPor.uid` + `fechaPedido` desc → los pedidos de un vendedor.

---

## 7. Reglas de seguridad, en una frase cada una

- **Leer** cualquier cosa de `empresas/{e}`: sólo si existe `usuarios/{uid}`, apunta a esa empresa
  y está activo.
- **Escribir maestros** (productos, ubicaciones, lotes): sólo `admin`, salvo que `config.brosDanAltas`
  esté prendido.
- **Crear movimientos**: cualquier miembro activo. **Modificar o borrar un movimiento: nadie, nunca.**
- **Existencias**: sólo incrementos, y sólo desde una escritura que además cree su movimiento.
- **Miembros, invitaciones, plan, fecha de alta**: sólo `admin`. Un usuario no se cambia el plan.
- **Importaciones**: crea el admin, cuenta el Bro, cierra el que la tiene asignada.
- **Pedidos**: crea y edita el vendedor o el admin hasta `confirmado`; de ahí en adelante sólo el admin.
- **Un `vendedor` no escribe existencias ni movimientos, y no lee ubicaciones, pallets, lotes,
  conteos ni el equipo.** No es una pantalla que se le esconde: las reglas se lo niegan.

Dos cosas aprendidas a los golpes en Bro° y que no hay que repetir:

1. **Las reglas se prueban contra el código de la app, no contra las reglas.** Una prueba que
   recorre las mismas rutas que nombran las reglas se da la razón a sí misma: las dos pueden
   estar de acuerdo y ninguna mirar lo que el programa realmente escribe.
2. **Las reglas cierran con candado todo lo que no nombran.** Una colección que la app usa y
   las reglas no mencionan rechaza absolutamente todo, y eso se ve recién el día del cliente.

---

## 8. Orden de construcción

Deliberadamente de abajo hacia arriba. Cada paso deja algo que anda y que se puede probar;
ninguno obliga a volver sobre el anterior.

| # | Qué | Por qué va acá |
|---|---|---|
| 1 ✅ | Empresa, miembros, login del admin, alta de Bro por QR | Sin saber quién sos, nada más tiene sentido |
| 2 ✅ | Maestros: productos, ubicaciones, barcodes, con carga masiva y archivo modelo | Es el dato que todo lo demás nombra |
| 3 ✅ | Existencias y movimientos, con el libro y los incrementos | El motor. Acá se prueba offline y dos Bros a la vez |
| 4 ✅ | Pallets: armar, ubicar, mover, desarmar, etiqueta | Lo que el Bro hace todo el día |
| 5 ✅ | Importaciones y control de carga en el muelle | La puerta de entrada de la mercadería |
| 5 bis ✅ | El terminal del Bro: cámara, buscador central, pallets y cargas | El celular del depósito |
| 6 ✅ | Conteos, por los seis alcances, con recuento y ajuste firmado | Lo que vende el producto |
| 7 ✅ | Tareas y el tablero del admin en vivo | Lo que compra el que paga |
| 8 ✅ | **Módulo de pedidos**: clientes, pedidos, reserva, preparación con FEFO y recorrido, y el perfil vendedor | Va aparte y se puede apagar. Se construye último de lo funcional, pero el campo `reservado` y el módulo quedan previstos desde el paso 3 para no tocar las existencias dos veces |
| 9 | Estética por temas | Lo último, con todo funcionando |

Los lotes salieron del paso 2 porque son un módulo apagado de fábrica: entran con el paso 3,
donde la existencia los necesita, y sólo si el cliente los prendió.

### Cortar el acceso es apagar los teléfonos, no marcar un campo

`darDeBaja` marcaba `activo: false` en la persona y revocaba su invitación, y la pantalla decía
que el QR dejaba de servir. **Pero el Bro seguía trabajando con el celular que ya tenía
conectado.** Las reglas no miran a la persona en cada operación: miran `/usuarios/{uid}`, que es
una sola lectura, y ese documento quedaba encendido.

Ahora la baja apaga todos los aparatos de esa persona, uno por uno —puede tener más de uno
enganchado: el que se le rompió y el que usa hoy—, y recién después marca la persona y revoca la
invitación.

**Y hay una segunda puerta, en la regla.** El Bro dado de baja se guarda su código: lo tiene en
su propio documento y puede leerlo. Con una sesión nueva se daba de alta otra vez solo. La
pantalla revoca la invitación, sí, pero *una puerta que depende de que una pantalla se haya
acordado no es una puerta*: ahora el alta exige además que la persona siga activa en `miembros`.

Lo que **no** se hizo: que `soyDe` mire también a la persona en cada operación. Eso es una
lectura más por cada cosa que alguien toca en el depósito, todo el día, para cubrir un caso que
ya está cubierto en los dos lugares donde ocurre. El precio no vale la pena y queda escrito acá
para que nadie lo "arregle" sin saberlo.

### El código de alta vive bajo llave, y por qué eso es el corazón del QR

La pantalla del QR dice, desde el primer día: *el QR no se entrega, vive acá, y nadie puede
entrar como ese Bro sin estar físicamente adelante de la PC; la presencia hace de contraseña*.
El modelo la contradecía sin que nadie lo notara: el código estaba guardado en el documento de
la persona, dentro de `miembros`, y ese documento lo lee **cualquiera de la empresa**.

Con eso, un vendedor o cualquier otro Bro se copiaba el código de Pedro, abría una sesión nueva
y entraba **como Pedro**. Después movía mercadería firmada con el nombre de Pedro. Y la firma de
quién hizo cada cosa es lo único que esta plataforma promete que no se puede falsear.

Ahora el código vive en `miembros/{id}/privado/invitacion`, que lo lee el admin y nadie más. La
persona sigue siendo pública para los suyos —nombre, número, si está activa— y su llave no.

**No se eligió la otra salida, que era que la invitación sirva una sola vez.** El Bro que cambia
de celular necesita reconectarse, y Martín lo pidió así desde el principio: el QR queda en el
admin justamente para eso. Una invitación de un solo uso convierte cada teléfono roto en un
trámite.

### Las dos fallas que no se ven nunca, y la guarda que las agarra

Preparando la instalación en una Firebase de verdad aparecieron dos fallas que **ninguna corrida
muestra, porque no rompen nada: devuelven vacío y se callan.**

1. **Firestore deja afuera de una consulta ordenada a todo documento que no tenga ese campo.** El
   tablero pedía `orderBy('creada')` y las importaciones guardan `creadaEl`: la lista de cargas
   esperando iba a estar vacía para siempre, sin un error, sin un aviso, con cero resultados. Y
   la pantalla del equipo ordenaba los miembros por `numeroBro`, que un vendedor no tiene: lo
   borraba de la lista sin decir una palabra.
2. **El emulador se inventa los índices al vuelo y la Firebase real no.** Una consulta que mezcla
   filtros y orden pasa todas las pruebas de acá y falla recién el día de la instalación.

Las dos las vigila ahora `pruebas/probar-consultas.js`, que lee el código como texto y corre sin
emulador, sin señal y sin credenciales. La primera versión **pasó en verde la rotura a propósito**,
porque juntaba los campos de todas las colecciones en una sola bolsa y `creada` sí existe, pero en
el documento de la empresa. Ahora los campos se miran por colección. Es el mismo error de siempre:
una prueba que se da la razón sola.

Y el banco corre con una carga anunciada y un vendedor sin número de Bro, para que las dos pantallas
tengan algo que mostrar: una consulta que devuelve vacío sólo se nota si había algo que traer.

### Lo que quedó andando del paso 8: los pedidos y el vendedor

Clientes con sus direcciones y sus condiciones de entrega, pedidos con los cinco estados,
reserva al pasar a preparación, recorrido armado por FEFO + pallet entero + secuencia, el Bro
preparando desde el celular, el despacho, y la pantalla del vendedor, que es un archivo aparte
(`vendedor.html`). El módulo viene apagado de fábrica.

**Cuatro cosas salieron de construirlo, y tres son correcciones a lo que este documento decía:**

1. **EL VENDEDOR SÍ LEE LAS EXISTENCIAS, y hay que decir por qué.** Acá estaba escrito que no ve
   el depósito, y la primera corrida del banco lo dejó sin poder ni abrir su pantalla. El
   disponible es `cantidad − reservado` y **es un cálculo que no se guarda**: la única manera de
   que el vendedor sepa qué puede prometer es sumarlo él. La alternativa era escribir un total
   por producto, y un total escrito es una segunda verdad que se desincroniza con el libro el
   primer día que se corta la señal en el medio de un movimiento. Lo que sí está cerrado con
   llave: no escribe una sola existencia ni un solo movimiento, y no lee el libro, los pallets,
   los inventarios ni las tareas. Y su pantalla no le muestra una sola posición.

2. **SOLTAR LA RESERVA NO ES RESTAR LO QUE SE SACÓ.** Lo encontró el banco: la plataforma sugirió
   sacar de dos posiciones y el Bro sacó todo de una, porque la otra estaba atrás de un pallet.
   Restar a ciegas dejó la reserva **en negativo**, y una reserva negativa infla el disponible:
   el vendedor termina prometiendo mercadería que no está. Ahora se suelta la reserva **de donde
   estaba**: primero la de la posición de la que sacó y el resto se descuenta de las otras que
   este pedido tenía reservadas, en el orden del recorrido. Cada línea lleva un mapa `liberado`
   para que terminar la preparación no vuelva a soltar lo mismo dos veces.

3. **LO PREPARADO SE MUEVE A LA ZONA DE SALIDA, y de ahí no se sugiere nada.** Acá decía que el
   stock se resta recién al despachar, pero físicamente el Bro saca la mercadería del rack y la
   deja en el muelle: son dos movimientos (`picking` y después `despacho`), y el libro los tiene
   que ver los dos. Lo que está en una posición de tipo `muelle` no se le sugiere a ningún otro
   pedido, porque ya es de alguien.

4. **EL PEDIDO ELIGE UNA DIRECCIÓN DE LAS DEL CLIENTE**, y no se escribe a mano. Un cliente
   entrega en más de un lado; si la dirección fuera texto libre, el día que pidan "mandámelo a la
   otra sucursal" alguien lo escribe en observaciones y el camión termina donde no era.

### Lo que quedó andando del paso 7: las tareas y el tablero

El encargado manda una orden corta con una cosa adentro y el Bro la ve en el celular; tocarla lo
lleva al lugar donde se hace. Y el tablero de hoy es la primera pantalla al entrar: los
movimientos del día, las tareas sin hacer, las cargas esperando, los inventarios abiertos y los
huecos con algo adentro, **actualizándose solos**, sin botón de refrescar (un botón de refrescar
es una manera de avisar que lo que estás mirando puede estar viejo y no sabés cuánto).

**LA TAREA SE CIERRA CON EL TRABAJO, NO CON UN TILDE.** El motor de stock avisa cada movimiento
que escribe (`alEscribirUnMovimiento`), las tareas abiertas se siguen en vivo, y la que el
movimiento cumple se cierra sola, firmada por quien lo hizo y con el número del movimiento que
la cerró. Si la tarea era de uno y la cumplió otro que pasaba por ahí, se cierra igual y firmada
por el que trabajó: el trabajo está hecho, y el encargado ve lo que de verdad pasó. Las de
`revisar` son las únicas que se marcan a mano, porque mirar no deja rastro en el stock, y las de
contar o controlar una carga se cierran cuando ese inventario o ese control se cierran.

**MANDAR LA TAREA ES DAR EL PERMISO**, y lo sostienen las reglas, no la pantalla. Al mandar una
tarea se puede tildar "que pueda dar de alta productos o códigos para esta tarea"; el documento
que el Bro escribe lleva `porTarea`, y la regla lee esa tarea y exige que tenga el permiso
puesto, que esté abierta y que sea para él o para nadie. Vale para eso y mientras dura: cerrada
la tarea, el permiso se termina. Un Bro no puede tocarle el interruptor a una tarea ni
reescribir la orden, y usar la tarea de otro para darse permiso da portazo. Es la única lectura
extra que esto cuesta, y cae sólo en las altas, que son pocas.

### Lo que quedó andando del paso 2

Productos con SKU que no se cambia, presentaciones con su propio código de barras, baja lógica
y buscador; posiciones con el formato que ponga el cliente, capacidad en pallets, orden de
recorrido y el contador de las que tienen lugar; carga masiva de las dos cosas con archivo
modelo para bajar, lectura previa que dice qué columna entendió antes de tocar la base, y
exportación que vuelve a entrar sin tocarla.

Falta leer un `.xlsx` directo: hoy se pide el CSV que exporta Excel, que es un clic. Entra
cuando aparezca el primer cliente que mande un Excel y no quiera guardarlo como CSV.

### Lo que quedó andando del paso 3, y dos cosas que el modelo decía distinto

Entra mercadería, se mueve de una posición a otra, se ajusta con motivo, y todo queda en el
libro firmado por la persona. Probado con **dos Bros cargando contra la misma posición al mismo
tiempo** (no se pisan: los incrementos se suman) y con **un Bro sin señal** (la pantalla le
muestra lo que cargó, y cuando vuelve la señal sube solo, una vez).

Dos cosas salieron distintas de como estaban escritas, y conviene que quede el porqué:

1. **Las existencias en cero no se borran.** El modelo decía que el documento se borra cuando la
   cantidad llega a cero. Para borrarlo hay que leerlo antes, y para leerlo hace falta señal:
   justo el Bro que vacía un hueco en el fondo del depósito no la tiene. Quedan en cero, que no
   molesta a nadie porque se filtran al leer, y el admin puede limpiarlas cuando quiera.

2. **No se espera la respuesta del servidor para decir que se guardó.** Apenas la escritura entra
   en la cola del teléfono ya está guardada. Si se esperara al servidor, el Bro sin señal se
   quedaría mirando el botón girar para siempre. Lo que el servidor rechace después se avisa
   arriba de todo, con el producto y el motivo: no puede quedar en silencio.

### Lo que quedó andando del terminal del Bro

El celular: escanear, buscar, abrir una posición y cargarle o sacarle mercadería, armar y
manejar pallets, y controlar las cargas del muelle. Todo lo que ya existía, pero del lado del
que camina el depósito.

1. **La cámara es la puerta.** No se le pide al Bro que elija primero qué va a buscar: apunta a
   lo que tenga adelante y la plataforma contesta qué es. Por eso el buscador es uno solo y
   resuelve lo que venga: una etiqueta nuestra, un código de barras, un SKU, un pedazo de
   nombre. En el depósito no se sabe de antemano qué se tiene en la mano.

2. **Dos lectores, porque son dos cosas distintas.** Los QR los lee jsQR, que viaja con la app,
   porque son los que imprime la plataforma y tienen que leerse siempre, en cualquier celular y
   sin señal. Los códigos de barras de producto los lee el navegador con `BarcodeDetector`, que
   está en el Chrome de Android, que es el celular que usa un Bro; donde no esté, el código se
   escribe o se dispara con una pistola, que tipea igual que un teclado. No se trae una segunda
   librería de 300 kB para un caso que el celular del depósito ya resuelve.

3. **El orden en que el buscador prueba no es caprichoso**, y cambió por una prueba: primero la
   etiqueta nuestra, después el SKU o el código de posición exactos —que se contestan con lo que
   ya está en el teléfono, sin pedirle nada a la red—, después el código de barras, y recién al
   final por parecido. Un documento que el teléfono nunca leyó no está en su cache, y entonces
   Firestore no devuelve "no existe": devuelve un error. Sin ese orden, el buscador se moría sin
   señal, que es justo donde más se busca.

4. **La cámara se apaga al salir**, y hubo que mover una línea para que fuera cierto: si el QR ya
   está adelante del lente, se lee antes de que el que la prendió tenga el apagador en la mano.
   Una cámara prendida se come la batería del turno.

5. **El maestro lo toca el piso sólo si el admin lo habilitó** (`config.brosDanAltas`), y con el
   interruptor apagado el terminal no esconde el botón sin más: explica que eso lo toca el
   encargado. Igual lo que frena es la regla, y hay una prueba que lo verifica con el token del
   Bro, por fuera de la app. El SKU no se cambia nunca; el nombre sí, que para eso está.

Dos cosas que vale anotar porque van a volver: el interruptor se lee **al arrancar** el
terminal, y un celular que estuvo sin señal puede seguir viendo la configuración vieja un rato
(Firestore le contesta con su copia guardada). No es un problema, porque quien decide son las
reglas; pero explica por qué un cambio del admin no se ve en el acto en el piso.

### Lo que quedó andando del paso 5

Anunciar una carga antes de que llegue el camión, subirle las líneas del remito como planilla,
controlarla en el muelle línea por línea, cerrar el control con la diferencia firmada, e
ingresarla al stock en un segundo acto que aprueba el admin. El control se baja en planilla para
mandárselo al proveedor.

Lo que salió de construirlo:

1. **Cerrar el control no mueve un bulto de stock**, y hay una prueba que cuenta los movimientos
   antes y después de cerrar para que nadie lo cambie por descuido. La mercadería entra cuando el
   admin lo aprueba, y entra **lo que se contó**, no lo que decía el remito.

2. **Una línea sin contar no es cero**, así que no se puede cerrar el control sin contarlas todas.
   Dar por cero lo que nadie miró es la forma más rápida de convertir un olvido en un faltante.

3. **Si el conteo no coincide, se cuenta de nuevo antes de aceptarlo**, y sin decirle cuánto
   tendría que dar: si se lo decís, el segundo conteo no es un conteo, es copiar el número. La
   línea queda marcada como recontada, así el que mira la diferencia sabe que se contó dos veces.

4. **Lo que el proveedor dijo que mandaba lo escribe sólo el admin.** Las reglas le permiten al
   Bro escribir lo que contó y nada más: si el que cuenta pudiera corregir la cantidad esperada,
   una diferencia se tapa cambiando un número en vez de reclamándola.

5. **El conteo a ciegas es disciplina de la app, no un candado**, y conviene decirlo de frente: la
   pantalla no recibe la cantidad esperada mientras la línea no esté contada, pero el número está
   en el documento y el teléfono puede leerlo. Esconderlo de verdad cuesta dos cosas que valen
   más: que el teléfono compare solo, que es lo que le permite pedir el recuento, y que todo siga
   andando sin señal. Lo que sí frena es que cada línea quede firmada por quien la contó.

También quedó resuelto, y vale para todos los módulos: **un módulo apagado no existe.** No está
en la navegación, no se llega escribiendo el hash en la dirección, y su archivo ni siquiera se
descarga. Hay una prueba que levanta una copia del sitio con el módulo apagado y verifica las
tres cosas, la última mirando los pedidos que hace el navegador.

### Lo que quedó andando del paso 4

Armar un pallet, subirle y bajarle mercadería, moverlo entero, desarmarlo parcial o del todo,
cerrarlo y volver a abrirlo para rearmarlo, y su etiqueta con QR para imprimir y pegar en la
tarima. Cada uno guarda quién lo armó y cuándo, y quién lo desarmó y cuándo.

Tres cosas que salieron de construirlo:

1. **Un pallet no es una caja con cosas adentro.** Lo que tiene son existencias que llevan su
   número, así que moverlo es mover cada una de sus líneas, y cada una deja su movimiento en el
   libro. Es más escritura, pero es lo que permite contestar por dónde pasó un lote sin
   reconstruir nada, y es lo que hace que dos Bros puedan tocar el mismo pallet sin pisarse.

2. **Un pallet se arma parado en algún lado**, así que la posición no es opcional. Un pallet
   "en el aire" obliga después a inventar dónde estaba su mercadería.

3. **El número no se reusa, ni aunque se borre el pallet.** Un contador que cuenta los que
   existen parece que alcanza, porque el desarmado deja su documento; pero el día que el admin
   borre uno cargado por error, el contador devuelve un número ya usado y la etiqueta vieja que
   quedó pegada en una tarima pasa a apuntar a mercadería que no es. Hay una prueba que borra un
   pallet a propósito para verificar justo eso.

Y poner un pallet en un hueco **es el trabajo del piso**: un Bro puede ocupar una posición
aunque el interruptor de altas esté apagado, y no puede cambiarle la capacidad. Lo verifican dos
pruebas que entran por fuera de la app, con el token de un Bro.

Y una advertencia que vale para todo lo que viene: **el emulador inventa los índices al vuelo y
la Firebase de verdad no**, así que una consulta sin índice declarado pasa todas las pruebas y
falla recién en el depósito del cliente. Van en `firebase/firestore.indexes.json`, y el banco de
pruebas verifica que estén.

---

## 9. Decisiones que todavía son tuyas

1. ~~**¿La mercadería sale?**~~ **Resuelto el 2026-12-30: sí, con pedidos, en un módulo aparte
   que se puede apagar y que se le puede dar a un vendedor.** Ver la sección 4 bis.
2. ~~**¿El pedido lleva precios?**~~ **Resuelto el 2026-12-30: precio simple.** Un precio por
   producto, el importe en la línea, congelado al confirmar, editable sólo por el admin, sin
   listas ni descuentos ni facturación. Prendido con `config.modulos.precios`.
3. **¿Cuántos pallets entran en un hueco, en el depósito que tenés en la cabeza?** El modelo
   soporta cualquier número; la pregunta es cuál es el valor por defecto del archivo modelo.
4. **¿La imagen del producto va a Firebase Storage?** Es la única parte de todo esto que te
   cobra plata todos los meses por cliente. La alternativa barata es guardar una miniatura
   chica adentro del propio documento.
5. **¿Multi-depósito desde el día uno?** El modelo ya lo tiene (`depositoId` en todo), pero las
   pantallas cambian bastante si hay que elegir depósito en cada una.
6. **¿El conteo congela el alcance?** Mi recomendación es que sí, porque si no la diferencia la
   paga el que contó bien.

---

### Repaso del modelo con Martín, 30 de diciembre de 2026

Se repasa de a un bloque, cerrando uno antes de pasar al siguiente.

| bloque | estado |
|---|---|
| 1 · Motor de stock: existencias e incrementos, libro de movimientos append-only | **cerrado** |
| 2 · Maestros: producto, ubicación, lote | **cerrado.** Confirmó que **el SKU no se cambia nunca**: uno mal cargado se da de baja y se crea de nuevo, porque cambiarlo rompería la trazabilidad hacia atrás sin que nadie se entere |
| 3 · Perfiles y accesos | **cerrado.** El Bro entra **sin mail**, con sesión anónima atada a su número, por un QR por persona, reutilizable y revocable. El admin lo da Sofisticado y recibe el link de establecer contraseña de Firebase, no una clave por mail |
| 4 · Procesos: importación, conteo, tareas, pedidos | **cerrado.** El ingreso al stock después del control **lo aprueba el admin**, no el Bro que controló |
| Correcciones suyas del 30/12 | El QR vive en la pantalla del admin y no se entrega. **Los lotes son un módulo apagado de fábrica**: hay empresas que no los usan y nada se ata a ellos |

---

### Valores por defecto con los que se arranca si no decís otra cosa

Las cuatro que quedan no frenan nada y las cuatro se cambian después sin costo. Para no
frenar el arranque, se construye con esto, y queda anotado acá para poder discutirlo:

| decisión | valor con el que se arranca | por qué |
|---|---|---|
| Pallets por hueco | **1**, y el archivo modelo trae esa columna con 1 | Es el rack selectivo, que es el 90% de los depósitos uruguayos. El que tenga doble profundidad lo cambia en su planilla |
| Imagen del producto | **miniatura chica adentro del documento**, Storage apagado | Es la única parte que te cobra plata todos los meses por cliente, y para reconocer una caja en la mano alcanza con una miniatura |
| Multi-depósito | **el modelo lo lleva, las pantallas no lo muestran** | `depositoId` está en todo desde el día uno, pero el selector sólo aparece el día que haya un segundo depósito. Así no se paga hoy una complejidad que casi nadie usa |
| Congelar el conteo | **sí** | Si no, el encargado cuenta 40, alguien saca 6 mientras tanto, y la diferencia la paga el que contó bien |

---

*Este documento se actualiza acá mismo. No hay copias en otra carpeta.*
