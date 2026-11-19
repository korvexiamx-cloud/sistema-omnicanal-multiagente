/**
 * Zonas horarias que el negocio puede elegir en Ajustes → Agenda: México,
 * Estados Unidos y Latinoamérica. Son nombres IANA (el motor de agenda ya
 * los entiende); la lista es corta a propósito — una zona que no esté aquí se
 * agrega a mano, no se pide por texto libre.
 */

type ZoneOption = { value: string; label: string };
type ZoneGroup = { label: string; zones: ZoneOption[] };

export const TIMEZONE_GROUPS: ZoneGroup[] = [
  {
    label: "México",
    zones: [
      { value: "America/Tijuana", label: "Tijuana, Mexicali (Pacífico)" },
      { value: "America/Hermosillo", label: "Sonora (sin horario de verano)" },
      { value: "America/Mazatlan", label: "Sinaloa, Baja California Sur" },
      { value: "America/Chihuahua", label: "Chihuahua" },
      { value: "America/Ciudad_Juarez", label: "Ciudad Juárez" },
      { value: "America/Mexico_City", label: "Ciudad de México, Guadalajara" },
      { value: "America/Monterrey", label: "Monterrey" },
      { value: "America/Merida", label: "Mérida, Yucatán" },
      { value: "America/Matamoros", label: "Matamoros, Tamaulipas" },
      { value: "America/Bahia_Banderas", label: "Bahía de Banderas" },
      { value: "America/Cancun", label: "Cancún, Quintana Roo" },
    ],
  },
  {
    label: "Estados Unidos",
    zones: [
      { value: "America/New_York", label: "Este (Nueva York, Miami)" },
      { value: "America/Chicago", label: "Centro (Chicago, Houston)" },
      { value: "America/Denver", label: "Montaña (Denver)" },
      { value: "America/Phoenix", label: "Arizona (sin horario de verano)" },
      { value: "America/Los_Angeles", label: "Pacífico (Los Ángeles, Seattle)" },
      { value: "America/Anchorage", label: "Alaska" },
      { value: "Pacific/Honolulu", label: "Hawái" },
    ],
  },
  {
    label: "Latinoamérica",
    zones: [
      { value: "America/Guatemala", label: "Guatemala" },
      { value: "America/Belize", label: "Belice" },
      { value: "America/El_Salvador", label: "El Salvador" },
      { value: "America/Tegucigalpa", label: "Honduras" },
      { value: "America/Managua", label: "Nicaragua" },
      { value: "America/Costa_Rica", label: "Costa Rica" },
      { value: "America/Panama", label: "Panamá" },
      { value: "America/Havana", label: "Cuba" },
      { value: "America/Santo_Domingo", label: "República Dominicana" },
      { value: "America/Puerto_Rico", label: "Puerto Rico" },
      { value: "America/Bogota", label: "Colombia" },
      { value: "America/Caracas", label: "Venezuela" },
      { value: "America/Guayaquil", label: "Ecuador" },
      { value: "America/Lima", label: "Perú" },
      { value: "America/La_Paz", label: "Bolivia" },
      { value: "America/Asuncion", label: "Paraguay" },
      { value: "America/Santiago", label: "Chile" },
      { value: "America/Argentina/Buenos_Aires", label: "Argentina" },
      { value: "America/Montevideo", label: "Uruguay" },
      { value: "America/Sao_Paulo", label: "Brasil (Brasilia)" },
    ],
  },
];

export const ALL_TIMEZONES: string[] = TIMEZONE_GROUPS.flatMap((g) => g.zones.map((z) => z.value));
