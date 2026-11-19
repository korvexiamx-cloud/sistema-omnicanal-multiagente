/**
 * Tope de espera de los seguimientos automáticos: SIEMPRE menos de 24 horas (23 h 59 min como máximo). En WhatsApp un
 * mensaje de texto libre solo sale con la ventana de 24 h abierta, así que esperar más de eso no tiene sentido.
 * El retargeting se guarda en horas enteras (23 h es su tope); la inactividad, en minutos (1,439 = 23 h 59 min).
 */
export const MAX_RETARGETING_HOURS = 23;
export const MAX_INACTIVITY_MINUTES = 23 * 60 + 59;
