export function isManager(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

export const ROLE_LABEL: Record<string, string> = {
  owner: "Propietario",
  admin: "Administrador",
  member: "Agente",
};
