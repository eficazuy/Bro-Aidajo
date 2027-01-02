# Separar la Bro° original en su propio proyecto

**Esto es una propuesta. No toqué ni una regla ni un dato.** Hay que decidir
antes de hacer nada, y la decisión es tuya.

## Qué está pasando hoy

La Bro° original (`sofisticado.uy/bro°`) y esta plataforma **comparten el mismo
proyecto de Firebase**. La original guarda en dos colecciones que cuelgan de la
raíz:

```
/depositos/{uid}      ← el depósito entero de cada persona, en un documento
/altas/{id}
```

Esta plataforma guarda todo bajo `empresas/{empresa}/…`, y sus reglas
(`firebase/firestore.rules`, 706 líneas) **no nombran ninguna de esas dos rutas
en la raíz**. Firestore niega todo lo que ninguna regla permite, y las reglas no
tienen ningún `match` de último recurso.

Resultado: **la app original no puede leer ni escribir nada**. No es que
sincronice mal; no sincroniza. Es lo que vos ya viste.

## Por qué no recomiendo agregarle las reglas

Es el arreglo de tres líneas, y por eso es el tentador:

```
match /depositos/{uid} { allow read, write: if request.auth.uid == uid; }
match /altas/{id}      { allow read, write: if request.auth != null; }
```

Andaría. Y sin embargo:

**1. Es justo el muro que te hizo empezar de nuevo.** En el arranque del proyecto
quedó escrito el motivo: en la original el depósito colgaba de la persona
(`bro_cuentas/{uid}`, hoy `depositos/{uid}`), así que el encargado no veía el
trabajo del Bro, y el guardado reescribía el depósito entero con un candado de un
solo escritor, así que con tres Bros el segundo no podía guardar. Volver a
abrirle la puerta a ese modelo es pagar de nuevo el problema que ya pagaste.

**2. Dos modelos en una base se contagian.** Cada vez que se toquen las reglas
hay que acordarse de las dos formas. Ya pasó una vez en este proyecto: dos
bloques viejos de clientes y pedidos, escritos cuando el módulo no existía,
convivían con los nuevos, y **el más permisivo mandaba y aflojaba todo**. Lo
agarró el banco como "un vendedor pudo mandar el pedido a preparación". Lo mismo
va a pasar acá, y la próxima vez puede no agarrarlo nadie.

**3. Los clones.** La plataforma se va a clonar con una Firebase por cliente a
medida que se venda. Si el proyecto lleva adentro la app vieja, cada clon nace
con ella: colecciones que ese cliente no usa, reglas que nadie entiende, y un
día alguien pregunta qué es `/depositos` y no hay quien conteste.

**4. `allow write` sobre un documento entero no tiene vuelta atrás.** Es lo
contrario de lo que sostiene esta plataforma, donde el libro es append-only y ni
el admin lo toca.

## Lo que propongo

**Un proyecto de Firebase propio para la Bro° original.** Se llama, por ejemplo,
`bro-original`, y queda igual a como está hoy: mismo modelo, mismas colecciones,
mismas reglas de ella. No se migra nada de forma: se mudan los datos tal cual.

Lo que cambia en la app original es **un archivo**: su configuración de Firebase.
Nada de su código.

### Por qué así y no al revés

Mover la app VIEJA y dejar quieta la nueva, y no al revés. Tres razones, y la
tercera es la que manda:

- La plataforma nueva ya tiene reglas publicadas, ocho índices creados y su
  configuración dentro del archivo que se sube. Moverla es mover todo eso.
- La original no va a crecer más: lo que se mude queda mudado para siempre.
- **Los usuarios.** Las cuentas viven en el proyecto, no en la base. Si se muda
  la plataforma nueva, cada encargado y cada Bro pierde su cuenta. Si se muda la
  original, el que pierde la cuenta es el de la app que estamos dando de baja.

### Qué pasa con la gente que hoy usa la original

Acá necesito que me digas algo: **¿hay alguien usándola hoy con datos que le
importen?**

- **Si no**: el proyecto nuevo arranca vacío, se cambia la configuración, y listo.
  Es media hora.
- **Si sí, pero son pocos**: cada uno vuelve a entrar una vez en el proyecto
  nuevo y se le copian sus dos colecciones. Se hace de a uno y se verifica de a
  uno.
- **Si sí, y son varios**: hay que exportar y volver a importar, y **los uid
  cambian**, porque son de Auth y no de la base. Eso significa reescribir la
  clave de cada documento de `/depositos`. Se puede, pero es el único camino de
  los tres que toca datos de verdad, y no lo haría sin mostrarte antes, documento
  por documento, qué se mueve y adónde.

## Lo que hace falta de tu lado

1. **Decir si hay datos en uso** en la Bro° original, y de cuánta gente.
2. **Crear el proyecto nuevo en la consola** (como el primero: crear la empresa y
   el primer admin nunca se hace desde la app, a propósito).
3. **Pasarme su configuración web**, que no es secreta y se versiona.

Con eso armo el cambio de configuración de la app original y el guion de la
mudanza, con los documentos a la vista antes de tocar uno.

## Lo que NO propongo, y por qué

- **Tocar las reglas de esta plataforma.** Me pediste consultarte y además no
  hace falta: la separación no les agrega ni una línea. Quedan como están.
- **Borrar nada de la original.** Mientras no esté andando en su proyecto nuevo,
  sus datos se quedan donde están. Se copian, no se mueven.
- **Reescribir la app original** para que use el modelo nuevo. Esa app muere; lo
  que vale de ella ya está acá. Reescribirla es trabajo pagado dos veces.
