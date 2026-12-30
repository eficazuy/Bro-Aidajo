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
| `clientes/` | la configuración de cada cliente vendido: un archivo por cliente. No se sube entera, se sube sólo el del cliente que corresponda |

## Cómo se publica

Por FTP, tal cual, sin compilar nada. **Se sube el contenido de `publico/`**, no la carpeta
entera y no el repositorio. Todas las rutas son relativas, así que anda en la raíz del dominio
o en una subcarpeta, indistinto.

Los pasos completos, y cómo se arma un cliente nuevo, están en
[`docs/PUBLICAR-POR-FTP.md`](docs/PUBLICAR-POR-FTP.md).

## Estado

**Nada construido todavía.** El modelo de datos está cerrado y revisado; el orden de
construcción está en la sección 8 de [`docs/MODELO-DE-DATOS.md`](docs/MODELO-DE-DATOS.md).

## Antes de tocar una línea

Leé [`docs/METODO.md`](docs/METODO.md). Son seis reglas y salieron todas de algo que ya pasó.
