/** Forma del formulario de Automatización (las dos reglas de seguimiento). */

export type AutomationForm = {
  retargetingEnabled: boolean;
  retargetingDelayHours: number;
  retargetingMessage: string | null;
  retargetingSkipHandoff: boolean;
  retargetingStageIds: string[] | null;
  inactivityEnabled: boolean;
  inactivityDelayMinutes: number;
  inactivityMessage: string | null;
  inactivityMaxReminders: number;
  inactivitySkipHandoff: boolean;
  inactivityStageIds: string[] | null;
  /** Texto fijo (false) o reescrito por la IA (true), por cada regla. */
  retargetingAi?: boolean;
  inactivityAi?: boolean;
};
