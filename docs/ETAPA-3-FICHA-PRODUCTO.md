# Etapa 3 — La ficha del producto

> Lo que se pedía: que el producto tenga la ficha que un depósito necesita, que esa
> ficha se vea como una pantalla y no como una ventanita, que corregir un dato no borre
> los demás, y que lo dado de baja se pueda ver, explicar y revivir.

## 3.1 Lo que la ficha tiene que tener

`CAMPOS_DEL_PRODUCTO`, en `publico/js/maestros.js`, declara los veinte campos en seis
grupos: **Identificación** (SKU, descripción, descripción corta, marca, familia, proveedor,
código del proveedor), **Unidades y embalajes** (unidad de stock y los niveles de embalaje,
cada uno con su código, sus unidades y su peso), **Almacenamiento** (condición —seco, frío,
congelado, peligroso—, posición de picking, apilado máximo), **Lote y vencimiento** (si lleva
lote, si lleva vencimiento, rotación FEFO o FIFO, días de vida mínimos al recibir),
**Reposición** (stock mínimo, stock máximo, múltiplo de compra, días de entrega del
proveedor) y **Comercial** (precio, moneda).

Obligatorios siguen siendo tres: SKU, descripción y unidad de stock. Lo demás se completa
cuando se sabe, y lo que falta no se inventa: `loQueLeFalta()` lo dice en la ficha y arriba,
en el filtro **Incompletos**, en lugar de rellenar con ceros.

## 3.2 Cómo se ve

La ficha dejó de ser una hoja flotante: es una pantalla con dirección propia
(`#productos/CER-473`), que se puede compartir y abrir de una.

- **Encabezado fijo**: foto, nombre, SKU, qué le falta, y las tres cifras que uno vino a
  mirar —cuánto hay en el depósito, cuánto está disponible y en cuántas posiciones—, con
  los botones siempre a la vista.
- **Tres solapas**: Ficha, Stock y posiciones, Movimientos.
- **Abre en modo lectura.** Una ficha se mira muchas más veces de las que se corrige, y un
  formulario abierto invita a tocar lo que no se quería tocar. Para cambiar algo hay que
  decir **Editar**.

## 3.3 Las cinco fallas

1. **Corregir un dato borraba los demás.** La pantalla mandaba el formulario entero y el
   motor escribía todo, así que lo que ese formulario no mostraba se iba a `null`. Ahora
   `guardarProducto` escribe **sólo lo que la llamada trae** (`vino()`), y eso vale para
   todas las puertas: la planilla, el celular y la pantalla de tareas mandan la mitad de los
   datos y ya no borran la otra mitad.
2. **La caja pasaba de 12 a 24 y el escaneo seguía sumando 12.** `reservarCodigos` comparaba
   sólo el código; ahora compara también las unidades y reescribe el documento del código.
3. **Lote y vencimiento no se exigían.** `exigirLoteSiLoLleva()` los pide en el motor —no en
   el formulario—, y el terminal del Bro ganó los dos campos.
4. **Se podía cambiar la unidad de stock con mercadería cargada.** Eso no convierte nada: le
   cambia el significado a todos los números ya escritos. Ahora se frena y se dice dónde está
   la mercadería.
5. **Una barra en el SKU rompía la dirección del documento.** `sinBarras()` la rechaza en
   productos, posiciones y clientes.

## 3.4 Lo dado de baja

- **Filtros a la vista**: Activos, Dados de baja, Incompletos, Todos. Las tarjetas de arriba
  también filtran: se toca el número y la lista queda en eso.
- Lo dado de baja se muestra **atenuado, con su etiqueta y su motivo**, y con **Volver a
  activar**.
- **La baja pide motivo** y, si hay stock, no se hace: dice en qué posiciones está la
  mercadería. Al darla, ofrece **liberar los códigos de barras** para que los pueda usar otro
  producto.
- La planilla trae y lleva la columna **estado**; y una planilla **sin** esa columna no
  cambia el estado de nadie.
- **El mismo criterio en clientes**: filtros a la vista, renglón atenuado con etiqueta, baja
  con motivo y vuelta a activar. Si el cliente tiene pedidos abiertos la baja igual se hace
  —no se deja al encargado sin poder apagar a alguien que entró en concurso—, pero se avisa
  cuántos quedan, y esos pedidos se siguen pudiendo preparar y despachar.

## Lo que frena la base, no la pantalla

Esconder un botón no es un control. En `firebase/firestore.rules`:

- `productos`: una escritura que deje `activo` en `false` **sin** `motivoDeBaja` se rechaza,
  venga de donde venga —la planilla, una tarea, la consola—.
- `clientes`: lo mismo.
- `barcodes`: borrar un código lo puede hacer quien da altas, no sólo un admin. Si sólo
  pudiera un admin, la baja quedaría a medias —el producto apagado y su código todavía
  tomado— y nadie se enteraría.

La prueba de esto entra por donde entraría el que no pasa por la app: escribe derecho a la
base con la sesión del admin, y después **mira la base**, no lo que dice el navegador. Con los
datos guardados para trabajar sin señal, el programa da la escritura por hecha apenas la anota
en el teléfono; el servidor la rechaza después, en silencio.

## Una falla de método que apareció sola

El dibujo tardío. Guardar un producto volvía a pedir el maestro entero y dibujaba al volver la
respuesta; si para entonces la persona ya se había ido a cargar el siguiente, ese dibujo le
pisaba la pantalla y el toque caía en un botón que ya no estaba. Ahora cada pantalla **toma un
número** y, cuando por fin está lista, dibuja sólo si el número sigue siendo el suyo; y
guardar actualiza lo que ya está en la mano en vez de bajar todo de nuevo.

## Las pruebas

`pruebas/probar-ficha-producto.js`, 67 verificaciones, entrando por la misma puerta que el
usuario: la PC para la ficha y el celular para el lote. Se probó al revés siete veces —la
escritura parcial, el código de la caja, el stock que frena la baja, el estado de la planilla,
el lote exigido, la ficha que abría editable y la regla de la baja firmada—, y las siete
cayeron. Una se escapó la primera vez: la prueba miraba sólo el formulario, que hoy manda
todos los campos, así que no veía la falla que sigue viva en las otras puertas. Se apretó la
prueba hasta que la vio.

Suite completa después de la etapa: **632 verificaciones, 0 mal**.
