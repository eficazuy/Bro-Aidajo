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

Por FTP, tal cual, sin compilar nada. **Se sube el contenido de `publico/`**, no la carpeta
entera y no el repositorio. Todas las rutas son relativas, así que anda en la raíz del dominio
o en una subcarpeta, indistinto.

Los pasos completos, y cómo se arma un cliente nuevo, están en
[`docs/PUBLICAR-POR-FTP.md`](docs/PUBLICAR-POR-FTP.md).

## Estado

**Paso 1 hecho:** empresa, miembros, login del admin, alta de un Bro por QR y el aviso de versión
nueva. El orden de los pasos que siguen está en la sección 8 de
[`docs/MODELO-DE-DATOS.md`](docs/MODELO-DE-DATOS.md); el que viene es el de los maestros.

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
