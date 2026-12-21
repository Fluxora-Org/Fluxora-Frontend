/**
 * Spanish translation catalog.
 *
 * Typed as `Partial<TranslationCatalog>` because the runtime (see
 * `translate` in `./index.tsx`) falls back to the English catalog for
 * untranslated keys. Missing keys are surfaced as warnings by
 * `localeChecker.ts` so coverage can be tracked without breaking the app.
 *
 * Naming / tone conventions:
 *   - Use "flujo" for "stream", "cartera" for "wallet", "cronograma" for
 *     "schedule", "financiación" for "funding".
 *   - Keep placeholders (`{name}`, `{count}`, etc.) verbatim.
 *   - Spanish plurals (`_one` / `_other`) follow the same singular/plural
 *     split as English.
 */

import type { TranslationCatalog } from "./index";

export const es: Partial<TranslationCatalog> = {
  // Common
  "common.usdcPerDay": "USDC por día",

  // CreateStreamModal General
  "createStream.title": "Crear flujo",
  "createStream.description":
    "Establezca el destinatario, la financiación y los detalles del cronograma para un nuevo flujo Stellar.",
  "createStream.accessibility.closeLabel": "Cerrar modal de creación de flujo",

  // CreateStreamModal Mode Toggle
  "createStream.modeToggle.wizardLabel": "Asistente",
  "createStream.modeToggle.advancedLabel": "Avanzado",
  "createStream.modeToggle.ariaLabel": "Modo de creación de flujo: {mode}",
  "createStream.modeToggle.wizardAria": "Asistente guiado de 3 pasos (predeterminado)",
  "createStream.modeToggle.advancedAria": "Formulario avanzado de una sola página con todos los campos",

  // CreateStreamModal Advanced mode (single-page)
  "createStream.advanced.section1Header": "Destinatario y cantidad",
  "createStream.advanced.section1Desc":
    "Indique quién recibe el flujo y cuántos USDC quedarán bloqueados.",
  "createStream.advanced.section2Header": "Tasa y cronograma",
  "createStream.advanced.section2Desc":
    "Configure con qué rapidez fluyen los USDC, cuándo comienza y un cliff opcional.",
  "createStream.advanced.section3Header": "Resumen y creación",
  "createStream.advanced.section3Desc":
    "Revise los detalles del flujo y envíelo a la red.",
  "createStream.advanced.createBtn": "Crear flujo",

  // CreateStreamModal Steps
  "createStream.steps.recipientAmount": "Destinatario y cantidad",
  "createStream.steps.rateSchedule": "Tasa y cronograma",
  "createStream.steps.reviewCreate": "Revisar y crear",

  // Stepper
  "createStream.stepper.navLabel": "Pasos para crear el flujo",
  "createStream.stepper.jumpToStepAria": "Volver al paso {step}: {label}",
  "createStream.stepper.compactStatus": "Paso {current} de {total}: {label}",

  // Step 1
  "createStream.step1.header": "Destinatario y cantidad",
  "createStream.step1.subheader":
    "Indique quién recibe el flujo y cuántos USDC quedarán bloqueados.",
  "createStream.step1.recipientLabel": "Destinatario",
  "createStream.step1.recipientHelper":
    "Introduzca una dirección Stellar válida (empieza por G, 56 caracteres)",
  "createStream.step1.recipientPlaceholder": "Pegue una dirección Stellar (G...)",
  "createStream.step1.depositLabel": "Cantidad del depósito",
  "createStream.step1.depositHelper":
    "Introduzca la cantidad total de USDC que se depositará en el flujo",
  "createStream.step1.depositPlaceholder": "$ 0,00 USDC",
  "createStream.step1.infoBoxTitle": "Bloqueo en contrato inteligente:",
  "createStream.step1.infoBoxText":
    "Sus USDC quedarán bloqueados en un contrato inteligente de Soroban. El destinatario podrá retirar la parte acumulada en cualquier momento.",

  // Step 2 (subset)
  "createStream.step2.header": "Tasa y cronograma",
  "createStream.step2.subheader":
    "Configure con qué rapidez fluyen los USDC y cuándo comienza.",
  "createStream.step2.rateLabel": "Tasa del flujo",
  "createStream.step2.durationLabel": "Duración del flujo",
  "createStream.step2.startTimeLabel": "Hora de inicio",
  "createStream.step2.startNowBtn": "Empezar ahora",
  "createStream.step2.customDateBtn": "Fecha personalizada",
  "createStream.step2.cliffPeriodLabel": "Periodo de cliff",
  "createStream.step2.optionalLabel": "(opcional)",
  "createStream.step2.enableCliffLabel": "Activar cliff (bloqueo hasta una fecha concreta)",
  "createStream.step2.cliffDateLabel": "Fecha del cliff",
  "createStream.step2.requiredDepositLabel": "Depósito requerido",
  "createStream.step2.yourDepositLabel": "Su depósito",

  // Step 3 (subset)
  "createStream.step3.recipientCardTitle": "Destinatario",
  "createStream.step3.editBtn": "Editar",
  "createStream.step3.addressLabel": "Dirección",
  "createStream.step3.depositCardTitle": "Depósito",
  "createStream.step3.rateScheduleCardTitle": "Tasa y cronograma",
  "createStream.step3.rateLabel": "Tasa",
  "createStream.step3.rateValue": "{accrualRate} USDC por día",
  "createStream.step3.durationLabel": "Duración",
  "createStream.step3.durationValue": "{duration} {unit}",
  "createStream.step3.startLabel": "Inicio",
  "createStream.step3.startImmediately": "Inmediatamente",
  "createStream.step3.cliffLabel": "Cliff",
  "createStream.step3.cliffNotSet": "Sin configurar",
  "createStream.step3.errorTitle": "No se pudo crear el flujo.",
  "createStream.step3.tryAgainBtn": "Intentar de nuevo",

  // Buttons
  "createStream.button.submitting": "Enviando...",
  "createStream.button.confirming": "Confirmando...",
  "createStream.button.retry": "Reintentar crear flujo",
  "createStream.button.next": "Siguiente",
  "createStream.button.create": "Crear flujo",
  "createStream.button.back": "Atrás",
  "createStream.button.cancel": "Cancelar",
  "createStream.button.queued": "En cola — esperando conexión",
  "createStream.button.flushing": "Enviando flujo en cola...",

  // Validation (subset)
  "createStream.validation.ratePositive": "La tasa del flujo debe ser un número positivo.",
  "createStream.validation.recipientRequired": "El destinatario es obligatorio.",
  "createStream.validation.recipientInvalid":
    "Introduzca una dirección Stellar válida (empieza por G, 56 caracteres).",
  "createStream.validation.depositPositive":
    "La cantidad del depósito debe ser un número positivo.",
  "createStream.validation.walletNotConnected": "Conecte primero su cartera.",
  "createStream.error.generic": "No se pudo crear el flujo. Inténtelo de nuevo.",
  "createStream.success.message": "¡Flujo creado con éxito en la red!",

  // Wallet connection notice
  "walletConnection.ariaLabel": "Estado de conexión de la cartera",
  "walletConnection.lost": "Se perdió la conexión con la cartera. Se conserva su progreso.",
  "walletConnection.reconnecting": "Reconectando cartera…",
  "walletConnection.reconnectButton": "Reconectar cartera",

  // ?? Connect Wallet (Billetera) ???????????????????????????????????????????????
  "connectWallet.stepLabel": "Paso 1 de 1",
  "connectWallet.title": "Elige tu billetera",
  "connectWallet.description": "Selecciona un proveedor para conectarte. Revisar?s y aprobar?s la solicitud en tu billetera.",
  "connectWallet.walletDescription.freighter": "Extensi?n de navegador recomendada para billeteras Stellar.",
  "connectWallet.walletDescription.albedo": "Billetera en el navegador para aprobaciones r?pidas y seguras.",
  "connectWallet.walletDescription.walletConnect": "Vincula billeteras m?viles compatibles mediante un c?digo QR.",
  "connectWallet.walletDescription.hardware": "Conecta mediante un dispositivo Ledger o Trezor.",
  "connectWallet.comingSoon": "pr?ximamente",
  "connectWallet.connecting": "Conectando...",
  "connectWallet.termsPrefix": "Al continuar, aceptas los",
  "connectWallet.termsLink": "T?rminos de servicio de Fluxora",
  "connectWallet.ariaCloseDialog": "Cerrar di?logo de conexi?n de billetera",
  "connectWallet.ariaWalletProviders": "Proveedores de billetera",
  "connectWallet.ariaConnectWith": "Conectar con {name}",
  "connectWallet.ariaComingSoon": "{name} ? pr?ximamente",
  "connectWallet.notInstalled.badge": "Extensi?n requerida",
  "connectWallet.notInstalled.title": "Freighter no est? instalada",
  "connectWallet.notInstalled.description": "Freighter es la extensi?n de navegador oficial para Stellar y Soroban. Necesitar?s instalar la extensi?n para conectar tu billetera a Fluxora de forma segura.",
  "connectWallet.notInstalled.downloadBtn": "Descargar Freighter",
  "connectWallet.notInstalled.backBtn": "Volver a la lista de billeteras",
  "connectWallet.notInstalled.ariaDownload": "Descargar la extensi?n de navegador Freighter",
  "connectWallet.notInstalled.ariaBack": "Volver a la lista de selecci?n de billeteras",
  "connectWallet.rejected.badge": "Conexi?n fallida",
  "connectWallet.rejected.title": "Conexi?n rechazada",
  "connectWallet.rejected.description": "La conexi?n fue rechazada en la extensi?n de tu billetera. Para interactuar con Fluxora, concede permiso para ver tu clave p?blica de Stellar. No se puede acceder a fondos sin tu firma expl?cita.",
  "connectWallet.rejected.retryBtn": "Reintentar conexi?n",
  "connectWallet.rejected.backBtn": "Volver a la lista de billeteras",
  "connectWallet.rejected.ariaRetry": "Reintentar conexi?n con la billetera Freighter",
  "connectWallet.rejected.ariaBack": "Volver a la lista de selecci?n de billeteras",
  "connectWallet.popupBlocked.badge": "Ventana emergente bloqueada",
  "connectWallet.popupBlocked.title": "Ventana de la billetera bloqueada",
  "connectWallet.popupBlocked.description": "Tu navegador bloque? la ventana de aprobaci?n de la billetera. Permite ventanas emergentes para albedo.link en la configuraci?n de tu navegador y luego intenta conectarte de nuevo.",
  "connectWallet.popupBlocked.retryBtn": "Reintentar conexi?n",
  "connectWallet.popupBlocked.backBtn": "Volver a la lista de billeteras",
  "connectWallet.popupBlocked.ariaRetry": "Reintentar conexi?n con la billetera Albedo",
  "connectWallet.popupBlocked.ariaBack": "Volver a la lista de selecci?n de billeteras",
  "connectWallet.networkMismatch.badge": "Red incorrecta",
  "connectWallet.networkMismatch.title": "Red de Stellar incorrecta",
  "connectWallet.networkMismatch.description": "Tu billetera est? conectada a la red incorrecta. Fluxora est? configurado para Stellar {expected}, pero tu billetera est? actualmente en {actual}.",
  "connectWallet.networkMismatch.instruction1": "Abre tu extensi?n Freighter en la barra de herramientas del navegador.",
  "connectWallet.networkMismatch.instruction2": "Haz clic en el selector de red en la parte superior de la ventana de la extensi?n.",
  "connectWallet.networkMismatch.instruction3": "Selecciona {expected} y vuelve aqu?.",
  "connectWallet.networkMismatch.checkBtn": "Comprobar red de nuevo",
  "connectWallet.networkMismatch.backBtn": "Volver a la lista de billeteras",
  "connectWallet.networkMismatch.ariaInstructions": "Instrucciones para cambiar de red",
  "connectWallet.networkMismatch.ariaCheck": "Comprobar de nuevo la configuraci?n de red",
  "connectWallet.networkMismatch.ariaBack": "Volver a la lista de selecci?n de billeteras",
  "connectWallet.timeout.badge": "Tiempo agotado",
  "connectWallet.timeout.title": "La comprobaci?n de red agot? el tiempo",
  "connectWallet.timeout.description": "La comprobaci?n de red no respondi? a tiempo. Esto puede ocurrir si la extensi?n Freighter est? bloqueada o no responde. Int?ntalo de nuevo.",
  "connectWallet.timeout.retryBtn": "Reintentar conexi?n",
  "connectWallet.timeout.backBtn": "Volver a la lista de billeteras",
  "connectWallet.timeout.ariaRetry": "Reintentar comprobaci?n de red",
  "connectWallet.timeout.ariaBack": "Volver a la lista de selecci?n de billeteras",
  "connectWallet.deviceSearching.stepLabel": "Paso 1 de 3",
  "connectWallet.deviceSearching.title": "Conectar por USB",
  "connectWallet.deviceSearching.description": "Buscando billeteras de hardware conectadas... Conecta tu dispositivo Ledger o Trezor por USB, desbloqu?alo con tu PIN y aseg?rate de que la aplicaci?n Stellar est? abierta.",
  "connectWallet.deviceSearching.scanningAria": "Buscando billeteras de hardware conectadas...",
  "connectWallet.deviceSearching.simulateBtn": "Simular detecci?n",
  "connectWallet.deviceSearching.cancelBtn": "Cancelar",
  "connectWallet.deviceSearching.ariaSimulate": "Simular dispositivo detectado",
  "connectWallet.deviceSearching.ariaBack": "Volver a la lista de selecci?n de billeteras",
  "connectWallet.deviceFound.stepLabel": "Paso 2 de 3",
  "connectWallet.deviceFound.title": "Configurar dispositivo",
  "connectWallet.deviceFound.description": "Selecciona tu billetera de hardware y elige una configuraci?n de ruta de derivaci?n.",
  "connectWallet.deviceFound.ariaSelectDevice": "Seleccionar dispositivo de billetera de hardware USB",
  "connectWallet.deviceFound.ledgerName": "Ledger Nano X / S",
  "connectWallet.deviceFound.ledgerDesc": "Conecta por USB y confirma la clave p?blica.",
  "connectWallet.deviceFound.ledgerAria": "Ledger Nano X o S",
  "connectWallet.deviceFound.trezorName": "Trezor Model T / One",
  "connectWallet.deviceFound.trezorDesc": "Conecta por USB y desbloquea en la pantalla.",
  "connectWallet.deviceFound.trezorAria": "Trezor Model T o One",
  "connectWallet.deviceFound.derivationLabel": "Ruta de derivaci?n",
  "connectWallet.deviceFound.stellarStandard": "Stellar est?ndar (m/44'/148'/0')",
  "connectWallet.deviceFound.stellarSecondary": "Stellar secundaria (m/44'/148'/1')",
  "connectWallet.deviceFound.customOption": "Ruta de derivaci?n personalizada...",
  "connectWallet.deviceFound.ariaCustomPath": "Introduce una ruta de derivaci?n Stellar personalizada",
  "connectWallet.deviceFound.confirmBtn": "Confirmar y conectar",
  "connectWallet.deviceFound.backBtn": "Atr?s",
  "connectWallet.deviceFound.ariaConfirm": "Confirmar selecci?n y conectar",
  "connectWallet.deviceFound.ariaBack": "Volver al escaneo de dispositivos",
  "connectWallet.awaiting.stepLabel": "Paso 3 de 3",
  "connectWallet.awaiting.title": "Confirmar en el dispositivo",
  "connectWallet.awaiting.description": "Revisa y aprueba la solicitud de conexi?n de clave p?blica en la pantalla de tu billetera de hardware. Aseg?rate de que la aplicaci?n Stellar est? activa.",
  "connectWallet.awaiting.scanningAria": "Confirma la conexi?n en el dispositivo... Revisa la clave p?blica en tu billetera de hardware.",
  "connectWallet.awaiting.simulateBtn": "Simular ?xito",
  "connectWallet.awaiting.backBtn": "Atr?s",
  "connectWallet.awaiting.ariaSimulate": "Simular conexi?n exitosa",
  "connectWallet.awaiting.ariaBack": "Volver al escaneo de dispositivos",
  "connectWallet.deviceLocked.badge": "Dispositivo bloqueado",
  "connectWallet.deviceLocked.title": "Billetera de hardware bloqueada",
  "connectWallet.deviceLocked.description": "Tu billetera de hardware est? bloqueada. Introduce tu PIN en el dispositivo f?sico para desbloquearla e int?ntalo de nuevo.",
  "connectWallet.deviceLocked.retryBtn": "Reintentar conexi?n",
  "connectWallet.deviceLocked.backBtn": "Volver a la lista de billeteras",
  "connectWallet.deviceLocked.ariaRetry": "Reintentar escaneo de conexi?n",
  "connectWallet.deviceLocked.ariaBack": "Volver a la lista de selecci?n de billeteras",
  "connectWallet.wrongApp.badge": "Aplicaci?n Stellar cerrada",
  "connectWallet.wrongApp.title": "Aplicaci?n Stellar no abierta",
  "connectWallet.wrongApp.description": "La aplicaci?n Stellar no est? abierta en tu dispositivo. Abre la aplicaci?n Stellar en tu dispositivo Ledger o Trezor antes de continuar.",
  "connectWallet.wrongApp.retryBtn": "Reintentar conexi?n",
  "connectWallet.wrongApp.backBtn": "Volver a la lista de billeteras",
  "connectWallet.wrongApp.ariaRetry": "Reintentar escaneo de conexi?n",
  "connectWallet.wrongApp.ariaBack": "Volver a la lista de selecci?n de billeteras",
  "connectWallet.unplugged.badge": "Desconectado",
  "connectWallet.unplugged.title": "Dispositivo desconectado",
  "connectWallet.unplugged.description": "La billetera de hardware se desconect? durante el proceso. Comprueba el cable USB y vuelve a conectar el dispositivo.",
  "connectWallet.unplugged.scanBtn": "Buscar dispositivo",
  "connectWallet.unplugged.backBtn": "Volver a la lista de billeteras",
  "connectWallet.unplugged.ariaScan": "Buscar billetera de hardware de nuevo",
  "connectWallet.unplugged.ariaBack": "Volver a la lista de selecci?n de billeteras",
  "connectWallet.mobileUnsupported.badge": "Alternativa m?vil",
  "connectWallet.mobileUnsupported.title": "Dispositivo no compatible en m?vil",
  "connectWallet.mobileUnsupported.description": "Las conexiones de billeteras de hardware por USB no son compatibles con navegadores web m?viles. Con?ctate usando una billetera compatible con m?viles.",
  "connectWallet.mobileUnsupported.connectBtn": "Conectar con WalletConnect",
  "connectWallet.mobileUnsupported.backBtn": "Volver a la lista de billeteras",
  "connectWallet.mobileUnsupported.ariaConnect": "Conectar usando el flujo m?vil de WalletConnect",
  "connectWallet.mobileUnsupported.ariaBack": "Volver a la lista de selecci?n de billeteras",
  // Plurals
  "createStream.duration.day_one": "día",
  "createStream.duration.day_other": "días",
  "createStream.duration.month_one": "mes",
  "createStream.duration.month_other": "meses",

  // Streams.tsx (subset)
  "streams.hero.eyebrow": "Streaming de tesorería",
  "streams.hero.title": "Flujos",
  "streams.hero.createBtn": "Crear flujo",
  "streams.hero.featuredBtn": "Abrir análisis destacado",
  "streams.summary.activeStreamsLabel": "Flujos activos",
  "streams.summary.monthlyOutflowLabel": "Salida mensual",
  "streams.summary.withdrawableNowLabel": "Retirable ahora",
  "streams.summary.nextUnlockLabel": "Próximo desbloqueo",
  "streams.list.title": "Lista lista para análisis",
  "streams.list.searchPlaceholder": "Buscar flujos...",
  "streams.list.sortRecent": "Más reciente",
  "streams.list.sortName": "Nombre (A-Z)",
  "streams.list.sortRate": "Mayor tasa",
  "streams.filter.all": "Todos",
  "streams.filter.active": "Activos",
  "streams.filter.paused": "Pausados",
  "streams.filter.completed": "Completados",
  "streams.emptySearch.text": "Ningún flujo coincide con su búsqueda o filtro.",

  // Recipient page
  "recipient.balance.demo": "Saldo de demostración",
  "recipient.balance.live": "Saldo en vivo",
  "recipient.streams.heading": "Sus flujos",
  "recipient.streams.empty": "No se han encontrado flujos para esta dirección.",
  "recipient.address.label": "Dirección del destinatario",

  // CSV upload (subset)
  "csvUpload.mode.title": "¿Cómo le gustaría crear los flujos?",
  "csvUpload.mode.single": "Crear un solo flujo",
  "csvUpload.mode.bulk": "Carga masiva desde CSV",
  "csvUpload.upload.title": "Cargar CSV de destinatarios",
  "csvUpload.upload.browse": "o haga clic para buscar archivos",
  "csvUpload.upload.parsing": "Procesando archivo…",
  "csvUpload.preview.statusValid": "Válido",
  "csvUpload.preview.statusNeedsFix": "Requiere arreglo",
  "csvUpload.preview.statusDuplicate": "Duplicado",
  "csvUpload.preview.statusSkipped": "Omitido",
  "csvUpload.preview.fixBtn": "Arreglar",
  "csvUpload.preview.skipBtn": "Omitir fila",
};
