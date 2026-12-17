# ODN Asistente · v3.13.0 (Etapas 1 a 5 + Limpieza ODN + AICC + Grupos)

> **Estado documentado:** 16/12/2026 · Manifest V3 versión `3.13.0`. Las instrucciones siguientes describen el estado del código incluido en esta carpeta.

Extensión para **Google Chrome y Microsoft Edge** (Manifest V3) que ayuda al asesor de mesa a validar las actividades de **Construcción de FAT's**. La validación consiste en cruzar lo que el técnico registró en **Oracle Field Service (TOA)**, en el formulario **RF - ODN**, con la red real en **ODN Visualizer (Huawei iMaster NCE)**.

> **Para otra IA o desarrollador:** este README tiene **todo el contexto** del proyecto: negocio, proceso, decisiones, arquitectura, estado por etapas y errores conocidos. Lee primero la sección [Para otra IA](#13-para-otra-ia), que incluye un **mapa rápido «qué cambiar → en qué archivo y función»**, para hacer cambios sin leer todo el código. Si la extensión falla, pide al usuario el texto de **Diagnóstico** (panel flotante → Diagnóstico → *Copiar diagnóstico*); desde la v3.11.1 ese texto trae también los **tiempos por paso**.

### Resumen en 30 segundos

  - **(A) Revisión TOA** — panel en la pestaña de **Oracle**. Abre cada actividad *Construcción de FAT's* completada, busca su FAT en **ODN**, pega los cintillos (ODN manda), marca casillas y pide **«¿Todo correcto?»** antes de cada OK.
  - **(B) Limpieza ODN** — panel en la pestaña de **ODN**. Toma filas de la hoja de Google «LIMPIEZA ODN» (Apps Script), busca el FAT por **Device SN**, corrige Name y Region en *Modify* y escribe el resultado en la hoja.
  - **Grupos (v3.13.0, §16)** — varios TOA y varios ODN a la vez: cada TOA trabaja con **su** ODN y reserva cada actividad para que otro grupo no la tome. Con un solo TOA y un ODN todo funciona como siempre.
- **Reglas que nunca cambian:** nada se guarda ni se envía en Oracle sin que el usuario pulse **Aceptar**; ODN es la fuente de verdad; Casos FAT nunca se cambia; Aprovisionamiento solo si está vacío; las fotos no se tocan.
- **Todo se prueba con páginas simuladas** (jsdom, `npm test`) y luego el usuario lo prueba en la PC del trabajo (el servidor de ODN, `192.168.57.45:31943`, solo se abre desde allí).

---

## Índice

1. [Instalación y uso](#1-instalación-y-uso)
2. [Contexto del negocio](#2-contexto-del-negocio)
3. [Proceso manual que se quiere automatizar](#3-proceso-manual-que-se-quiere-automatizar)
4. [Decisiones acordadas con el usuario](#4-decisiones-acordadas-con-el-usuario)
5. [Estado por etapas](#5-estado-por-etapas)
6. [Arquitectura y archivos](#6-arquitectura-y-archivos)
7. [Reglas implementadas](#7-reglas-implementadas)
8. [Mensajes entre partes y formato de resultados](#8-mensajes-entre-partes-y-formato-de-resultados)
9. [Diagnóstico de errores](#9-diagnóstico-de-errores)
10. [Errores y limitaciones conocidos](#10-errores-y-limitaciones-conocidos)
11. [Pruebas automáticas](#11-pruebas-automáticas)
12. [Historial de versiones](#12-historial-de-versiones)
13. [Para otra IA](#13-para-otra-ia)
14. [Limpieza ODN (v3.8.0)](#14-limpieza-odn-v380)
16. [Grupos: varios TOA y varios ODN (v3.13.0)](#16-grupos-varios-toa-y-varios-odn-v3130)

---

## 1. Instalación y uso

### Instalar (extensión "descomprimida")

1. Descomprime la carpeta `ODN-Asistente` en tu PC.
2. Abre `chrome://extensions` (Chrome) o `edge://extensions` (Edge).
3. Activa el **Modo de desarrollador**.
4. Pulsa **Cargar descomprimida** y elige la carpeta `ODN-Asistente`, la que contiene `manifest.json`.
5. **Recarga con F5** las pestañas de Oracle y de ODN que ya estaban abiertas. Si no se recargan, la extensión no puede entrar a ellas (error `E-COM-02`).

> Si instalas una versión nueva encima de otra: en `chrome://extensions` pulsa el ícono **⟳ (Actualizar)** de la tarjeta "ODN Asistente" y vuelve a recargar las pestañas.

### Usar

Abre **Oracle** y **iMaster NCE (ODN)** en el **mismo navegador**, en ventanas lado a lado. En Oracle aparece el **panel flotante "ODN Asistente"**, abajo a la derecha (el ícono de la extensión lo muestra u oculta). El panel tiene estos botones (desde la v3.8.0 ya no está «Validar en ODN»):

| Botón | Dónde usarlo | Qué hace |
|---|---|---|
| **Revisar esta actividad** | Oracle en **Detalles de actividad** o **RF - ODN** | Revisa la actividad abierta de principio a fin (§3, pasos 3 a 9) y vuelve a la consola. |
| **Revisión continua** | Oracle en la **Consola de despacho** | Pone la fecha de hoy y revisa una actividad tras otra hasta que no queden (§3, pasos 1 a 9). |
| **Abrir panel de Limpieza ODN →** | Cualquier pantalla de Oracle | Pasa a la pestaña de ODN y abre allí el **segundo panel**, «Limpieza ODN» (§14). En ODN también se abre con el ícono de la extensión. |

Durante la revisión, el panel **pregunta** y espera tu respuesta:
- **¿El FAT cuenta con imagen IA?** → Sí / No (antes abre *View Installation Diagram* en ODN).
- **Nombre del FAT distinto o fuera de nomenclatura** → Corregir en ODN / Está bien / Marcar como observado.
- **Observaciones Asesor** → casillas con las observaciones predefinidas (las detectadas ya vienen marcadas) + texto libre. *Editar lista* para cambiarlas.
- **¿Todo correcto?** → *Aceptar y enviar* (pulsa OK y guarda) o *No, pausar* (esperar a que corrijas a mano y luego continuar).
- **Necesito tu ayuda** → aparece cuando la extensión no encuentra algo. Lo haces a mano y pulsas *Ya lo hice, continuar*. Queda registrado en Diagnóstico.

En cualquier pregunta puedes **Saltar actividad** o **Detener**. Si algo falla, pulsa **Diagnóstico** (abajo en el panel) → **Copiar diagnóstico**: el texto incluye los errores **y la bitácora** de actividades revisadas.

---

## 2. Contexto del negocio

| Término | Significado |
|---|---|
| **TOA / Oracle Field Service** | Sistema donde el técnico registra la orden de trabajo. La consola es **"Consola de despacho → Retiro de Acometidas SUR"**. |
| **Actividad** | Una orden de trabajo (ej. ID `24044101`), del tipo **"Construcción de FAT's"**, con estado *Iniciado* o *Completado*. |
| **RF - ODN** | Formulario de la actividad (menú **⋯ → RF - ODN**) con Plano, Número de FAT, Bornes Ocupados, foto del FAT rotulado, foto y `Num_Cintillo_XX` de cada borne, y las casillas **Registro ODN** y **Verificador de Mesa ODN**, más el campo **Observaciones Asesor**. |
| **ODN / iMaster NCE** | Sistema de Huawei con la red óptica real (puerto `:31943`). Árbol: región → SUR → CUSCO → SAN SEBASTIÁN → plano. |
| **Plano** | Código de zona: 4 letras + 3 dígitos + guion + letra (ej. `CZSS052-F`). |
| **FAT** | Caja terminal de fibra. En ODN aparece en las pestañas **SUB BOX** o **END BOX** con un *Device Name* como `CZSS052-F/FAT[01,85,01](04)`. |
| **Puerto / borne** | Cada salida del FAT (1 a 8). En ODN, la tabla **Port Connection Details** muestra `Port No` y `ONT Name`. |
| **Cintillo** | Etiqueta física del cable del cliente (ej. `7783011`). Debe coincidir con el **ONT Name** del puerto en ODN. |
| **Imagen IA** | El técnico escanea los bornes con IA y el sistema registra los cintillos. Se verifica en ODN con **"View Installation Diagram"** (dentro del detalle del FAT). Es un **término del negocio**, no un elemento HTML. |
| **Full Claro** | Casilla en *Detalles de actividad*. Se marca **al empezar** a revisar una actividad, para que otro asesor no la tome. |
| **Revisión Overlap** | Casilla en *Detalles de actividad* que se marca cuando la actividad queda **observada**. |

**Regla de oro: ODN manda.** El técnico puede registrar mal los datos en TOA, pero no puede modificar ODN. Los cintillos y los Bornes Ocupados de TOA se corrigen según ODN. **Las fotos nunca se modifican**: las sube el técnico.

---

## 3. Proceso manual que se quiere automatizar

Flujo reconstruido con capturas del usuario. Desde la v3.2.0, **Revisión continua** hace los pasos 1 a 9 y **Revisar esta actividad**, los pasos 3 a 9, siempre con confirmación del usuario antes de enviar.

| Paso | Sistema | Acción |
|---|---|---|
| 1 | Oracle, consola | Poner la fecha de hoy con las flechas ‹ › y elegir la siguiente actividad: **Completado**, **Construcción de FAT's**, **sin Full Claro**. |
| 2 | Oracle, Detalles | Abrirla y marcar **Full Claro**. |
| 3 | Oracle | **⋯ → RF - ODN**. Aparece "¿Guardar los cambios?" → **Guardar** y se abre RF - ODN. |
| 4 | Oracle, RF - ODN | Leer el plano, el FAT, los bornes con foto y los cintillos. |
| 5 | ODN | Buscar el plano en el árbol → SUB BOX / END BOX → abrir el FAT. Alternativas: **Filter → Device Name** o **Resource Map**. |
| 6 | ODN + Oracle | Validar el **nombre** (nomenclatura y coincidencia con TOA), la **cantidad** (bornes con foto = puertos ODN) y **cada cintillo** contra su puerto. |
| 7 | ODN | Si el nombre está mal: ícono azul junto a **Basic Information** → **Modify** → escribir el nombre correcto → **OK**. Antes, el usuario confirma. |
| 8 | ODN | Abrir **View Installation Diagram** y revisar si tiene **imagen IA** (lo decide el usuario: Sí / No). |
| 9a | Oracle | **Todo conforme:** pegar los cintillos de ODN (sin el 0 inicial), corregir **Bornes Ocupados**, marcar **Registro ODN** + **Verificador de Mesa ODN** → **OK** → **Guardar** → siguiente actividad. |
| 9b | Oracle | **Observado** (sin IA, fotos mal, cantidad distinta, etc.): marcar solo **Verificador de Mesa ODN**, escribir **Observaciones Asesor**, marcar **Revisión Overlap** → OK → Guardar → siguiente actividad. |

---

## 4. Decisiones acordadas con el usuario

| Tema | Decisión |
|---|---|
| Qué actividades tomar | Barras del **Gantt** (`.toaGantt-tb[aid]`) con `data-activity-status="complete"`, tipo **Construcción de FAT's**, **fecha de hoy** y **sin Full Claro**. Se **omiten sin abrir** las que tienen **💯** (ya validadas con Full Claro) o **⭕** (observadas). Las iniciadas (verdes) se ignoran. |
| Abrir una actividad | 1 clic; si no abre, doble clic; hasta 3 intentos, hasta ver «Detalles de actividad». El **ID** se toma del atributo `aid` (o de Detalles antes de entrar a RF - ODN). |
| Al abrir una actividad | Marcar **Full Claro** → botón **RF - ODN** de la barra (`[data-ofsc-id="rf_ODN"]`; si no cabe, ⋯ Acciones → RF - ODN) → **Guardar** en el aviso. |
| Aprovisionamiento | **Nunca se modifica** (tampoco Casos FAT). **«FAT Observado»** con Caso FAT → **no se busca en ODN**: Full Claro + Registro ODN ✔ + Verificador ✔ → «¿Todo correcto?» → OK → Guardar, **sin Revisión Overlap**. Si **Casos FAT está vacío** → pausa hasta que el usuario dé su conformidad y luego igual. **«Creación + aprovisionamiento»** y **«Solo aprovisionamiento»** → flujo normal. |
| Expansión | Nombre en ODN termina en **«EXP»** ⇔ casilla **Expansión** (`data-label="Z_5"`) marcada. Si no coincide → alerta y **pausa** → «Ya lo corregí» → se vuelve a leer la casilla y el nombre en ODN (LEER_FAT_ABIERTO) hasta que coincida. |
| Nomenclatura en TOA (v3.4.0) | **Antes de buscar en ODN** se revisa que el **Plano** cumpla `XXXX000-X` y que el **Número de FAT** sea válido. Si no: se propone la corrección (mayúsculas, guion, ceros) y, **tras aceptar**, se escribe en el campo Plano de Oracle (`data-label="RF_PLANO"`). Luego se busca. |
| Número del FAT en ODN (v3.4.0) | Se compara **solo con el número entre paréntesis al final**: `(02)`. Un `02` dentro de los corchetes `[01,02,02]` ya no cuenta (antes abría el `(107)`). |
| Regla del 90 % (v3.4.0 → **v3.11.1**) | Primero se busca el **nombre exacto**. La similitud solo **perdona errores de formato**: «_» por «-», guion que falta, espacios, puntos, mayúsculas/minúsculas, paréntesis que faltan y formas de escribir EXP (mismo «esqueleto» de letras y números: `esqueleto()`, `soloFormato()`). Si cambia **una letra o un número** del plano (ej. `AQPP063-F` frente a `AQPP062-F`), **nunca se toma solo**: queda en `ODN.parecidosFat` y el panel pregunta **«¿Es este el FAT?»**; el usuario lo confirma con la foto del FAT rotulado en TOA. El número del FAT siempre debe ser el mismo. Si hay **varios** que sirven, el usuario elige. |
| Resource Map (v3.11.1) | Si el FAT no está en ODN Resource: Resource Map → OK del Warning → **Device Name** → plano **solo en la caja de ARRIBA** («Enter a device name.»; la de regiones de la izquierda se deja vacía) → el asistente **lee las sugerencias** y hace clic en el FAT que cumple la nomenclatura → si no está, **pide los hilos** y busca el nombre completo `PLANO/FAT[hilos](NN)` → si tampoco, el usuario lo busca a mano. En todos los casos el usuario ubica el círculo (canvas), pulsa *Details* y «Ya lo abrí» (o el flujo sigue solo al detectar el FAT abierto). Antes de cada búsqueda, si ODN quedó en el mapa, se vuelve a **ODN Resource**. |
| Orden de búsqueda (**v3.13.0**) | **El de siempre, como se hacía a mano:** **1)** plano en **«Enter a region name»** de Passive Device (árbol) → nodo del plano → SUB BOX / END BOX (con páginas). **2)** Si no aparece: Filter por **Device Name** en SUB BOX / END BOX → sistema + Filter Device SN. **3)** Si nada: Resource Map. El **sistema** (`fuzzy-search-device`, solo lectura, < 1 s) se consulta **a la vez** que el árbol, solo como apoyo: si confirma que el FAT **no existe** (lista completa < 20 y ningún nombre sirve), se deja de recorrer páginas y END BOX, no se usa el Filter y se va directo al Resource Map (el árbol espera el nodo del plano al menos 2 s). El sistema **nunca abre nada** por su cuenta. TOA nunca da el SN: es el identificador que ODN guarda junto a cada nombre. *(En la v3.12.1 el sistema iba primero y abría por Filter Device SN: el «region name» casi no se usaba y resultó más lento; el usuario lo notó.)* |
| Búsqueda por el sistema (v3.12.0) | Si el árbol y el Filter no encuentran el FAT, se consulta `GET /rest/odnvisualizerservice/web/v1/gis/fuzzy-search-device?input=<plano codificado DOS veces>&mapType=OSM&searchType=Name` (mismo origen, sesión abierta; el usuario comprobó estado **200** sin `roarand`). Devuelve `[{value, sn, lng, lat, netId}]`, como máximo ~20. Se elige el FAT con las reglas de siempre y se abre con el **Filter Device SN** (`buscarPorSn`, sin pulsar «ODN Resource»). |
| Paso al Resource Map (v3.12.0) | El Resource Map es **otra página**. Antes se pulsaba «Resource Map» a mitad de BUSCAR_FAT: la página cambiaba, la búsqueda se cortaba y `sendToTab` la **reintentaba desde el inicio** ya en el mapa (escribía en «Enter a region name», la borraba y pulsaba «ODN Resource»). Ahora BUSCAR_FAT responde `irAlMapa`; el panel llama `IR_AL_MAPA` (responde y luego pulsa) y después `BUSCAR_RM`. En el mapa **nunca** se toca la caja de regiones ni se pulsa «ODN Resource»; si ODN ya está en el mapa, se busca directo allí. El OK del Warning no cambió. |
| Filter de Passive ODN (v3.11.1) | Misma secuencia que el **Device SN** de Limpieza, con **Device Name**: Clear (si hay búsqueda previa) → Filter → Device Name en azul → pegar el plano → OK de la caja → **OK de arriba** → comprobar con **Total records**; reintenta una vez si no se aplicó. SUB BOX y luego END BOX. |
| Velocidad en ODN (v3.13.0) | Sin cambiar el proceso: las **pausas fijas** se cambiaron por «esperar a que aparezca lo siguiente». SUB BOX / END BOX: se sigue apenas la lista cargó y quedó quieta 0,3 s sin el FAT (antes 1,1 s fijos en la primera página y 0,75 s en las demás). Volver a Passive Device (0,6 s), cambio de caja en el Filter (0,3 / 0,8 s), abrir el FAT por SN (0,5 s), Clear (0,4 s), cerrar avisos (0,4 s): ahora esperan el cambio real con el mismo máximo. **No se tocaron** las pausas al guardar (Modify, Region) ni el mapa. Cada parte se mide en Diagnóstico → TIEMPOS POR PASO («ODN · árbol (region name)», «ODN · SUB BOX / END BOX», «ODN · Filter / sistema», «ODN · volver a Passive Device»). |
| Grupos (v3.13.0) | Cantidad **libre** de grupos (TOA + ODN). Al pulsar «Iniciar», el TOA se vincula con un ODN libre (si hay varios, pregunta cuál; cada ODN muestra «Opción A / B…»). El ODN queda **solo para ese TOA** hasta cerrar alguno de los dos. Cada actividad se **reserva**; los demás grupos la saltan. **El ID de actividad nunca detiene la revisión** (ver §16 y los errores de la versión 3.13.1 de otra IA). Cada ventana debe estar a la vista. |
| Diálogo «¿Guardar los cambios?» (v3.12.1) | `esperarDialogoOPantalla`: espera a la vez el diálogo y la pantalla siguiente; si llega la pantalla, sigue al instante (antes 1,5–2,5 s fijos en cada paso, hasta ~9 s por actividad). Cada diálogo se atiende una vez (Guardar → esperar a que se cierre); más de 2 en el mismo paso → se detiene (E-FLU-21). Tras Full Claro solo 0,4 s. Los tiempos máximos de cada pantalla no cambian. |
| Velocidad (v3.11.1) | Se acelera **entrar y cargar** (revisar más seguido si la pantalla ya cargó; esperar a que la lista se redibuje en vez de pausas fijas; recordar Tipo/Estado ya leídos de la Vista de lista). **No se acortan** las esperas del diálogo «¿Guardar los cambios?» ni de los avisos (evita bucles), ni los tiempos máximos. Los cambios de velocidad propuestos por un compañero (sobre la v3.10.0) **no** están incluidos hasta que el usuario los compruebe. |
| Volver a la consola (v3.4.0) | RF - ODN → **OK** → Detalles de actividad → (Revisión Overlap si es observado) → **OK de Detalles** → Consola de despacho → **reloj**. Así no aparece el «¿Guardar los cambios?» que rompía el flujo. El menú lateral queda como respaldo y para «Saltar actividad» (descartar). |
| Volver a la consola (v3.3.0, reemplazado) | Enlace del menú lateral `a.global-navigation-item--activities[title="Consola de despacho"]` → Guardar → clic en el **reloj** (`[data-ofsc-id="dc__top_panel__page_selector__time__btn"]`) para refrescar la lista. |
| Detener | Corta **al instante** (aunque esté esperando a ODN) y dice **«Detenido en la actividad X, paso Y»** (queda también en Diagnóstico, E-FLU-16). |
| Referencia | **ODN manda** en cintillos y Bornes Ocupados. Las fotos no se tocan. |
| Regla de cantidad | Bornes con foto en TOA = puertos con ONT Name en ODN. Si no coinciden → **observado**. |
| Nomenclatura | `XXXX000-X/FAT[..](NN)` (ver §7). Si el nombre de TOA y el de ODN no coinciden, **preguntar al usuario** antes de seguir. La foto del FAT rotulado es la que manda. |
| Corrección del nombre | Solo en **ODN** (Modify), con confirmación del usuario. |
| Imagen IA | Abrir *View Installation Diagram*; el panel pregunta **"¿Cuenta con imagen IA?"** (Sí / No). |
| Conforme | Pegar cintillos + Bornes Ocupados + **Registro ODN** + **Verificador** → confirmación → OK → Guardar. |
| Observado | Solo **Verificador** + **Observaciones Asesor** + **Revisión Overlap**; **pausa** hasta que el usuario pulse **Continuar**. |
| Control | Antes de enviar cada actividad, el panel pregunta **"¿Todo correcto?"**: Aceptar → continúa; si no → pausa. Sin límite de actividades. Nunca envía sin confirmación humana. |
| Fecha | Se cambia en la **consola** al iniciar; dentro de la actividad no se puede cambiar. |

---

## 5. Estado por etapas

| Etapa | Contenido | Estado |
|---|---|---|
| **1** | Módulos · regla de **nomenclatura** · regla de **cantidad** · cero inicial · **diagnóstico** · README. | ✅ v3.1.0 |
| **2** | Pregunta **imagen IA** (abre *View Installation Diagram*) · pegar cintillos (ODN manda) · **Bornes Ocupados** · **Registro ODN / Verificador de Mesa ODN** · **Observaciones Asesor** · **¿Todo correcto?** → OK → Guardar. | ✅ v3.2.0 |
| **3** | **Revisión continua**: fecha de hoy, siguiente actividad (Completado + Construcción de FAT's, sin Full Claro), **Full Claro** al abrir, **Revisión Overlap** si es observado, volver a la consola y seguir. Retomar si la página se recarga. Bitácora. | ✅ v3.2.0 |
| **4** | Búsqueda alternativa **Filter → Device Name** y **Resource Map** (selector *Device Name*) · **corrección del nombre** en *Modify* con confirmación · "lo abro a mano" si nada lo encuentra. | ✅ v3.2.0 (sin ver Filter ni la pantalla de resultados de Resource Map: ver §10.3) |
| **5** | **Observaciones predefinidas** editables desde el panel. | ✅ v3.2.0 |
| **3.3** | Correcciones con el **HTML real** (consola Gantt, barra RF - ODN, menú lateral, reloj, Passive Device, Warning de Resource Map, Filter, Modify + confirmación) · reglas **Aprovisionamiento / Casos FAT**, **Expansión (EXP)** y nomenclatura con **EXP** · **Detener inmediato**. | ✅ v3.3.0 |

**Todo está probado solo con páginas simuladas** (jsdom). Falta la **primera prueba real** en la PC del trabajo; es probable que algún elemento necesite ajuste (§10.3). Por eso, cada paso que no encuentra su elemento **se pausa y pide hacerlo a mano**, y registra el código exacto en Diagnóstico.

### Datos que ayudarían a afinar (si el usuario puede obtenerlos)

Copiar el *outerHTML* (clic derecho → Inspeccionar → Copiar elemento) de:
- casilla **Registro ODN** (falta su `data-label`); **Revisión Overlap**;
- campos **Observaciones Asesor** y **Bornes Ocupados**;
- botón **OK** de RF - ODN; **⋯** de Detalles de actividad;
- una **fila** de la lista de actividades; las **flechas** de fecha;
- en ODN: **Filter** abierto, **Resource Map** con resultados, lo que abre **View Installation Diagram**, el ícono de editar de **Basic Information**.

## 6. Arquitectura y archivos

```
ODN-Asistente/
├── manifest.json            Configuración (MV3). Lista los módulos en ORDEN de carga.
├── grupos-background.js     v3.13.0: grupos TOA + ODN (vínculo, reservas, enrutar al ODN del grupo). Lo carga background.js (§16).
├── background.js            Service worker: coordina pestañas, reenvía acciones a ODN (ODN_ACCION),
│                            abre el panel de Limpieza (ABRIR_LIMPIEZA), llama a la hoja de Google
│                            (LIMPIEZA_SHEET → Apps Script) y registra el diagnóstico.
├── content/                 Content script dividido en módulos (se cargan en este orden):
│   ├── 00-diagnostico.js    Registro de errores + catálogo de códigos (también lo usa background.js).
│   ├── 01-base.js           Constantes (selectores de Oracle), sleep, waitFor, sendMessage.
│   ├── 02-nombres-y-comparacion.js  Búsqueda tolerante del Device Name y comparación cintillo ↔ puerto.
│   ├── 03-nomenclatura.js   Valida XXXX000-X/FAT[..](NN) y propone el nombre correcto.
│   ├── 04-dom.js            Recorrer página/iframes/shadow DOM, escribir en campos, hacer clic.
│   ├── 05-odn-arbol.js      ODN: nodo del plano, Device Name, pestañas SUB BOX / END BOX, Passive Device.
│   ├── 06-odn-paginacion.js ODN: selector de 100 registros y página siguiente.
│   ├── 07-odn-puertos.js    ODN: tabla Port No / ONT Name y su paginación.
│   ├── 08-oracle-rfodn.js   Oracle RF - ODN: leer plano, FAT, fotos y cintillos; escribir cintillos vacíos.
│   ├── 09-odn-validacion.js Búsqueda completa en ODN (searchAndValidate) + cantidad + nomenclatura
│   │                        + llamada a la búsqueda alternativa (14) si el árbol falla.
│   ├── 10-avisos.js         Alerta animada dentro de la página.
│   ├── 11-mensajes.js       Recibe mensajes del background; API __FAT_VALIDATOR__ para pruebas.
│   ├── 12-panel.js          Panel flotante en Oracle: botones, área #flujoBox, Diagnóstico.
│   ├── 13-oracle-acciones.js  NUEVO: acciones en Oracle (casillas, campos, cintillos, OK, Guardar,
│   │                        consola, fecha, lista de actividades, ⋯ → RF - ODN). Tabla CAMPOS.
│   ├── 14-odn-acciones.js   NUEVO: acciones en ODN (View Installation Diagram, Modify, leer FAT abierto,
│   │                        Filter, Resource Map) y el receptor del mensaje ODN_ACCION.
│   ├── 15-flujo.js          El "director" del proceso (Etapas 2–5): preguntas del panel,
│   │                        estado guardado (odnFlujo), bitácora (odnBitacora), observaciones (odnObservaciones).
│   ├── 16-limpieza.js       v3.8.0: panel «Limpieza ODN» en la pestaña de ODN (§14): reserva filas de la hoja,
│   │                        busca por Device SN, plantilla de nombre, Modify y escritura en la hoja.
├── apps-script/Code.gs      v3.8.0: código para pegar en Apps Script de la hoja «LIMPIEZA ODN» (aplicación web).
├── popup.html / popup.css / popup.js   ⚠ NO SE USAN (versión antigua). Se pueden borrar.
├── test/fat-validator.test.mjs          Pruebas de la v3.0 + Etapa 1.
├── test/etapas-2-a-5.test.mjs           Pruebas de Oracle, ODN y el flujo completo simulado.
├── test/limpieza.test.mjs               v3.8.0: plantilla, búsqueda por SN, flujo de Limpieza y Code.gs simulado.
├── test/v311.test.mjs                   v3.11.0: «_», EXP, caja de arriba del mapa, vigilante del Warning, SN.
├── test/v3111.test.mjs                  v3.11.1: similitud por formato, volver a ODN Resource, tiempos por paso.
├── test/v3130.test.mjs                  v3.13.0: grupos, reservas, enrutamiento en background, árbol primero, SUB/END BOX sin esperas fijas.
├── package.json                         Script de pruebas (npm test).
└── README.md                            Este documento.
```

### Cómo se comparten las funciones entre módulos

Los content scripts de una extensión no pueden usar `import`. Cada módulo es una función autoejecutable que:

1. Toma lo que necesita de `globalThis.__ODN_ASISTENTE__` (objeto compartido): `const { waitFor, ... } = ODN;`
2. Publica lo que define: `Object.assign(ODN, { miFuncion })`.
3. Marca su carga en `ODN.cargados['NN-nombre'] = true`, para no ejecutarse dos veces si el background vuelve a inyectar los archivos.

**Regla:** un módulo solo puede usar funciones de módulos **anteriores** en la lista de `manifest.json`. Si se agrega un archivo, hay que agregarlo en `manifest.json` (en orden). `background.js` lee esa misma lista con `chrome.runtime.getManifest()` para reinyectar.

### «Validar en ODN» (retirado en la v3.8.0)

El botón se quitó del panel porque era el proceso antiguo y se colgaba. El mensaje `START_VALIDATION` y sus funciones (`startValidation`, `validateInOdn`, `fillOracleCintillos`) **siguen en `background.js`** por compatibilidad; nada de la interfaz los llama.

### Flujo de "Revisar esta actividad" / "Revisión continua" (15-flujo.js)

El flujo corre **en la pestaña de Oracle** (dentro del panel). Lo de Oracle lo hace directamente (13-oracle-acciones.js). Lo de ODN lo pide así:

```
15-flujo.js --{type:'ODN_ACCION', accion, datos}--> background.js (relayOdn) --> pestaña ODN (14-odn-acciones.js)
   accion: BUSCAR_FAT {plano,nroFat,expansion?,nombreExacto?} → {ok, deviceName, puertos[{port,ont}], via}
             | {ok:false, candidatos[], parecidos?, enMapa?, mapa?} | {ok:false, rmSinResultado} | {ok:false, esperaMapa, elegido, nombreMapa}
             | {ok:false, irAlMapa, yaEnMapa?} (v3.12.0: no está en ODN Resource → ir al mapa)
           IR_AL_MAPA                → {ok, navegando} (responde y LUEGO pulsa «Resource Map») | {ok, yaEnMapa}
           BUSCAR_RM {plano,nroFat,consulta?,nombreExacto?,expansion?} → igual que BUSCAR_FAT sin ok:true;
                                       {navegando:true} si aún no estaba en el mapa (el panel reintenta)
           LEER_FAT_ABIERTO          → {ok, deviceName, puertos}
           ABRIR_DIAGRAMA            → {ok}
           CORREGIR_NOMBRE {nombre}  → {ok, nombreFinal}
```

Pasos de una actividad (`revisarRfOdn` y `bucleContinuo`), con el nombre del paso guardado en `odnFlujo.paso`:

| Paso (`paso`) | Qué hace | Si falla |
|---|---|---|
| `consola` · `fecha` | Volver a la consola y poner la fecha de hoy (flechas ‹ ›). | E-FLU-02 / E-FLU-01 → a mano |
| `abrir` | Siguiente barra Gantt *complete* + *Construcción de FAT's* sin 💯/⭕ y no revisada; 1 clic / doble clic hasta Detalles. | E-FLU-03 → a mano |
| `full-claro` | Si ya tiene Full Claro → se **omite** (otro asesor). Si no, se marca. | E-FLU-04 → a mano |
| `abrir-rfodn` | Barra `[data-ofsc-id="rf_ODN"]` (o ⋯ `toolbar-button-more` → RF - ODN) → «¿Guardar los cambios?» → Guardar. | E-FLU-05 → a mano |
| `rfodn-leer` | Leer plano, FAT, bornes con foto, cintillos y **Aprovisionamiento**. | E-ORA-01/02 → a mano · E-FLU-17 aviso |
| `fat-observado` | (Aprovisionamiento = FAT Observado) leer Casos FAT; si está vacío, pausa; Registro ✔ + Verificador ✔ → OK. Sin ODN ni Overlap. | E-FLU-15 → pausa |
| `odn-buscar` | En ODN: cerrar avisos, volver con **Passive Device** si quedó en el detalle de un FAT, luego BUSCAR_FAT (árbol → Filter → Resource Map). Si no, el usuario lo abre y LEER_FAT_ABIERTO, o "No existe: observar". | E-ODN-12 · pregunta |
| `odn-nombre` | Nomenclatura y TOA ↔ ODN. Corregir en Modify (div.edit → .ev_Dialog → OK → OK de la confirmación) si el usuario acepta. | E-ODN-08 → a mano (muestra el texto del error de ODN) |
| `expansion` | Regla EXP ⇔ casilla Expansión (Z_5). | E-FLU-14 → pausa y re-verificación |
| `odn-diagrama` · `pregunta-ia` | ABRIR_DIAGRAMA y pregunta «¿cuenta con imagen IA?». | E-ODN-07 → aviso en el panel |
| `rfodn-escribir` | Pegar cintillos de ODN (sobrescribe, sin 0 inicial) y Bornes Ocupados = puertos ODN. | E-ORA-03 / E-FLU-09 → a mano |
| `rfodn-casillas` | Conforme: Registro ODN ✔ + Verificador ✔. Observado: Registro ODN ✘ + Verificador ✔. | E-FLU-07 → a mano |
| `rfodn-observacion` | (Observado) elegir/escribir y llenar Observaciones Asesor. | E-FLU-08 → a mano |
| `rfodn-ok` | «¿Todo correcto?» → OK. | E-FLU-10 → a mano |
| `overlap` | (Observado) marcar Revisión Overlap en Detalles. | E-FLU-11 → a mano |
| `volver-consola` | Menú lateral «Consola de despacho» → «¿Guardar los cambios?» → Guardar → reloj (refrescar). | E-FLU-12 → a mano |

**Detener**: todas las esperas del flujo pasan por `cortable()` (Promise.race con una señal de corte), así que «Detener» termina en el acto, aunque ODN no responda. Lo que ODN estuviera haciendo en su pestaña termina solo; Oracle no recibe ningún OK.

**FAT Observado** (Aprovisionamiento) es un resultado aparte: `fat-observado` en la bitácora.

**Observado** = el usuario responde *No* a la imagen IA, o hay cantidad distinta, nombre marcado como observado o FAT inexistente. En cualquier otro caso es **conforme**.

---

## 7. Reglas implementadas

### 7.1 Nomenclatura del FAT (`content/03-nomenclatura.js`)

```
CZSS052-F/FAT[01,85,01](04)
│      │ │   │          └─ número de FAT entre ( ), 2 dígitos (3 solo si es ≥ 100); si es expansión, «EXP» al final
│      │ │   └─ uno o más grupos [n,n,n]   ej. [01,03,03][1,04,03]
│      │ └─ "/FAT"
│      └─ guion + UNA letra mayúscula
└─ 4 letras MAYÚSCULAS + 3 dígitos
```

- Expansión: `LBOL012-F/FAT[01,33,01](10)EXP` también es válido (`esExpansion(nombre)`); la propuesta **conserva el EXP**.
- `revisarNombreFat(nombreOdn, planoToa, nroFatToa)` devuelve `{ nombre, valido, expansion, motivos[], propuesta, difiereDeToa, textoToa }`.
- La **propuesta** se arma con el plano y el número de **TOA** más los grupos `[..]` de **ODN**. Ejemplo: `PLANO CZSS052-F [01,85,01](04)` → `CZSS052-F/FAT[01,85,01](04)`.
- **Solo avisa** (aparece en el panel y en la alerta). La corrección automática en *Modify* es de la Etapa 4.
- La **búsqueda** del FAT sigue siendo tolerante (`extractDeviceName`), así que encuentra nombres mal escritos.

### 7.2 Regla de cantidad (`content/09-odn-validacion.js → revisarConteo`)

- **Bornes con foto en TOA** (los `Num_Cintillo_XX` cuyo bloque tiene foto) **=** **puertos con ONT Name en ODN**.
- Si no coinciden, el resultado incluye `conteo.coincide = false` y el texto *"Cantidad distinta: TOA tiene X borne(s) con foto y ODN tiene Y puerto(s) ocupado(s)"*. En la comparación normal, el resultado queda `ok = false`. Al completar cintillos, se completan igual (ODN manda), pero se avisa.

### 7.3 Cero inicial (`sinCeroInicial`)

Regla del formulario RF - ODN: *"si el cintillo empieza en 0, digitar solo los dígitos que vienen después"*. Al copiar el ONT Name de ODN a Oracle se quitan los ceros iniciales (`07783011` → `7783011`).

### 7.4 Selectores de Oracle (`content/01-base.js`, constante `ORACLE`)

| Dato | Selector |
|---|---|
| Plano | `input[data-label="RF_PLANO"]` |
| Número de FAT | `input[data-label="RF_NroFAT"]` |
| Cintillos | `input[data-label^="Z_Num_Cintillo_"]` |

Un borne entra en la comparación solo si su bloque muestra una **foto**; si no tiene foto, se omite.

---

## 8. Mensajes entre partes y formato de resultados

| Mensaje | De → A | Qué hace |
|---|---|---|
| `START_VALIDATION` | panel → background | Inicia la validación. |
| `READ_ORIGIN_DATA` | background → Oracle | Devuelve `{ ok, stage:'oracle', plano, nroFat, cintillos[], skippedPorts[], noCintillos, fillFromOdn }`. |
| `SEARCH_AND_VALIDATE` | background → ODN | Recibe `{ plano, nroFat, cintillos, skippedPorts, noCintillos, fillFromOdn }`. |
| `SHOW_PAGE_NOTICE` | background → ODN | Dibuja la alerta. |
| `TOGGLE_FLOATING_UI` | background → Oracle | Muestra u oculta el panel (clic en el ícono). |
| `GET_VERSION` | cualquiera → background | Devuelve la versión. |
| `ODN_ACCION` | Oracle (15-flujo) → background → ODN (14) | `BUSCAR_FAT`, `LEER_FAT_ABIERTO`, `ABRIR_DIAGRAMA`, `CORREGIR_NOMBRE` (§6). |

**Resultado de `SEARCH_AND_VALIDATE`:**
`{ ok, stage, verdict, plano, nroFat, deviceName, rows[], fills[], fillNote, skippedNote, mismatchCount, error, conteo, nomenclatura }`

- `stage`: `done` (terminó) · `input` · `search` · `tree` · `category` · `device` · `table` · `runtime` · `inject` · `exception`.
- `verdict`: `filled` (completó cintillos) · `clear` (sin cintillos ni puertos) · `unregistered` (ODN tiene puertos y TOA no tiene cintillos) · sin valor (comparación normal).
- `rows[]`: `{ port, label, oracle, ont, status }` con `status` = `ok` · `mismatch` · `missing` · `unexpected` · `filled`.
- `conteo` *(nuevo)*: `{ fotosToa, puertosOdn, coincide, texto }`.
- `nomenclatura` *(nuevo)*: `{ nombre, valido, motivos[], propuesta, difiereDeToa, textoToa }`.

---

## 9. Diagnóstico de errores

### Cómo usarlo

1. Cuando algo falle, en el panel flotante de Oracle pulsa **Diagnóstico** (abajo a la derecha).
2. Verás la lista de errores con su **código**, **mensaje exacto** y **qué revisar**.
3. Pulsa **Copiar diagnóstico** y pega el texto en un mensaje, junto con este README, a quien revise el código o a otra IA.
4. **Borrar** limpia la lista (útil antes de una prueba nueva).

Además, cada error aparece en la **consola** (F12 → Consola) con el prefijo `[ODN Asistente]`. El registro se guarda en `chrome.storage.local` (clave `odnDiagnostico`, últimos 60) y se conserva aunque cierres el navegador.

### Catálogo de códigos (`content/00-diagnostico.js`)

| Código | Nivel | Significado | Dónde mirar en el código |
|---|---|---|---|
| E-ORA-01 | error | No encontré RF - ODN en Oracle (campos `RF_PLANO`, `RF_NroFAT`, `Z_Num_Cintillo_`). | `01-base.js` (ORACLE), `08-oracle-rfodn.js` (readOriginData) |
| E-ORA-02 | error | Plano o Número de FAT vacíos. | `08-oracle-rfodn.js` |
| E-ORA-03 | error | No pude escribir los cintillos en Oracle. | `08-oracle-rfodn.js` (fillCintillos), `background.js` (fillOracleCintillos) |
| E-ODN-01 | error | No hay pestaña de ODN abierta. | `background.js` (odnScore / findOdnTab) |
| E-ODN-02 | error | No encontré el buscador del árbol. | `04-dom.js` (findSearchInput) |
| E-ODN-03 | error | El plano no apareció en el árbol. | `05-odn-arbol.js` (findPlanoNode) |
| E-ODN-04 | error | No aparecieron SUB BOX / END BOX. | `05-odn-arbol.js` (findCategoryTab) |
| E-ODN-05 | error | No encontré el FAT en SUB BOX ni END BOX. | `02-nombres-y-comparacion.js` (extractDeviceName), `09-odn-validacion.js` (findDeviceInBoxes) |
| E-ODN-06 | error | No pude leer la tabla de puertos. | `07-odn-puertos.js` (findPortSection) |
| E-VAL-01 | aviso | Cantidad de fotos ≠ puertos ODN. | `09-odn-validacion.js` (revisarConteo) |
| E-VAL-02 | aviso | Cintillos distintos a ODN. | `02-nombres-y-comparacion.js` (buildComparison) |
| E-VAL-03 | aviso | No regularizado en TOA. | `09-odn-validacion.js` |
| E-NOM-01 | aviso | Nombre fuera de nomenclatura. | `03-nomenclatura.js` |
| E-NOM-02 | aviso | Plano o FAT de TOA ≠ ODN. | `03-nomenclatura.js` |
| E-ODN-07 | error | No encontré «View Installation Diagram». | `14-odn-acciones.js` (enlaceDiagrama) |
| E-ODN-08 | error | No pude corregir el nombre en Modify. | `14-odn-acciones.js` (iconoEditar, dialogoModify, corregirNombre) |
| E-ODN-09 | aviso | Filter → Device Name no encontró el FAT. | `14-odn-acciones.js` (buscarPorFiltro) |
| E-ODN-10 | aviso | Resource Map no encontró el FAT. | `14-odn-acciones.js` (buscarEnResourceMap) |
| E-ODN-11 | error | No pude leer el FAT abierto. | `14-odn-acciones.js` (leerFatAbierto) |
| E-FLU-01 | error | Fecha de hoy en la consola. | `13-oracle-acciones.js` (ponerFechaHoy) |
| E-FLU-02 | error | No veo la Consola de despacho. | `13-oracle-acciones.js` (pantallaOracle) |
| E-FLU-03 | error | No pude abrir la actividad de la lista. | `13-oracle-acciones.js` (filasActividades, abrirActividad) |
| E-FLU-04 | error | Full Claro. | `13-oracle-acciones.js` (CAMPOS.fullClaro) |
| E-FLU-05 | error | ⋯ → RF - ODN. | `13-oracle-acciones.js` (botonesMenu, abrirRfOdn) |
| E-FLU-06 | error | "Revisar esta actividad" fuera de Detalles / RF - ODN. | `15-flujo.js` |
| E-FLU-07 | error | Registro ODN / Verificador de Mesa ODN. | `13-oracle-acciones.js` (CAMPOS.registroOdn / verificadorMesa) |
| E-FLU-08 | error | Observaciones Asesor. | `13-oracle-acciones.js` (CAMPOS.observacionesAsesor) |
| E-FLU-09 | error | Bornes Ocupados. | `13-oracle-acciones.js` (CAMPOS.bornesOcupados) |
| E-FLU-10 | error | OK de RF - ODN (incluye el error que muestre Oracle). | `13-oracle-acciones.js` (botonOk, pulsarOkRfOdn) |
| E-FLU-11 | error | Revisión Overlap. | `13-oracle-acciones.js` (CAMPOS.revisionOverlap) |
| E-FLU-12 | error | Volver a la consola / diálogo Guardar. | `13-oracle-acciones.js` (volverAConsola, dialogoGuardar) |
| E-FLU-13 | aviso | La revisión se interrumpió (recarga). | `15-flujo.js` (revisarReanudacion) |
| E-FLU-14 | aviso | Expansión (EXP ⇔ casilla Z_5) no coincide. | `15-flujo.js` (revisarExpansion) |
| E-FLU-15 | aviso | FAT Observado con Casos FAT vacío. | `15-flujo.js` (validarFatObservado) |
| E-FLU-16 | aviso | Detenido por el usuario (detalle: actividad y paso). | `15-flujo.js` (pedirDetener) |
| E-FLU-17 | aviso | No encontré la casilla Expansión o el campo Aprovisionamiento. | `13-oracle-acciones.js` (CAMPOS.expansion / aprovisionamiento) |
| E-FLU-18 | aviso | Plano / Número de FAT de TOA fuera de nomenclatura (antes de buscar en ODN). | `15-flujo.js` (revisarNomenclaturaToa) |
| E-ODN-14 | aviso | Varios FAT parecidos en ODN: elige el usuario. | `05-odn-arbol.js` (findDeviceElement), `14` (elegirEnLista) |
| E-ODN-15 | aviso | Resource Map: FAT seleccionado en la lista; falta el clic del usuario en el mapa → Details. | `14` (buscarEnResourceMap), `15` (esperarClicEnMapa) |
| E-ODN-12 | error | ODN quedó en el detalle de un FAT y no pude volver con «Passive Device». | `14-odn-acciones.js` (volverAPassiveDevice) |
| E-ODN-13 | aviso | ODN mostró un Warning y se cerró con OK. | `14-odn-acciones.js` (cerrarAvisosOdn) |
| E-LIM-01 | error | No se abrió el panel de Limpieza (no hay pestaña de ODN o falta F5). | `background.js` (abrirLimpieza), `16` (MOSTRAR_LIMPIEZA) |
| E-LIM-02 | error | Sin comunicación con la hoja: URL, acceso «Cualquier persona», internet o más de 30 s. | `background.js` (llamarHoja) |
| E-LIM-03 | error | La hoja respondió con error: clave, hoja o columna no encontrada, fila de otro asesor. | `apps-script/Code.gs` |
| E-LIM-04 | error | No se pudo buscar o abrir el FAT por Device SN. | `14-odn-acciones.js` (buscarPorSn) |
| E-LIM-05 | error | No se pudo leer o cambiar Name / Region en Limpieza (Modify, región inexistente en Choose). | `14` (leerRegion, modificarFat), `16` |
| E-LIM-06 | aviso | Limpieza detenida por el usuario (fila y SN). | `16-limpieza.js` (detener) |
| E-COM-01 | error | Una pestaña no respondió a tiempo (60 s para BUSCAR_FAT y BUSCAR_SN). | `background.js` (sendToTab) |
| E-COM-02 | error | La extensión no pudo entrar a la página (falta recargar o no hay permisos). | `background.js` (sendToTab) |
| E-EXT-01 | error | Excepción inesperada de JavaScript (incluye la pila) o un módulo no cargó. | Indicado en la pila / el mensaje |
| E-GRP-01 | error | v3.13.0: este TOA no tiene ODN (varios libres sin elegir, su ODN se cerró o todos son de otros grupos). | `grupos-background.js` (vincular, odnDelGrupo) |
| E-GRP-02 | aviso | v3.13.0: se cerró una pestaña de un grupo; el grupo se deshizo y sus reservas quedaron libres. | `grupos-background.js` (alCerrarPestana) |
| E-GRP-03 | aviso | v3.13.0: la ventana del TOA o del ODN del grupo está oculta o minimizada (el navegador la frena). | `15-flujo.js` (revisarVisibilidad) · `grupos-background.js` (estadoGrupo) |

---

## 10. Errores y limitaciones conocidos

### 10.1 Pruebas que ya fallaban en la versión original (v3.0.0)

Antes de cualquier cambio, la versión original pasaba **25 de 28** pruebas. Estas 3 fallan **igual que antes**; no se tocaron en la Etapa 1:

| Prueba | Qué pasa | Archivo / función a revisar |
|---|---|---|
| *Device Name acepta plano-S y plano-F con el número FAT* | La prueba espera rechazar `LBOL012-X/FAT[01,33,01](10)`, pero se acepta. La búsqueda tiene un "plan B" muy permisivo: acepta cualquier texto que contenga el plano, la palabra FAT y el número. Con la regla del usuario ("guion + **una letra**"), `-X` podría ser válido, así que hay que decidir si la prueba está desactualizada. | `02-nombres-y-comparacion.js` → `extractDeviceName` (bloque final de respaldo) |
| *En el detalle del FAT, Sub Box no impide volver a Passive Device* | Con un FAT ya abierto (ficha de detalle), si en la página aparece el texto "Sub Box", la extensión **no vuelve** a la miga "Passive Device" y busca en el lugar equivocado. **Puede pasar en la vida real** si se valida con un FAT abierto. Solución temporal: volver a mano a Passive Device antes de validar. | `05-odn-arbol.js` → `returnToPassiveDevice`, `openedFatPassiveLink`, `passiveCrumbShowsDevice` |
| *La búsqueda deja el paginador en 100 y lo repone si la página lo quita* | Si al pasar de página ODN vuelve a 10 registros, la extensión **no vuelve a elegir 100**. Puede hacer que no encuentre un FAT en listas largas. | `09-odn-validacion.js` → `findDeviceInBoxes` (bucle de páginas) y `06-odn-paginacion.js` → `ensurePageSize` |

### 10.2 Limitaciones y riesgos

- **No se probó en el entorno real.** Las pruebas usan páginas simuladas (jsdom). Los nombres de clases y la estructura de Oracle y NCE pueden diferir. Ante un fallo, usar **Diagnóstico**.
- **Permisos amplios:** la extensión tiene acceso a todas las páginas (`http://*/*`, `https://*/*`) y se carga en todas. Se recomienda restringirla a los dominios de Oracle y ODN cuando se conozcan las direcciones exactas (pendiente: pedirlas al usuario).
- **Tarea periódica:** `12-panel.js` revisa cada 2 s si debe mostrar el panel en la página. Consume poco, pero corre en todas las pestañas.
- **`popup.*` sin uso** (ver §6).
- **Validar con un FAT abierto** puede fallar (ver la segunda prueba de §10.1).
- **Conteo:** se cuentan los puertos con *ONT Name*. Un puerto "ocupado" en ODN sin ONT Name no cuenta.
- **Doble alerta:** ODN puede mostrar dos alertas seguidas: una desde la propia página y otra desde el background. Comportamiento heredado de la v3.0.0.

---

### 10.3 Elementos identificados SIN ver su HTML real (los más probables de ajustar)

Si alguno falla, el flujo **se pausa** ("Necesito tu ayuda") y el diagnóstico indica el código. Para corregirlo, basta con agregar el `data-label` o el texto real en el lugar indicado:

| Elemento | Cómo se busca hoy | Dónde ajustar |
|---|---|---|
| Full Claro | `data-label="Z_full_claro"` ✅ confirmado | `13` → `CAMPOS.fullClaro` |
| Verificador de Mesa ODN | `data-label="Z_RF_ODN_VMESA"` ✅ confirmado | `13` → `CAMPOS.verificadorMesa` |
| Expansión | `data-label="Z_5"` ✅ confirmado | `13` → `CAMPOS.expansion` |
| Aprovisionamiento | `input[data-label="Z_ODN_APROV"]` (`data-value`: CAPRO, FATOBS, SAPRO, 0 = vacío) · lista `#list_index_2 .list-option[data-value]` ✅ | `13` → `leerAprovisionamiento`, `ponerAprovisionamiento` |
| Casos FAT | texto visible de la fila con esa etiqueta (`leerValorCampo`) ⚠ sin ver su HTML | `13` → `CAMPOS.casosFat` |
| Registro ODN · Revisión Overlap · Observaciones Asesor · Bornes Ocupados | aria-label / etiqueta visible | `13` → `CAMPOS` |
| Barras de actividades | `.toaGantt-tb[aid]` + `data-activity-status="complete"` ✅ confirmado | `13` → `SEL.actividadGantt`, `filasActividades` |
| Reloj (refrescar) | `button[data-ofsc-id="dc__top_panel__page_selector__time__btn"]` ✅ | `13` → `SEL.reloj` |
| Fecha | botones `title="Anterior"` / `title="Siguiente"` ✅ | `13` → `SEL.fechaAnterior/Siguiente` |
| RF - ODN | `[data-ofsc-id="rf_ODN"]` ✅; respaldo ⋯ `button[data-ofsc-id="toolbar-button-more"]` ✅ | `13` → `SEL.rfOdnBarra`, `SEL.menuMas` |
| Volver a la consola | `a.global-navigation-item--activities[title="Consola de despacho"]` ✅ | `13` → `SEL.consolaMenu` |
| Botón OK de RF - ODN / diálogo Guardar | texto «OK» junto a «Cancelar» / título «¿Guardar los cambios?» | `13` → `botonOk`, `dialogoGuardar` |
| Editar Basic Information | `.visualdetailtitle .edit[title="edit"]` ✅ | `14` → `SEL.editarBasic` |
| Ventana Modify | `.ev_Dialog` con `span[title="Modify"]`; Name = primer input; OK ✅ · luego OK de la confirmación (texto en inglés) | `14` → `dialogoModify`, `corregirNombre` |
| Passive Device | miga con texto exacto «Passive Device» ⚠ sin ver su HTML | `14` → `volverAPassiveDevice` |
| Warning | `.ev_MessageDialog` → `.ev_MessageDialog_Panel` → `button#ev_bt_1000.ev_button.primary` (OK) ✅ (v3.4.0; antes se buscaba `.ev_Dialog` y no lo encontraba) | `14` → `cerrarAvisosOdn` |
| OK de RF - ODN y de Detalles de actividad | `.submit-line-links button.button.submit` ✅ confirmado (mismo HTML en las dos pantallas, que nunca están abiertas a la vez); Cancelar = `button.button.dismiss` | `13` → `SEL.botonOk`, `botonOk`, `volverAConsola` |
| Punto del FAT en el mapa | **No automatizable**: `#resource-map .ol-viewport canvas` (OpenLayers dibuja los círculos en un canvas). El usuario hace clic → `#popup.ol-popup` → Details. El asistente solo selecciona el FAT en la lista y espera el detalle. | `14` → `buscarEnResourceMap`; `15` → `esperarClicEnMapa`, `pedirNombreCompleto` |
| Filter (por plano) | ✅ v3.11.1: igual que Device SN, con la opción **Device Name** de `ul.search-input` (azul) · caja `input.ev_textField_input` · `button.input-after-button` · OK de arriba `ul.search-selected` (`#ev_bt_1002`) · «Total records» para confirmar. (≤ v3.11.0 pulsaba el primer «OK» y casi nunca el de arriba: el filtro no se aplicaba.) | `14` → `buscarPorFiltro`, `filtrarPor`, `filtroAplicado` |
| Resource Map | `span[title="Resource Map"]` → `span.ev_select.search-select` → `.ev_popup_option[title="Device Name"]` → caja de ARRIBA `#ev_search_10001_searchInput` (placeholder «Enter a device name.»; nunca la de placeholder «Enter a region name.») → sugerencias `#ev_popup_10000.ev_popup.search-result` («No data» si no hay) → clic en la sugerencia ✅ · ⚠ sin ver: el HTML de cada sugerencia (se toma el elemento más interno con «/» o «FAT») y qué hace el mapa al pulsarla | `14` → `buscarEnResourceMap`, `cajaMapa`, `cajaRegiones`, `popupSugerencias`, `itemsSugerencias`, `irAOdnResource` |
| View Installation Diagram | enlace que empieza con «View Installation Diagram» | `14` → `enlaceDiagrama` |
| Filter → **Device SN** (Limpieza) | ✅ v3.9.0: `ul.search-input > li > p` «Device SN» (elegido = azul `rgb(27,138,219)`) · caja única `input.ev_textField_input` (`#ev_tf_10000_input`) · `button.input-after-button` · luego `ul.search-selected` Clear `#ev_bt_1001` / OK `#ev_bt_1002` (solo existen tras una búsqueda) | `14` → `filtrarPorSn`, `opcionTipo`, `cajaBusqueda` |
| Consola · **Vista de lista** | ✅ v3.9.0: `button[data-ofsc-id="dc__top_panel__page_selector__list__btn"]` · celdas `.oj-datagrid-cell[data-row-index][data-column-index]` (ID = `data-field="aid"`) · encabezados `.oj-datagrid-header-cell` por título. Sin ver: el HTML de la celda «Actividad» (se lee su texto, `title` y `aria-label` buscando 💯/⭕) | `13` → `filasDeLista`, `refrescarConsola` |
| Resultado de la búsqueda por SN | fila (`tr` / `role=row`) que contiene el SN; si no, la lista que cambió tras el OK ⚠ sin ver su HTML | `14` → `filasConSn`, `elegirPorSn` |

### 10.4 Otras decisiones tomadas sin confirmación explícita

- En **observado** (v3.10.0): Revisión Overlap ✔ y Full Claro ✘ (nunca los dos). En **conforme**: solo Full Claro ✔.
- Al **saltar** una actividad, el panel pregunta si guardar o descartar lo cambiado (por ejemplo, Full Claro).
- La **fecha** se cambia en el **último** selector de fecha de la página (el de la lista "Retiro de Acometidas SUR").
- Un borne con foto cuyo puerto en ODN **no tiene ONT** no se escribe y cuenta para la regla de cantidad.

## 11. Pruebas automáticas

```bash
npm install     # instala jsdom y crea package-lock.json
npm test        # node --test --test-force-exit
```

### Estado observado

Al ejecutar `npm install` y `npm test` en el entorno de desarrollo actual:

- **157 pruebas detectadas**
- **17 pasan**
- **140 fallan**
- Principal bloqueo detectado: `irAlMapa is not defined`; el resto de las pruebas comienza a fallar porque el contexto compartido no expone esta función al cargar los módulos.

Por lo tanto, el resultado histórico «155 pasan, 2 fallan» ya no describe el estado verificable actual. Antes de publicar una versión nueva hay que restaurar la carga compartida de las funciones ODN y volver a ejecutar toda la suite.

Resultado histórico registrado para la v3.13.0: **157 pruebas, 155 pasan, 2 fallan** (las 2 heredadas de §10.1). Nuevas en `test/v3130.test.mjs` (12): vínculo automático con un solo ODN, pregunta «Opción A/B» con varios, ODN exclusivo, cada TOA habla con su ODN y la Limpieza con su propia pestaña, reservas (dos TOA a la vez → gana uno; se liberan al terminar o cerrar), aviso de ventana minimizada / oculta, enrutamiento real en `background.js`, inicio con varios ODN (clave de estado por pestaña, «Grupo N»), sin ODN libre se detiene antes de tocar Oracle, background sin responder no cuelga el inicio, árbol primero con el FAT en END BOX, SUB BOX sin esperas fijas, cancelación cuando el sistema confirma que no existe. En `test/etapas-2-a-5.test.mjs` (2): salta la actividad reservada por otro grupo y la que otro grupo reserva en el mismo instante. En `test/v3121.test.mjs` se reescribieron 2 pruebas del orden («sistema primero» → «árbol primero»).

Resultado de la v3.12.1: **143 pruebas, 141 pasan, 2 fallan** (las 2 heredadas). Nuevas en `test/v3121.test.mjs`: sistema primero (no existe → mapa sin árbol; varios → pregunta; otra cifra → «¿Es este?»; lista incompleta o sistema caído → árbol), diálogo «¿Guardar?»

Resultado de la v3.12.0: **131 pruebas, 129 pasan, 2 fallan** En la v3.11.1: 117 pruebas, 115 pasan. Nuevas: `test/v3111.test.mjs` (similitud por formato, volver a ODN Resource, caja de arriba, tiempos) y en `test/etapas-2-a-5.test.mjs` (Filter por Device Name con OK de arriba / Clear / reintento, sugerencias del mapa, «¿Es este el FAT?», hilos → manual). En la v3.11.0: 109 pruebas, 107 pasan. En la v3.10.0: 104 pruebas, 102 pasan. En la v3.9.1: 100 pruebas, 98 pasan. En la v3.9.0: 99 pruebas, 97 pasan. En la v3.8.0: 95 pruebas, 93 pasan, 2 fallan (las mismas 2 heredadas). Las 17 nuevas están en `test/limpieza.test.mjs`: plantilla (plano, FAT nuevo / tradicional, validación de 2–3 números), panel de Oracle sin «Validar en ODN», búsqueda por Device SN (encontrado, no encontrado, dos candidatos), Name en `LEER_REGION`, flujo de Limpieza (plano = Region, plano distinto + diagrama, SN no encontrado → OBSERVADO, PENDIENTE, Detener) y `Code.gs` con una hoja simulada (clave, reservar, escribir, fila de otro asesor, fila movida, liberar). En la v3.7.0: 78 pruebas, 76 pasan, 2 fallan. En la v3.6.0: 74 pruebas, 72 pasan, 2 fallan. Antes, en la v3.4.0: **66 pruebas, 64 pasan, 2 fallan** (2 heredadas de §10.1: returnToPassiveDevice y el paginador en 100; la tercera, el «fallback suelto» de extractDeviceName, se eliminó a propósito en la v3.4.0 porque abría FAT equivocados). Antes, en la v3.3.0: 58 pruebas, 55 pasan, 3 fallan. La v3.3.0 cambió el Oracle simulado al HTML real (Gantt, barra RF - ODN, menú lateral, reloj, Expansión Z_5, Aprovisionamiento, Casos FAT) y agregó 13 pruebas: ⋯ como respaldo, volver + reloj, nomenclatura EXP, FAT Observado (con y sin Caso), Expansión que no coincide, Detener inmediato, Modify + confirmación (éxito y error), Passive Device, Resource Map con Warning y Filter exacto. Las 12 pruebas de `test/etapas-2-a-5.test.mjs` simulan Oracle (con el HTML real de Full Claro y Verificador) y ODN, y recorren el flujo completo: conforme, observado, elemento no encontrado, revisión continua, corrección de nombre, FAT abierto a mano y cantidad distinta. Las 6 pruebas nuevas de la Etapa 1 cubren:
- la nomenclatura;
- la regla de cantidad y el cero inicial;
- la cantidad distinta al completar cintillos;
- el nombre fuera de nomenclatura en un flujo completo;
- el diagnóstico;
- el orden de carga de los módulos.

`--test-force-exit` es necesario porque el panel deja un temporizador activo (cada 2 s) y, sin esa opción, las pruebas no terminan.

---

## 12. Historial de versiones

| Versión | Cambios |
|---|---|
| 3.0.0 | Versión original: validación de cintillos Oracle ↔ ODN, búsqueda tolerante, completar cintillos vacíos, panel flotante. |
| 3.1.0 (Etapa 1) | `content.js` (≈2 100 líneas) dividido en 13 módulos en `content/` · regla de **nomenclatura** con propuesta de nombre · regla de **cantidad** · **cero inicial** al completar · **diagnóstico** con códigos, causa, qué revisar y botón *Copiar diagnóstico* · permiso `storage` · protección ante excepciones (antes, un error dejaba al background esperando hasta agotar el tiempo) · verificación de carga de módulos · README completo · 6 pruebas nuevas. |

---
| **3.13.0** | **Grupos** (§16): varios TOA + varios ODN a la vez, cantidad libre; vínculo TOA ↔ ODN exclusivo (pregunta con «Opción A/B…» si hay varios ODN libres), reserva de actividades (otro grupo la salta; nunca detiene la revisión), estado por pestaña (`odnFlujo_<sesión>_<pestaña>`), «Grupo N» en el panel y en cada registro del Diagnóstico, aviso si una ventana del grupo está oculta o minimizada, la Limpieza habla con su propia pestaña (`desdeOdn`). Nuevo `grupos-background.js`, códigos E-GRP-01..03. **Orden de búsqueda de siempre:** «Enter a region name» (árbol) primero; el sistema se consulta a la vez solo para saltar rápido al mapa si el FAT no existe; el Filter queda de respaldo (corrige la v3.12.1). **Velocidad en ODN sin cambiar el proceso:** SUB BOX / END BOX siguen apenas la lista está lista; pausas fijas cambiadas por esperas del cambio real; tiempos por parte de la búsqueda. Se revisó la versión **3.13.1 de otra IA** (no se usó su código: ver §16). 14 pruebas nuevas (157; 155 pasan, 2 heredadas). |
| **3.12.1** | **Búsqueda más rápida:** primero el sistema (`buscarRapida`: Device Name → ficha con SN → Filter Device SN); si el plano no tiene el FAT, directo al Resource Map; el árbol y el Filter por plano quedan de respaldo. Menos pausas fijas en el Filter (Clear, flecha, OK de arriba, final). Lectura de puertos: dos lecturas iguales a 250 ms (antes 500). **TOA:** diálogo «¿Guardar?» con `esperarDialogoOPantalla` («lo que pase primero», máximo 2 diálogos por paso, E-FLU-21). **AICC:** corrige la tardanza «pegada» (caso real: 299 min con el horario por defecto 9:00): sin horario propio no se calcula (`horarioConfigurado`), se recalcula desde cero cada vez y al guardar el horario (se borran las alertas viejas), primera conexión «aprox.» si no se vio el login, turnos después de medianoche, «Revisa tu horario» si la tardanza supera la jornada, E-AICC-05 con cada cálculo. 12 pruebas nuevas (143; 141 pasan, 2 heredadas). |
| **3.12.0** | **Búsqueda en ODN**: (1) tras el árbol y el Filter, **búsqueda por el sistema** (`fuzzy-search-device`, plano codificado dos veces) → SN → Filter Device SN, sin ir al mapa (E-ODN-15 si no); (2) el **paso al Resource Map ya no corta la búsqueda**: BUSCAR_FAT responde `irAlMapa`, el panel llama IR_AL_MAPA (responde antes de pulsar) y BUSCAR_RM; (3) en el mapa **no se toca** «Enter a region name» ni se pulsa «ODN Resource»; si ODN ya está en el mapa, se busca ahí; el OK del Warning no cambia. **AICC** (de la extensión «Monitor AICC & OpenEye» v1.2.0 de un compañero, adaptada): franja en los paneles de TOA y Limpieza, píldora en otras páginas, «Ver ›» → vista corta → Detalles → Horario / Diagnóstico con «‹ Volver», ícono ON/OFF, alertas y notificaciones (desconexión, OpenEye, tardanza, fin de turno, recuperación), horario semanal editable, exportar Excel / JSON por dentro, señal de actividad solo con teclado o mouse reales en los últimos 5 min, códigos E-AICC-01..04. Permisos nuevos: `alarms`, `notifications`. 14 pruebas nuevas (131; 129 pasan, 2 heredadas). |
| **3.11.1** | **Resource Map**: antes de buscar, si ODN quedó en el mapa vuelve a «ODN Resource» (antes el plano se escribía en la caja de regiones de la izquierda); escribe el plano solo en la caja de arriba (borra la de regiones si tiene texto); **lee las sugerencias** sin esperas fijas (pulsa la lupa si en 1,5 s no salen) y hace clic en el FAT que cumple la nomenclatura; si no está, **vuelve a pedir los hilos** (se había perdido en la v3.11.0); al final, búsqueda manual. **Similitud solo por formato**: otra letra u otro número en el plano (AQPP063-F ≠ AQPP062-F) ya no se acepta solo → «¿Es este el FAT?» (`ODN.parecidosFat`). **Filter de Passive ODN** con la secuencia probada del SN (Device Name en azul, OK de la caja, **OK de arriba**, Total records, reintento) en SUB BOX y END BOX; antes del árbol se pulsa Clear si quedó un filtro. **Velocidad en TOA** (sin tocar el diálogo «¿Guardar?»): casillas, refresco de la lista, desplazamientos y apertura de actividades esperan el cambio real en vez de pausas fijas; Tipo/Estado leídos se recuerdan por ID. **Tiempos por paso** en Diagnóstico (`odnTiempos`). BUSCAR_FAT: tiempo máximo 90 s (antes 60). 8 pruebas nuevas (117; 115 pasan, 2 heredadas). |
| **3.11.0** | **Nombres parecidos**: «_» cuenta como «-» (JNTM021_F = JNTM021-F); se propone corregir el nombre en ODN (con pregunta). **Expansión**: si la casilla está marcada en TOA, en ODN solo sirve el FAT con EXP/Exp en cualquier forma («(103)EXP», «103EXP», «(103EXP)», «(103) Exp», «(103)-EXP»); sin marcar, el que no lo tiene; TOA no se cambia (`ODN.expansionBuscada`, `tieneExp`). **Resource Map con supervisión**: escribe en la caja de ARRIBA del mapa (`.search-left-content input.search-input`, no la de regiones), pulsa la lupa y entrega al usuario («Ya lo abrí»); no elige ni pulsa el canvas. **Vigilante** del aviso «Requesting map resources timed out»: revisa cada segundo en cada marco y pulsa OK. **Puertos**: se leen cuando el FAT abierto es el esperado y la tabla dejó de cambiar; «No records found» = 0 (antes podía contar los del FAT anterior). **Por SN**: un nombre por fila (el cortado y el completo no cuentan como dos); si el Filter no está a la vista, pulsa «ODN Resource». Elegir entre varios FAT / no encontrado / esperar el mapa ya no se registran como error. 5 pruebas nuevas (109; 107 pasan, 2 heredadas). |
| **3.10.0** | Correcciones de la prueba real. **Limpieza · Device SN**: busca en SUB BOX y luego en END BOX siempre (aunque un paso falle en la primera); comprueba que el filtro se aplicó («Total records» cambia o aparece la fila con el SN); abre el FAT como la búsqueda de actividades (`clickElement` + `click`, luego celda y doble clic). **TOA · observado**: Revisión Overlap ✔ y **Full Claro ✘** (o uno o el otro). **Bornes Ocupados**: manda ODN; la cantidad distinta ya no observa. TOA con fotos y ODN sin registros → pausa y pregunta (FAT incorrecto / Observar) (E-FLU-20). **Vista de lista**: espera a que cargue (y refresca una vez) antes de decir «no hay más»; si Estado o Tipo de Orden no están dibujadas (ventana angosta), desplaza la lista a la derecha para leerlas; respaldo en Detalles («Estado», «Tipo de Orden»): si no es Completado / Construcción de FAT's, sale sin guardar y sigue. 5 pruebas nuevas (104; 102 pasan, 2 heredadas). |
| **3.9.1** | Panel de Limpieza como el diseño: la primera vez solo «Conectar con la hoja»; al conectar, «Conectado como…», Hoja, contadores e Iniciar (antes se veía todo junto porque los estilos con `display` anulaban el atributo `hidden`: ahora `[hidden]{display:none !important}`). Botones como el diseño (principal y secundario a lo ancho; OBSERVADO y PENDIENTE lado a lado), panel de 380 px para que la plantilla quepa en una línea. Revisado en un navegador real (Chromium). 1 prueba nueva (100; 98 pasan, 2 heredadas). |
| **3.9.0** | **Limpieza: siempre «¿Está bien?»** — tras leer Name y Region en Modify, se abre SIEMPRE «View Installation Diagram» y se muestra lo actual + la propuesta (si no coinciden, con el plano de la Region): Sí → Modify + TERMINADO · No, corregir → plantilla con la propuesta → Modify + TERMINADO · OBSERVADO (solo hoja) · PENDIENTE. **Device SN con el HTML real**: Clear (solo si hubo búsqueda) → Filter → opción «Device SN» en `ul.search-input` (azul `rgb(27,138,219)`) → caja única `input.ev_textField_input` → `button.input-after-button` → OK de arriba `#ev_bt_1002`. **Mejoras del diseño**: «n de total» con barra, «Conectado como…», cajas de la plantilla en rojo, avance en la barra minimizada, contador de filas reservadas. **Consola en «Vista de lista»** (`dc__top_panel__page_selector__list__btn`, cuadrícula `oj-datagrid`): refresca y busca ahí; columnas por título (Actividad, ID de actividad, Estado, Tipo de Orden); salta 💯, ⭕, Iniciado y todo lo que no sea «Construcción de FAT's» (ej. Retiro de Acometidas); baja dentro de la lista. El Gantt queda como respaldo. 4 pruebas nuevas (99; 97 pasan, 2 heredadas). |
| **3.8.0** | **Limpieza ODN**: segundo panel flotante en la pestaña de ODN (`16-limpieza.js`), abierto con el botón nuevo del panel de Oracle o con el ícono estando en ODN. Trabaja con la hoja de Google «LIMPIEZA ODN» a través de una **aplicación web de Apps Script** (`apps-script/Code.gs`, clave secreta, `LockService`): reserva filas en lotes de 5 (primero las propias), busca por **Device SN** (acción nueva `BUSCAR_SN`), lee Name + Region (`LEER_REGION` ahora devuelve también el Name), propone el nombre o abre el diagrama y pide la plantilla (FAT nuevo / tradicional), aplica Name + Region en una pasada (`MODIFICAR_FAT`) y escribe TERMINADO / OBSERVADO / libera (PENDIENTE). **Se quitó «Validar en ODN»** del panel. Códigos E-LIM-01..06. 17 pruebas nuevas (95; 93 pasan, 2 heredadas). |
| **3.7.0** | **Name + Region en una sola pasada por Modify** (`MODIFICAR_FAT`): al corregir el Name también se pone la Region = plano de TOA (opción B), con una sola pregunta. La regla de Region compara solo el **plano** (4 letras + 3 números + guion + letra). **Aprovisionamiento** con el HTML real (`input[data-label="Z_ODN_APROV"]`, `data-value` CAPRO / FATOBS / SAPRO / 0 = vacío; `button.icon-buttons__list` → `#list_index_2 .list-option[data-value]`): si está **vacío** se coloca «Creación + aprovisionamiento» automáticamente (excepción a «nunca cambiar Aprovisionamiento») y se avisa en el resumen; si Oracle no deja pulsar OK, se coloca y se reintenta. **Plantilla vacía en TOA** (sin Plano, FAT, Aprovisionamiento ni fotos): observación elegida o escrita (sugerida «PLANTILLA VACÍA EN TOA.»), Verificador ✔, CAPRO, OK, Revisión Overlap ✔ y **Full Claro desmarcado** (E-FLU-19). 4 pruebas nuevas (78; 76 pasan, 2 heredadas). |
| **3.6.0** | **Regla Region:** si el nombre del FAT en ODN coincide con TOA, la **Region** de «Modify» debe ser el plano. Se lee (`LEER_REGION`: Modify → `#regionName input` → Cancel) y, si difiere, se pregunta y se cambia (`CAMBIAR_REGION`): `button.browse-button` («…») → ventana **Choose** → `ul.search-selected li` «Filter» → `ul.search-input input` + `button.input-after-button` OK → OK del chip «Selected» (`ul.search-selected button.primary`) → fila del plano → `.ev_radio` → OK de `.dialog-button` → OK de Modify → OK de la confirmación (E-ODN-16). **E-COM-01:** `sendToTab` reintenta 2 veces tras reinyectar (errores «Receiving end does not exist» / «message channel closed»), el error dice entre [ ] qué acción falló y recuerda pulsar F5 tras actualizar la extensión. 4 pruebas nuevas (74; 72 pasan, 2 heredadas). |
| **3.5.0** | **Resource Map = canvas (OpenLayers)**: los círculos del mapa no son elementos de la página, así que el asistente ya no intenta pulsarlos. Busca por el **plano** → elige en la lista el FAT con el **mismo número (NN)** y ≥ 90 % de similitud → hace clic en él y **se detiene** (E-ODN-15, aviso) para que el usuario pulse el círculo → **Details**; consulta ODN cada 2,5 s en silencio y **continúa solo** al ver el detalle. Si por el plano no hay resultado, **pide los hilos** (ej. `01,06,02`, o pegar el nombre completo), arma `PLANO/FAT[hilos](NN)` y busca de nuevo (acción nueva `BUSCAR_RM`). Varios parecidos → el usuario elige. 3 pruebas nuevas (70; 68 pasan, 2 heredadas). |
| **3.4.2** | OK exacto de RF - ODN y de Detalles: `.submit-line-links button.button.submit` (HTML confirmado por el usuario). 1 prueba nueva (68; 66 pasan, 2 heredadas). |
| **3.4.1** | Flujo real confirmado por el usuario: INGRESA ACTIVIDAD → **Full Claro** → «¿Guardar los cambios?» → **Guardar** → RF - ODN → revisa → **OK** → Detalles → **OK** → Consola → **reloj** → siguiente. El diálogo puede salir **al marcar Full Claro**: ahora se resuelve en ese momento (y otra vez al inicio de `abrirRfOdn`), porque con el diálogo abierto la barra no responde y daba **E-FLU-05**. 1 prueba nueva que recorre el flujo completo (67 en total; 65 pasan, 2 heredadas). |
| **3.4.0** | Prueba real del 01/12: **Resource Map** con el aviso real `.ev_MessageDialog` (OK `#ev_bt_1000`), lista desplegable → **punto del mapa** → **Details** · **volver a la consola con el OK de Detalles** (arregla E-FLU-12, y con él E-FLU-05 / E-ORA-01 en la consola) · **número del FAT solo entre paréntesis** (ya no abre el (107) por un 02 de los corchetes) · **nomenclatura de TOA** antes de buscar, con corrección del Plano tras aceptar · **regla del 90 %** y elección entre **varios FAT parecidos** · códigos E-FLU-18, E-ODN-14, E-ODN-15 · 10 pruebas nuevas (66 en total). |
| **3.3.0** | Arreglos de la primera prueba real (E-FLU-12, E-FLU-05, E-ODN-08, E-ODN-02, Resource Map trabado, Detener que no detenía, `actividad: null`) usando los **elementos exactos** del HTML · actividades desde el **Gantt** (omite 💯/⭕) · abrir con 1 clic / doble clic · **reloj** para refrescar · **Passive Device** antes de buscar · **Warning OK** · **Filter → Clear → OK (→ 2.º OK)** · **Modify + OK de confirmación** (o muestra el error) · reglas **Aprovisionamiento / Casos FAT** y **Expansión** · nomenclatura con **EXP** · **Detener inmediato** con actividad y paso · 6 códigos nuevos (E-FLU-14..17, E-ODN-12..13) · 13 pruebas nuevas. |
| **3.2.0 (Etapas 2–5)** | Nuevos módulos `13-oracle-acciones.js`, `14-odn-acciones.js`, `15-flujo.js` · botones **Revisar esta actividad** y **Revisión continua** · pregunta de **imagen IA** · cintillos sobrescritos con ODN · **Bornes Ocupados** · **Registro ODN / Verificador** · **Observaciones Asesor** con lista predefinida editable · **¿Todo correcto?** antes de OK · **Revisión Overlap** · fecha de hoy y siguiente actividad · **Full Claro** como "candado" · búsqueda **Filter** y **Resource Map** · corrección en **Modify** · reanudación tras recarga · **bitácora** · 18 códigos de error nuevos · guardado del diagnóstico en fila · clic único (antes se disparaban dos) · 12 pruebas nuevas. |

---

## 13. Para otra IA

Si te piden continuar o corregir este proyecto:

1. **Lee completo este README.** El proceso de negocio (§2–§4) define qué debe hacer la extensión.
2. **Pide el diagnóstico** al usuario (panel → Diagnóstico → Copiar diagnóstico). Cada registro trae el código (§9), el mensaje exacto, la página y, si hubo excepción, la pila.
3. **Respeta estas reglas del usuario:**
   - La interfaz y los textos van en **español**, claros y formales.
   - **ODN manda** sobre TOA; las **fotos nunca se modifican**.
   - **Nunca enviar ni guardar una actividad sin confirmación humana** en el panel.
   - Se ejecuta como **extensión descomprimida** en Chrome o Edge, en la PC del trabajo. No hay servidor ni base de datos.
   - **Nunca cambiar Casos FAT** en Oracle. **Aprovisionamiento** solo se cambia si está **vacío** (→ «Creación + aprovisionamiento», v3.7.0).
   - El usuario **no puede tomar capturas** desde la PC del trabajo. Ante dudas sobre la estructura de Oracle o ODN, pídele que describa la pantalla o copie el *outerHTML* (clic derecho → Inspeccionar → Copiar elemento), tapando los datos de clientes.
4. **Al agregar un módulo:** créalo en `content/` con el mismo patrón (§6), agrégalo a `manifest.json` en orden y escribe pruebas en `test/`.
5. **Próximo trabajo (desde la v3.13.0):**
   - Probar la v3.13.0 en la PC del trabajo: primero **1 grupo** (debe funcionar igual que siempre), luego **2 grupos**, y enviar **Diagnóstico → Copiar** con **TIEMPOS POR PASO** (ahora por parte: árbol, SUB BOX / END BOX, Filter / sistema, volver a Passive Device).
   - Si «ODN · SUB BOX / END BOX» sigue lento con el FAT en páginas siguientes: revisar `firmaListaOdn` con el HTML real de la lista (filas `tr` / `role="row"`).
   - **Abrir el FAT por dirección (camino B, pendiente):** `/odnresourcewebsite/index.html#/resource_detail/{deviceId}/{tipo}/map` (tipo = `assetTypeCode`: 7 SUB BOX, 9 END BOX). Falta: (1) que el usuario confirme que esa dirección abre el detalle con la tabla de puertos; (2) que `query-resourceshow-device-infos` (POST, para sacar el `deviceId` del SN con lng/lat y netId) responda 200 sin `roarand`. La búsqueda por nombre (`fuzzy-search-device`) ya está en uso desde la v3.12.0.
   - **Búsqueda del SN por API (hecho en la v3.12.0; nota histórica):** la caja de arriba del mapa llama a `GET /rest/odnvisualizerservice/web/v1/gis/fuzzy-search-device?input=<texto codificado DOS veces>&mapType=OSM&searchType=Name` (mismo origen, `credentials:'include'`), que devuelve `[{value, sn, lng, lat, netId}]` (como máximo ~20 resultados: buscar primero el nombre completo). Con el **sn** se puede abrir el FAT con el Filter **Device SN** (`buscarPorSn`), sin canvas. Falta saber si responde sin la cabecera `roarand` (200) o la pide (401/403). Si la pide y no está en cookies/storage, la alternativa es leer en el marco principal (MAIN world) la respuesta que la propia página recibe. **Nunca** guardar ni enviar fuera el valor de `roarand`, cookies o tokens.
   - Cambios de velocidad de un compañero (sobre la v3.10.0, en otra copia): tiempos más cortos del diálogo «¿Guardar?» (NO aceptado por el usuario), quitar el Enter en `setInputValue` (pendiente de confirmar que las 4 cajas de ODN buscan sin él) y una corrección de `openedFatPassiveLink` en `05-odn-arbol.js` que arregla la prueba heredada «Sub Box no impide volver a Passive Device». Solo se integran si el usuario lo pide.
   - Restringir los permisos a los dominios de Oracle y ODN.
6. **Estado guardado en `chrome.storage.local`:** `odnDiagnostico` (errores), `odnTiempos` (v3.11.1: tiempos por paso, últimos 300), `aiccEstado` (v3.12.0: sesión, jornada, horario, alertas, historial de 90 días), `odnBitacora` (actividades revisadas; desde v3.13.0 cada registro trae `grupo`), `odnFlujo_<sesión>_<pestaña>` (v3.13.0: paso actual de la revisión, uno por TOA; `odnFlujo` era la clave común hasta la v3.12.1 y se ofrece retomar una vez), en `chrome.storage.session`: `odnGrupos` (v3.13.0: grupos y reservas; se borra al cerrar el navegador), `odnObservaciones` (lista editable), `odnLimpieza` (URL de la aplicación web, clave, nombre del asesor y hoja elegida). La clave **nunca** se copia al Diagnóstico. Se pueden ver en `chrome://extensions` → ODN Asistente → *service worker* → Consola: `chrome.storage.local.get(null, console.log)`.
7. **Forma de trabajo con el usuario:** primero explicar qué se entendió y esperar su «ya envíame» antes de enviar código; respuestas en español sencillo y formal; cada versión con README e historial actualizados y pruebas.

### Mapa rápido: qué cambiar → dónde

| Quiero cambiar… | Archivo → función |
|---|---|
| Cómo se reconoce un nombre de FAT / similitud / EXP | `02-nombres-y-comparacion.js` → `extractDeviceName`, `extraerEstricto`, `extraerDifuso`, `similitudFat`, `soloFormato`, `cumpleExpansion` |
| Regla de nomenclatura y propuesta de nombre | `03-nomenclatura.js` → `revisarNombreFat` |
| Árbol de ODN, SUB BOX / END BOX, volver a Passive Device | `05-odn-arbol.js` → `findDeviceElement`, `findCategoryTab`, `openedFatPassiveLink` · `14` → `volverAPassiveDevice` |
| Búsqueda completa en ODN (árbol → Filter → Resource Map) | `09-odn-validacion.js` → `searchAndValidate` · `14` → `buscarAlternativa` |
| Filter (Device Name o Device SN) | `14-odn-acciones.js` → `filtrarPor`, `buscarPorFiltro`, `buscarPorSn`, `elegirPorSn` |
| Resource Map (caja de arriba, sugerencias, hilos) | `14` → `buscarEnResourceMap`, `cajaMapa`, `itemsSugerencias` · `15-flujo.js` → `buscarFatEnOdn`, `pedirNombreCompleto`, `esperarClicEnMapa` |
| Lectura de puertos del FAT | `09` → `readSettledPortRows` · `07-odn-puertos.js` |
| Casillas, campos, OK, Guardar, consola, lista de actividades | `13-oracle-acciones.js` → `CAMPOS`, `SEL`, `marcarCasilla`, `resolverDialogoGuardar`, `refrescarConsola`, `filasDeLista`, `siguienteActividad`, `abrirActividad` |
| Orden de los pasos de la revisión, preguntas del panel | `15-flujo.js` → `revisarRfOdn`, `bucleContinuo`, `preguntar` |
| Panel de Oracle y vista Diagnóstico | `12-panel.js` |
| Códigos de error, tiempos por paso | `00-diagnostico.js` → `CATALOGO`, `registrarDiagnostico`, `medirPaso`, `textoTiempos` |
| Limpieza ODN (panel, plantilla, hoja) | `16-limpieza.js` · `apps-script/Code.gs` · `background.js` → `llamarHoja` |
| Tiempos máximos de cada acción de ODN | `background.js` → `TIEMPO_ODN` |
| Grupos: vínculo TOA ↔ ODN, reservas, a qué ODN va cada pedido | `grupos-background.js` → `vincular`, `reservar`, `liberar`, `odnDelGrupo`, `estadoGrupo`, `alCerrarPestana` · `background.js` → `odnPara` · `15-flujo.js` → `prepararClave`, `vincularGrupo`, `reservarActividad`, `revisarVisibilidad` |
| Orden de búsqueda y apoyo del sistema en paralelo | `09-odn-validacion.js` → `searchAndValidate`, `findDeviceInBoxes` (parámetro `cancelar`), `esperarEnPagina`, `firmaListaOdn` |
| Búsqueda por el sistema (SN sin mapa) | `14` → `buscarRapida` (ya no se usa en la búsqueda principal desde v3.13.0), `consultarSistema`, `elegirEnSistema`, `buscarPorSistema` · `09` → `searchAndValidate` (orden) |
| Diálogo «¿Guardar los cambios?» | `13` → `esperarDialogoOPantalla`, `resolverDialogoGuardar`, `abrirRfOdn`, `pulsarOkRfOdn`, `volverAConsola` |
| Paso al Resource Map (otra página) | `14` → `buscarAlternativa` (`irAlMapa`), `irAlMapa`, BUSCAR_RM · `15` → `buscarEnMapa` 
## 14. Limpieza ODN (v3.8.0)

### Qué es

Proceso aparte de la revisión de actividades. Se corrige el **Name** y la **Region** de los FAT en ODN usando la hoja de Google **«LIMPIEZA ODN»** como lista de trabajo. Corre en la **pestaña de ODN**, en su propio panel (abajo a la izquierda, borde morado).

### Instalar la parte de Google (una sola vez)

1. Abrir la hoja «LIMPIEZA ODN» → **Extensiones → Apps Script**.
2. Borrar lo que haya en `Code.gs` y pegar el contenido de `apps-script/Code.gs`.
3. Cambiar `CLAVE_SECRETA` por una clave propia y guardar (💾).
4. **Implementar → Nueva implementación** → tipo **Aplicación web** → *Ejecutar como*: **Yo** · *Quién tiene acceso*: **Cualquier persona** → **Implementar** → aceptar permisos.
5. Copiar la **URL de la aplicación web** (termina en `/exec`).
6. En el panel de Limpieza: pegar la URL y la clave → **Conectar** (se guardan; no se vuelven a pedir).

Si se cambia `Code.gs` después, hay que **Implementar → Gestionar implementaciones → ✏ → Versión: nueva** para que la URL use el código nuevo.

### Reglas acordadas con el usuario

| Tema | Regla |
|---|---|
| Hoja | El usuario la elige al inicio, de la lista que devuelve el script (hojas con la columna Device_SN). |
| Columnas | Se buscan por **encabezado**: Device_Name, Device_SN, TIPO, ASESOR, ESTADO, OBSERVACIONES, FECHA. La columna F (foto) **no se toca**. |
| Filas que se toman | TIPO = **PRIORIZAR** o **INSTALACIONES**, **ASESOR vacío** y **ESTADO vacío o PENDIENTE**, con Device_SN. |
| Reserva | En lotes de **5**: se escribe el nombre del asesor en ASESOR antes de trabajarlas («para que no se las roben»). Al empezar, primero se retoman las filas ya reservadas a su nombre. |
| Búsqueda | Filter → Clear → **Device SN** → pegar → OK, en SUB BOX y luego END BOX (o en la vista actual si no hay pestañas). Solo busca. |
| Diagrama (v3.9.0) | Se abre **siempre** «View Installation Diagram», coincidan o no el Name y la Region. |
| ¿Está bien? (v3.9.0) | Se muestra Name y Region actuales y la **propuesta** (corregida: mayúsculas, ceros, formato). Plano = Region → propuesta con ese plano; plano ≠ Region → propuesta con el plano de la **Region**. **Sí, está bien** → Modify + TERMINADO · **No, corregir** → plantilla con la propuesta → Modify + TERMINADO · **OBSERVADO** · **PENDIENTE**. |
| Plantilla | **FAT nuevo** `PLANO-L/FAT[h,h,h](NN)` o **Tradicional** `PLANO-L/FAT[h,h,h][h,h,h](NN)`, casilla EXP. Hilos y NN de **2 o 3 números**. Region = `PLANO-L`. |
| Modify | Name y Region en **una sola pasada** (`MODIFICAR_FAT`). Si la región no existe en «Choose», se hace una **pausa** (Reintentar / Corregir plantilla / OBSERVADO / PENDIENTE). |
| TERMINADO | Hoja: ASESOR, Device_Name = nombre corregido, ESTADO = TERMINADO, FECHA = hoy (dd/mm/aaaa, como texto). Se escribe solo después del Modify. |
| OBSERVADO | Observaciones predefinidas («Rotulado ilegible en la foto», «Sin foto del FAT rotulado», «FAT no encontrado por SN») + texto libre → OBSERVACIONES, ESTADO = OBSERVADO, FECHA. **No** escribe Device_Name ni cambia nada en ODN. |
| PENDIENTE | La fila se **libera** (se borra el ASESOR) y queda como estaba. No se vuelve a tomar en la misma sesión. |
| SN no encontrado | Se pregunta: OBSERVADO (con «FAT no encontrado por SN» ya marcado), PENDIENTE o Reintentar. |
| Detener | Corta en el acto e indica **fila y SN**. Las filas reservadas quedan a nombre del asesor y se retoman la próxima vez. |
| Fin | Resumen con totales TERMINADO / OBSERVADO / PENDIENTE (y saltadas). |

### Mensajes

```
16-limpieza.js --{type:'ODN_ACCION', accion}--> background (relayOdn) --> 14-odn-acciones.js
   BUSCAR_SN {sn, nombreExacto?} → {ok, deviceName} | {ok:false, noEncontrado} | {ok:false, candidatos[]}
   LEER_REGION                   → {ok, nombre, region}
   ABRIR_DIAGRAMA                → {ok}
   MODIFICAR_FAT {nombre, region}→ {ok}
16-limpieza.js --{type:'LIMPIEZA_SHEET', datos:{url, clave, accion, ...}}--> background (llamarHoja, fetch POST text/plain) --> Apps Script
   hojas                                   → {ok, hojas[]}
   contar {hoja, asesor}                   → {ok, libres, mias}
   reservar {hoja, asesor, n, excluir[]}   → {ok, filas[{fila, sn, deviceName, tipo, estado}]}
   escribir {hoja, fila, sn, asesor, estado, deviceName? | observaciones?} → {ok} | {ok:false, codigo:'ocupada'}
   liberar {hoja, fila, sn, asesor}        → {ok}
[Panel de Oracle] --ABRIR_LIMPIEZA--> background --MOSTRAR_LIMPIEZA--> pestaña ODN (marco principal)
```

`escribir` y `liberar` comprueban que la fila tenga el **mismo Device_SN**; si alguien ordenó la hoja, la ubican por el SN (si aparece una sola vez).

### Pendiente de confirmar en la PC del trabajo

- La **caja de texto** que aparece al pulsar «Device SN» y cómo se ve el **resultado** de la búsqueda (§10.3). Si falla, copiar el *outerHTML* de `ul.search-area` y de la tabla de resultados (tapando datos de clientes).
- Si «View Installation Diagram» deja abierta una ventana encima de «Basic Information» que impida abrir «Modify».


---
### Qué es
Un **grupo** = una pestaña de **TOA** (Oracle) + una pestaña de **ODN**. Puede haber **tantos grupos como se necesite** (por ejemplo 3 TOA + 3 ODN). Cada grupo hace el trabajo de siempre (Revisión TOA completa) **por su cuenta**: si uno se detiene o falla, los demás siguen. Con un solo TOA y un ODN no cambia nada (no pregunta nada).

### Cómo se usa
1. Abrir cada TOA y cada ODN **en su propia ventana**, todas **a la vista** (pueden ser pequeñas; no minimizadas ni como pestañas ocultas). El navegador frena las pestañas que no se ven.
2. En cada TOA pulsar **Revisión continua** (o *Revisar esta actividad*). Si hay **un solo ODN libre**, se vincula solo. Si hay **varios**, cada ODN libre muestra un aviso **«ODN · Opción A / B / C…»** y el panel del TOA pregunta cuál usar.
3. El panel muestra **«Grupo N»**. Las preguntas («¿Todo correcto?», fotos, etc.) siguen siendo de cada panel.
4. Cerrar el TOA o el ODN deshace el grupo (E-GRP-02) y libera sus actividades.

### Reglas
- **ODN exclusivo:** un ODN pertenece a un solo TOA. Los pedidos a ODN (ODN_ACCION, ABRIR_LIMPIEZA, START_VALIDATION) van al ODN **del grupo** de quien pide (`background.js → odnPara → grupos-background.js → odnDelGrupo`). Sin grupos registrados se usa `findOdnTab` (como siempre). La Limpieza manda `desdeOdn: true` y habla con su propia pestaña.
- **Reserva de actividades:** antes de abrir una actividad, el TOA la reserva (`GRUPO_RESERVAR`). Al elegir la siguiente, se saltan las reservadas por otros grupos (`GRUPO_RESERVAS`). Si dos TOA la piden a la vez, gana uno y el otro toma la siguiente **sin detenerse**. Se libera al terminar, omitir, saltar, detener o cerrar la pestaña. La regla de siempre «ya tiene Full Claro → la revisa otro asesor» sigue igual.
- **El ID de actividad nunca detiene la revisión.** Solo se usa para la reserva y la bitácora.
- **Estado por pestaña:** `odnFlujo_<sesión>_<pestaña>` (retomar tras recargar es de cada TOA). La bitácora y los tiempos son comunes; cada registro del Diagnóstico dice `Grupo: N`.
- **Ventanas ocultas:** en cada vuelta se revisa si la pestaña del TOA o del ODN está oculta o su ventana minimizada; si hay más de un grupo, se avisa en el panel y en E-GRP-03 (no se detiene). Una ventana **tapada por otra** no se puede detectar.
- **Background sin responder** (service worker dormido o versión antigua): el panel no se queda esperando (máximo 1,5–4 s) y sigue en el modo de siempre.
- **Límites reales:** memoria de la PC (Oracle y ODN consumen bastante: subir de a poco: 2, luego 3…), la misma sesión de Oracle / ODN para todas las ventanas (si se cierra, se cierra para todos) y la atención de la persona (cada grupo pregunta).

### Mensajes (background)
`GRUPO_CONTEXTO` (pestaña, sesión, grupo) · `GRUPO_VINCULAR` (sin `destino`: automático o `{elegir, opciones}`; con `destino`: vincula ese ODN) · `GRUPO_DESVINCULAR` · `GRUPO_RESERVAR {id}` · `GRUPO_LIBERAR {id | null}` · `GRUPO_RESERVAS` (IDs de otros grupos) · `GRUPO_ESTADO` (ventanas ocultas). Registro en `chrome.storage.session` → `odnGrupos` con candado (los cambios se hacen de a uno).

### Lo que NO se debe hacer (revisión de la versión 3.13.1 de otra IA, 12/12/2026)
El usuario probó una versión 3.13.1 hecha por otra IA sobre la v3.12.1. Dejó de funcionar. Diagnóstico real: **E-FLU-03 «No se confirmó el ID solicitado»** y **«ID abierto distinto al solicitado; revisión detenida sin continuar»**, con «Oracle · abrir» de 7,7 s. Causas encontradas:
1. **Exigía que el ID leído en Detalles fuera idéntico** al de la lista y, si no, **lanzaba un error y detenía todo** antes de Full Claro. Lo leía apenas aparecía «Detalles de actividad», cuando Oracle aún puede mostrar por un instante los datos de la actividad anterior (o toma otro número largo cercano). → Por eso «no presiona Full Claro».
2. **Reescribió `findSearchInput`** para exigir que la caja diga «region» o esté junto al árbol y la anulaba si creía estar en el Resource Map → el árbol podía no usarse.
3. **Volvía a pulsar «ODN Resource»** para salir del mapa (el usuario pidió no hacerlo).
4. Grupos nunca probados con páginas reales; sus pruebas históricas no corrieron (sin jsdom).
Esta v3.13.0 **no usa su código**, solo la idea (grupos, reserva, vínculo).

