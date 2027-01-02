# Bro Aidajo

Plataforma de gestión de depósito. Dos perfiles de trabajo y un módulo de ventas aparte:

- **Admin** — la PC del que dirige la operación. Maestros, importaciones, inventarios, tareas,
  equipo y tablero en vivo.
- **Bro** — el celular del que trabaja en el piso. Controlar cargas, armar y mover pallets,
  contar, escanear.
- **Vendedor** — módulo de pedidos, apagado de fábrica. Se puede entregar a alguien de afuera
  del depósito sin abrirle el inventario.

Reusa la Firebase del proyecto Bro°. La versión anterior queda discontinuada.

---

## Qué hay en cada carpeta

| carpeta | qué es |
|---|---|
| `publico/` | **lo único que se sube por FTP.** Es la raíz del sitio |
| `docs/` | el modelo de datos y las reglas de trabajo. No se sube |
| `firebase/` | las reglas y los índices de Firestore. No se sube por FTP: se publican en la consola de Firebase |
| `pruebas/` | el banco de pruebas. No se sube |
| `clientes/` | la configuración de cada cliente vendido: un archivo por cliente. No se sube entera, se sube sólo el del cliente que corresponda |

## Cómo se publica

`sofisticado.uy/bro` se publica sola: se manda el cambio a `main` y, si las pruebas pasan, sale.

Las instalaciones de otros clientes van por FTP, tal cual, sin compilar nada. **Se sube el contenido de `publico/`**, no la carpeta
entera y no el repositorio. Todas las rutas son relativas, así que anda en la raíz del dominio
o en una subcarpeta, indistinto.

Los pasos completos, y cómo se arma un cliente nuevo, están en
[`docs/PUBLICAR-POR-FTP.md`](docs/PUBLICAR-POR-FTP.md).

## Estado

**Pasos 1 a 6 hechos, con el terminal del Bro:** empresa, miembros, login del admin, alta de un Bro por QR, el aviso de
versión nueva, los maestros de productos y posiciones con carga masiva por planilla, y el motor
de stock: existencias, el libro de movimientos, carga, traslado y ajuste con motivo, andando sin
señal y con varios Bros a la vez, y los pallets: armar, ubicar, mover, desarmar, rearmar y la
etiqueta con QR, y el control de cargas en el muelle, donde controlar no es ingresar. El celular
del Bro ya escanea con la cámara las etiquetas de posiciones y pallets, busca por código de
barras o por nombre, carga y saca mercadería, maneja pallets y controla las cargas. Los
inventarios se cuentan por zona, posición, producto, listado o ABC, a ciegas, con recuento de
las diferencias y ajuste firmado que nunca es automático, y con la opción de frenar los
movimientos en esas posiciones mientras se cuenta. Y el encargado manda tareas al celular del
Bro, que **se cierran con el trabajo y no con un tilde**, sobre un tablero de hoy que se
actualiza solo. Y la mercadería sale: clientes, pedidos, reserva, preparación con FEFO y
recorrido, despacho, y una pantalla aparte para el vendedor, que ve el disponible y nunca el
total. El orden de los pasos que siguen está en la sección 8 de
[`docs/MODELO-DE-DATOS.md`](docs/MODELO-DE-DATOS.md); lo que queda es la estética por temas.

Para instalar un cliente nuevo, con su propia Firebase y su propio FTP, está
[`docs/INSTALAR-UN-CLIENTE.md`](docs/INSTALAR-UN-CLIENTE.md) con la secuencia completa.

## Verlo en tu computadora

El navegador no deja abrir estos archivos con doble clic, porque la plataforma está hecha de
módulos y los bloquea cuando vienen de un `file://`. Hace falta un servidor, y alcanza con uno
de una línea. Parado en la carpeta del proyecto:

```
python3 -m http.server 8080 --directory publico
```

y después abrís <http://localhost:8080>. Si no tenés Python, con Node sirve `npx serve publico`.

Para que haga algo de verdad necesita una Firebase: completás `publico/js/config.js` con los
datos del proyecto y prendés el acceso anónimo en Authentication. `localhost` ya viene
autorizado en Firebase, así que no hay que tocar nada más.

Dos cosas no andan en `localhost` y sólo se ven con el sitio arriba por HTTPS: instalar la PWA
en el celular y la cámara del Bro. Para probar eso, subilo al FTP.

## Las pruebas

```
npm install
npm run emulador      # en una terminal, y se deja corriendo
npm run probar        # en otra
```

`probar-qr.js` le hace leer los códigos a jsQR, que es de otra gente, y los lee tapados.
`probar-paso-1.js` abre las páginas de verdad en un navegador, escribe en los campos, toca los
botones y **lee el QR de la pantalla como lo leería la cámara de un celular**. Las dos entran por
la misma puerta que el usuario: una prueba que arma los datos por su cuenta se da la razón a sí
misma.

El emulador necesita Java. Con Java 21 hay que quedarse en `firebase-tools` 13, que es la versión
que fija `package.json`: de la 14 en adelante piden Java 25.

## Antes de tocar una línea

Leé [`docs/METODO.md`](docs/METODO.md). Son seis reglas y salieron todas de algo que ya pasó.
