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

  // Connect wallet modal (subset)
  "connectWallet.stepLabel": "Paso 1 de 1",
  "connectWallet.title": "Elija su cartera",
  "connectWallet.description":
    "Seleccione un proveedor para conectarse. Revisará y aprobará la solicitud en su cartera.",
  "connectWallet.connecting": "Conectando...",
  "connectWallet.termsPrefix": "Al continuar, acepta los",
  "connectWallet.termsLink": "Términos de servicio",
  "connectWallet.comingSoon": "próximamente",

  // ConnectWallet page failure messages (#2328)
  "connectWallet.onboarding.rejected.title": "Solicitud de conexión rechazada",
  "connectWallet.onboarding.rejected.action": "La solicitud de conexión fue rechazada. Abra la extensión de su cartera y apruebe la solicitud para continuar.",
  "connectWallet.onboarding.timeout.title": "Tiempo de conexión agotado",
  "connectWallet.onboarding.timeout.action": "La conexión con la cartera agotó el tiempo de espera. Compruebe su conexión de red, desbloquee la extensión e inténtelo de nuevo.",
  "connectWallet.onboarding.wrongNetwork.title": "Red Stellar incorrecta",
  "connectWallet.onboarding.wrongNetwork.action": "Su cartera está conectada a la red incorrecta. Cambie la red de la extensión de su cartera a {network}.",
  "connectWallet.onboarding.missingExtension.title": "Falta la extensión de cartera",
  "connectWallet.onboarding.missingExtension.action": "La extensión de cartera Freighter no está instalada. Instale Freighter desde freighter.app para conectar su cartera.",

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

  // Transaction errors — src/lib/stellar/errorMessages.ts (#2328)
  "txError.unknown": "Algo salió mal al enviar la transacción. Inténtelo de nuevo.",
  "txError.withdrawal.failed": "La retirada falló: {message}",
  "txError.polling.failed": "La transacción falló en la cadena.",
  "txError.polling.timeout": "Se agotó el tiempo de espera para confirmar la transacción.",
  "txError.network_mismatch.unsupported_network": "Configuración de red no compatible: {network}.",
  "txError.network_mismatch.wrong_network": "Red Stellar incorrecta. Se esperaba {expected}, pero la cartera está conectada a {actual}.",
  "txError.rejected.signature_declined": "El usuario rechazó la solicitud de firma de la transacción.",
  "txError.rejected.popup_blocked": "El navegador bloqueó la ventana emergente de {wallet}. Permita las ventanas emergentes e inténtelo de nuevo.",
  "txError.rejected.sender_required": "Se requiere una dirección de remitente conectada para realizar una recarga.",
  "txError.timeout.wallet_response": "{wallet} no respondió a la solicitud de firma a tiempo.",
  "txError.timeout.operation": "{label} agotó el tiempo de espera después de {ms} ms.",
  "txError.timeout.confirmation": "Se agotó el tiempo de espera para confirmar la transacción. Consulte su explorador.",
  "txError.rpc.wallet_unavailable": "{wallet} no está conectada o no está disponible. Inténtelo de nuevo.",
  "txError.rpc.try_again_later": "La transacción falló en la cadena. Revise los detalles de la transacción e inténtelo de nuevo si el problema persiste.",
  "txError.rpc.rpc_url_missing": "La URL de RPC no está configurada. Póngase en contacto con soporte.",
  "txError.rpc.address_failed": "No se pudo obtener la dirección activa de {wallet}. Vuelva a conectar su cartera e inténtelo de nuevo.",
  "txError.rpc.no_active_account": "{wallet} devolvió un error de dirección: no hay ninguna cuenta activa.",
  "txError.rpc.account_load_failed": "No se pudo cargar su cuenta desde la red. Asegúrese de que la cuenta esté financiada e inténtelo de nuevo.",
  "txError.rpc.simulation_failed": "La red no pudo simular la transacción. Inténtelo de nuevo más tarde.",
  "txError.rpc.submit_failed": "No se pudo enviar la transacción firmada a la red. Inténtelo de nuevo.",
  "txError.rpc.submission_rejected": "La red rechazó la transacción. Revise los detalles de la transacción e inténtelo de nuevo.",
  "txError.simulation.encode_u64": "Valor numérico no válido: {value}.",
  "txError.simulation.encode_i128": "Cantidad de tokens no válida: {value}.",
  "txError.simulation.invalid_address": "Formato de dirección Stellar no válido: {address}.",
  "txError.simulation.contract_id_missing": "El contrato de flujos no está configurado. Póngase en contacto con soporte.",
  "txError.simulation.failed": "La simulación de la transacción falló. Revise los detalles de la transacción e inténtelo de nuevo.",
  "txError.contract.authorization": "Compruebe que la cartera conectada está autorizada para esta acción.",
  "txError.contract.balance": "Compruebe su saldo disponible e inténtelo de nuevo después de financiar la cuenta.",
  "txError.contract.validation": "Revise los detalles de la transacción e inténtelo de nuevo.",
  "txError.contract.state": "Actualice el estado del flujo antes de intentarlo de nuevo.",
  "txError.contract.unknown": "Revise los detalles de la transacción e inténtelo de nuevo si el problema persiste.",
  "txError.contract.Unauthorized": "Solo el remitente del flujo está autorizado para realizar esta acción.",
  "txError.contract.NotAdmin": "Su cartera conectada no está autorizada para realizar esta acción.",
  "txError.contract.StreamNotFound": "No se encontró este flujo en la cadena. Actualice la página para comprobar su estado más reciente.",
  "txError.contract.StreamAlreadyPaused": "Este flujo ya está pausado. Actualice la página para ver el estado más reciente.",
  "txError.contract.StreamNotPaused": "Este flujo no está pausado actualmente.",
  "txError.contract.StreamTerminated": "Este flujo ya fue cancelado o completado.",
  "txError.unknown.wallet_signing_failed": "La firma con {wallet} falló. Inténtelo de nuevo.",
};
