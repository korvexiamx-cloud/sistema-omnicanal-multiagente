"use server";

import { revalidatePath } from "next/cache";
import { getEnv } from "@/lib/env";
import { dueDateFor, parseCycle, type BillingCycle } from "@/lib/billing-cycle";
import { isChannel } from "@/lib/channels";
import { isKeySource, type KeySource } from "@/lib/ai-source";
import { FISH_MODELS } from "@/lib/fish-models";
import {
  createBillingPlan,
  createClientMember,
  createClientOrganization,
  deleteBillingPlan,
  deleteClientOrganization,
  listBillingPlans,
  listClientOrganizations,
  markClientPaid,
  reactivateClientOrganization,
  suspendClientOrganization,
  updateBillingPlan,
  updateClientAiCostMultiplier,
  updateClientBilling,
  updateClientChannels,
  updateClientMaxAgents,
  updateClientMaxLocations,
  updateClientMaxUsers,
  updateClientMember,
  updateClientVisibility,
  updateClientVoiceCostMultiplier,
} from "@/server/admin/clients";
import { saveAudioSettings } from "@/server/ai/audio-settings";
import { deleteFishApiKey, saveFishApiKey } from "@/server/ai/fish-credentials";
import { setOrgSources } from "@/server/ai/source";
import { logAudit } from "@/server/audit/log";
import { requirePanelAction } from "@/server/admin/guard";
import { clearClientAiKeyOp, setClientAiKeyOp, setClientBusinessTypeOp } from "@/server/admin/ops";
import { getPlansOrganizationId } from "@/server/admin/operator-plans";
import { hideStripePayment, toggleAiPaid } from "@/server/admin/ledger";
import {
  clearClientPlans,
  disconnectStripe,
  isStripeKey,
  isWebhookSecret,
  saveClientPlans,
  saveEnabledPlans,
  saveStripeKey,
  saveWebhookSecret,
} from "@/server/admin/stripe-config";
import { verifyStripeKey } from "@/server/admin/stripe";
import { approveSignupRequest, rejectSignupRequest } from "@/server/signup/service";
import { saveTrialConfig } from "@/server/platform/trial-config";

export type ClientResult = {
  error?: string;
  ok?: string;
  credentials?: { business: string; user: string; password: string; url?: string };
  /** Enlace de activación de una solicitud aprobada: se muestra UNA vez. */
  activationUrl?: string;
} | null;

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const EMAIL = /^\S+@\S+\.\S+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const refresh = () => revalidatePath("/admin", "layout");

/** Ejecuta una acción con la puerta del panel: cualquier fallo se vuelve un mensaje, nunca una pantalla rota. */
async function guarded(fn: (admin: { userId: string; email: string }) => Promise<ClientResult>): Promise<ClientResult> {
  let admin;
  try {
    admin = await requirePanelAction();
  } catch {
    return { error: "No autorizado" };
  }
  try {
    return await fn(admin);
  } catch (err) {
    console.error("[admin] acción fallida:", err);
    return { error: "No se pudo completar la acción. Revisa los datos e inténtalo otra vez." };
  }
}

/* ───────────── Clientes ───────────── */

export async function createClientAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const businessName = str(form, "businessName");
    const ownerName = str(form, "ownerName");
    const ownerEmail = str(form, "ownerEmail").toLowerCase();
    const ownerPassword = String(form.get("ownerPassword") ?? "");
    if (!businessName || !ownerName || !EMAIL.test(ownerEmail)) return { error: "Completa negocio, dueño y un correo válido" };
    if (businessName.length > 120 || ownerName.length > 120 || ownerEmail.length > 254) return { error: "El nombre del negocio y el del dueño admiten hasta 120 caracteres" };
    if (ownerPassword.length < 8 || ownerPassword.length > 128) return { error: "La contraseña inicial debe tener entre 8 y 128 caracteres" };
    const businessType = str(form, "businessType");
    const r = await createClientOrganization({ businessName, ownerName, ownerEmail, ownerPassword });
    if (!r.ok) return { error: r.message };
    if (businessType) await setClientBusinessTypeOp(admin, r.organizationId, businessType);
    refresh();
    return {
      ok: `Cliente "${businessName}" creado. Ya puede entrar con ${ownerEmail}.`,
      credentials: { business: businessName, user: ownerEmail, password: ownerPassword, url: getEnv().APP_BASE_URL },
    };
  });
}

export async function setClientSuspendedAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    const reason = str(form, "reason");
    if (reason.length > 500) return { error: "El motivo admite hasta 500 caracteres" };
    const suspending = str(form, "suspend") === "1";
    if (suspending) await suspendClientOrganization(id, reason || null);
    else await reactivateClientOrganization(id);
    await logAudit({
      organizationId: id,
      actor: { userId: admin.userId, email: admin.email },
      action: suspending ? "organization.suspended" : "organization.reactivated",
      entityType: "organization",
      entityId: id,
      ...(suspending ? { metadata: { reason: reason || null } } : {}),
    });
    refresh();
    return { ok: suspending ? "Servicio suspendido" : "Servicio reactivado" };
  });
}

export async function markClientPaidAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const id = str(form, "id");
    const due = str(form, "nextPaymentDueAt");
    if (!id) return { error: "Falta el cliente" };
    if (due && !DATE.test(due)) return { error: "Fecha inválida" };
    const { folio } = await markClientPaid(id, due || null, { method: str(form, "method").slice(0, 40) || null });
    await logAudit({ organizationId: id, actor: { userId: admin.userId, email: admin.email }, action: "admin.marked_paid.post", entityType: "organization", entityId: id });
    // Registrar un pago NO reactiva por sí solo: si la persona lo pidió, se hace aquí.
    const reactivate = str(form, "reactivate") === "1";
    if (reactivate) await reactivateClientOrganization(id);
    refresh();
    return { ok: `Pago registrado${folio ? ` (folio ${folio})` : ""}${reactivate ? " y servicio reactivado" : ""}` };
  });
}

export async function updateBillingAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    const planId = str(form, "planCatalogItemId");
    const planChanged = planId !== str(form, "prevPlanId");
    const due = str(form, "nextPaymentDueAt");
    if (due && !DATE.test(due)) return { error: "Fecha inválida" };

    let cents: number | null;
    let currency: string;
    let billingCycle: BillingCycle | null;
    let maxUsers: number | null;
    let maxLocations: number | null;
    let durationDays: number | null | undefined;
    let maxAgents: number | null = null;
    if (planId) {
      // Con plan del catálogo todo sale del plan: monto, moneda, ciclo y topes.
      const orgId = await getPlansOrganizationId();
      const plan = orgId ? (await listBillingPlans(orgId)).find((p) => p.id === planId) : undefined;
      if (!plan) return { error: "No se pudo leer el plan del catálogo" };
      cents = plan.priceCents;
      currency = plan.currency || "MXN";
      billingCycle = plan.billingCycle;
      maxUsers = plan.maxUsers;
      maxLocations = plan.maxLocations;
      durationDays = plan.durationDays;
      maxAgents = plan.maxAgents;
    } else {
      const amount = str(form, "amount");
      cents = amount === "" ? null : Math.round(Number(amount) * 100);
      if (cents !== null && (!Number.isFinite(cents) || cents < 0)) return { error: "Monto inválido" };
      currency = str(form, "currency").toUpperCase() || "MXN";
      billingCycle = parseCycle(str(form, "billingCycle"));
      const num = (k: string) => {
        const raw = str(form, k);
        return raw === "" ? null : Math.floor(Number(raw));
      };
      maxUsers = num("maxUsers");
      maxLocations = num("maxLocations");
      if (maxUsers !== null && (!Number.isFinite(maxUsers) || maxUsers < 1)) return { error: "El tope de cuentas de equipo debe ser 1 o más" };
      if (maxLocations !== null && (!Number.isFinite(maxLocations) || maxLocations < 1)) return { error: "El tope de ubicaciones debe ser 1 o más" };
    }
    // Vitalicio nunca vence. Al cambiar de plan la fecha se recalcula desde hoy; si no, se respeta la que haya.
    let nextDue: string | null = null;
    if (billingCycle && billingCycle !== "vitalicio") nextDue = (!planChanged && due) || dueDateFor(billingCycle, durationDays) || null;

    const r = await updateClientBilling(id, {
      planAmountCents: cents,
      planCurrency: cents === null ? null : currency,
      billingCycle,
      nextPaymentDueAt: nextDue,
      billingNotes: str(form, "notes") || null,
      planCatalogItemId: planId || null,
    });
    if (!r.ok) return { error: r.message };
    await updateClientMaxUsers(id, maxUsers);
    await updateClientMaxLocations(id, maxLocations);
    // Al asignar un plan nuevo, los agentes de IA del cliente pasan a ser los que incluye el plan.
    if (planId && planChanged && maxAgents !== null) await updateClientMaxAgents(id, maxAgents);
    await logAudit({ organizationId: id, actor: { userId: admin.userId, email: admin.email }, action: "admin.billing.patch", entityType: "organization", entityId: id });
    refresh();
    return { ok: "Cobro guardado" };
  });
}

export async function setChannelsAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    const chosen = [...new Set(form.getAll("channels").map(String))].filter(isChannel);
    await updateClientChannels(id, chosen);
    // Sin el canal de WhatsApp no hay conexión de WhatsApp que ver: la visibilidad sigue al canal.
    await updateClientVisibility(id, { whatsappEnabled: chosen.includes("whatsapp") });
    refresh();
    return { ok: "Canales guardados" };
  });
}

export async function createMemberAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    const name = str(form, "name");
    const email = str(form, "email").toLowerCase();
    const password = String(form.get("password") ?? "");
    const role = str(form, "role") === "admin" ? "admin" : "member";
    if (!id) return { error: "Falta el cliente" };
    if (!name || !EMAIL.test(email)) return { error: "Escribe nombre y un correo válido" };
    if (password.length < 8) return { error: "La contraseña debe tener al menos 8 caracteres" };
    const r = await createClientMember(id, { name, email, password, role, ignoreLimit: str(form, "ignoreLimit") === "1" });
    if (!r.ok) return { error: r.message };
    refresh();
    return {
      ok: `Cuenta creada. Entra con ${email}.`,
      credentials: { business: str(form, "businessName") || "tu cuenta", user: email, password, url: getEnv().APP_BASE_URL },
    };
  });
}

export async function updateMemberAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    const userId = str(form, "userId");
    if (!id || !userId) return { error: "Falta la cuenta" };
    const patch: { email?: string; disabled?: boolean } = {};
    if (form.has("email")) {
      const email = str(form, "email").toLowerCase();
      if (!EMAIL.test(email)) return { error: "Escribe un correo válido" };
      patch.email = email;
    }
    if (form.has("disabled")) patch.disabled = str(form, "disabled") === "1";
    const r = await updateClientMember(id, userId, patch);
    if (!r.ok) return { error: r.message };
    refresh();
    return { ok: patch.disabled === undefined ? "Correo actualizado (misma contraseña)" : patch.disabled ? "Acceso desactivado" : "Acceso activado" };
  });
}

/** Quién paga la IA y la voz de este cliente. Vacío = negocio de siempre. */
export async function setClientSourcesAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    const parse = (name: string): KeySource | null | "bad" => {
      const v = str(form, name);
      if (v === "") return null;
      return isKeySource(v) ? v : "bad";
    };
    const aiSource = parse("aiSource");
    const voiceSource = parse("voiceSource");
    if (aiSource === "bad" || voiceSource === "bad") return { error: "Opción no válida" };
    await setOrgSources(id, { aiSource, voiceSource });
    refresh();
    return { ok: "Guardado" };
  });
}

export async function setClientAiKeyAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    if (str(form, "clear") === "1") {
      await clearClientAiKeyOp(admin, id);
      refresh();
      return { ok: "Key quitada: usa la de la instancia" };
    }
    const apiKey = str(form, "apiKey");
    if (!apiKey) return { error: "Pega la API key del cliente" };
    const r = await setClientAiKeyOp(admin, id, { apiKey });
    if (!r.ok) return { error: r.message };
    refresh();
    return { ok: "API key del operador guardada para este cliente" };
  });
}

export async function setClientFishKeyAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    const clear = str(form, "clear") === "1";
    const apiKey = str(form, "apiKey");
    if (!clear && (apiKey.length < 8 || apiKey.length > 300)) return { error: "Pega la API key de Fish Audio" };
    if (clear) await deleteFishApiKey(id);
    else await saveFishApiKey(id, apiKey);
    await logAudit({
      organizationId: id,
      actor: { userId: admin.userId, email: admin.email },
      action: clear ? "admin.voice_key.delete" : "admin.voice_key.put",
      entityType: "organization",
      entityId: id,
    });
    refresh();
    return { ok: clear ? "Key de Fish Audio quitada" : "API key de Fish Audio guardada para este cliente" };
  });
}

/** ID de la voz y modelo de Fish Audio del cliente. Vacío = sin elegir. */
export async function setFishVoiceAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    const voice = str(form, "fishVoiceId");
    const model = str(form, "fishModel");
    if (voice.length > 200) return { error: "El ID de la voz es demasiado largo" };
    if (model && !(FISH_MODELS as readonly string[]).includes(model)) return { error: "Modelo de voz no válido" };
    const saved = await saveAudioSettings(id, {
      fishVoiceId: voice || null,
      fishModel: (model || null) as (typeof FISH_MODELS)[number] | null,
    });
    if (!saved) return { error: "No se encontró el perfil del agente de este cliente" };
    await logAudit({ organizationId: id, actor: { userId: admin.userId }, action: "voice.settings_changed", entityType: "organization", entityId: id, metadata: { fields: ["fishVoiceId", "fishModel"] } });
    refresh();
    return { ok: "Voz guardada" };
  });
}

function parseMultiplier(form: FormData): { id: string; m: number } | { error: string } {
  const id = str(form, "id");
  const m = Number(str(form, "multiplier").replace(",", "."));
  if (!id) return { error: "Falta el cliente" };
  if (!Number.isFinite(m) || m < 1) return { error: "El multiplicador no puede ser menor a 1 (1 = al costo)" };
  if (m > 50) return { error: "El multiplicador máximo es 50" };
  return { id, m };
}

export async function setAiMultiplierAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const p = parseMultiplier(form);
    if ("error" in p) return { error: p.error };
    await updateClientAiCostMultiplier(p.id, p.m);
    refresh();
    return { ok: `Multiplicador guardado: x${p.m}` };
  });
}

export async function setVoiceMultiplierAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const p = parseMultiplier(form);
    if ("error" in p) return { error: p.error };
    await updateClientVoiceCostMultiplier(p.id, p.m);
    refresh();
    return { ok: `Multiplicador de voz guardado: x${p.m}` };
  });
}

export async function setBusinessTypeAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    const businessType = str(form, "businessType");
    const r = await setClientBusinessTypeOp(admin, id, businessType || null);
    if (!r.ok) return { error: r.message };
    refresh();
    if (!businessType) return { ok: "Giro quitado (genérico)" };
    return { ok: r.agentSeeded ? "Giro guardado. Su agente nuevo ya arrancó con la base del giro." : "Giro guardado." };
  });
}

export async function setMaxAgentsAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    const n = Math.floor(Number(str(form, "maxAgents")));
    if (!Number.isFinite(n) || n < 1) return { error: "Debe tener al menos 1 agente" };
    if (n > 50) return { error: "El máximo es 50 agentes" };
    await updateClientMaxAgents(id, n);
    refresh();
    return { ok: `Listo: hasta ${n} agente${n === 1 ? "" : "s"}` };
  });
}

export async function setMaxLocationsAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    const raw = str(form, "maxLocations");
    let max: number | null = null;
    if (raw !== "") {
      max = Math.floor(Number(raw));
      if (!Number.isFinite(max) || max < 1) return { error: "Debe permitir al menos 1 ubicación (o déjalo vacío para sin límite)" };
      if (max > 500) return { error: "El máximo es 500 ubicaciones" };
    }
    await updateClientMaxLocations(id, max);
    refresh();
    return { ok: max === null ? "Listo: sin límite de ubicaciones" : `Listo: hasta ${max} ubicación${max === 1 ? "" : "es"}` };
  });
}

export async function setVisibilityAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    await updateClientVisibility(id, { aiSettingsEnabled: str(form, "ai") === "1" });
    refresh();
    return { ok: "Visibilidad guardada" };
  });
}

/** Planes que ve este cliente al pagar en línea: los generales o una selección propia. */
export async function setClientPlansAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el cliente" };
    if (str(form, "mode") !== "custom") {
      await clearClientPlans(id);
      refresh();
      return { ok: "Listo: ve los planes generales" };
    }
    const orgId = await getPlansOrganizationId();
    const valid = new Set((orgId ? await listBillingPlans(orgId) : []).map((p) => p.id));
    const ids = form.getAll("plan").map(String).filter((x) => valid.has(x));
    await saveClientPlans(id, ids);
    refresh();
    return { ok: ids.length ? `Listo: ve ${ids.length} plan${ids.length === 1 ? "" : "es"} elegido${ids.length === 1 ? "" : "s"}` : "Listo: no verá planes para pagar" };
  });
}

/** Elimina a un cliente suspendido. El nombre exacto es la última de tres confirmaciones. */
export async function deleteClientAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const id = str(form, "id");
    const confirmName = str(form, "confirmName");
    if (!id) return { error: "Falta el cliente" };
    if (!confirmName) return { error: "Escribe el nombre del negocio para confirmar" };
    const r = await deleteClientOrganization(id, confirmName);
    if (!r.ok) return { error: r.message };
    console.warn(`[admin] ${admin.email} eliminó al cliente ${id}`);
    refresh();
    return { ok: "Cliente eliminado" };
  });
}

/* ───────────── Planes ───────────── */

function planInput(form: FormData) {
  const name = str(form, "name");
  const price = Number(str(form, "price"));
  if (!name) return { error: "Ponle nombre al plan" } as const;
  if (!Number.isFinite(price) || price < 0) return { error: "Precio inválido" } as const;
  const num = (k: string) => {
    const v = str(form, k);
    return v === "" ? null : Math.floor(Number(v));
  };
  const maxUsers = num("maxUsers");
  const maxLocations = num("maxLocations");
  const billingCycle = parseCycle(str(form, "billingCycle"));
  const durationDays = billingCycle === "dias" ? num("durationDays") : null;
  if (billingCycle === "dias" && !(durationDays !== null && durationDays >= 1 && durationDays <= 3650)) return { error: "Indica cuántos días dura el plan (de 1 a 3650)" } as const;
  if (name.length > 80) return { error: "El nombre del plan admite hasta 80 caracteres" } as const;
  if (str(form, "description").length > 500) return { error: "La descripción admite hasta 500 caracteres" } as const;
  if ((maxUsers !== null && !(maxUsers >= 1)) || (maxLocations !== null && !(maxLocations >= 1))) return { error: "Los topes deben ser 1 o más (o déjalos vacíos para sin límite)" } as const;
  const maxAgents = num("maxAgents") ?? 1;
  if (!(maxAgents >= 1 && maxAgents <= 50)) return { error: "Los agentes de IA del plan van de 1 a 50" } as const;
  return {
    data: {
      name,
      description: str(form, "description") || null,
      priceCents: Math.round(price * 100),
      currency: str(form, "currency").toUpperCase() || "MXN",
      billingCycle,
      durationDays,
      maxUsers,
      maxLocations,
      maxAgents,
    },
  } as const;
}

export async function savePlanAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const p = planInput(form);
    if ("error" in p) return { error: p.error };
    const orgId = await getPlansOrganizationId();
    if (!orgId) return { error: "El súper-admin no pertenece a ninguna organización" };
    const id = str(form, "id");
    const before = id ? (await listBillingPlans(orgId)).find((x) => x.id === id) : undefined;
    if (id) {
      if (!(await updateBillingPlan(orgId, id, p.data))) return { error: "Ese plan no existe" };
      // Lo que el plan incluye lo heredan los clientes que ya lo tienen, salvo un tope puesto a mano.
      const clients = (await listClientOrganizations()).filter((c) => c.planCatalogItemId === id);
      for (const c of clients) {
        if (before && before.maxAgents !== p.data.maxAgents) await updateClientMaxAgents(c.id, p.data.maxAgents);
        if (p.data.maxLocations !== null && c.maxLocations !== p.data.maxLocations && (c.maxLocations == null || c.maxLocations === before?.maxLocations)) {
          await updateClientMaxLocations(c.id, p.data.maxLocations);
        }
      }
    } else {
      await createBillingPlan(orgId, p.data);
    }
    refresh();
    return { ok: id ? "Plan actualizado" : "Plan creado" };
  });
}

/** Aplica a TODOS los clientes de un plan sus topes actuales (cuentas, ubicaciones y agentes), sin tocar cobro ni fechas. */
export async function syncPlanClientsAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el plan" };
    const orgId = await getPlansOrganizationId();
    const plan = orgId ? (await listBillingPlans(orgId)).find((p) => p.id === id) : undefined;
    if (!plan) return { error: "No se encontró el plan" };
    const mine = (await listClientOrganizations()).filter((c) => c.planCatalogItemId === id);
    for (const c of mine) {
      await updateClientMaxUsers(c.id, plan.maxUsers);
      await updateClientMaxLocations(c.id, plan.maxLocations);
      await updateClientMaxAgents(c.id, plan.maxAgents);
    }
    refresh();
    return { ok: `Listo: ${mine.length} cliente${mine.length === 1 ? "" : "s"} con los topes del plan` };
  });
}

export async function deletePlanAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const id = str(form, "id");
    if (!id) return { error: "Falta el plan" };
    const orgId = await getPlansOrganizationId();
    if (!orgId || !(await deleteBillingPlan(orgId, id))) return { error: "Ese plan no existe" };
    refresh();
    return { ok: "Plan eliminado" };
  });
}

/* ───────────── Formato de pago (Stripe) y contabilidad ───────────── */

export async function saveStripeKeyAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const key = str(form, "key");
    if (!isStripeKey(key)) return { error: "Pega una llave secreta de Stripe (empieza con sk_live_ o sk_test_; también sirve una restringida rk_)" };
    const bad = await verifyStripeKey(key);
    if (bad) return { error: bad };
    await saveStripeKey(key);
    refresh();
    return { ok: key.includes("_live_") ? "Stripe conectado en modo producción" : "Stripe conectado en modo de prueba" };
  });
}

export async function saveWebhookSecretAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const s = str(form, "secret");
    if (!isWebhookSecret(s)) return { error: "El secreto del webhook empieza con whsec_" };
    await saveWebhookSecret(s);
    refresh();
    return { ok: "Webhook guardado" };
  });
}

export async function saveEnabledPlansAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    await saveEnabledPlans(form.getAll("plan").map(String).filter(Boolean));
    refresh();
    return { ok: "Planes guardados" };
  });
}

export async function disconnectStripeAction(): Promise<ClientResult> {
  return guarded(async () => {
    await disconnectStripe();
    refresh();
    return { ok: "Stripe desconectado" };
  });
}

/** Quita un pago de Contabilidad (pensado para pagos de prueba). No reembolsa ni cambia el plan del cliente. */
export async function deleteStripePaymentAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const ref = str(form, "ref");
    if (!ref) return { error: "Falta el pago a eliminar" };
    if (!(await hideStripePayment(ref))) return { error: "Ese pago ya no existe" };
    refresh();
    return { ok: "Pago eliminado" };
  });
}

/** Marca o desmarca que un cliente ya pagó el consumo de IA de un mes. */
export async function toggleAiPaidAction(form: FormData): Promise<void> {
  const r = await guarded(async () => {
    await toggleAiPaid(str(form, "org"), str(form, "month"), str(form, "paid") === "1");
    refresh();
    return { ok: "Guardado" };
  });
  if (r?.error) throw new Error(r.error);
}

/* ───────────── Solicitudes de alta y prueba ───────────── */

export async function approveSignupAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const res = await approveSignupRequest(str(form, "id"), admin.email);
    if (!res.ok) return { error: res.message };
    refresh();
    return {
      ok: res.emailed ? "Aprobada. Se envió el enlace de activación por correo." : "Aprobada. Copia el enlace y mándalo a la persona (solo se muestra ahora).",
      activationUrl: res.activationUrl,
    };
  });
}

export async function rejectSignupAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async (admin) => {
    const reason = str(form, "reason").slice(0, 500) || null;
    const res = await rejectSignupRequest(str(form, "id"), admin.email, reason);
    if (!res.ok) return { error: "Esta solicitud ya no se puede rechazar" };
    refresh();
    return { ok: "Solicitud rechazada" };
  });
}

export async function saveTrialDaysAction(_: ClientResult, form: FormData): Promise<ClientResult> {
  return guarded(async () => {
    const days = Math.floor(Number(str(form, "days")));
    if (!Number.isFinite(days) || days < 1 || days > 90) return { error: "Los días de prueba van de 1 a 90" };
    await saveTrialConfig({ days });
    refresh();
    return { ok: `Listo: ${days} día${days === 1 ? "" : "s"} de prueba para las cuentas nuevas` };
  });
}

