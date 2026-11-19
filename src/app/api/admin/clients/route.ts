import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { isBusinessTypeId, isSelectableBusinessType } from "@/lib/business-types";
import { enabledVerticals, seedPrimaryAgentFromGiro, setBusinessType } from "@/server/business-type";
import {
  createClientOrganization,
  listClientOrganizations,
} from "@/server/admin/clients";

export const dynamic = "force-dynamic";

export const GET = withSuperAdmin(async () => {
  const clients = await listClientOrganizations();
  return Response.json({ clients });
});

const createSchema = z.object({
  businessName: z.string().trim().min(1).max(120),
  ownerName: z.string().trim().min(1).max(120),
  ownerEmail: z.string().trim().email(),
  ownerPassword: z.string().min(8).max(128),
  /** Giro del cliente (id de `lib/business-types.ts`); opcional. Si viene, su agente nace con la base de ese giro. */
  businessType: z.string().min(1).nullish(),
});

/** Alta de organización-cliente (súper-admin only). */
export const POST = withSuperAdmin(async (_admin, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const { businessType, ...input } = body.data;
  if (businessType && !isBusinessTypeId(businessType)) return apiError(422, "invalid_business_type", "Ese giro no existe");
  // Un cliente nuevo solo puede nacer con uno de los 10 giros principales.
  if (businessType && !isSelectableBusinessType(businessType, enabledVerticals())) {
    return apiError(422, "business_type_unavailable", "Ese giro ya no se ofrece: elige uno de los 10 principales");
  }
  const result = await createClientOrganization(input);
  if (!result.ok) {
    const status = result.code === "duplicate_email" ? 409 : 422;
    return apiError(status, result.code, result.message);
  }

  if (businessType) {
    await setBusinessType(result.organizationId, businessType);
    await seedPrimaryAgentFromGiro(result.organizationId, businessType);
  }

  return Response.json(
    { ok: true, organizationId: result.organizationId },
    { status: 201 }
  );
});
