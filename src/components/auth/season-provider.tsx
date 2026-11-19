"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { NORMAL_SEASON, SEASONS, seasonFromParam, type Season } from "@/lib/seasons";

const SeasonContext = createContext<Season>(NORMAL_SEASON);

export const useSeason = () => useContext(SeasonContext);

/**
 * Temporada vigente del login. El servidor decide por la fecha (`initial`);
 * `?tema=halloween` en la URL la fuerza para probar antes de que llegue.
 */
export function SeasonProvider({ initial, children }: { initial: Season["id"]; children: React.ReactNode }) {
  const [season, setSeason] = useState<Season>(
    () => SEASONS.find((s) => s.id === initial) ?? NORMAL_SEASON
  );

  useEffect(() => {
    const forced = seasonFromParam(new URLSearchParams(window.location.search).get("tema"));
    if (forced) setSeason(forced);
  }, []);

  return <SeasonContext.Provider value={season}>{children}</SeasonContext.Provider>;
}
