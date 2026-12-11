# Lista de ejército: modo Editar / Batalla, adjuntos, duplicar y ajustes

## Para qué

La pantalla de una lista mezcla montar el ejército con consultarlo en la mesa. Con escuadrones
como los Kasrkin las armas salen repetidas y las no elegidas casi no se leen. Además se borran
unidades sin querer y no hay forma de duplicar una.

## Qué se construye

### 1. Modo Editar / Batalla

- Se guarda en cada lista (`RosterList.battleReady?: boolean`, sin valor = Editar), así que sigue
  a la lista entre dispositivos. No viaja en la exportación de texto ni en el QR.
- Barra fija en rejilla de 2×2: puntos arriba a la izquierda, "Quedan N pts" debajo; interruptor
  pequeño arriba a la derecha y "+ Añadir" pequeño debajo, alineado a la derecha y del mismo alto.
  La barra de progreso se mantiene.
- Interruptor: **Editar en amarillo** (`gold-bright`) y **Batalla en verde** (`deck-hold`) cuando
  está marcado. No cambia de sitio al cambiar de modo.
- En Batalla se ocultan: "+ Añadir", duplicar, quitar, opciones de equipo, selector de tamaño,
  botones de adjuntar, Warlord y mejora, "Cambiar" destacamento y la caja de composición y equipo
  (describe el equipo de serie y puede contradecir lo elegido).
- En Batalla quedan como texto: a quién va adjunto, la mejora elegida (con su regla) y el Warlord.
  Nombre y límite de la lista no se editan.
- En Batalla siguen: perfiles, habilidades, armas, reglas, Ficha, Mathhammer y Exportar.

### 2. Armas

El formato **no cambia** (mismas cajas y separación Jefe / Normales).

- Editar: salen todos los perfiles, como hoy; los no elegidos, claramente legibles (hoy van al 40 %).
- Batalla: solo los que lleva la unidad. Un grupo sin armas no se pinta.

### 3. Unidades adjuntas

- El escuadrón va sangrado bajo su líder o apoyo, con línea roja a la izquierda. Con dos
  personajes, los dos van encima y el escuadrón sale una vez.
- El grupo vive en Personajes. El escuadrón deja de salir en su sección.
- "(líder)" o "(apoyo)" en gris y minúscula detrás del nombre. Si no cabe, se corta el nombre.
- Desaparecen las líneas "Adjuntado a" y "Liderado por".
- Cada unidad muestra sus puntos; no se suman por grupo.
- Se aplica igual en Editar y Batalla.

### 4. Duplicar unidad

- Icono junto a quitar, solo en Editar. La copia sale justo debajo.
- Copia tamaño, armas, equipo y nombre propio. No copia mejora, Warlord ni adjunto.
- Bloqueado, diciendo el motivo, si se llega al máximo de copias (Epic Hero = 1) o si una unidad
  aliada Deathwatch superaría los 500 puntos.

### 5. Confirmar al quitar una unidad

- Diálogo con el estilo de la app: "¿Quitar Kasrkin de la lista?", Quitar / Cancelar.
- Si tenía personajes adjuntos, dice que se quedan en la lista sueltos.
- Sustituye a la idea de "Deshacer". Borrar una lista entera ya pide confirmación hoy.

### 6. Ajustes por usuario

- Entrada "Ajustes" en el menú de la cuenta. Valen para todas las listas.
- Dos opciones, activadas por defecto:
  - Confirmar antes de quitar una unidad.
  - Mostrar las unidades adjuntas bajo su líder. Desactivada, la lista se ordena como hoy.
- Se guardan en la cuenta: columna `users.settings` (`jsonb`, por defecto `{}`),
  `PUT /api/auth/settings`, y `settings` incluido en login, registro, restablecer y `me`.
- Añadir otra opción más adelante no requiere tocar la base de datos.

### 7. Arreglo de datos (descartado al implementarlo)

El `power weapon` del sargento Kasrkin no tiene perfil **a propósito**: la errata oficial del
Faction Pack de Astra Militarum dice que se borre. No se añade. Lo que se lleve sin perfil de
arma sale en Batalla en la línea "Equipo".

### 8. "npm error signal SIGTERM" en el servidor

No es una caída: Railway para el contenedor viejo en cada despliegue y `npm` lo cuenta como error.
El registro del 10-12 es de la versión desplegada el 09-12; el cierre limpio (`8bae558`) llegó a
`main` dos minutos antes de esa parada, así que la versión parada aún no lo tenía.

Queda por hacer, porque con `npm` por medio la señal puede no llegar a Node:

- Cambiar en `server/README.md` el comando de arranque a `node server/src/index.js` (también quita
  los avisos de `--omit=dev` y de `.env not found`).
- En Railway, poner ese mismo comando en Start Command. Lo hace el dueño del proyecto.
- Comprobar en el siguiente despliegue que el registro dice "SIGTERM recibido" y no hay
  `npm error`.

## Qué no se toca

Ficha de unidad, Mathhammer, formato de exportación y la forma de calcular puntos.

## Formas consideradas

| Decisión | Opciones | Elegida |
| --- | --- | --- |
| Modo | Por lista y guardado / botón por tarjeta / sin guardar | Por lista y guardado: un solo toque y no se pierde al reabrir |
| Ajustes | En la cuenta / en el navegador | En la cuenta: se pidió por usuario, no por dispositivo |

## Criterio de quien lo construya

- Contador de cada sección: cuenta grupos, no unidades.
- Adjuntos encadenados (vía mejora): un solo nivel, bajo la unidad que no va adjunta a nadie.
- Actualizar `CLAUDE.md` en el mismo cambio.

## Comprobación

`npm run lint` y `npm run build`. Para probarlo en pantalla hace falta un `server/.env` con una
base de datos Postgres, que hoy no existe en este equipo.
