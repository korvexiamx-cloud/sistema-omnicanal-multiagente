/**
 * Aviso en el navegador de que la foto de un miembro cambió, para que la
 * tarjeta de usuario del menú (y quien la muestre) se actualice sin recargar.
 */
export const MEMBER_PHOTO_EVENT = "crm:member-photo";

export type MemberPhotoDetail = { userId: string; photoUrl: string | null };

export function announceMemberPhoto(detail: MemberPhotoDetail): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<MemberPhotoDetail>(MEMBER_PHOTO_EVENT, { detail }));
}
