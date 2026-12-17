// ODN Asistente · 00-diagnostico.js
// Registro de errores (diagnóstico). Se carga PRIMERO en las páginas (manifest.json)
// y también en background.js con importScripts(), así ambos usan el mismo catálogo.
//
// Cada error guardado incluye: fecha, versión, código, mensaje exacto, causa probable,
// qué revisar, página donde ocurrió y, si fue una excepción, la pila (stack).
// Se guarda en chrome.storage.local (clave "odnDiagnostico", últimos 60 registros)
// y se puede ver y copiar desde el panel flotante → botón "Diagnóstico".
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['00-diagnostico']) return;

  const VERSION = '3.13.0';
  const CLAVE = 'odnDiagnostico';
  const MAXIMO = 60;

  // Catálogo de errores. nivel: "error" = la extensión no pudo terminar;
  // "aviso" = terminó, pero encontró una observación del proceso.
  const CATALOGO = {
    'E-ORA-01': {
      nivel: 'error',
      titulo: 'No encontré el formulario RF - ODN en Oracle',
      causa: 'La pestaña de Oracle no está abierta en "RF - ODN", o Oracle cambió el nombre interno (data-label) de los campos RF_PLANO, RF_NroFAT o Z_Num_Cintillo_XX.',
      revisar: 'Abrir la actividad → ⋯ → RF - ODN y volver a validar. Si sigue fallando: clic derecho sobre el campo "Plano" → Inspeccionar y confirmar que tenga data-label="RF_PLANO" (ver archivo content/01-base.js, constante ORACLE).'
    },
    'E-ORA-02': {
      nivel: 'error',
      titulo: 'Oracle no tiene Plano o Número de FAT',
      causa: 'Los campos Plano o Número de FAT del formulario RF - ODN están vacíos.',
      revisar: 'Completar Plano y Número de FAT en RF - ODN, o revisar si el técnico no los registró.'
    },
    'E-ORA-03': {
      nivel: 'error',
      titulo: 'No pude escribir los cintillos en Oracle',
      causa: 'Encontré los valores en ODN, pero los campos Num_Cintillo de Oracle no aceptaron el texto (campo bloqueado, formulario cerrado o Oracle cambió el control).',
      revisar: 'Confirmar que RF - ODN siga abierto y editable. Revisar la función fillCintillos en content/08-oracle-rfodn.js.'
    },
    'E-ODN-01': {
      nivel: 'error',
      titulo: 'No hay una pestaña de ODN Visualizer abierta',
      causa: 'Ninguna pestaña tiene en su título o dirección las palabras ODN, Visualizer, NCE, Huawei, iMaster o el puerto 31943.',
      revisar: 'Abrir iMaster NCE (ODN) en otra pestaña del MISMO navegador y esperar a que cargue el árbol. Revisar la función odnScore en background.js.'
    },
    'E-ODN-02': {
      nivel: 'error',
      titulo: 'No encontré el buscador del árbol en ODN',
      causa: 'La página de ODN aún estaba cargando, la sesión expiró o el buscador "Enter a region name" cambió de estructura.',
      revisar: 'Recargar ODN, esperar a que aparezca el árbol "region" y validar de nuevo. Revisar findSearchInput en content/04-dom.js.'
    },
    'E-ODN-03': {
      nivel: 'error',
      titulo: 'El plano no apareció en el árbol de ODN',
      causa: 'Se escribió el plano en el buscador, pero el árbol no mostró ese nodo: el plano no existe en ODN, está escrito distinto o la búsqueda tardó más de lo esperado.',
      revisar: 'Buscar el plano a mano en el árbol. Si existe con otro nombre, es un caso de nomenclatura. Revisar findPlanoNode en content/05-odn-arbol.js.'
    },
    'E-ODN-04': {
      nivel: 'error',
      titulo: 'No aparecieron las pestañas SUB BOX / END BOX',
      causa: 'Se seleccionó el nodo del plano, pero ODN no mostró las pestañas de categorías.',
      revisar: 'Verificar a mano que al hacer clic en el plano aparezcan Splitter, ODF, …, SUB BOX, END BOX. Revisar findCategoryTab en content/05-odn-arbol.js.'
    },
    'E-ODN-05': {
      nivel: 'error',
      titulo: 'No encontré el FAT en SUB BOX ni en END BOX',
      causa: 'El FAT no está registrado con ese plano y número, o su Device Name está tan mal escrito que no se reconoce.',
      revisar: 'Buscarlo a mano en SUB BOX / END BOX (o en Filter → Device Name). Revisar extractDeviceName en content/02-nombres-y-comparacion.js.'
    },
    'E-ODN-06': {
      nivel: 'error',
      titulo: 'No pude leer la tabla de puertos del FAT',
      causa: 'Se abrió el FAT, pero no apareció la tabla "Port Connection Details" con las columnas Port No y ONT Name.',
      revisar: 'Abrir el FAT a mano y confirmar que la tabla cargue. Revisar findPortSection en content/07-odn-puertos.js.'
    },
    'E-VAL-01': {
      nivel: 'aviso',
      titulo: 'La cantidad de fotos no coincide con los puertos de ODN',
      causa: 'La cantidad de bornes con foto en TOA es distinta de la cantidad de puertos ocupados en ODN. ODN es la referencia.',
      revisar: 'Caso observado: revisar las fotos de los bornes y los puertos del FAT; colocar Observaciones Asesor.'
    },
    'E-VAL-02': {
      nivel: 'aviso',
      titulo: 'Cintillos que no coinciden con ODN',
      causa: 'Uno o más Num_Cintillo de Oracle tienen un valor distinto del ONT Name del puerto en ODN.',
      revisar: 'Corregir el cintillo en RF - ODN con el valor de ODN.'
    },
    'E-VAL-03': {
      nivel: 'aviso',
      titulo: 'No está regularizado en el TOA',
      causa: 'ODN tiene puertos ocupados, pero la orden no tiene cintillos ni fotos de bornes.',
      revisar: 'Revisar la actividad y colocar Observaciones Asesor.'
    },
    'E-NOM-01': {
      nivel: 'aviso',
      titulo: 'El nombre del FAT en ODN no cumple la nomenclatura',
      causa: 'El Device Name no tiene la forma XXXX000-X/FAT[..](NN): 4 letras mayúsculas, 3 dígitos, guion, una letra, /FAT, grupos entre corchetes y el número entre paréntesis.',
      revisar: 'Comparar con la foto del FAT rotulado y corregir el nombre en ODN (ícono azul junto a Basic Information → Modify).'
    },
    'E-NOM-02': {
      nivel: 'aviso',
      titulo: 'El plano o el número de FAT de TOA no coinciden con ODN',
      causa: 'El Device Name de ODN tiene un plano o un número de FAT distinto del registrado en RF - ODN.',
      revisar: 'Verificar con la foto del FAT rotulado cuál es el correcto antes de continuar.'
    },
    // ── Etapas 2–5: acciones en ODN ──
    'E-ODN-07': {
      nivel: 'error',
      titulo: 'No encontré «View Installation Diagram»',
      causa: 'El FAT no está abierto en ODN o el enlace tiene otro texto.',
      revisar: 'Abrir el FAT en ODN y pulsar «View Installation Diagram» a mano. Revisar enlaceDiagrama en content/14-odn-acciones.js.'
    },
    'E-ODN-08': {
      nivel: 'error',
      titulo: 'No pude corregir el nombre del FAT en ODN (Modify)',
      causa: 'No encontré el ícono azul junto a «Basic Information», no apareció la ventana «Modify», el campo Name no aceptó el texto u ODN rechazó el nombre.',
      revisar: 'Corregirlo a mano. Revisar iconoEditar / dialogoModify / corregirNombre en content/14-odn-acciones.js.'
    },
    'E-ODN-09': {
      nivel: 'aviso',
      titulo: 'La búsqueda por Filter → Device Name no encontró el FAT',
      causa: 'No apareció el botón «Filter», el campo «Device Name» o el FAT en el resultado.',
      revisar: 'Revisar buscarPorFiltro en content/14-odn-acciones.js (el detalle trae el paso exacto).'
    },
    'E-ODN-10': {
      nivel: 'aviso',
      titulo: 'La búsqueda por Resource Map no encontró el FAT',
      causa: 'No apareció la pestaña «Resource Map», el selector de tipo (Device Name), la caja de búsqueda, el resultado o el detalle del FAT.',
      revisar: 'Revisar buscarEnResourceMap en content/14-odn-acciones.js (el detalle trae el paso exacto).'
    },
    'E-ODN-11': {
      nivel: 'error',
      titulo: 'No pude leer el FAT abierto en ODN',
      causa: 'No se ve «Basic Information» ni la tabla de puertos en ninguna pestaña/marco de ODN.',
      revisar: 'Abrir el FAT en ODN (que se vea la tabla Port No / ONT Name) y pulsar «Ya lo abrí». Revisar leerFatAbierto en content/14-odn-acciones.js.'
    },
    'E-ODN-12': {
      nivel: 'error',
      titulo: 'ODN quedó en el detalle del FAT anterior y no pude volver',
      causa: 'Antes de buscar, ODN mostraba el detalle de un FAT (Basic Information) y no encontré o no funcionó la miga «Passive Device».',
      revisar: 'Pulsar «Passive Device» a mano en ODN. Revisar volverAPassiveDevice en content/14-odn-acciones.js.'
    },
    'E-ODN-13': {
      nivel: 'aviso',
      titulo: 'ODN mostró un aviso (Warning) y lo cerré con OK',
      causa: 'Por ejemplo «Requesting map resources timed out» al abrir Resource Map.',
      revisar: 'Solo informativo. Revisar cerrarAvisosOdn en content/14-odn-acciones.js si se repite.'
    },
    'E-ODN-14': {
      nivel: 'aviso',
      titulo: 'Varios FAT parecidos en ODN',
      causa: 'Hay más de un Device Name que sirve para el plano y el número de FAT de TOA (dos exactos, o varios con ≥ 90 % de similitud).',
      revisar: 'El usuario elige el correcto en el panel. Revisar findDeviceElement (content/05-odn-arbol.js) y similitudFat (content/02-nombres-y-comparacion.js).'
    },
    'E-ODN-15': {
      nivel: 'aviso',
      titulo: 'Resource Map: FAT seleccionado, falta el clic en el mapa',
      causa: 'El mapa es un <canvas> (OpenLayers): los círculos no son elementos de la página. El asistente selecciona el FAT en la lista y el usuario hace clic en su círculo → Details.',
      revisar: 'Solo informativo. El flujo continúa solo al detectar el detalle del FAT (esperarClicEnMapa en content/15-flujo.js).'
    },
    'E-ODN-16': {
      nivel: 'error',
      titulo: 'No pude leer o cambiar la Region en «Modify»',
      causa: 'Regla v3.6.0: si el nombre de ODN coincide con TOA, la Region del FAT debe ser el plano. Falló algún paso: Modify → Region «…» (button.browse-button) → Choose → Filter → Region Name → OK → fila → OK.',
      revisar: 'Hacerlo a mano. Revisar leerRegion / cambiarRegion en content/14-odn-acciones.js con el outerHTML del paso que falló.'
    },
    // ── Etapas 2–3: pasos del flujo en Oracle (content/15-flujo.js y content/13-oracle-acciones.js) ──
    'E-FLU-01': {
      nivel: 'error',
      titulo: 'No pude poner la fecha de hoy en la consola',
      causa: 'No encontré el texto de la fecha (ej. «Sábado, Octubre 24, 2026») o las flechas ‹ › junto a ella.',
      revisar: 'Poner la fecha a mano. Revisar elementosFecha / flechasDe / ponerFechaHoy en content/13-oracle-acciones.js.'
    },
    'E-FLU-02': {
      nivel: 'error',
      titulo: 'No veo la Consola de despacho',
      causa: 'La pantalla actual no tiene la lista de actividades con la columna «ID de actividad».',
      revisar: 'Abrir la Consola de despacho → Retiro de Acometidas SUR. Revisar pantallaOracle en content/13-oracle-acciones.js.'
    },
    'E-FLU-03': {
      nivel: 'error',
      titulo: 'No pude abrir la actividad desde la lista',
      causa: 'El clic en la fila (enlace, ID o tipo de orden) no abrió «Detalles de actividad».',
      revisar: 'Abrirla a mano. Revisar filasActividades / abrirActividad en content/13-oracle-acciones.js.'
    },
    'E-FLU-04': {
      nivel: 'error',
      titulo: 'No pude marcar «Full Claro»',
      causa: 'No encontré la casilla (data-label Z_full_claro / aria-label «Full Claro») o no cambió al hacer clic.',
      revisar: 'Marcarla a mano. Revisar CAMPOS.fullClaro y marcarCasilla en content/13-oracle-acciones.js.'
    },
    'E-FLU-05': {
      nivel: 'error',
      titulo: 'No pude abrir RF - ODN desde el menú ⋯',
      causa: 'No encontré el botón ⋯ o la opción «RF - ODN», o el formulario no apareció.',
      revisar: 'Abrirlo a mano (⋯ → RF - ODN → Guardar). Revisar botonesMenu / abrirRfOdn en content/13-oracle-acciones.js.'
    },
    'E-FLU-06': {
      nivel: 'error',
      titulo: 'No estoy en «Detalles de actividad» ni en «RF - ODN»',
      causa: '«Revisar esta actividad» se pulsó en otra pantalla.',
      revisar: 'Abrir la actividad (Detalles o RF - ODN) y volver a pulsar.'
    },
    'E-FLU-07': {
      nivel: 'error',
      titulo: 'No pude marcar «Registro ODN» / «Verificador de Mesa ODN»',
      causa: 'No encontré la casilla (Verificador: data-label Z_RF_ODN_VMESA; Registro ODN: aria-label «Registro ODN») o no cambió.',
      revisar: 'Marcarla a mano. Revisar CAMPOS.registroOdn / verificadorMesa en content/13-oracle-acciones.js (agregar el data-label real de Registro ODN si se conoce).'
    },
    'E-FLU-08': {
      nivel: 'error',
      titulo: 'No pude escribir en «Observaciones Asesor»',
      causa: 'No encontré el campo por data-label, aria-label ni etiqueta visible.',
      revisar: 'Escribir a mano. Copiar el outerHTML del campo y agregar su data-label en CAMPOS.observacionesAsesor (content/13-oracle-acciones.js).'
    },
    'E-FLU-09': {
      nivel: 'error',
      titulo: 'No pude escribir en «Bornes Ocupados»',
      causa: 'No encontré el campo o no aceptó el número (puede ser una lista desplegable).',
      revisar: 'Escribir a mano. Copiar el outerHTML del campo y agregar su data-label en CAMPOS.bornesOcupados (content/13-oracle-acciones.js).'
    },
    'E-FLU-10': {
      nivel: 'error',
      titulo: 'No pude enviar RF - ODN con «OK»',
      causa: 'No encontré el botón OK o, tras pulsarlo, el formulario siguió abierto (Oracle pudo mostrar un error de validación).',
      revisar: 'Revisar el mensaje de Oracle y pulsar OK a mano. Revisar botonOk / pulsarOkRfOdn en content/13-oracle-acciones.js.'
    },
    'E-FLU-11': {
      nivel: 'error',
      titulo: 'No pude marcar «Revisión Overlap»',
      causa: 'No estoy en «Detalles de actividad» o no encontré la casilla (aria-label «Revisión Overlap»).',
      revisar: 'Marcarla a mano. Revisar CAMPOS.revisionOverlap en content/13-oracle-acciones.js.'
    },
    'E-FLU-12': {
      nivel: 'error',
      titulo: 'No pude volver a la Consola de despacho',
      causa: 'No encontré el enlace «Consola de despacho» / «Detalles de actividad» o el diálogo «¿Guardar los cambios?».',
      revisar: 'Volver a mano. Revisar volverAConsola / dialogoGuardar en content/13-oracle-acciones.js.'
    },
    'E-FLU-13': {
      nivel: 'aviso',
      titulo: 'La revisión se interrumpió (la página se recargó)',
      causa: 'Oracle recargó la página o se cerró la pestaña a mitad de una actividad.',
      revisar: 'En el panel elegir «Retomar» o «Descartar». Revisar el paso indicado en el mensaje.'
    },
    'E-FLU-14': {
      nivel: 'aviso',
      titulo: 'Expansión no coincide entre ODN y Oracle',
      causa: 'El nombre del FAT en ODN termina en «EXP» pero la casilla «Expansión» (data-label Z_5) no está marcada, o al revés.',
      revisar: 'Corregir a mano (nombre en ODN o casilla en Oracle) y pulsar «Ya lo corregí». Revisar revisarExpansion en content/15-flujo.js.'
    },
    'E-FLU-15': {
      nivel: 'aviso',
      titulo: 'FAT Observado sin Caso FAT',
      causa: 'Aprovisionamiento dice «FAT Observado» pero el campo «Casos FAT» está vacío.',
      revisar: 'Confirmar con el usuario. Revisar CAMPOS.aprovisionamiento / casosFat y leerValorCampo en content/13-oracle-acciones.js.'
    },
    'E-FLU-16': {
      nivel: 'aviso',
      titulo: 'Revisión detenida por el usuario',
      causa: 'Se pulsó «Detener». El detalle trae la actividad y el paso exactos donde se detuvo.',
      revisar: 'Solo informativo.'
    },
    'E-FLU-17': {
      nivel: 'aviso',
      titulo: 'No encontré la casilla «Expansión» o el campo «Aprovisionamiento»',
      causa: 'No hay input[type=checkbox][data-label="Z_5"] ni una fila con el texto «Expansión» / «Aprovisionamiento» en la pantalla actual.',
      revisar: 'Revisar CAMPOS.expansion / aprovisionamiento en content/13-oracle-acciones.js con el outerHTML real.'
    },
    'E-FLU-18': {
      nivel: 'aviso',
      titulo: 'Plano o Número de FAT de TOA fuera de nomenclatura',
      causa: 'El Plano no cumple XXXX000-X o el Número de FAT no es válido. Se revisa ANTES de buscar en ODN.',
      revisar: 'Corregir con la propuesta (se escribe en el campo Plano tras aceptar) o a mano. Revisar revisarNomenclaturaToa en content/15-flujo.js.'
    },
    'E-FLU-19': {
      nivel: 'aviso',
      titulo: 'Plantilla vacía en TOA',
      causa: 'RF - ODN sin Plano, sin Número de FAT, sin Aprovisionamiento y sin fotos. Se marca como observada (Verificador ✔, observación elegida, Aprovisionamiento «Creación + aprovisionamiento», Revisión Overlap ✔, Full Claro sin marcar).',
      revisar: 'Solo informativo. Revisar plantillaVacia / hayFotosRfOdn en content/13-oracle-acciones.js si detecta mal.'
    },
    'E-LIM-01': {
      nivel: 'error',
      titulo: 'No se abrió el panel de Limpieza ODN',
      causa: 'No hay una pestaña de ODN Visualizer abierta, o esa pestaña no tiene los scripts de la extensión (se actualizó la extensión sin pulsar F5).',
      revisar: 'Abrir ODN Visualizer, pulsar F5 y volver a pulsar «Abrir panel de Limpieza ODN». También se puede abrir con el ícono de la extensión estando en ODN. Revisar abrirLimpieza en background.js y MOSTRAR_LIMPIEZA en content/16-limpieza.js.'
    },
    'E-LIM-02': {
      nivel: 'error',
      titulo: 'Sin comunicación con la hoja de Google',
      causa: 'La URL de la aplicación web es incorrecta, la implementación no tiene acceso «Cualquier persona», no hay internet o Apps Script tardó más de 30 s.',
      revisar: 'En el panel de Limpieza → «Cambiar conexión»: revisar que la URL termine en /exec. En Apps Script → Implementar → Gestionar implementaciones: acceso «Cualquier persona». Revisar llamarHoja en background.js.'
    },
    'E-LIM-03': {
      nivel: 'error',
      titulo: 'La hoja respondió con un error',
      causa: 'Clave incorrecta, hoja o columna no encontrada (Device_Name, Device_SN, TIPO, ASESOR, ESTADO, OBSERVACIONES, FECHA), o la fila ya la tomó otro asesor.',
      revisar: 'Leer el mensaje: indica la causa exacta. Revisar que los encabezados de la hoja no hayan cambiado y que la clave del panel sea igual a CLAVE_SECRETA en Code.gs (carpeta apps-script/).'
    },
    'E-LIM-04': {
      nivel: 'error',
      titulo: 'No se pudo buscar o abrir el FAT por Device SN',
      causa: 'En ODN no apareció «Filter», la opción «Device SN», su caja de texto, o el resultado no abrió «Basic Information».',
      revisar: 'Hacer la búsqueda a mano: Filter → Clear → Device SN → pegar → OK. Si funciona a mano, copiar el outerHTML de ul.search-area (ocultando datos de clientes) para ajustar buscarPorSn en content/14-odn-acciones.js.'
    },
    'E-LIM-05': {
      nivel: 'error',
      titulo: 'No se pudo leer o cambiar Name / Region en Limpieza',
      causa: 'La ventana «Modify» no se abrió, ODN rechazó el nombre o la región (plano) no existe en la ventana «Choose».',
      revisar: 'Abrir Modify a mano y revisar. Si la región no existe en «Choose», la fila se deja PENDIENTE u OBSERVADO. Revisar leerRegion / modificarFat en content/14-odn-acciones.js.'
    },
    'E-LIM-06': {
      nivel: 'aviso',
      titulo: 'Limpieza detenida por el usuario',
      causa: 'Se pulsó «Detener». El mensaje indica la fila y el SN en que se detuvo.',
      revisar: 'Solo informativo. Las filas reservadas a tu nombre se retoman la próxima vez.'
    },
    'E-FLU-20': {
      nivel: 'aviso',
      titulo: 'TOA tiene fotos de bornes y ODN no tiene registros',
      causa: 'El FAT encontrado en ODN no tiene ningún puerto registrado, pero en TOA hay bornes con foto. Puede que no sea el FAT correcto.',
      revisar: 'El panel se detiene y pregunta: abrir el FAT correcto en ODN o observar. Revisar revisarRfOdn en content/15-flujo.js.'
    },
    'E-ODN-15': {
      nivel: 'aviso',
      titulo: 'La búsqueda por el sistema no encontró el FAT',
      causa: 'v3.12.0: tras el árbol y el Filter, se pidió al sistema la lista de nombres del plano (fuzzy-search-device) y ninguno era el FAT, o no se pudo abrir con el Filter Device SN. El sistema devuelve como máximo unos 20 nombres.',
      revisar: 'El panel sigue con el Resource Map (sugerencias → hilos → búsqueda manual). Revisar buscarPorSistema / elegirEnSistema en content/14-odn-acciones.js.'
    },
    'E-FLU-21': {
      nivel: 'error',
      titulo: 'El diálogo «¿Guardar los cambios?» apareció demasiadas veces',
      causa: 'v3.12.1: en un mismo paso, el diálogo salió más de 2 veces después de pulsar Guardar. La extensión se detuvo para no entrar en bucle.',
      revisar: 'Resolver el diálogo a mano y continuar. Revisar esperarDialogoOPantalla en content/13-oracle-acciones.js.'
    },
    'E-GRP-01': {
      nivel: 'error',
      titulo: 'Grupos: no se pudo asignar o encontrar el ODN de este TOA',
      causa: 'v3.13.0: este TOA no tiene ODN (hay varios libres y no se eligió), su ODN se cerró, o todos los ODN pertenecen a otros grupos.',
      revisar: 'Abrir un ODN en su propia ventana y pulsar «Iniciar» en el TOA (pregunta con cuál trabajar). Revisar odnDelGrupo / vincular en grupos-background.js.'
    },
    'E-GRP-02': {
      nivel: 'aviso',
      titulo: 'Grupos: se cerró una pestaña de un grupo',
      causa: 'v3.13.0: se cerró el TOA o el ODN de un grupo. El grupo se deshizo y sus actividades reservadas quedaron libres para los demás.',
      revisar: 'No es un error. Para volver a trabajar con ese TOA, abrir su ODN y pulsar «Iniciar».'
    },
    'E-GRP-03': {
      nivel: 'aviso',
      titulo: 'Grupos: una ventana del grupo está oculta o minimizada',
      causa: 'v3.13.0: el navegador frena las pestañas que no se ven (pestaña no activa en su ventana, o ventana minimizada). La búsqueda puede volverse lenta o trabarse.',
      revisar: 'Dejar cada TOA y cada ODN en su propia ventana, a la vista (pueden ser pequeñas). No se detiene la revisión.'
    },
    'E-COM-01': {
      nivel: 'error',
      titulo: 'Una pestaña no respondió a tiempo',
      causa: 'La pestaña de Oracle u ODN tardó más del tiempo límite, estaba suspendida por el navegador o se recargó durante la validación.',
      revisar: 'Si se acaba de instalar o recargar la extensión: F5 en Oracle y en ODN (los scripts viejos quedan desconectados). Si no: dejar ambas pestañas abiertas (no minimizadas por mucho tiempo), recargarlas y validar de nuevo. El texto del error indica entre [corchetes] qué acción falló. Revisar sendToTab en background.js (reintenta 2 veces tras reinyectar).'
    },
    'E-COM-02': {
      nivel: 'error',
      titulo: 'La extensión no pudo entrar a la página',
      causa: 'La extensión no tiene acceso a esa página (páginas internas del navegador, política de la empresa o la extensión se actualizó y la pestaña no se recargó).',
      revisar: 'Recargar (F5) las pestañas de Oracle y ODN después de cargar o actualizar la extensión. Revisar permisos en chrome://extensions.'
    },
    'E-EXT-01': {
      nivel: 'error',
      titulo: 'Error inesperado del programa',
      causa: 'Ocurrió una excepción de JavaScript dentro de la extensión (posible error de programación o un cambio en la página que el código no esperaba).',
      revisar: 'Copiar el diagnóstico completo (incluye la pila / stack) y entregarlo a quien mantenga el código.'
    }
  };

  // Relación entre la "etapa" (stage) que devuelven las funciones y el código de error.
  const POR_ETAPA = {
    oracle: 'E-ORA-01',
    input: 'E-ORA-02',
    'odn-tab': 'E-ODN-01',
    search: 'E-ODN-02',
    tree: 'E-ODN-03',
    category: 'E-ODN-04',
    device: 'E-ODN-05',
    table: 'E-ODN-06',
    runtime: 'E-COM-01',
    inject: 'E-COM-02'
  };

  const memoria = [];

  function almacen() {
    try {
      return globalThis.chrome?.storage?.local || null;
    } catch (e) {
      return null;
    }
  }

  function paginaActual() {
    try {
      if (typeof document === 'undefined') return 'background (service worker)';
      const loc = globalThis.location;
      if (!loc) return 'desconocida';
      const marco = globalThis.top === globalThis.self ? 'pestaña' : 'iframe';
      return `${loc.host}${loc.pathname} (${marco})`;
    } catch (e) {
      return 'desconocida';
    }
  }

  function codigoPorEtapa(stage) {
    return POR_ETAPA[stage] || 'E-EXT-01';
  }

  function crearRegistro({ codigo, mensaje, detalle, error }) {
    const info = CATALOGO[codigo] || CATALOGO['E-EXT-01'];
    // v3.13.0: con varios grupos, cada registro dice de cuál grupo es (lo fija 15-flujo.js en TOA y 14 en ODN).
    const grupo = Number(ODN.grupoActual) || null;
    return {
      grupo,
      fecha: new Date().toISOString(),
      version: VERSION,
      codigo: CATALOGO[codigo] ? codigo : 'E-EXT-01',
      nivel: info.nivel,
      titulo: info.titulo,
      mensaje: String(mensaje || error?.message || info.titulo),
      causa: info.causa,
      revisar: info.revisar,
      pagina: paginaActual(),
      detalle: detalle == null ? '' : (typeof detalle === 'string' ? detalle : JSON.stringify(detalle).slice(0, 1500)),
      pila: error?.stack ? String(error.stack).split('\n').slice(0, 8).join('\n') : ''
    };
  }

  // Los registros se guardan en fila (uno tras otro) para que dos errores seguidos no se pisen.
  let cola = Promise.resolve();
  function guardar(registro) {
    cola = cola.then(() => guardarAhora(registro)).catch(() => {});
    return cola;
  }

  async function guardarAhora(registro) {
    memoria.push(registro);
    if (memoria.length > MAXIMO) memoria.shift();
    const store = almacen();
    if (!store) return;
    try {
      const actual = await store.get(CLAVE);
      const lista = Array.isArray(actual?.[CLAVE]) ? actual[CLAVE] : [];
      lista.push(registro);
      await store.set({ [CLAVE]: lista.slice(-MAXIMO) });
    } catch (e) {
      // Si storage falla, el registro queda en memoria y en la consola.
    }
  }

  // Registra un error o aviso. Nunca lanza excepciones (no debe romper el flujo).
  function registrarDiagnostico(datos) {
    try {
      const registro = crearRegistro(datos || {});
      const salida = registro.nivel === 'aviso' ? console.warn : console.error;
      salida.call(console, `[ODN Asistente] ${registro.codigo} · ${registro.mensaje}`, registro);
      guardar(registro);
      return registro;
    } catch (e) {
      return null;
    }
  }

  // Registra el resultado de una validación si terminó con error o con observaciones.
  function registrarResultado(result) {
    if (!result || typeof result !== 'object') return;
    const base = { plano: result.plano, nroFat: result.nroFat, deviceName: result.deviceName, stage: result.stage };
    // 'exception' ya se registró con su pila en la página donde ocurrió.
    if (result.stage === 'exception') return;
    if (result.stage !== 'done') {
      if (!result.ok) registrarDiagnostico({ codigo: codigoPorEtapa(result.stage), mensaje: result.error, detalle: base });
      return;
    }
    if (result.conteo && !result.conteo.coincide) {
      registrarDiagnostico({ codigo: 'E-VAL-01', mensaje: result.conteo.texto, detalle: base });
    }
    if (result.nomenclatura && !result.nomenclatura.valido) {
      registrarDiagnostico({ codigo: 'E-NOM-01', mensaje: result.nomenclatura.motivos.join(' '), detalle: { ...base, propuesta: result.nomenclatura.propuesta } });
    }
    if (result.nomenclatura && result.nomenclatura.difiereDeToa) {
      registrarDiagnostico({ codigo: 'E-NOM-02', mensaje: result.nomenclatura.textoToa, detalle: base });
    }
    if (result.verdict === 'unregistered') {
      registrarDiagnostico({ codigo: 'E-VAL-03', mensaje: result.error, detalle: base });
    } else if (!result.ok && result.verdict !== 'filled' && Number(result.mismatchCount) > 0) {
      registrarDiagnostico({ codigo: 'E-VAL-02', mensaje: result.error, detalle: base });
    }
  }

  // Ejecuta una función y, si lanza una excepción, la registra con su pila.
  async function protegido(etapa, fn, valorSiFalla) {
    try {
      return await fn();
    } catch (error) {
      registrarDiagnostico({ codigo: 'E-EXT-01', mensaje: `${etapa}: ${error?.message || error}`, error });
      return typeof valorSiFalla === 'function' ? valorSiFalla(error) : valorSiFalla;
    }
  }

  async function leerDiagnostico() {
    await cola;
    const store = almacen();
    if (!store) return [...memoria];
    try {
      const actual = await store.get(CLAVE);
      return Array.isArray(actual?.[CLAVE]) ? actual[CLAVE] : [...memoria];
    } catch (e) {
      return [...memoria];
    }
  }

  async function limpiarDiagnostico() {
    memoria.length = 0;
    const store = almacen();
    if (store) {
      try { await store.remove(CLAVE); } catch (e) { /* sin acción */ }
    }
  }


  // ── v3.11.1: tiempos por paso (para saber qué paso es lento) ──
  // Cada paso medido se guarda como { paso, ms, fecha } en chrome.storage.local (clave "odnTiempos",
  // últimos 300). El panel → Diagnóstico → «Copiar» agrega un resumen (promedio y máximo por paso).
  const CLAVE_TIEMPOS = 'odnTiempos';
  const MAX_TIEMPOS = 300;
  const tiemposMemoria = [];
  let colaTiempos = Promise.resolve();

  function registrarTiempo(paso, ms) {
    try {
      const t = { paso: String(paso), ms: Math.max(0, Math.round(Number(ms) || 0)), fecha: new Date().toISOString() };
      tiemposMemoria.push(t);
      if (tiemposMemoria.length > MAX_TIEMPOS) tiemposMemoria.shift();
      const store = almacen();
      if (store) {
        colaTiempos = colaTiempos.then(async () => {
          const actual = await store.get(CLAVE_TIEMPOS);
          const lista = Array.isArray(actual?.[CLAVE_TIEMPOS]) ? actual[CLAVE_TIEMPOS] : [];
          lista.push(t);
          await store.set({ [CLAVE_TIEMPOS]: lista.slice(-MAX_TIEMPOS) });
        }).catch(() => {});
      }
      return t;
    } catch (e) {
      return null;
    }
  }

  // Mide una función async: medirPaso('ODN · BUSCAR_FAT', () => …). Nunca cambia el resultado.
  async function medirPaso(paso, fn) {
    const inicio = Date.now();
    try {
      return await fn();
    } finally {
      registrarTiempo(paso, Date.now() - inicio);
    }
  }

  async function leerTiempos() {
    await colaTiempos;
    const store = almacen();
    if (!store) return [...tiemposMemoria];
    try {
      const actual = await store.get(CLAVE_TIEMPOS);
      return Array.isArray(actual?.[CLAVE_TIEMPOS]) ? actual[CLAVE_TIEMPOS] : [...tiemposMemoria];
    } catch (e) {
      return [...tiemposMemoria];
    }
  }

  async function limpiarTiempos() {
    tiemposMemoria.length = 0;
    const store = almacen();
    if (store) {
      try { await store.remove(CLAVE_TIEMPOS); } catch (e) { /* sin acción */ }
    }
  }

  // Resumen por paso, del más lento (promedio) al más rápido: «paso · veces · promedio s · máximo s».
  function resumenTiempos(lista) {
    const porPaso = new Map();
    for (const t of lista || []) {
      const d = porPaso.get(t.paso) || { paso: t.paso, veces: 0, total: 0, max: 0 };
      d.veces += 1;
      d.total += t.ms;
      d.max = Math.max(d.max, t.ms);
      porPaso.set(t.paso, d);
    }
    return [...porPaso.values()]
      .map((d) => ({ ...d, promedio: d.total / d.veces }))
      .sort((a, b) => b.promedio - a.promedio);
  }

  function textoTiempos(lista) {
    const filas = resumenTiempos(lista);
    if (!filas.length) return 'Sin tiempos medidos.';
    const s = (ms) => `${(ms / 1000).toFixed(1)} s`;
    return filas.map((d) => `${d.paso} · ${d.veces} vez/veces · promedio ${s(d.promedio)} · máximo ${s(d.max)}`).join('\n');
  }

  // Texto listo para copiar y pegar a otra persona o a otra IA.
  function textoDiagnostico(lista) {
    const navegador = globalThis.navigator?.userAgent || '';
    const cabecera = [
      '=== DIAGNÓSTICO ODN ASISTENTE ===',
      `Versión: ${VERSION}`,
      `Generado: ${new Date().toISOString()}`,
      `Navegador: ${navegador}`,
      `Registros: ${lista.length}`,
      'Contexto completo del proyecto: ver README.md (sección "Para otra IA").',
      ''
    ];
    const cuerpo = lista.slice().reverse().map((r, i) => [
      `--- #${i + 1} · ${r.fecha} · ${r.codigo} (${r.nivel}) ---`,
      `Título: ${r.titulo}`,
      `Mensaje exacto: ${r.mensaje}`,
      `Causa probable: ${r.causa}`,
      `Qué revisar: ${r.revisar}`,
      `Página: ${r.pagina}`,
      r.grupo ? `Grupo: ${r.grupo}` : '',
      r.detalle ? `Detalle: ${r.detalle}` : '',
      r.pila ? `Pila:\n${r.pila}` : ''
    ].filter(Boolean).join('\n'));
    return cabecera.concat(cuerpo).join('\n');
  }

  Object.assign(ODN, {
    VERSION,
    CATALOGO_ERRORES: CATALOGO,
    codigoPorEtapa,
    registrarDiagnostico,
    registrarResultado,
    protegido,
    leerDiagnostico,
    limpiarDiagnostico,
    textoDiagnostico,
    registrarTiempo,
    medirPaso,
    leerTiempos,
    limpiarTiempos,
    resumenTiempos,
    textoTiempos
  });
  ODN.cargados['00-diagnostico'] = true;
})();
