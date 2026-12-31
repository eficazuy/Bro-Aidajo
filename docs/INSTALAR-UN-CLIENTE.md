# Instalar un cliente nuevo

Cada cliente es su propia Firebase y su propio FTP: así nadie comparte datos con nadie y un
cliente que se va se lleva lo suyo. Esto es lo que hay que hacer, en orden, y toma una tarde la
primera vez.

**Lo que NO se puede hacer desde la app, a propósito:** crear la empresa y el primer admin. Las
reglas dicen `allow create: if false` para la empresa, y dar de alta un miembro ya pide ser
admin. Si la app pudiera crearse su propia empresa, cualquiera que abra la página podría crear
una y quedarse adentro. Así que el primer usuario lo crea Sofisticado desde la consola, con dos
documentos a mano, y de ahí en adelante todo sale de la pantalla.

## 1. El proyecto

1. En la consola de Firebase, **Agregar proyecto**. Nombre: el del cliente.
2. **Firestore Database → Crear base de datos**, modo producción, región `southamerica-east1`
   (São Paulo), que es la más cerca. La región no se cambia después.
3. **Authentication → Comenzar**, y habilitar dos proveedores:
   - **Correo electrónico/contraseña**, para el admin y los vendedores.
   - **Anónimo**, para los Bros. Un Bro entra por QR y no tiene mail; la sesión anónima es lo
     que le da identidad para firmar su trabajo.
4. **Configuración del proyecto → Tus apps → Web**, registrar una app y copiar el objeto de
   configuración.

## 2. La app

1. Copiar `clientes/_modelo.js` como `clientes/<el-cliente>.js`, pegar ahí esa configuración
   y copiar el archivo **encima de `publico/js/config.js`**, que es lo que se sube. El
   repositorio lo trae con los datos de la instalación de Sofisticado: si no se reemplaza, el
   cliente nuevo abre apuntando al depósito de otro, cosa que se ve en la primera pantalla.
   Es el único archivo que
   cambia entre un cliente y otro. **Esas claves van a la vista y está bien**: cualquiera las ve
   mirando la página. Lo que cuida los datos son las reglas.
2. En el mismo archivo, prender los módulos que el cliente compró. Un módulo apagado no existe:
   no aparece en la navegación, no se llega escribiendo el hash y su archivo ni se descarga.
3. Subir `publico/` por FTP tal cual, sin compilar nada. Ver `PUBLICAR-POR-FTP.md`.

## 3. Las reglas y los índices

Desde la carpeta `firebase/`, con el Firebase CLI y la sesión iniciada:

```bash
firebase deploy --only firestore:rules,firestore:indexes --project EL-PROJECT-ID
```

**Esto no es opcional y es el paso que más se olvida.** El emulador con el que se prueba acá se
inventa los índices al vuelo; la Firebase real no. Una consulta sin su índice declarado pasa
todas las pruebas y falla recién en lo del cliente, con un error en la consola que el encargado
no va a saber leer. Los índices están declarados en `firestore.indexes.json` y hay una prueba,
`npm run probar-consultas`, que verifica que ninguna consulta del código se haya quedado sin el
suyo.

Los índices tardan unos minutos en construirse. Hasta que la consola los muestre **Habilitado**,
algunas pantallas van a venir vacías.

## 4. El primer admin

1. **Authentication → Usuarios → Agregar usuario**, con el correo del encargado. No le mandes
   una contraseña por mail: creá el usuario y usá **Restablecer contraseña**, que manda un link
   para que la ponga él. Vos no necesitás saberla; el control viene de ser dueño del proyecto,
   no de conocer la clave. Desde la consola se deshabilita la cuenta igual.
2. Copiar el **UID** de ese usuario.
3. **Firestore → Iniciar colección**, y crear estos dos documentos a mano:

**`usuarios/{el UID que copiaste}`**

| campo | tipo | valor |
|---|---|---|
| `empresaId` | string | `empresa` |
| `rol` | string | `admin` |
| `activo` | boolean | `true` |
| `nombre` | string | el nombre del encargado |

**`empresas/empresa`**

| campo | tipo | valor |
|---|---|---|
| `nombre` | string | el del cliente |
| `plan` | string | el que corresponda |
| `creada` | timestamp | hoy |
| `config` | map | `{ brosDanAltas: false }` |

El id `empresa` no es casualidad: es el que dice `EMPRESA.id` en `config.js`, y como cada cliente
tiene su propia Firebase, no hace falta que sea otro. `plan` y `creada` no los puede cambiar ni
el admin desde la app: si pudiera, el cliente se pone VIP solo.

`brosDanAltas` apagado quiere decir que los maestros los carga el encargado. Un Bro igual puede
dar un alta cuando el encargado se lo pide con una tarea, porque mandar la tarea es darle el
permiso, y queda firmado quién la dio.

## 5. La vuelta de reconocimiento

Antes de entregarlo, con la Firebase de verdad y no con el emulador:

1. Entrar como admin y que el tablero abra sin errores en la consola del navegador.
2. Cargar dos productos y dos posiciones, por planilla.
3. Dar de alta un Bro y conectar un celular con el QR.
4. Desde el celular: cargar mercadería en una posición, armar un pallet, moverlo.
5. Que el movimiento aparezca en el tablero del admin sin recargar la página.
6. Poner el celular en modo avión, cargar algo, y ver que suba solo al volver.
7. Mirar la consola del navegador en cada pantalla. **Un error de índice faltante aparece ahí y
   en ningún otro lado**, con un link que lo crea de un clic; si aparece uno, hay que agregarlo
   a `firestore.indexes.json` y desplegarlo de nuevo, porque el próximo cliente lo va a tener
   igual.
