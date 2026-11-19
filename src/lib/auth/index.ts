import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization, twoFactor } from "better-auth/plugins";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getOperator } from "@/lib/operator";
import { AUTH_RATE_LIMIT, checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import {
  onUserCreated,
  resolveActiveOrganizationId,
} from "@/server/auth/on-signup";
import { isPublicSignupAllowed } from "@/server/auth/registration";

/**
 * Contexto interno del proceso: permite que el alta de cuentas de equipo
 * (owner → API) atraviese el gate de registro cerrado. No es alcanzable
 * desde fuera: solo envuelve llamadas server-side.
 */
const globalForSignup = globalThis as unknown as {
  __crmInternalSignup?: AsyncLocalStorage<boolean>;
};

// En globalThis: los módulos pueden evaluarse más de una vez (una por ruta en
// dev) y todas las copias deben compartir el mismo contexto.
function internalSignupContext(): AsyncLocalStorage<boolean> {
  if (!globalForSignup.__crmInternalSignup) {
    globalForSignup.__crmInternalSignup = new AsyncLocalStorage<boolean>();
  }
  return globalForSignup.__crmInternalSignup;
}

export function runInternalSignup<T>(fn: () => Promise<T>): Promise<T> {
  return internalSignupContext().run(true, fn);
}

function isInternalSignup(): boolean {
  return internalSignupContext().getStore() === true;
}

const RATE_LIMITED_PATHS = new Set(["/sign-in/email", "/sign-up/email"]);

function createAuth() {
  const env = getEnv();
  return betterAuth({
    baseURL: env.APP_BASE_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        organization: schema.organization,
        member: schema.member,
        invitation: schema.invitation,
        twoFactor: schema.twoFactor,
      },
    }),
    // Sesión persistente: la cookie sobrevive al cierre del navegador
    // (30 días, renovada con el uso), igual que admin.example.com.
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
    },
    plugins: [
      // La app crea y administra organizaciones y miembros por su cuenta (alta con aprobación, Ajustes → Equipo);
      // el plugin solo aporta las tablas y la sesión. Por defecto expone /organization/* a cualquier usuario
      // autenticado (crear organizaciones sin aprobación, cambiar roles sin bitácora): se cierra aquí y en el hook.
      organization({ creatorRole: "owner", allowUserToCreateOrganization: false }),
      // 2FA opcional (TOTP): cada usuario lo activa desde Ajustes → Seguridad;
      // nadie queda obligado de un día a otro. Sin email/SMS involucrados
      // (Constitución II: cero terceros nuevos) — solo la app autenticadora.
      twoFactor({ issuer: getOperator().platformName }),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Ninguna ruta del plugin de organizaciones se usa desde la app: se rechazan todas (ver arriba).
        if (ctx.path.startsWith("/organization/") || ctx.path === "/organization") {
          throw new APIError("FORBIDDEN", { message: "No disponible" });
        }
        // Rate limit por IP en login/registro (FR-062): 10 / 10 min → 429.
        if (RATE_LIMITED_PATHS.has(ctx.path)) {
          const ip = clientIp(ctx.headers, "local");
          const result = checkRateLimit(`${ctx.path}:${ip}`, AUTH_RATE_LIMIT);
          if (!result.allowed) {
            throw new APIError("TOO_MANY_REQUESTS", {
              message: "Demasiados intentos; espera unos minutos",
            });
          }
        }
        // Registro público cerrado tras la primera organización (FR-060).
        if (ctx.path === "/sign-up/email") {
          if (!isInternalSignup() && !(await isPublicSignupAllowed())) {
            throw new APIError("FORBIDDEN", {
              message:
                "El registro está cerrado: esta instancia ya tiene su organización",
            });
          }
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await onUserCreated(user.id, user.name);
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const organizationId = await resolveActiveOrganizationId(
              session.userId
            );
            return {
              data: { ...session, activeOrganizationId: organizationId },
            };
          },
        },
      },
    },
  });
}

type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { __crmAuth?: Auth };

export function getAuth(): Auth {
  if (!globalForAuth.__crmAuth) globalForAuth.__crmAuth = createAuth();
  return globalForAuth.__crmAuth;
}
