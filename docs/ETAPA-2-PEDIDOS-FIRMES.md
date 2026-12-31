# Etapa 2: que un pedido no pierda mercadería

Diez fallas de la auditoría externa sobre pedidos y reservas. Cada una se
reprodujo primero con una prueba y se arregló después. El banco es
`pruebas/probar-pedidos-firmes.js`, 32 verificaciones, y corre con el emulador
levantado.

La idea que las une: **una reserva que sobra miente para abajo y una que falta
miente para arriba.** Las dos se pagan con un cliente esperando.

## 2.1 Cada pedido tiene su estiba en la zona de salida

Lo preparado se amontonaba suelto en el muelle. Dos pedidos del mismo producto
quedaban mezclados en la misma posición: despachar uno se llevaba lo del otro, y
cancelar uno dejaba cajas sin dueño. Ahora, **en la zona de salida la unidad de
manejo es el pedido**: la existencia lleva su número donde antes iba el pallet
(`estibaDe(pedidoId)`), el picking deja ahí y el despacho saca de ahí.

## 2.2 Cancelar un pedido preparado deja una tarea, no un limbo

Cancelar soltaba las reservas y nada más. Lo que ya estaba en el muelle no se
ofrece como disponible y ningún pedido lo puede tomar: mercadería invisible
hasta el día del inventario. Ahora el pedido queda **cancelado, falta guardar**,
y se manda la tarea de devolverlo a una posición. La tarea se cierra sola cuando
alguien lo guarda de verdad, como todas: la cierra el trabajo, no un tilde.

## 2.3 Cambiar una línea no borra lo que el Bro ya caminó

`ponerLinea` escribía la línea entera, así que bajar un pedido de 10 a 6 con 4 ya
sacados borraba lo preparado, las sugerencias y dejaba la reserva colgada. Ahora
sólo cambia lo pedido, y la reserva se acomoda por la diferencia: se suelta lo
que todavía no se tocó, empezando por el final del recorrido.

## 2.4 Sacar una línea suelta la reserva y pide la devolución

Ponía la cantidad en cero y nada más. Ahora suelta lo reservado y, si ya había
mercadería en el muelle, manda la tarea de guardarla.

## 2.5 Lo comprometido no se mueve sin avisar, y lo frena la base

La reserva vive en la existencia, que lleva la posición en su nombre: mover el
pallet la dejaba anotada en la posición vieja, ya vacía. Ahora mover un pallet
reservado se frena **diciendo para qué pedido está comprometido**, y lo mismo
con mercadería suelta: se puede mover lo libre, no lo reservado.

Y el control de verdad está en la regla de Firestore: una existencia no puede
quedar con menos cantidad que reservado. Esconder un botón no alcanza — el
celular sin señal de otro escribe igual. El picking pasa porque saca la
mercadería y suelta la reserva en la misma escritura: los dos números bajan
juntos.

## 2.6 Dos encargados no pueden reservar lo mismo

`aPreparacion` leía y después escribía. Dos personas tocando el botón a la vez
reservaban el mismo pallet. Ahora va en `runTransaction`, que relee cada
existencia y reintenta. Se puede porque esto lo hace el encargado desde la PC,
con señal; en el celular del Bro no se usaría nunca, porque una transacción no
anda sin red.

## 2.7 El vencimiento manda, el pallet entero sólo desempata

Estaba al revés: se sugería un pallet que vence en un año antes que un lote que
vence el mes que viene. El pallet entero ahorra pasos; el lote que queda atrás
termina en la basura, que cuesta más. Entre dos que vencen igual, ahí sí gana el
pallet entero, y después el recorrido.

## 2.8 El lote que sacó, no el que se le sugirió

El celular anotaba siempre el de la primera sugerencia. El día que haya que
retirar un producto del mercado, la pregunta es a qué clientes les fue ese lote:
si está mal, se retira de menos. Ahora el Bro elige de la lista o escribe el
número que dice la caja.

## 2.9 El producto tiene que existir, y agregarlo dos veces se pregunta

Entraba cualquier texto como código ("cerveza"), y agregar dos veces el mismo
producto reemplazaba la cantidad en silencio: el que escribió 5 creyendo que
pedía 15 se entera cuando llega el camión. Ahora el motor valida contra el
maestro y **se niega a decidir solo**: la pantalla pregunta, con los dos números
a la vista.

## 2.10 La fecha de entrega es un día, no un instante

`new Date('2027-01-15')` es medianoche en hora universal, que acá son las nueve
de la noche del 14: el pedido se mostraba un día antes. Ahora el día se guarda
como día y se muestra tal cual. Los pedidos viejos, guardados como instante, se
siguen leyendo igual.

## Lo que enseñó probar al revés

Seis roturas a propósito. Tres pasaron en verde la primera vez, y las tres por
el mismo motivo: **la prueba miraba el lugar equivocado.**

- El caso del producto inventado daba verde porque el programa reventaba por
  otro lado, no porque rechazara el producto. Ahora exige que el error se
  entienda y que la línea no quede escrita.
- El caso de la fecha daba verde porque entraba por el motor y la falla está en
  el formulario; y después, porque medía otro pedido que andaba dando vueltas con
  fecha. Ahora entra por la pantalla, con una marca propia.
- Y el navegador de la prueba corría en hora universal, donde el día no se
  corre. **El depósito no está en UTC**: ahora el banco abre el navegador en hora
  de Montevideo.
