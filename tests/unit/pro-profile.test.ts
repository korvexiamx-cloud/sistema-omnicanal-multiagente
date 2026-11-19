import { describe, expect, it } from "vitest";
import {
  DEFAULT_LABELS,
  buildCardFields,
  parseProProfileConfig,
  previewCard,
  profilePatchSchema,
  resolveLabels,
  type ProfileSource,
} from "@/lib/pro-profile";

const base: ProfileSource = {
  name: "Ana Pérez",
  photoUrl: null,
  publicName: null,
  title: "Directora",
  specialty: "Área comercial",
  yearsExperience: null,
  credentials: null,
  bio: "Acompaña a cada cliente.",
  bioLong: null,
  languages: [],
  links: [],
  serviceItemIds: [],
  hiddenFields: [],
  showToClients: true,
  gallery: [],
};

describe("buildCardFields", () => {
  it("no muestra nada con el interruptor apagado", () => {
    expect(buildCardFields({ ...base, showToClients: false }, {})).toEqual([]);
  });

  it("solo incluye lo lleno y jamás inventa lo vacío", () => {
    const keys = buildCardFields(base, {}).map((f) => f.key);
    expect(keys).toEqual(["publicName", "title", "specialty", "bio"]);
    expect(keys).not.toContain("credentials");
    expect(keys).not.toContain("yearsExperience");
  });

  it("respeta los datos ocultos uno por uno", () => {
    const keys = buildCardFields({ ...base, hiddenFields: ["bio", "title"] }, {}).map((f) => f.key);
    expect(keys).toEqual(["publicName", "specialty"]);
  });

  it("usa el nombre público si existe y las etiquetas del negocio", () => {
    const f = buildCardFields({ ...base, publicName: "Dra. Ana" }, { labels: { specialty: "Especialidad" } });
    expect(f[0]?.value).toBe("Dra. Ana");
    expect(f.find((x) => x.key === "specialty")?.label).toBe("Especialidad");
  });

  it("une idiomas, servicios y enlaces", () => {
    const f = buildCardFields(
      { ...base, languages: ["Español", "Inglés"], links: [{ label: "Web", url: "https://x.mx" }] },
      {},
      ["Corte", "Color"]
    );
    expect(f.find((x) => x.key === "languages")?.value).toBe("Español, Inglés");
    expect(f.find((x) => x.key === "services")?.value).toBe("Corte, Color");
    expect(f.find((x) => x.key === "links")?.value).toBe("Web: https://x.mx");
  });
});

describe("configuración del negocio", () => {
  it("los valores por defecto son neutros", () => {
    expect(resolveLabels({}).specialty).toBe("Área");
    expect(resolveLabels({}).credentials).toBe("Certificaciones");
    expect(resolveLabels({ labels: { credentials: "Cédula" } }).credentials).toBe("Cédula");
    expect(DEFAULT_LABELS.title).toBe("Cargo");
  });

  it("una configuración corrupta cae a vacía", () => {
    expect(parseProProfileConfig({ roleName: 5 })).toEqual({});
    expect(parseProProfileConfig(null)).toEqual({});
  });
});

describe("profilePatchSchema", () => {
  it("rechaza enlaces que no son https y años absurdos", () => {
    expect(profilePatchSchema.safeParse({ links: [{ label: "x", url: "javascript:alert(1)" }] }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ links: [{ label: "x", url: "http://a.mx" }] }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ yearsExperience: 200 }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ links: [{ label: "Web", url: "https://a.mx" }], yearsExperience: 5 }).success).toBe(true);
  });
});

describe("previewCard (vista previa de Mi perfil)", () => {
  const WA = { maxTextBytes: null, outboundMedia: true };
  const PHOTO = "data:image/jpeg;base64,AAAA";

  it("arma lo mismo que el envío y lo muestra aunque el perfil esté oculto a clientes", () => {
    const r = previewCard({ ...base, showToClients: false }, {}, ["Consulta"], WA);
    expect(r.empty).toBe(false);
    expect(r.text).toContain("Ana Pérez");
    expect(r.text).toContain("Servicios: Consulta");
    expect(r.text).toContain("Acompaña a cada cliente.");
  });

  it("la foto sale solo en canales que mandan archivos y si es una imagen guardada", () => {
    expect(previewCard({ ...base, photoUrl: PHOTO }, {}, [], WA).photoUrl).toBe(PHOTO);
    const noMedia = previewCard({ ...base, photoUrl: PHOTO }, {}, [], { maxTextBytes: null, outboundMedia: false });
    expect(noMedia.photoUrl).toBeNull();
    expect(noMedia.photoDropped).toBe(true);
    expect(previewCard({ ...base, photoUrl: "https://x.mx/a.jpg" }, {}, [], WA).photoUrl).toBeNull();
  });

  it("avisa cuando el canal lo acorta", () => {
    const long = { ...base, bio: "palabra ".repeat(300) };
    const r = previewCard(long, {}, [], { maxTextBytes: 200, outboundMedia: true });
    expect(r.trimmed).toBe(true);
    expect(new TextEncoder().encode(r.text).length).toBeLessThanOrEqual(200);
    expect(previewCard(long, {}, [], WA).trimmed).toBe(false);
  });
});
