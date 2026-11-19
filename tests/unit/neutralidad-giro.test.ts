import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Neutralidad del núcleo. Los giros, sus utilidades y las secciones del catálogo son módulos OPCIONALES y aislados:
 *  - solo viven en registros de datos (`catalog-kinds.ts`, `business-types*.ts`, `utility-tools.ts`);
 *  - el núcleo (agente, pipeline, prompts, bandeja, agenda, leads, seguimientos…) NO los importa ni conoce un giro.
 * Si esta prueba falla, no la «arregles» agregando archivos a las listas: saca el vocabulario/import del núcleo.
 */

const ROOT = join(__dirname, "..", "..");
const SRC = join(ROOT, "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}
const files = walk(SRC).map((p) => ({ rel: relative(ROOT, p).replace(/\\/g, "/"), text: readFileSync(p, "utf8") }));

/** Registros de giro y todo lo que los usa de forma genérica (lista explícita y cerrada). */
const GIRO_REGISTRY_USERS = new Set([
  // registros
  "src/lib/business-types.ts",
  "src/lib/business-types-extra.ts",
  "src/lib/business-types-plus.ts",
  "src/lib/business-type-kit.ts",
  "src/lib/utility-tools.ts",
  // plantillas de partida del agente por giro (registro; se aplican SOLO por acción explícita del cliente)
  "src/lib/giro-agent-templates.ts",
  // consumidores genéricos (itera el registro; nunca `if (giro === …)`)
  "src/server/business-type.ts",
  "src/app/api/settings/business-type/route.ts",
  // el administrador fija el giro de cada cliente (selector + ruta); itera el registro, nunca `if (giro === …)`
  "src/app/api/admin/clients/route.ts",
  // el panel de administración integrado: UN módulo (ops.ts) lista los giros y los fija; rutas y pantallas lo usan
  "src/server/admin/ops.ts",
  "src/components/nav-config.ts",
  // el layout solo lee el giro (NULL = nada) para pintar el menú; no decide nada por giro
  "src/app/(app)/layout.tsx",
  "src/app/(app)/utilidades/layout.tsx",
  "src/app/(app)/utilidades/page.tsx",
  "src/app/(app)/utilidades/[id]/page.tsx",
  "src/components/utilidades/utility-tool.tsx",
  // «Base por giro»: el selector al crear un agente y la ruta que crea el agente con esa base. Son los ÚNICOS que usan
  // las plantillas; el agente, el pipeline y los prompts no las conocen.
  "src/components/agent/agent-workspace.tsx",
  "src/app/api/agents/route.ts",
]);

const GIRO_IMPORT = /from\s+["']@\/(?:lib\/(?:business-types(?:-extra)?|business-type-kit|utility-tools|giro-agent-templates)|server\/business-type)["']/;

/** Vocabulario propio de un giro: solo puede aparecer en los registros y en el editor de su campo especial. */
const GIRO_WORDS = /odontogra|odontolog|ferreter[ií]a|veterinari|barber[ií]a|florer[ií]a|tintorer[ií]a|historia cl[ií]nica|historial cl[ií]nico/i;
const GIRO_WORDS_ALLOWED = new Set([
  ...GIRO_REGISTRY_USERS,
  // campo «odontograma» del motor de Informes (tipo de campo, opt-in por formato) y su editor
  "src/lib/odontogram.ts",
  "src/components/informes/odontogram.tsx",
  "src/components/informes/entry-form.tsx",
  "src/lib/report-forms.ts",
  // traducciones de la interfaz (texto de los registros)
  "src/lib/i18n-dict-en.ts",
  // catálogo: etiquetas de las secciones «formas de vender» (registro único)
  "src/lib/catalog-kinds.ts",
  // lealtad: diseño de arranque de la tarjeta por giro (registro único; sin giro = genérico; no lo importa el núcleo)
  "src/lib/loyalty-themes.ts",
]);

describe("neutralidad del núcleo de giro", () => {
  it("ningún archivo fuera de la lista explícita importa los registros de giro", () => {
    const offenders = files.filter((f) => GIRO_IMPORT.test(f.text) && !GIRO_REGISTRY_USERS.has(f.rel)).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("agente, pipeline, prompts, bandeja, agenda, leads y seguimientos no conocen giros ni utilidades", () => {
    const core = files.filter((f) =>
      /^src\/(server\/(ai|inbox|agenda|leads|staff|lab|catalog|kb|handoffs|payments|consultations)\/|lib\/(ai\/|prompt-sections|agent-))/.test(f.rel)
    );
    expect(core.length).toBeGreaterThan(50);
    for (const f of core) {
      expect(GIRO_IMPORT.test(f.text), f.rel).toBe(false);
      expect(/businessType|business_type|utilitiesFor|BUSINESS_TYPES/.test(f.text), f.rel).toBe(false);
    }
  });

  it("no hay vocabulario de un giro fuera de los registros y del campo especial de Informes", () => {
    const offenders = files.filter((f) => GIRO_WORDS.test(f.text) && !GIRO_WORDS_ALLOWED.has(f.rel)).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("el giro no pre-llena al agente por su cuenta: solo el botón del cliente, «Nuevo agente» y el alta del administrador", () => {
    // Elegir un giro (Negocio → Marca) no trae valores de partida de prompt.
    const kit = files.find((f) => f.rel === "src/lib/business-type-kit.ts")!;
    expect(/agentDefaults|AgentDefaults|noHacer|objetivoPrincipal/.test(kit.text)).toBe(false);
    // Las plantillas del agente solo las importan el botón, la ruta que crea agentes y el llenado del administrador.
    const users = files
      .filter((f) => /from\s+["']@\/lib\/giro-agent-templates["']/.test(f.text))
      .map((f) => f.rel)
      .sort();
    expect(users).toEqual([
      "src/app/api/agents/route.ts",
      "src/server/business-type.ts",
    ]);
    // Llenar al agente principal de un cliente NUEVO solo lo dispara el administrador (alta o fijar el giro).
    const seeders = files
      .filter((f) => /seedPrimaryAgentFromGiro\(/.test(f.text) && f.rel !== "src/server/business-type.ts")
      .map((f) => f.rel)
      .sort();
    expect(seeders).toEqual(["src/app/api/admin/clients/route.ts", "src/server/admin/ops.ts"]);
  });

  it("el núcleo no importa módulos: solo el runtime conoce el registro src/modules", () => {
    const IMPORTA_MODULOS = /from\s+["']@\/modules(?:\/|["'])/;
    const offenders = files
      .filter((f) => IMPORTA_MODULOS.test(f.text) && !f.rel.startsWith("src/modules/") && f.rel !== "src/server/modules/runtime.ts")
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("los módulos no se importan entre sí (cada uno se apaga sin afectar a otro)", () => {
    for (const f of files.filter((x) => /^src\/modules\/[^/]+\//.test(x.rel))) {
      const own = f.rel.split("/")[2]!;
      const others = [...f.text.matchAll(/from\s+["']@\/modules\/([^/"']+)/g)]
        .map((m) => m[1])
        .filter((m) => m !== own && m !== "types");
      expect(others, f.rel).toEqual([]);
    }
  });

  it("el menú sin giro es exactamente el de siempre (la sección Utilidades es opt-in)", async () => {
    const { navSections, NAV_SECTIONS } = await import("@/components/nav-config");
    expect(navSections(null)).toBe(NAV_SECTIONS);
    expect(NAV_SECTIONS.some((s) => s.id === "utilidades")).toBe(false);
  });
});
