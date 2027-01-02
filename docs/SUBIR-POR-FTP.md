# Subir la plataforma por FTP

> `sofisticado.uy/bro` ya no va por FTP: se publica sola desde `main`. Ver
> [`PUBLICAR-POR-FTP.md`](PUBLICAR-POR-FTP.md), punto 0. Esto queda para otras instalaciones.

Lo que va al hosting es **el contenido de `publico/`**, nada más. Ni `pruebas/`,
ni `docs/`, ni `firebase/`, ni `clientes/`: eso es del desarrollo y no tiene por
qué estar en un servidor público.

## Dónde va

En `sofisticado.uy/bro`. Tienen que quedar `index.html`, `terminal.html` y las
carpetas `css/`, `js/`, `img/`, `fonts/` **sueltos ahí adentro**, no dentro de
una carpeta `publico`. Es decir: se sube el CONTENIDO de la carpeta, no la
carpeta.

Si queda bien, estas dos direcciones abren:

- `https://sofisticado.uy/bro/` — la pantalla del encargado
- `https://sofisticado.uy/bro/terminal.html` — la del Bro

## Qué se sube

78 archivos, 2,9 MB en total.

```
.htaccess                  ← OJO: archivo oculto, ver abajo
index.html                 la pantalla del encargado
terminal.html              la del Bro
vendedor.html              la del vendedor
manifest.webmanifest       para que se instale como app
sw.js                      el que la hace andar sin señal
recreo.php                 el único archivo que necesita PHP
css/     2 archivos        base.css y temas.css
fonts/   2 archivos        Outfit y Manrope (57 KB entre las dos)
img/    15 archivos        los íconos y las fotos de los ambientes
js/     53 archivos        toda la plataforma, Firebase incluido
```

## Las tres cosas que se pasan por alto

1. **`.htaccess` empieza con punto, así que es un archivo oculto y muchos
   clientes de FTP no lo muestran.** En FileZilla: Servidor → Forzar mostrar
   archivos ocultos. Sin él, el navegador puede servir una versión vieja de
   `sw.js` y la app queda clavada en la anterior aunque subas la nueva.
2. **Modo binario** para `.woff2`, `.webp` y `.png`. En FileZilla el modo
   automático ya lo hace bien; si tenés el modo forzado en ASCII, las fotos y
   las tipografías llegan rotas.
3. **`recreo.php` necesita PHP en el hosting.** Si no está, el recreo avisa que
   no pudo traer el fútbol, la Fórmula 1 ni las noticias, la radio anda igual y
   todo el trabajo del depósito anda igual. Nada más depende de PHP.

## Cuando subís una versión nueva

Se suben sólo los archivos que cambiaron, y **siempre `sw.js`**: adentro tiene
un número de versión, y es ese número el que le avisa a los celulares que hay
algo nuevo. Si no lo subís, siguen con la versión vieja guardada.

## Lo que NO se sube nunca

- Las credenciales del FTP. Van como secreto del repositorio en GitHub, nunca
  en un archivo, ni siquiera en uno que no se suba.
- `firebase/*-serviceaccount.json` ni ninguna clave de servicio.
- La carpeta `pruebas/`: son los bancos de prueba, no sirven en el servidor.

La configuración de Firebase que está en `js/config.js` **sí va**, y no es un
secreto: viaja en el navegador de cualquiera que abra la página. Lo que cuida
los datos son las reglas de Firestore.
