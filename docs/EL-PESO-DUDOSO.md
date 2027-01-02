# El peso dudoso en la planilla

## El problema, en una línea

Acá el punto separa los miles. Así que `1.250` en una columna de kilos son **mil
doscientos cincuenta**. Y a veces lo son: un pallet de mil doscientos cincuenta
kilos existe y se carga todos los días.

Pero una caja de **un kilo y cuarto**, escrita `1.250` por un proveedor que usa
la coma al revés, también existe. Y entra **mil veces más pesada**.

Ninguna de las dos lecturas se adivina desde el número: las dos son plausibles.
Por eso no se adivina, se pregunta.

## Qué pasaba antes

El motor ya sabía dudar. `leerCantidad` devuelve la pregunta desde la Etapa 1.

Lo que pasaba es que la planilla **tiraba esa pregunta a la basura** y se quedaba
con la primera lectura, en silencio. `numeroDe` llamaba a `leerCantidad`,
agarraba la cantidad y descartaba el resto.

De las dos salidas posibles, es la peor. Un peso mil veces más grande no rompe
nada el día que se carga: rompe el día que alguien calcula si el rack aguanta,
o cuánto pesa el camión. Para entonces nadie se acuerda de qué planilla vino.

## Qué hace ahora

Antes de tocar la base, la pantalla muestra las filas cuyo número se puede leer
de dos maneras y **no deja importar hasta que se conteste**.

La respuesta da las dos lecturas con su número hecho:

```
El peso se puede leer de dos maneras
2 filas escriben el peso con un punto, y acá el punto separa los miles.
Decime cómo lo escribió quien te mandó la planilla.

  Fila 1: 1.250
  Fila 3: 4.600

  [ Son miles      ]   [ Son decimales  ]
  [ 1.250 es 1250  ]   [ 1.250 es 1,25  ]
```

## Las decisiones de diseño, y por qué

**Se pregunta una vez por columna, no fila por fila.** Una planilla viene de un
proveedor con una sola forma de escribir. En cuatrocientas filas nadie contesta
cuatrocientas veces: el que lo intenta deja de mirar a la tercera y clickea todo
igual, que es exactamente lo que se quería evitar.

**Pero las filas se muestran.** Son la prueba de qué se está decidiendo. Sin
verlas, contestar es firmar a ciegas. Se listan hasta seis y después dice cuántas
más hay.

**Los dos números van hechos, no el nombre de la regla.** "1250" y "1,25" se
eligen mirando, a un metro y con guantes. "El punto es separador de miles" hay
que traducirlo primero.

**Y van sin el separador de miles**, que es justo el que está en discusión. El
formateador de la plataforma escribe mil doscientos cincuenta como `1.250`, que
es idéntico a lo que vino en la planilla: los dos botones decían lo mismo y no
había nada que elegir. Lo encontró una rotura a propósito.

**Los dos botones son del mismo tamaño.** Ninguna de las dos lecturas es la
recomendada. Un botón más grande que el otro sería la plataforma eligiendo por
la persona, que es lo que se vino a sacar.

**No lleva el rojo de lo que se rechaza.** La planilla está bien y el dato
existe: lo que falta es una decisión. Lleva el acento, que es el color de "acá
hace falta que decidas vos".

**Sólo se duda donde los decimales existen.** Las columnas marcadas con
`conDecimales`: peso, precio, peso máximo y altura máxima. En unidades enteras
no hay nada que preguntar, porque nadie pide uno coma cero cero cero unidades de
nada: `1.000` son mil y punto. Preguntar de más enseña a contestar sin mirar.

**Contestar no guarda nada.** Recalcula la lectura y la vuelve a mostrar, con la
columna ya resuelta fuera de la lista. Lo que se ve en pantalla es lo que se va a
guardar, y no dos cuentas distintas hechas en dos momentos.

## Dónde vive cada cosa

| Qué | Dónde |
|---|---|
| Leer el número y devolver la duda | `publico/js/planilla.js`, `conDuda()` |
| Marcar qué columnas pueden dudar | `publico/js/importar.js`, `conDecimales: true` |
| Juntar las dudas de una planilla | `publico/js/importar.js`, `dudasDeLaPlanilla()` |
| Preguntar y frenar la carga | `publico/js/pantalla-importar.js`, `dudosas()` |
| El banco | `pruebas/probar-planilla-pesos.js` (16 verificaciones) |

`numeroDe(texto, unidad, puntoEsDecimal)` sigue existiendo igual para los veinte
lugares que ya la llamaban: con el tercer argumento en `true` lee al revés,
pasando el punto a coma y dejando que lo lea **el mismo lector de siempre**.
Acá hay una sola forma de leer un número, y eso no cambia.
