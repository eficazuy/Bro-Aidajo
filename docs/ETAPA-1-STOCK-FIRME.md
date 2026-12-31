# Etapa 1: que el stock no mienta

Qué se encontró, qué se cambió y con qué se vigila. Cada punto de acá tiene su
caso en `pruebas/probar-stock-firme.js`, y cada caso se probó al revés:
rompiendo a propósito lo que vigila y viendo que lo agarre.

## 1.1 Los cuatro botones del pallet en el celular

Las cuatro funciones reciben **un solo objeto** y los botones las llamaban con
dos argumentos: el número de pallet llegaba indefinido y las cuatro reventaban.
El Bro no podía armar, cargar, mover ni desarmar un pallet desde el teléfono.

Además, al subir mercadería no se preguntaba nunca el lote ni el vencimiento, y
el origen se mandaba como texto donde el motor esperaba una posición.

- Las cuatro llamadas pasan un objeto.
- La hoja de subir pregunta lote y vencimiento cuando el módulo de lotes está
  encendido.
- **La unidad base va primero en la lista de presentaciones.** Si el producto
  tenía cargada sólo "Caja x24", el Bro escribía 10 y entraban 240 sin aviso.

## 1.2 Mover un pallet es un solo acto

Era una escritura por línea, más el pallet, más las dos posiciones, cada una
esperando al servidor. Dos personas moviéndolo a la vez dejaban la mercadería en
los dos destinos y el origen en negativo.

- Todo en una sola tanda: movimientos, existencias, pallet y ocupación de las
  dos posiciones.
- El pallet lleva un campo `version` que sube de a uno, y la regla de Firestore
  **sólo acepta la siguiente**. El segundo movimiento se rechaza entero.
- Un pallet con más de 150 líneas distintas no entra en una tanda: se frena con
  un mensaje que dice qué hacer, en vez de partirse por la mitad.
- **Sin señal no se espera al servidor.** La escritura ya quedó en el teléfono y
  se manda cuando vuelve la red; esperarla dejaba al Bro con la pantalla trabada
  en el fondo del depósito.

## 1.3 Despachar e ingresar no ocurren dos veces

La clave del movimiento era al azar en cada llamada, así que tocar dos veces con
mala red eran dos movimientos: la carga de 50 entraba como 100.

- Clave fija por documento: `ING-{carga}-{sku}` y `DESP-{pedido}-{sku}-{lote}`.
- Los movimientos y el cambio de estado van en la misma tanda.
- La base **ya impedía pisar un movimiento** (`allow update, delete: if false`),
  así que no hizo falta tocar esa regla: el segundo toque choca contra el
  primero y se traduce a "esta carga ya se ingresó, no entró dos veces".

## 1.4 El vencimiento dejó de borrarse solo

Cada movimiento escribía `vencimiento` y `estado` vinieran o no. Sacar 10 de un
lote de 100 con fecha le borraba la fecha a las 90 que quedaban, y ese lote se
iba al final de la fila del FEFO: se vendía primero el que vence después. Y un
lote bloqueado a mano se destrababa solo porque alguien le sacó una unidad.

- **Lo que no se dijo, no se escribe.**
- El movimiento guarda el vencimiento, para que el libro pueda contestar con qué
  fecha salió cada lote dentro de dos años.
- El picking lleva la fecha hasta la zona de salida, y queda anotada en lo que
  se tomó.

### Datos que ya quedaron dañados

`lasQuePerdieronLaFecha()` en `js/stock.js` **lista** las existencias con lote y
sin vencimiento, y al lado la última fecha que ese lote tuvo según el libro.
**No corrige nada.** La corrección es un ajuste firmado por una persona, con el
papel del proveedor delante, y antes de hacer cualquier cosa va la lista.

## 1.5 Una sola respuesta a "¿esto se puede vender?"

Había tres distintas: la sugerencia miraba sólo el estado, el picking el estado
y la cantidad, y el disponible del vendedor otra cosa. Así se sugirió preparar
un lote vencido guardado en cuarentena.

`sePuedeVender(existencia, ubicacion, { diasMinimos })` en `js/stock.js`, usada
por `sugerirDe`, `tomarDeLaLinea` y `disponiblePorProducto`. Frena: estado
distinto de disponible, lote vencido o con menos días de los que la empresa pide
para despachar, cuarentena, posición bloqueada, zona de salida (eso ya está
preparado para otro pedido) y lo que está todo reservado.

## 1.6 Se valida en el motor, no en la pantalla

Se podía subir mercadería a un pallet desde una posición que no existe, y subir
más de lo que hay: la posición quedaba en -50.

- La posición tiene que existir y la cantidad tiene que alcanzar.
- **No es lo mismo "acá no hay nada" que "no pude mirar".** Sin señal, o en los
  primeros segundos después de abrir la pantalla, el teléfono contesta con lo
  que tiene guardado; si de esa posición no tiene nada, la respuesta honesta no
  es "hay 0". Cuando se pudo mirar, se frena; cuando no, se lo deja seguir y el
  libro manda.

## 1.7 Una sola forma de leer un número

`leerCantidad(texto, unidadBase)` en `js/numeros.js`, usada por el celular, los
formularios del admin y la planilla, que tenía su propia regla parecida pero no
igual.

- El punto separa los miles: "1.000" es mil. Antes se guardaba 1, sin avisar.
- En unidades, sólo enteros: "1,5" se frena con "esto se cuenta por unidades
  enteras, ¿quisiste poner 2?".
- La duda se pregunta sólo donde existe: en kilos, "1.500" puede ser mil
  quinientos o uno y medio.
- **Siempre se muestra lo entendido** debajo del campo, mientras se escribe:
  "Son 1.000 unidades".
