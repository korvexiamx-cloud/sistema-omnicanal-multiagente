/**
 * Datos de un miembro del equipo como profesional de la agenda (especialidad, presentación, foto, Telegram…).
 * Solo el tipo: la pantalla de edición vive en `profile-editor.tsx` / Ajustes → Equipo.
 */
export type ProProfile = {
  id: string;
  userId: string | null;
  name?: string;
  specialty: string | null;
  bio: string | null;
  photoUrl: string | null;
  telegramId: string | null;
  phone: string | null;
  staffPrompt: string | null;
  active: boolean;
};
