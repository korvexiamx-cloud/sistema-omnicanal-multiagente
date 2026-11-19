import { describe, expect, it } from "vitest";
import { SEASONS, seasonForDate, seasonFromParam, thirdSundayOfJune } from "@/lib/seasons";

// Mediodía UTC cae el mismo día en Mexicali (UTC-7/-8).
const on = (iso: string) => seasonForDate(new Date(`${iso}T19:00:00Z`)).id;

describe("seasonForDate", () => {
  it.each([
    ["2026-10-04", "normal"],
    ["2026-10-14", "normal"],
    ["2026-10-15", "halloween"],
    ["2026-10-31", "halloween"],
    ["2026-11-01", "dia-de-muertos"],
    ["2026-11-03", "dia-de-muertos"],
    ["2026-11-04", "normal"],
    ["2026-11-30", "normal"],
    ["2026-09-21", "normal"],
    ["2026-09-22", "otono"],
    ["2026-09-26", "otono"],
    ["2026-09-27", "normal"],
    ["2026-12-01", "navidad"],
    ["2026-12-27", "navidad"],
    ["2026-12-28", "ano-nuevo"],
    ["2027-01-03", "ano-nuevo"],
    ["2027-01-04", "navidad"],
    ["2027-01-06", "navidad"],
    ["2027-01-07", "normal"],
    ["2027-02-14", "san-valentin"],
    ["2027-02-16", "normal"],
    ["2027-03-18", "normal"],
    ["2027-03-19", "primavera"],
    ["2027-03-23", "primavera"],
    ["2027-03-24", "normal"],
    ["2027-04-10", "normal"],
    ["2027-04-30", "dia-del-nino"],
    ["2027-05-10", "dia-de-las-madres"],
    ["2027-06-24", "verano"],
    ["2027-06-26", "normal"],
    ["2027-07-20", "normal"],
    ["2027-09-15", "independencia"],
  ])("%s → %s", (iso, id) => expect(on(iso)).toBe(id));

  it("Día del Padre: semana hasta el tercer domingo de junio", () => {
    expect(thirdSundayOfJune(2026)).toBe(21);
    expect(thirdSundayOfJune(2027)).toBe(20);
    expect(on("2026-06-15")).toBe("dia-del-padre");
    expect(on("2026-06-21")).toBe("dia-del-padre");
    expect(on("2026-06-14")).toBe("normal");
    expect(on("2026-06-22")).toBe("verano"); // Verano arranca el 21; ese día gana Día del Padre
  });

  it("usa el día de Mexicali, no el de UTC", () => {
    // 1 nov 03:00 UTC = 31 oct 20:00 en Mexicali → todavía Halloween.
    expect(seasonForDate(new Date("2026-11-01T03:00:00Z")).id).toBe("halloween");
  });

  it("hay 12 temporadas y sus ids son únicos", () => {
    expect(SEASONS).toHaveLength(12);
    expect(new Set(SEASONS.map((s) => s.id)).size).toBe(12);
  });
});

describe("seasonFromParam", () => {
  it("acepta ids válidos y 'normal'; ignora lo demás", () => {
    expect(seasonFromParam("navidad")?.id).toBe("navidad");
    expect(seasonFromParam("normal")?.id).toBe("normal");
    expect(seasonFromParam("hackeo")).toBeNull();
    expect(seasonFromParam(null)).toBeNull();
  });
});
