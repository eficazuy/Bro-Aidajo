# Etapa 5 — Posiciones, recepción, inventario y permisos

> Es la etapa que cierra la auditoría, y las ocho fallas tenían una misma forma: **un dato que
> la plataforma pedía, guardaba y después no miraba nadie.** El peso máximo de una posición, su
> altura, las reglas de mezcla, la capacidad al armar un pallet, el lote que de verdad trajo el
> camión. Estaban ahí, escritos, y el trabajo del día les pasaba por encima. Un dato que se
> pide y no se usa es peor que no tenerlo, porque el que lo cargó cree que la plataforma lo
> está cuidando.

## 5.1 El nombre de la posición no se recalcula solo

Un rack se numera A, B, C de abajo hacia arriba tanto como 1, 2, 3, y el nivel se guardaba sólo
como número: la letra se perdía, la ficha reabría con el nivel vacío y el nombre se recomponía
con el hueco en su lugar. **03-12-B-02 se guardaba como 03-12-02-02**, que no es un nombre mal
escrito: es otra posición, y la etiqueta pegada en el rack deja de apuntar a algo que existe.
Ahora el nivel en letra se guarda (`nivelTexto`) y el nombre no se vuelve a armar salvo que la
persona lo pida.

Renombrar sólo se puede **con la posición vacía**, y eso ya funcionaba: con mercadería adentro
se frena, porque la etiqueta del rack dejaría de coincidir con lo que hay. Quedó con prueba
que lo vigila.

## 5.2 Editar una posición ya no le borra lo demás

Se escribían los veinte campos siempre, tomando como `null` lo que no venía en el formulario de
turno: **corregir la zona dejaba la posición sin tope de peso, sin altura, sin lado y aceptando
cualquier mezcla**. Ahora se escribe sólo lo que la llamada trae, igual que en la ficha del
producto desde la etapa 3. Y esos campos entraron a la ficha, con su explicación: lo que no se
ve no se corrige.

## 5.3 Los límites de la posición se usan

Entraron dos pallets donde cabe uno: **armar** un pallet no miraba la capacidad, sólo moverlo la
miraba, así que la plataforma contestaba distinto según por dónde se entrara. Ahora capacidad,
peso, altura y mezclas pasan por un solo lugar —`revisarQueEntre`—, y cada uno hace lo suyo:

- **Capacidad y peso frenan.** Un rack que aguanta de más no avisa: se dobla el larguero y se
  cae el nivel de arriba. Es el único renglón de la lista donde se lastima a alguien.
- **Las mezclas frenan donde están prohibidas.** Un hueco de picking con dos productos adentro
  es un error de preparación esperando, y dos lotes en un hueco hacen imposible decir cuál
  salió.
- **La altura avisa y no frena.** Se mide a ojo y cambia con lo que se le sube encima: frenar
  con un dato que nadie puede medir bien es frenar a la persona equivocada.

**Sin señal no revisa y deja pasar.** Esa lectura pide servidor, y dejar que su error suba
frenaba al Bro en el fondo del depósito por una comprobación de capacidad: el trabajo se paraba
por querer cuidarlo. El movimiento queda firmado en el libro igual, y el libro manda.

## 5.4 La recepción, como es en el muelle

De cien cajas llegan noventa sanas, ocho golpeadas y dos que no se reciben y se vuelven en el
mismo camión. Eso entraba como "cien". Ahora cada línea se cuenta en **bueno, dañado y
rechazado**, y cada parte va donde tiene que ir:

- **Lo bueno** entra al depósito.
- **Lo dañado** entra a **CUARENTENA**, que es una posición como cualquier otra salvo en una
  cosa: de ahí no se vende. Existe, está comprado y hay que reclamarlo, así que se anota donde
  se lo pueda ver, no en una observación que nadie lee.
- **Lo rechazado no entra.** Ingresarlo y después ajustarlo deja dos movimientos donde no pasó
  nada.

Y **el lote que trajo el camión le gana al que anunció el proveedor**. El remito dice uno y la
caja trae otro más veces de las que nadie quiere admitir; el día que hay que retirar un lote del
mercado, los clientes se buscan por ese número. Si nadie anota nada, vale el anunciado: null no
es "no hay lote", es que no me lo dijeron.

## 5.5 El inventario incluye las posiciones vacías

Un conteo que sólo recorre lo que el sistema cree ocupado encuentra, con suerte, que falta algo.
**Lo que sobra no lo encuentra nunca**: la mercadería que está en un hueco donde el sistema no
tiene nada aparece de casualidad, meses después, cuando alguien pasa y la ve. Y es la mitad del
valor de contar, porque esa mercadería existe, ocupa lugar y está comprada.

Ahora la hoja de ruta lleva también a los huecos que la plataforma da por vacíos. **Un hueco
vacío no es una línea de cero: es una línea sin producto**, y ahí no hay nada que contar, hay
algo que confirmar. Confirmar que un hueco está vacío es trabajo, y lleva diez segundos. Si
aparece algo, se suma con "Apareció algo acá", que pide qué producto y qué lote es.

## 5.6 Los permisos del operario

Dos cosas estaban al alcance de la mano en el celular:

- **Ajustar el inventario.** Es el único movimiento donde el stock cambia sin que entre ni salga
  mercadería: con eso se tapa cualquier diferencia. No lo maneja el que cuenta.
- **Sacar mercadería sin pedido.** Un despacho que no cuelga de ningún pedido no deja nada que
  lo explique.

**No se escondió el botón.** El Bro sigue siendo el único que ve la rotura, así que la reporta
él: queda como **solicitud**, firmada, con lo que vio, y el encargado la aprueba o la rechaza
desde la oficina —rechazar obliga a decir por qué, porque una solicitud rechazada sin motivo
vuelve mañana igual—. Recién al aprobarla se mueve el stock, y el movimiento queda firmado por
el encargado con la solicitud colgada: **el libro contesta quién lo vio y quién lo aprobó, que
son dos personas distintas a propósito**. Hay pantalla nueva para eso ("Ajustes").

Sacar sin pedido lo hace el encargado, o el Bro al que se lo mandaron como tarea: **mandar la
tarea es dar el permiso**, que es la misma puerta por la que ya pasan las altas.

**Y se frena en la regla**, no en la pantalla. Eso costó encontrarlo: la primera versión de la
prueba medía el resultado llamando al motor, y con la regla rota a propósito el banco siguió en
verde, porque el motor frenaba antes. La prueba ahora escribe el movimiento **salteando el
motor**, como lo haría cualquiera con la consola abierta, y mira la base por REST.

## 5.7 El contador del pallet se calcula

El pallet llevaba sus unidades en un campo propio, sumado y restado a mano, y ajustar, mover o
preparar no lo tocaban: el número de la pantalla y lo que hay arriba del pallet se iban
separando hasta que el inventario los juntaba de golpe. Ahora se cuenta desde las existencias,
de una sola lectura para toda la lista. **Lo que se puede derivar del libro no se escribe,
porque dos verdades es una de más.**

## 5.8 La planilla no adivina de más

- **"Código; Descripción" es la planilla más común que existe**, y entraba con el código del
  artículo tomado como código de barras, para después avisar que faltaba el SKU. "Código" a
  secas, en una planilla de productos, es el código del artículo: el que escribe una columna de
  códigos de barras la llama así, o EAN, o DUN.
- **Las columnas se pueden corregir a mano** antes de importar. Adivinar por el nombre acierta
  casi siempre y se equivoca justo donde más duele.
- **Una unidad desconocida rechaza la fila.** Cualquier cosa que no fuera KG caía en UN sin
  decir una palabra: una columna que dice CJ —cajón, como lo escribe medio país— entraba como
  unidad, y de ahí en adelante todos los números de ese producto estaban contados en otra cosa.
  Sale más barato rechazar cincuenta filas que descubrirlo en el primer inventario.

---

## Las cinco pruebas que se corren primero

Banco aparte (`pruebas/probar-las-cinco.js`, 45 verificaciones). Las cuatro primeras **cortan la
señal del teléfono de verdad**, con el mismo SDK que usa la plataforma, y después la devuelven.

1. **El mismo pallet, dos celulares.** Gana uno, el otro recibe un mensaje que dice qué hacer, y
   el total de unidades no cambia. El pallet no queda repartido en dos posiciones.
2. **Doble toque con mala red.** Un solo despacho, un solo ingreso, nada en negativo. Y se
   verifica lo que de verdad lo impide: que el movimiento tenga **nombre derivado del pedido o
   de la carga**, no al azar. Con mala red los dos toques leen el mismo estado y pasan esa
   puerta; el único freno es que un movimiento no se puede pisar.
3. **El lote que vence.** Ni el vencido ni el de cuarentena se ofrecen, y tampoco se aceptan
   forzándolos. Lo preparado conserva la fecha en la zona de salida.
4. **El pedido que cambia tarde.** Reservas en cero y toda la mercadería en una posición real.
5. **El operario apurado.** "1.000" guarda mil —en Uruguay el punto separa los miles—, "1,5" de
   algo que se cuenta por unidad se frena, cero se frena, una posición inventada se frena, más
   de lo que hay se frena, y una posición bloqueada no recibe nada. Cada caso con un mensaje que
   dice qué corregir.

Después de cada una se compara `saldoSegunElLibro()` contra las existencias.

### Lo que encontraron estas cinco

Dos fallas que no estaban en la lista de la auditoría, las dos mías, las dos de esta etapa:

- **`revisarQueEntre` rompía el trabajo sin señal.** La comprobación de capacidad pedía
  servidor, y su error subía hasta la pantalla: el Bro quedaba sin poder mover nada en el fondo
  del depósito. Es exactamente la clase de cosa que una prueba con red perfecta no ve nunca.
- **Un pallet se movía sin su mercadería.** Si el teléfono no tenía guardado qué tiene arriba,
  leía cero líneas, y **cero líneas leídas del cache no es "el pallet está vacío"**: se movía el
  documento y la mercadería quedaba anotada en el hueco viejo. De las dos mentiras posibles es
  la peor: el que la va a buscar no la encuentra, y el inventario la encuentra donde ya no está.
  Ahora, si no se pudo saber, no se mueve.

Y de paso, un mensaje en inglés que le llegaba al Bro a la pantalla —"the client is offline"—
quedó dicho en castellano y con la salida adentro: escaneá la etiqueta con señal una vez y
después seguís sin ella.

---

## Probado al revés

Trece roturas a propósito entre los dos bancos. **Once cayeron. Dos se escaparon**, y las dos
por el mismo motivo, que ya es el conocido de este proyecto:

- La regla de permisos rota a propósito, con el banco en verde, **porque la prueba medía el
  motor y no la base**. Se reescribió para golpear la regla salteando el motor.
- La guardia del pallet a ciegas, **porque el caso había dejado de pasar por ahí**: los
  celulares escaneaban la etiqueta antes de perder la señal, así que tenían las líneas en el
  teléfono y la guardia no se tocaba. Se agregó el caso del que escaneó al pasar y nunca abrió
  lo que el pallet tiene arriba.

Una tercera rotura mostró otra cosa: una aserción que pasaba sola porque **el pedido llegaba a
la cancelación sin ninguna reserva viva**. Ahora la prueba exige que haya reserva antes de
cancelar; si no, falla y avisa que no está probando nada.

**Es la misma lección de siempre, y van seis veces: medir en un lugar donde la falla no vive da
verde sin probar nada.**

## Las reglas

`firebase/firestore.rules` cambia en esta etapa, y hay que **republicarlas**:

- `/movimientos`: un `ajuste` lo escribe el admin; un `despacho` sin pedido, el admin o el Bro
  que recibió la tarea con el permiso puesto.
- `/ajustesPedidos`: la escribe el que reportó —firmada por él, con motivo y cantidad— y sólo el
  admin la resuelve. Al aprobarla no se puede reescribir lo que se pidió. Nadie la borra: una
  solicitud rechazada es parte de la historia del depósito.

## Las pruebas

`pruebas/probar-cierre.js` (48) y `pruebas/probar-las-cinco.js` (45).
Suite completa después de la etapa: **778 verificaciones, 0 mal.**
