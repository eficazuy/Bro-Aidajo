# El puntaje

Cada movimiento del depósito viene firmado por la persona que lo hizo. El puntaje
es la suma de eso, y nada más que eso.

## Cómo se construye

**El puntaje no se escribe: se deriva del libro**, igual que la existencia. No hay
ningún campo "puntos" en ningún documento. Nadie puede escribir un puntaje, ni el
admin: para cambiar uno habría que cambiar el libro, y las reglas de Firestore no
dejan modificar ni borrar un movimiento.

Eso es lo que lo vuelve defendible el día que alguien discuta un número. La cuenta
se rehace delante de quien pregunte, movimiento por movimiento, con la firma de
cada uno al lado.

## Lo que paga

| Acto | Puntos |
|---|---|
| Recibir | 10 |
| Guardar (del muelle al rack) | 20 |
| Mover | 20 |
| Armar un pallet | 15 |
| Desarmar | 15 |
| Preparar (picking) | 25 |
| Despachar | 10 |
| Ajustar, con su motivo | 15 |
| Contar, **por línea contada** | 4 |

La tabla vive en un solo lugar, `publico/js/puntaje.js`, y la leen la pantalla del
Bro y la del admin. Dos tablas sería el día que el jefe mira un número que la
plataforma nunca pagó.

## Contar paga igual haya diferencia o no

**El inventario no es responsabilidad del Bro**: él cuenta, y la diferencia es de
quien la hizo.

La tabla que veníamos arrastrando pagaba 40 por contar sin diferencias y 15 con
diferencias. O sea que a un Bro que encuentra seis unidades faltantes le cobraba
25 puntos por haberlas encontrado. Mientras eso lo veía sólo él, era un juego y
daba igual. Con el admin mirando la pantalla, es plata: el día que el puntaje pese
en una conversación de sueldo, esa tabla le está diciendo al Bro, con números, que
le conviene contar rápido y poner que dio bien. Y lo va a hacer, no porque sea
deshonesto, sino porque el sistema se lo pide.

Es el error clásico de la gamificación en depósito: se paga el volumen y se
obtiene volumen mal hecho.

## Se paga el acto, no el renglón

El libro escribe **un movimiento por producto**. Recibir un pallet de cinco
productos son cinco renglones y un solo viaje. Pagar por renglón premiaría partir
el trabajo en pedacitos, y haría que recibir un pallet mixto valga cinco veces más
que recibir uno de un solo producto, habiendo hecho lo mismo.

Cómo se reconoce un acto, en orden:

1. **La referencia**, si la tiene: el mismo conteo, el mismo pedido, la misma
   carga. Todo lo que cuelga de ahí es un acto, por más renglones que tenga.
2. **El pallet**, si hay: un pallet es un viaje.
3. **El lote**, si no hay pallet. Sin esto, dos pallets sueltos del mismo producto
   descargados en el mismo rack y el mismo minuto se veían iguales y pagaban uno
   solo: la plataforma le comía al Bro el segundo viaje. Lo encontró la prueba, no
   el ojo.

Y en los tres casos, el minuto: nadie hace dos viajes con el autoelevador en
sesenta segundos.

## Contar no está en el libro, y no es un olvido

Un conteo no mueve mercadería, así que no deja movimiento: por eso `TIPOS.conteo`
nace con suma y resta en `false` y **nunca lo escribió nadie**. El libro explica
las existencias; el conteo no tiene nada que explicarle.

El registro firmado del conteo es **la línea contada**: `contadoPor` y `contadoEl`,
que escribe `contarLinea`. De ahí sale el puntaje de contar, y de ahí sale firmado
por **el que contó, no por el que apretó cerrar**. Si el encargado abre el conteo,
el Bro recorre los veinte huecos y el encargado lo cierra desde la PC, los puntos
son del Bro.

Y acá sí se paga el renglón, porque acá el renglón **es** el trabajo: contar veinte
huecos es caminar veinte veces, mirar veinte veces y anotar veinte veces. Cuatro
puntos por línea, que por un rack de diez líneas da los cuarenta que el conteo
valía de una pieza; un inventario de doscientas líneas paga lo que de verdad
costó.

Recontar no paga de nuevo: el recuento pisa la misma línea, que es volver sobre lo
mismo y no trabajo nuevo.

## Lo que nadie firmó

Los movimientos de antes de que el equipo tuviera nombres van **juntos en una sola
fila**, "sin firmar", con borde punteado porque eso no es una persona. No se
reparten: repartirlos sería inventar quién los hizo, y un puntaje inventado rompe
el personaje igual que un stock inventado.

## Dónde se ve

- **El Bro**, en su chapa, al lado de su número. Sólo si hizo algo: un "0 puntos"
  apenas abre la app a las seis de la mañana no informa nada y suena a reproche.
  Va ahí y no en una pantalla propia a propósito: el puntaje no es un lugar adonde
  ir, es algo que se mira de reojo mientras se trabaja.
- **El admin**, en Equipo, con el número grande y **qué hizo** al lado. Un puntaje
  sin el detalle es una nota sin boletín: el jefe mira 185 y no sabe si eso es
  mucho.

Si el libro no se puede leer —sin señal, por ejemplo—, no se dibuja ningún
puntaje. `null` no es cero.

La chapa del Bro se baja **sólo sus propias líneas**. La primera versión leía
todas las líneas contadas del día para dibujar un número: le costaba datos al
celular y, peor, le dejaba en el caché las líneas de conteos que ese Bro nunca
abrió, así que sin señal su pantalla las mostraba como si las hubiera visto. Lo
cantó el banco de los conteos, no el ojo.

Tampoco va por `collectionGroup`, aunque sea la consulta obvia: una regla de grupo
se escribe sobre un comodín de ruta, así que no puede saber de qué empresa es la
línea que deja leer, y además hay tres subcolecciones que se llaman `lineas`
—conteos, pedidos e importaciones—.
