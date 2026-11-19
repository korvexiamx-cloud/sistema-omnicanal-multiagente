import { describe, expect, it } from "vitest";
import { MAX_BLOCK_DAYS, addIsoDays, wholeDaysBetween } from "@/lib/time/block-days";

const TZ = "America/Tijuana";

describe("bloqueo de días completos", () => {
  it("un día = 1440 min de 00:00 a 00:00 locales", () => {
    const d = wholeDaysBetween("2026-10-07", "2026-10-07", TZ)!;
    expect(d).toHaveLength(1);
    expect(d[0]!.minutes).toBe(1440);
    // 00:00 en Tijuana (UTC-7 en octubre) = 07:00 UTC.
    expect(d[0]!.startUtc).toBe("2026-10-07T07:00:00.000Z");
  });
  it("un rango incluye ambos extremos y cruza meses", () => {
    const d = wholeDaysBetween("2026-10-30", "2026-11-02", TZ)!;
    expect(d.map((x) => x.day)).toEqual(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
  });
  it("el día que cambia la hora dura 1500 (otoño) o 1380 (primavera) min", () => {
    const fall = wholeDaysBetween("2026-11-01", "2026-11-01", TZ)!;
    expect(fall[0]!.minutes).toBe(1500);
    const spring = wholeDaysBetween("2026-03-08", "2026-03-08", TZ)!;
    expect(spring[0]!.minutes).toBe(1380);
  });
  it("rechaza rangos al revés, mal formados o de más de un año", () => {
    expect(wholeDaysBetween("2026-10-08", "2026-10-07", TZ)).toBeNull();
    expect(wholeDaysBetween("hoy", "2026-10-07", TZ)).toBeNull();
    expect(wholeDaysBetween("2026-01-01", "2027-12-31", TZ)).toBeNull();
    expect(wholeDaysBetween("2026-01-01", addIsoDays("2026-01-01", MAX_BLOCK_DAYS - 1), TZ)).toHaveLength(MAX_BLOCK_DAYS);
  });
  it("addIsoDays cruza fin de mes y de año", () => {
    expect(addIsoDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addIsoDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});
