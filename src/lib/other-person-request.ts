/**
 * ¿El cliente está pidiendo que lo atienda OTRA persona del equipo (sin nombrarla)?
 *
 * Sin lista de oficios: cada negocio llama distinto a su gente (asesor, especialista,
 * instructor, técnico, entrenador…). Se detecta la forma de la frase —«otra/otro + palabra»,
 * «cambiar de + palabra», «quién más», «alguien más»— y se descartan las palabras que
 * claramente NO son una persona (hora, día, fecha, cita, servicio…).
 */
const NOT_A_PERSON = new Set(
  (
    "hora horas horario horarios día dias días dia fecha fechas cita citas vez veces opción opcion opciones " +
    "servicio servicios lugar lugares sucursal sede tratamiento paquete producto plan precio pregunta duda cosa " +
    "tema idea forma manera método metodo número numero teléfono telefono correo dirección direccion " +
    "mañana manana tarde noche semana mes año ano hoy lunes martes miércoles miercoles jueves viernes sábado sabado domingo " +
    "pago link enlace"
  ).split(" ")
);

const WORD = String.raw`(\p{L}+)`;
const OTHER_NOUN = new RegExp(String.raw`(?<![\p{L}])otr[oa]s?\s+${WORD}`, "giu");
const CHANGE_NOUN = new RegExp(String.raw`(?<![\p{L}])cambi\p{L}*\s+(?:de|del|al?|el|la)\s+${WORD}`, "giu");
const FIXED: RegExp[] = [
  /(?<![\p{L}])qui[eé]n(es)?\s+m[aá]s(?![\p{L}])/iu,
  /(?<![\p{L}])con\s+qui[eé]n\s+m[aá]s(?![\p{L}])/iu,
  /(?<![\p{L}])alguien\s+m[aá]s(?![\p{L}])/iu,
  /(?<![\p{L}])atienda\s+otr[oa](?![\p{L}])/iu,
];

function hasPersonWord(text: string, re: RegExp): boolean {
  for (const m of text.matchAll(re)) {
    const word = (m[1] ?? "").toLowerCase();
    if (word && !NOT_A_PERSON.has(word)) return true;
  }
  return false;
}

export function wantsOtherPerson(text: string | null | undefined): boolean {
  const t = (text ?? "").trim();
  if (!t) return false;
  return FIXED.some((re) => re.test(t)) || hasPersonWord(t, OTHER_NOUN) || hasPersonWord(t, CHANGE_NOUN);
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** ¿El texto del cliente nombra a alguien del equipo (por nombre de pila o apellido de 3+ letras)? */
export function mentionsAnyName(text: string | null | undefined, names: string[]): boolean {
  const t = fold(text ?? "");
  if (!t) return false;
  return names.some((full) =>
    fold(full)
      .split(/\s+/)
      .filter((w) => w.length >= 3)
      .some((w) => new RegExp(`(?<![a-z])${w}(?![a-z])`).test(t))
  );
}
