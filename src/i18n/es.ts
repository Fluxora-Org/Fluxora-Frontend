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

  // Dashboard page and widgets
  "dashboard.title": "Panel",
  "dashboard.heading": "Resumen de tesorería",
  "dashboard.description":
    "Resumen de tesorería y de flujos activos. Conecte su cartera para ver el flujo de capital en tiempo real.",
  "dashboard.wallet.connectPrompt":
    "Conecte su cartera Stellar para ver saldos reales y crear flujos.",
  "dashboard.wallet.connectAria": "Conectar cartera Stellar",
  "dashboard.summary.boundary": "Resumen de tesorería",
  "dashboard.streams.boundary": "Flujos recientes",
  "dashboard.retry": "Reintentar",
  "dashboard.createStream": "Crear flujo",
  "dashboard.announcement.streamsLoaded_one": "{count} flujo activo cargado.",
  "dashboard.announcement.streamsLoaded_other": "{count} flujos activos cargados.",
  "dashboard.announcement.walletConnected": "Cartera conectada: {address}",
  "dashboard.announcement.balanceUpdated": "Saldo disponible actualizado a {amount}.",
  "dashboard.error.load": "No se pudieron cargar los datos del panel: {error}",
  "dashboard.error.loadFallback": "No se pudieron cargar los datos del panel.",
  "dashboard.toast.streamCreated":
    "Flujo creado con éxito. Revise el nuevo flujo desde el resumen de tesorería.",
  "dashboard.toast.providerUnavailable":
    "La conexión con {providerName} aún no está disponible en esta demostración. Inténtelo de nuevo cuando se habilite la integración de carteras.",
  "dashboard.summary.aria": "Resumen de tesorería",
  "dashboard.summary.activeStreams": "Flujos activos",
  "dashboard.summary.totalStreaming": "Total en flujo",
  "dashboard.summary.withdrawable": "Retirable",

  // Recipient page and monthly summary
  "recipient.balance.demo": "Saldo de demostración",
  "recipient.balance.live": "Saldo en vivo",
  "recipient.streams.heading": "Sus flujos",
  "recipient.streams.empty": "No se han encontrado flujos para esta dirección.",
  "recipient.address.label": "Dirección del destinatario",
  "recipient.pageTitle": "Destinatario",
  "recipient.portalTitle": "Fluxora — Portal del destinatario",
  "recipient.heading": "Sus flujos",
  "recipient.description":
    "Consulte sus flujos entrantes y retire los USDC acumulados en cualquier momento.",
  "recipient.hero.eyebrow": "Portal del destinatario",
  "recipient.hero.description":
    "Gestione sus flujos entrantes, consulte los saldos acumulados y retire USDC en tiempo real. Su saldo acumulado está disponible para retiro inmediato en su cartera conectada.",
  "recipient.metrics.aria": "Resumen de flujos",
  "recipient.metrics.active": "Flujos activos",
  "recipient.metrics.activeDescription": "Actualmente acumulando fondos para su cartera.",
  "recipient.metrics.accrued": "Total acumulado",
  "recipient.metrics.accruedDescription":
    "Cantidad total devengada a lo largo de la duración de todos los flujos.",
  "recipient.metrics.withdrawn": "Retirado",
  "recipient.metrics.withdrawnDescription":
    "Fondos totales ya transferidos a su cartera.",
  "recipient.metrics.withdrawable": "Retirable ahora",
  "recipient.metrics.withdrawableDescription": "Disponible para retiro inmediato.",
  "recipient.security.title": "Puerta de seguridad local",
  "recipient.security.description":
    "Añada un paso opcional de confirmación biométrica o mediante PIN antes de cada retiro. Esta es solo una verificación local de interfaz y no sustituye la solicitud de firma criptográfica de su cartera.",
  "recipient.security.status": "Estado:",
  "recipient.security.statusAria": "Estado de la puerta de seguridad local: {status}",
  "recipient.security.active": "Activa",
  "recipient.security.disabled": "Desactivada",
  "recipient.security.enable": "Activar",
  "recipient.security.disable": "Desactivar",
  "recipient.security.updatePin": "Actualizar PIN",
  "recipient.security.updatePinAria": "Actualizar PIN de respaldo",
  "recipient.alerts.eyebrow": "Alertas opcionales",
  "recipient.alerts.title": "Entérese cuando cambie su flujo",
  "recipient.monthly.aria": "Resumen mensual de {label}",
  "recipient.monthly.toolbar": "Seleccionar mes del resumen",
  "recipient.monthly.previous": "Mes anterior",
  "recipient.monthly.next": "Mes siguiente",
  "recipient.monthly.print": "Imprimir resumen mensual",
  "recipient.monthly.empty": "Sin actividad de flujos en {label}.",
  "recipient.monthly.printable": "Resumen mensual imprimible — {label}",
  "recipient.monthly.tableAria": "Resumen mensual de flujos de {label}",
  "recipient.monthly.caption": "Resumen mensual de flujos — {label}",
  "recipient.monthly.sender": "Remitente",
  "recipient.monthly.rate": "Tasa",
  "recipient.monthly.streamed": "Fluido",
  "recipient.monthly.withdrawn": "Retirado",
  "recipient.monthly.status": "Estado",
  "recipient.monthly.accruedStatus": "Acumulado (en curso)",
  "recipient.monthly.totals": "Totales",
  "recipient.monthly.available": "{amount} disp.",
  "recipient.monthly.accrued": "Total acumulado (mes)",
  "recipient.monthly.withdrawnTotal": "Total retirado (mes)",
  "recipient.monthly.currentlyWithdrawable": "Retirable actualmente",

  // ZeroAccrualBanner — src/components/ZeroAccrualBanner.tsx
  "zeroAccrual.paused.title": "Todos los flujos están pausados actualmente",
  "zeroAccrual.paused.description":
    "La acumulación ha sido suspendida por el administrador de tesorería. No se acumulan USDC mientras los flujos estén pausados. Póngase en contacto con su gestor de tesorería para obtener una actualización.",
  "zeroAccrual.paused.nextEvent": "Pendiente de acción del administrador",
  "zeroAccrual.scheduled.title": "Flujos programados — aún no han comenzado",
  "zeroAccrual.scheduled.description":
    "Sus flujos están configurados y financiados, pero la fecha de inicio es futura. La acumulación comenzará automáticamente en la fecha de inicio programada.",
  "zeroAccrual.scheduled.nextEvent": "Fecha de inicio",
  "zeroAccrual.cliff.title": "Periodo de cliff activo",
  "zeroAccrual.cliff.description":
    "Su flujo está financiado y en marcha, pero los tokens están bloqueados durante el periodo de cliff. Lo acumulado podrá retirarse después de la fecha del cliff.",
  "zeroAccrual.cliff.nextEvent": "Fin del cliff",
  "zeroAccrual.rateZero.title": "La tasa del flujo es cero",
  "zeroAccrual.rateZero.description":
    "El flujo está activo, pero la tasa de acumulación está establecida en cero. No se acumulan USDC. Póngase en contacto con su gestor de tesorería para actualizar la tasa.",
  "zeroAccrual.rateZero.nextEvent": "Pendiente de actualización de tasa",

  // CSV Bulk-Upload Flow
  "csvUpload.mode.title": "¿Cómo le gustaría crear los flujos?",
  "csvUpload.mode.single": "Crear un solo flujo",
  "csvUpload.mode.singleDesc":
    "Configure paso a paso el destinatario, la tasa y el cronograma de un flujo.",
  "csvUpload.mode.bulk": "Carga masiva desde CSV",
  "csvUpload.mode.bulkDesc":
    "Cargue un archivo CSV para crear múltiples flujos a la vez.",

  // Upload step (step B1)
  "csvUpload.upload.title": "Cargar CSV de destinatarios",
  "csvUpload.upload.subtitle":
    "Cargue un archivo CSV con las direcciones de los destinatarios y los detalles del flujo.",
  "csvUpload.upload.dropzone": "Arrastre y suelte su archivo CSV aquí",
  "csvUpload.upload.browse": "o haga clic para buscar archivos",
  "csvUpload.upload.accepts": "Acepta .csv · máx. 500 filas",
  "csvUpload.upload.templateLink": "Descargar plantilla CSV",
  "csvUpload.upload.parsing": "Procesando archivo…",
  "csvUpload.upload.success": "{fileName} — {rowCount} filas detectadas",
  "csvUpload.upload.errorType": "Solo se aceptan archivos .csv.",
  "csvUpload.upload.errorEmpty": "El archivo CSV no contiene filas de datos.",
  "csvUpload.upload.errorTooLarge":
    "Este CSV tiene {rowCount} filas. El máximo es 500.",
  "csvUpload.upload.inputAriaLabel":
    "Cargar archivo CSV. Acepta formato .csv, máximo 500 filas.",

  // Column mapping step (step B2)
  "csvUpload.mapping.title": "Asigne sus columnas",
  "csvUpload.mapping.subtitle":
    "No pudimos detectar automáticamente todas las columnas requeridas. Asigne cada campo obligatorio a una columna de su archivo.",
  "csvUpload.mapping.fieldRecipient": "Dirección del destinatario",
  "csvUpload.mapping.fieldDeposit": "Cantidad del depósito (USDC)",
  "csvUpload.mapping.fieldRate": "Tasa (USDC/día)",
  "csvUpload.mapping.fieldDuration": "Duración (días)",
  "csvUpload.mapping.selectPlaceholder": "-- Seleccionar columna --",
  "csvUpload.mapping.errorDuplicate": "Cada columna solo puede usarse una vez.",
  "csvUpload.mapping.applyBtn": "Aplicar asignación",

  // Preview/validate step (step B3)
  "csvUpload.preview.title": "Revisar {total} flujos",
  "csvUpload.preview.attention":
    "{count} filas requieren atención antes de poder enviar.",
  "csvUpload.preview.colRow": "#",
  "csvUpload.preview.colRecipient": "Destinatario",
  "csvUpload.preview.colDeposit": "Depósito (USDC)",
  "csvUpload.preview.colRate": "Tasa/día",
  "csvUpload.preview.colDuration": "Duración",
  "csvUpload.preview.colStatus": "Estado",
  "csvUpload.preview.statusValid": "Válido",
  "csvUpload.preview.statusNeedsFix": "Requiere arreglo",
  "csvUpload.preview.statusDuplicate": "Duplicado",
  "csvUpload.preview.statusSkipped": "Omitido",
  "csvUpload.preview.fixBtn": "Arreglar",
  "csvUpload.preview.skipBtn": "Omitir fila",
  "csvUpload.preview.replaceLink": "Reemplazar CSV",
  "csvUpload.preview.skipInvalidBtn": "Omitir filas no válidas",
  "csvUpload.preview.submitBtn": "Enviar {count} flujos válidos",
  "csvUpload.preview.editSave": "Guardar",
  "csvUpload.preview.editCancel": "Cancelar",
  "csvUpload.preview.rowAria": "Fila {n}: {status}",
  "csvUpload.preview.editRowAria": "Editando fila {n}",
  "csvUpload.preview.scrollRegionAria":
    "Tabla de vista previa del CSV. Desplácese horizontalmente para ver todas las columnas.",
  "csvUpload.preview.captionSr":
    "{valid} válidas, {errors} requieren atención, {dups} destinatarios duplicados",
  "csvUpload.preview.liveUpdate": "Fila {n} actualizada: {status}.",
  "csvUpload.preview.replaceConfirm":
    "Reemplazar el archivo borrará su vista previa actual. ¿Continuar?",
  "invalidRowsSkipped_one": "{count} fila no válida omitida",
  "invalidRowsSkipped_other": "{count} filas no válidas omitidas",

  // Submission
  "csvUpload.submit.progress": "Enviando flujo {current} de {total}…",
  "csvUpload.submit.success": "{success} de {total} flujos creados con éxito.",
  "csvUpload.submit.partial":
    "{success} de {total} flujos creados. {failed} fallaron.",

  // Dry-run confirmation screen (step B4)
  "csvUpload.dryRun.title": "Revisar resumen del lote",
  "csvUpload.dryRun.subtitle":
    "Previsualice el impacto acumulado antes de enviar. Revise el resultado de cada fila y confirme para continuar.",
  "csvUpload.dryRun.calculating": "Calculando totales de la simulación…",
  "csvUpload.dryRun.totalStreams": "Total de flujos",
  "csvUpload.dryRun.totalDeposit": "Depósito total",
  "csvUpload.dryRun.totalEstimatedFees": "Comisiones estimadas",
  "csvUpload.dryRun.validRows": "Filas válidas",
  "csvUpload.dryRun.skippedRows": "Filas omitidas",
  "csvUpload.dryRun.errorRows": "Filas que requieren atención",
  "csvUpload.dryRun.duplicateRows": "Destinatarios duplicados",
  "csvUpload.dryRun.partialFailureWarning":
    "Advertencia: {failed} de {total} flujos podrían fallar a mitad del lote. A continuación se muestra una vista previa del fallo parcial para que pueda evaluar el riesgo antes de confirmar.",
  "csvUpload.dryRun.confirmationLabel":
    "Entiendo que esto creará {count} flujos",
  "csvUpload.dryRun.submitBtn":
    "Crear {count} flujo{count, plural, one {} other {s}}",
  "csvUpload.dryRun.submitDisabled": "Confirme el lote para enviar",
  "csvUpload.dryRun.submitting": "Enviando lote…",
  "csvUpload.dryRun.back": "Volver a la vista previa",
  "csvUpload.dryRun.outcome": "Vista previa del resultado",
  "csvUpload.dryRun.statusSuccess": "Se completará con éxito",
  "csvUpload.dryRun.statusWarning": "Duplicado — se omitirá",
  "csvUpload.dryRun.statusError": "Fallará",

  // Service worker update prompt
  "app.update.available": "Hay una nueva versión de Fluxora disponible.",
  "app.update.reload": "Recargar",

  // Consola de operador / administración
  "admin.title": "Consola de operador",
  "admin.subtitle": "Gestione los indicadores de pausa, diagnósticos del backend y avisos de obsolescencia.",
  "admin.loading": "Cargando estado y diagnósticos del operador…",
  "admin.locked.subtitle": "Introduzca la clave API de administrador para esta sesión de pestaña.",
  "admin.locked.keyLabel": "Clave API de administrador",
  "admin.locked.keyPlaceholder": "Introduzca la clave API de administrador",
  "admin.locked.memoryNotice": "Solo se guarda en memoria. Se borra al bloquear, desconectar la cartera o cerrar esta pestaña.",
  "admin.locked.unlockButton": "Desbloquear consola",
  "admin.locked.manual": "Consola de operador bloqueada.",
  "admin.locked.authRejected": "Sesión bloqueada: el backend rechazó la clave API de administrador (401/403).",
  "admin.locked.authRejectedWithDetail": "Sesión bloqueada: {detail}",
  "admin.actions.refresh": "Actualizar",
  "admin.actions.lock": "Bloquear",
  "admin.actions.retry": "Reintentar",
  "admin.actions.cancel": "Cancelar",
  "admin.error.loadFailed": "No se pudieron cargar los datos de la consola de operador.",
  "admin.error.toggleFailed": "No se pudo actualizar el indicador de pausa.",
  "admin.pause.heading": "Indicadores de pausa",
  "admin.pause.description": "Pause o reanude operaciones principales del backend. Los cambios se aplican de inmediato.",
  "admin.pause.streamCreationLabel": "Creación de flujos",
  "admin.pause.streamCreationHelp": "Controla si se pueden crear nuevos flujos a través de la API del backend.",
  "admin.pause.ingestionLabel": "Ingesta del libro mayor",
  "admin.pause.ingestionHelp": "Controla si el backend procesa nuevos eventos en cadena.",
  "admin.pause.statusActive": "Activo",
  "admin.pause.statusPaused": "En pausa",
  "admin.pause.pauseStreamCreation": "Pausar creación de flujos",
  "admin.pause.resumeStreamCreation": "Reanudar creación de flujos",
  "admin.pause.pauseIngestion": "Pausar ingesta",
  "admin.pause.resumeIngestion": "Reanudar ingesta",
  "admin.pause.confirmPauseStreamCreationTitle": "¿Pausar la creación de flujos?",
  "admin.pause.confirmPauseStreamCreationDesc": "Pausar la creación de flujos rechazará todas las nuevas solicitudes hasta que se reanude. Los flujos existentes no se verán afectados.",
  "admin.pause.confirmResumeStreamCreationTitle": "¿Reanudar la creación de flujos?",
  "admin.pause.confirmResumeStreamCreationDesc": "Reanudar la creación de flujos permitirá a los usuarios crear nuevos flujos de inmediato.",
  "admin.pause.confirmPauseIngestionTitle": "¿Pausar la ingesta del libro mayor?",
  "admin.pause.confirmPauseIngestionDesc": "Pausar la ingesta detendrá la indexación de nuevos eventos en cadena hasta que se reanude. Los saldos mostrados pueden quedar desactualizados.",
  "admin.pause.confirmResumeIngestionTitle": "¿Reanudar la ingesta del libro mayor?",
  "admin.pause.confirmResumeIngestionDesc": "Reanudar la ingesta reiniciará de inmediato la indexación de eventos en cadena.",
  "admin.pause.updateSuccess": "Indicador de pausa actualizado correctamente.",
  "admin.diagnostics.heading": "Diagnósticos del backend",
  "admin.diagnostics.empty": "No se notificaron entradas de diagnóstico.",
  "admin.deprecations.heading": "Elementos obsoletos activos",
  "admin.deprecations.empty": "No se notificaron elementos obsoletos activos.",
  "admin.deprecations.sunsetLabel": "Retiro: {date}",
  "admin.deprecations.replacementLabel": "Reemplazo: {replacement}",

  // Admin DLQ Console
  "dlq.title": "Consola de cola de mensajes fallidos (DLQ)",
  "dlq.subtitle": "Inspeccione, reproduzca y purgue entregas de webhooks y mensajes de consumidores fallidos.",
  "dlq.filters.topicLabel": "Tema",
  "dlq.filters.topicPlaceholder": "Filtrar por tema…",
  "dlq.filters.tenantLabel": "ID de inquilino",
  "dlq.filters.tenantPlaceholder": "Filtrar por ID de inquilino…",
  "dlq.filters.apply": "Aplicar filtros",
  "dlq.filters.clear": "Limpiar",
  "dlq.actions.refresh": "Actualizar",
  "dlq.actions.purge": "Purgar cola",
  "dlq.actions.inspect": "Inspeccionar",
  "dlq.actions.replay": "Reproducir",
  "dlq.actions.delete": "Eliminar",
  "dlq.actions.resumeConsumer": "Reanudar consumidor",
  "dlq.table.ariaLabel": "Entradas de la cola de mensajes fallidos",
  "dlq.table.id": "ID",
  "dlq.table.topic": "Tema",
  "dlq.table.tenant": "Inquilino",
  "dlq.table.error": "Error",
  "dlq.table.attempts": "Intentos",
  "dlq.table.createdAt": "Fecha de fallo",
  "dlq.table.actions": "Acciones",
  "dlq.badge.suspended": "Suspendido",
  "dlq.loading": "Cargando entradas de la cola de mensajes fallidos…",
  "dlq.empty": "No hay entradas que coincidan con los filtros actuales.",
  "dlq.error.unauthorizedTitle": "Autenticación requerida (401)",
  "dlq.error.unauthorizedDesc": "Su token de sesión de operador falta o ha expirado. Inicie sesión con un JWT de operador válido para acceder a la DLQ.",
  "dlq.error.forbiddenTitle": "Acceso denegado (403)",
  "dlq.error.forbiddenDesc": "Su cuenta no tiene los permisos de operador dlq:* necesarios para ver o gestionar la cola.",
  "dlq.error.genericTitle": "Error al cargar la cola de mensajes fallidos",
  "dlq.error.retry": "Reintentar",
  "dlq.suspendedBanner.title": "Consumidor suspendido para el tema \"{topic}\"",
  "dlq.suspendedBanner.desc": "La reproducción fue bloqueada (409 CONSUMER_SUSPENDED) porque este consumidor está suspendido. Reanude el consumidor antes de reproducir.",
  "dlq.drawer.title": "Detalles de la entrada DLQ",
  "dlq.drawer.close": "Cerrar detalles",
  "dlq.drawer.payloadLabel": "Carga útil",
  "dlq.drawer.showMore": "Mostrar carga útil completa",
  "dlq.drawer.showLess": "Mostrar carga útil truncada",
  "dlq.drawer.truncatedNotice": "Carga útil truncada a {limit} caracteres.",
  "dlq.modal.replayTitle": "¿Reproducir entrada DLQ?",
  "dlq.modal.replayDesc": "Volver a encolar la entrada {id} en el tema \"{topic}\" para su procesamiento.",
  "dlq.modal.replayConfirm": "Reproducir entrada",
  "dlq.modal.deleteTitle": "¿Eliminar entrada DLQ?",
  "dlq.modal.deleteDesc": "Eliminar permanentemente la entrada {id} del tema \"{topic}\". Esta acción no se puede deshacer.",
  "dlq.modal.deleteConfirm": "Eliminar entrada",
  "dlq.modal.resumeTitle": "¿Reanudar consumidor suspendido?",
  "dlq.modal.resumeDesc": "Reanudar el consumo de mensajes para el tema \"{topic}\". Los mensajes reproducidos comenzarán a procesarse.",
  "dlq.modal.resumeConfirm": "Reanudar consumidor",
  "dlq.modal.purgeTitle": "¿Purgar cola de mensajes fallidos?",
  "dlq.modal.purgeDesc": "Eliminar permanentemente {count} entradas coincidentes. Escriba \"{expected}\" abajo para confirmar.",
  "dlq.modal.purgeInputLabel": "Escriba \"{expected}\" para confirmar la purga",
  "dlq.modal.purgeConfirm": "Purgar entradas",
  "dlq.modal.cancel": "Cancelar",
  "dlq.status.replayed": "Entrada {id} reproducida con éxito.",
  "dlq.status.replaySuspended": "No se puede reproducir {id}: el consumidor del tema \"{topic}\" está suspendido.",
  "dlq.status.deleted": "Entrada {id} eliminada.",
  "dlq.status.deleteFailed": "Error al eliminar la entrada {id}. La fila ha sido restaurada.",
  "dlq.status.purged": "Se purgaron {count} entradas de la cola de mensajes fallidos.",
  "dlq.status.purgeFailed": "Error al purgar la cola de mensajes fallidos.",
  "dlq.status.resumed": "Consumidor reanudado para el tema \"{topic}\".",
  "dlq.status.resumeFailed": "Error al reanudar el consumidor para el tema \"{topic}\".",

  // Treasury Overview - Header
  "treasury.header.title": "Resumen de tesorería",
  "treasury.header.subtitle": "Su actividad de flujos de un vistazo.",
  "treasury.header.periodLabel": "Período:",
  "treasury.header.periodSelectAria": "Seleccionar período de tesorería",
  "treasury.header.period.7d": "Últimos 7 días",
  "treasury.header.period.30d": "Últimos 30 días",
  "treasury.header.period.90d": "Últimos 90 días",
  "treasury.header.period.1y": "Último año",
  "treasury.header.period.all": "Todo el tiempo",
  "treasury.header.periodChanged": "El período seleccionado cambió a {period}.",
  "treasury.header.periodChangedLoading": "El período seleccionado cambió a {period}. Cargando nuevas métricas...",
  "treasury.header.refreshCompleted": "Actualización de métricas de tesorería completada.",
  "treasury.header.loadingPeriod": "Cargando cifras de {period}...",
  "treasury.header.currentlyShowing": "(mostrando actualmente {period})",
  "treasury.header.figuresCover": "Las cifras cubren: {period}",
  "treasury.header.boundaries": "Límites: {start} a {end}",
  "treasury.header.refreshBtn": "Actualizar métricas",
  "treasury.header.exportBtn": "Exportar informe",
  "treasury.header.createStreamBtn": "Crear flujo",

  // Treasury Overview - Metrics & MetricCard
  "treasury.metrics.activeStreams.label": "Flujos activos",
  "treasury.metrics.activeStreams.desc": "flujos acumulando actualmente",
  "treasury.metrics.totalStreaming.label": "Total en flujos",
  "treasury.metrics.totalStreaming.desc": "depósito combinado en flujos activos",
  "treasury.metrics.withdrawable.label": "Retirable",
  "treasury.metrics.withdrawable.desc": "disponible para que los destinatarios retiren",
  "treasury.metrics.loading": "Cargando métricas de tesorería...",
  "treasury.metrics.sectionAria": "Métricas de tesorería",
  "treasury.metrics.empty": "No hay métricas de tesorería disponibles.",
  "treasury.metrics.movedAnnouncement": "{label} movido a la posición {position} de {total}",
  "treasury.metrics.moveUpAria": "Mover el widget {label} hacia arriba",
  "treasury.metrics.moveDownAria": "Mover el widget {label} hacia abajo",
  "treasury.metricCard.moveWidgetAria": "Mover el widget {label}",
  "treasury.metricCard.moveBtn": "Mover",
  "treasury.metricCard.moveLeft": "Mover a la izquierda",
  "treasury.metricCard.moveRight": "Mover a la derecha",
  "treasury.metricCard.moveUp": "Mover arriba",
  "treasury.metricCard.moveDown": "Mover abajo",
  "treasury.metricCard.menuAria": "Menú para {label}",
  "treasury.metricCard.sparklineAria": "Minigráfico de tasa de cambio",
  "treasury.metricCard.resize": "Cambiar tamaño",
  "treasury.metricCard.resizeTo2x1": "a 2x1",
  "treasury.metricCard.resizeTo1x1": "a 1x1",
  "treasury.metricCard.hideWidget": "Ocultar widget",

  // Treasury Overview - WidgetTray
  "treasury.widgetTray.sectionAria": "Agregar widgets",
  "treasury.widgetTray.title": "Personalizar widgets del panel",
  "treasury.widgetTray.descHasHidden": "Seleccione qué métricas se muestran en su cuadrícula de tesorería.",
  "treasury.widgetTray.descAllActive": "Todas las métricas están actualmente activas en su panel.",
  "treasury.widgetTray.resetLayout": "Restablecer diseño",
  "treasury.widgetTray.restoreAria": "Restaurar el widget {label}",
  "treasury.widgetTray.addBtn": "Agregar",

  // Treasury Overview - StreamsTable & StreamRow
  "treasury.streamsTable.compareRegionAria": "Selección para comparar",
  "treasury.streamsTable.oneSelected": "1 flujo seleccionado — seleccione uno más para comparar",
  "treasury.streamsTable.twoSelected": "2 flujos seleccionados",
  "treasury.streamsTable.compareBtn": "⇔ Comparar flujos",
  "treasury.streamsTable.clearCompareAria": "Limpiar selección de comparación",
  "treasury.streamsTable.clearBtn": "✕ Limpiar",
  "treasury.streamsTable.tableAria": "Flujos activos",
  "treasury.streamsTable.selectForCompareSr": "Seleccionar para comparar",
  "treasury.streamsTable.colStream": "FLUJO",
  "treasury.streamsTable.colRecipient": "DESTINATARIO",
  "treasury.streamsTable.colRate": "TASA",
  "treasury.streamsTable.colStatus": "ESTADO",
  "treasury.streamsTable.colAction": "ACCIÓN",
  "treasury.streamsTable.empty": "No hay flujos recientes disponibles.",
  "treasury.streamRow.accruedAmount": "{amount} USDC acumulados",
  "treasury.streamRow.selectForComparisonAria": "Seleccionar {name} para comparar",
  "treasury.streamRow.recipientAria": "Destinatario {recipient}",
  "treasury.streamRow.viewDetailsAria": "Ver detalles de {name}",
  "treasury.streamRow.viewBtn": "Ver ->",
  "treasury.streamRow.actionsAria": "Acciones para el flujo {name}",
  "treasury.streamRow.viewDetails": "Ver detalles",
  "treasury.streamRow.copyAddress": "Copiar dirección",
  "treasury.streamRow.addressCopiedToast": "Dirección copiada al portapapeles",
  "treasury.streamRow.viewInExplorer": "Ver en el explorador",
  "treasury.streamRow.pauseCancel": "Pausar/Cancelar",
  "treasury.streamRow.streamResumedToast": "Flujo reanudado correctamente",
  "treasury.streamRow.streamPausedToast": "Flujo pausado correctamente",

  // Treasury Overview - ReportBuilderPanel
  "treasury.reportBuilder.title": "Exportar informe de tesorería",
  "treasury.reportBuilder.closeAria": "Cerrar generador de informes",
  "treasury.reportBuilder.presetsSectionAria": "Preajustes de informe",
  "treasury.reportBuilder.savedPresetsLabel": "Preajustes guardados ({count}/{max})",
  "treasury.reportBuilder.noSavedPresets": "No hay preajustes guardados",
  "treasury.reportBuilder.selectPreset": "Seleccione un preajuste...",
  "treasury.reportBuilder.savePresetBtn": "Guardar preajuste",
  "treasury.reportBuilder.renameBtn": "Renombrar",
  "treasury.reportBuilder.deleteBtn": "Eliminar",
  "treasury.reportBuilder.newPresetNameLabel": "Nombre del nuevo preajuste",
  "treasury.reportBuilder.renamePresetLabel": "Renombrar preajuste",
  "treasury.reportBuilder.presetNamePlaceholder": "p. ej. Flujos activos mensuales",
  "treasury.reportBuilder.confirmSaveBtn": "Confirmar guardado",
  "treasury.reportBuilder.confirmRenameBtn": "Confirmar cambio de nombre",
  "treasury.reportBuilder.cancelBtn": "Cancelar",
  "treasury.reportBuilder.dateRangePresetLabel": "Preajuste de rango de fechas",
  "treasury.reportBuilder.dateRangeCustom": "Personalizado",
  "treasury.reportBuilder.dateRange.last7d": "Últimos 7 días",
  "treasury.reportBuilder.dateRange.last30d": "Últimos 30 días",
  "treasury.reportBuilder.dateRange.last90d": "Últimos 90 días",
  "treasury.reportBuilder.dateRange.ytd": "Año hasta la fecha",
  "treasury.reportBuilder.startDateLabel": "Fecha de inicio",
  "treasury.reportBuilder.endDateLabel": "Fecha de fin",
  "treasury.reportBuilder.fieldsLegend": "Campos",
  "treasury.reportBuilder.field.name": "Nombre",
  "treasury.reportBuilder.field.recipient": "Destinatario",
  "treasury.reportBuilder.field.rate": "Tasa",
  "treasury.reportBuilder.field.accruedAmount": "Monto acumulado",
  "treasury.reportBuilder.field.status": "Estado",
  "treasury.reportBuilder.groupingLabel": "Agrupación",
  "treasury.reportBuilder.grouping.None": "Ninguno",
  "treasury.reportBuilder.grouping.Recipient": "Por destinatario",
  "treasury.reportBuilder.grouping.Status": "Por estado",
  "treasury.reportBuilder.statusFiltersLabel": "Filtros de estado",
  "treasury.reportBuilder.statusFiltersAria": "Filtros de estado",
  "treasury.reportBuilder.status.Active": "Activo",
  "treasury.reportBuilder.status.Paused": "Pausado",
  "treasury.reportBuilder.status.Completed": "Completado",
  "treasury.reportBuilder.exportFormatLabel": "Formato de exportación",
  "treasury.reportBuilder.livePreviewTitle": "Vista previa en vivo",
  "treasury.reportBuilder.updatingPreview": "Actualizando vista previa...",
  "treasury.reportBuilder.ungrouped": "Sin agrupar",
  "treasury.reportBuilder.noPreviewData": "No hay datos para previsualizar.",
  "treasury.reportBuilder.exportingSr": "Exportando informe",
  "treasury.reportBuilder.exportFailedSr": "Error al exportar",
  "treasury.reportBuilder.retryExportBtn": "Reintentar exportación",
  "treasury.reportBuilder.exportingBtn": "Exportando...",
  "treasury.reportBuilder.exportBtn": "Exportar {format}",
  "treasury.reportBuilder.exportSuccessToast": "Informe exportado correctamente como {format}",
  "treasury.reportBuilder.exportErrorToast": "Error al exportar el informe. Inténtelo de nuevo.",
  "treasury.reportBuilder.presetApplyError": "No se pudo aplicar el preajuste.",
  "treasury.reportBuilder.presetAppliedAnnouncement": "Preajuste \"{name}\" aplicado.",
  "treasury.reportBuilder.presetFixErrors": "Corrija los errores de configuración antes de guardar un preajuste.",
  "treasury.reportBuilder.presetSaveError": "Error al guardar el preajuste.",
  "treasury.reportBuilder.presetSavedAnnouncement": "Preajuste \"{name}\" guardado.",
  "treasury.reportBuilder.presetRenameError": "Error al renombrar el preajuste.",
  "treasury.reportBuilder.presetRenamedAnnouncement": "Preajuste renombrado a \"{name}\".",
  "treasury.reportBuilder.presetDeletedAnnouncement": "Preajuste \"{name}\" eliminado.",

  // ─── Time Presentation (#2332) ───────────────────────────────────────────
  "time.noDate": "Sin fecha",
  "time.notSet": "No establecido",
  "time.notScheduled": "Sin programar",
  "time.navbarFallback": "--:--",

  // Cliff status labels
  "time.cliff.passed": "superado",
  "time.cliff.soon": "próximamente",
  "time.cliff.upcoming": "pendiente",
  "time.cliff.none": "sin cliff",

  // ─── Navigation ───────────────────────────────────────────────────────────
  "nav.dashboard": "Panel de control",
  "nav.streams": "Flujos",
  "nav.recipient": "Recipiente",
  "nav.treasury": "Tesorería",
  "nav.features": "Características",
  "nav.docs": "Docs",
  "nav.pricing": "Precios",

  // ─── Wallet Status ────────────────────────────────────────────────────────
  "wallet.status.testnet": "Testnet",
  "wallet.status.mainnet": "Mainnet",
  "wallet.status.wrong_network": "Red incorrecta",
  "wallet.status.copy_address": "Copiar dirección",
  "wallet.status.copied": "Copiado!",
  "wallet.status.view_in_explorer": "Ver en explorador",
  "wallet.status.disconnect": "Desconectar",
  "wallet.status.disconnect_warning": "Desconectar cartera?",
  "wallet.status.disconnect_warning_detail": "Tu estado de cartera se borrará. Puedes reconectar desde la barra de navegación.",
  "wallet.status.disconnected": "Cartera desconectada. Usa Conectar cartera para reconectar.",
  "wallet.status.share_workspace": "Compartir espacio de trabajo",
  "wallet_status.share_slack": "Conectar espacio de trabajo de Slack",
  "wallet_status.share_slack_disconnect": "Desconectar Slack",
  "wallet_status.share_teams": "Conectar espacio de trabajo de Microsoft Teams",
  "wallet_status.share_teams_disconnect": "Desconectar Teams",

  // ─── Notifications ────────────────────────────────────────────────────────
  "notifications.mark_all_as_read": "Marcar todas como leídas",
  "notifications.clear_history": "Borrar historial",
  "notifications.no_notifications": "Aún no hay notificaciones.",
  "notifications.unread_count_one": "Tiene 1 notificación no leída",
  "notifications.unread_count_other": "Tiene {count} notificaciones no leídas",
  "notifications.unread_aria": "Notificaciones, {count} no leídas",

 // KIND_LABELS for notification types
  "notifications.mark_as_read_aria": 'Marcar "{message}" como leída',
  "notifications.mark_as_read": "Marcar como leída",

 // ─── Historial de notificaciones ────────────────────────────────────────
  "notifications.notification_history": "Historial de notificaciones",

 // KIND_LABELS for notification types
  "notifications.kind.stream_created": "Flujo creado",
  "notifications.kind.withdrawal": "Retirada",
  "notifications.kind.transaction_confirmed": "Transacción confirmada",
  "notifications.kind.transaction_failed": "Transacción fallida",

  // ─── Theme ────────────────────────────────────────────────────────────────
  "theme.light": "Luz",
  "theme.dark": "Oscuro",
  "theme.cyberpunk": "Ciberpunk",
  "theme.auto": "Auto",

  // ─── Timezone ─────────────────────────────────────────────────────────────
  "timezone.local": "Local",
  "timezone.utc": "UTC",
  "timezone.fallback": "Fallback",
  "timezone.details": "Detalles de hora",
  "timezone.resolved_timezone": "Resolved Timezone",
  "timezone.utc_offset": "Offset de UTC",
  "timezone.detection_unavailable": "Detección de zona horaria no disponible. Usando fallback de UTC.",

  "timezone.iso_timestamp": "Marca de tiempo ISO",
  
  // ─── Language Picker ─────────────────────────────────────────────────────
  "language.language": "Idioma",

  // ─── Sidebar ─────────────────────────────────────────────────────────────
  "sidebar.close": "Cerrar barra de navegación",
  "sidebar.open": "Abrir barra de navegación",

  // ─── Comandos ───────────────────────────────────────────────────────────
  "commands.open_command_palette": "Abrir buscador de comandos y ayuda (Cmd+K)",

  // ─── Fuente ─────────────────────────────────────────────────────────────
  "font.easy_read": "Activar lectura fácil",
  "font.disable_easy_read": "Desactivar lectura fácil",
  "font.enable_easy_read": "Activar lectura fácil",

  // ─── Wallet ─────────────────────────────────────────────────────────────
  "wallet.status.connect_your_wallet": "Conecte su cartera Stellar",
  "wallet.status.switch_network": "Cambiar a la red correcta",

  // ─── Conectar cartera ────────────────────────────────────────────────────
  "wallet.connect": "Conectar cartera",

  // ─── Menú móvil ─────────────────────────────────────────────────────────
  "mobilemenu.close": "Cerrar menú de navegación",
  "mobilemenu.open": "Abrir menú de navegación",
};
