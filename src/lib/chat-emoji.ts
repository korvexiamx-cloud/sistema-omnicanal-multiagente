/**
 * Emojis y stickers del chat de equipo. Todo local (sin servicios externos) y solo del chat interno: nada de esto
 * llega a un cliente ni pasa por el agente de IA.
 */

export const EMOJI_GROUPS: { id: string; label: string; icon: string; emojis: string[] }[] = [
  {
    id: "caras",
    label: "Caras",
    icon: "😀",
    emojis: "😀 😃 😄 😁 😆 😅 😂 🤣 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 🤗 🤔 🤨 😐 😑 😶 🙄 😏 😬 😮 😯 😲 😴 🤤 😌 😔 😪 🤒 🤕 🤢 🤧 🥵 🥶 😵 🤯 🤠 🥳 😎 🤓 😕 😟 🙁 😮‍💨 😢 😭 😤 😠 😡 🤬 😱 😨 😰 😓 🥺".split(" "),
  },
  {
    id: "gestos",
    label: "Gestos",
    icon: "👍",
    emojis: "👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🖐️ 👋 🤚 🙌 👏 🤝 🙏 💪 ✍️ 🫶 🫡 🤷 🤦 🙋 💁 🙆 🙅 🫠".split(" "),
  },
  {
    id: "trabajo",
    label: "Trabajo",
    icon: "💼",
    emojis: "💼 📅 🗓️ 📋 📝 ✅ ☑️ ❌ ⚠️ ❗ ❓ ⏰ ⏳ 📞 📱 💬 📧 📎 📌 📍 🔔 🔕 💡 🔍 📈 📉 📊 💰 💵 💳 🧾 🧑‍💻 🖥️ 🏢 🏠 🚗 📦 🎯 🏆 🥇 🎉 🎊 🎁 ⭐ 🌟 ✨ 🔥 💯 🚀".split(" "),
  },
  {
    id: "corazones",
    label: "Ánimo",
    icon: "❤️",
    emojis: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 ❣️ 💕 💞 💖 💗 💘 🌈 ☀️ 🌤️ ⛅ 🌧️ ⚡ ❄️ 🌸 🌹 🌻 🍀 🌴 🐶 🐱 🐻 🦷 ☕ 🍕 🍔 🌮 🍺 🍰 🍎".split(" "),
  },
];

type Sticker = { id: string; emoji: string; text: string; bg: string };

/** Stickers: tarjeta grande con un emoji y una frase corta, pensados para el trabajo diario del equipo. */
export const STICKERS: Sticker[] = [
  { id: "gracias", emoji: "🙏", text: "¡Gracias!", bg: "bg-amber-100 text-amber-900" },
  { id: "va", emoji: "👍", text: "¡Va!", bg: "bg-emerald-100 text-emerald-900" },
  { id: "listo", emoji: "✅", text: "¡Listo!", bg: "bg-green-100 text-green-900" },
  { id: "enseguida", emoji: "🏃", text: "Voy en seguida", bg: "bg-sky-100 text-sky-900" },
  { id: "buen-trabajo", emoji: "👏", text: "¡Buen trabajo!", bg: "bg-fuchsia-100 text-fuchsia-900" },
  { id: "felicidades", emoji: "🎉", text: "¡Felicidades!", bg: "bg-pink-100 text-pink-900" },
  { id: "venta", emoji: "💰", text: "¡Venta cerrada!", bg: "bg-yellow-100 text-yellow-900" },
  { id: "cafe", emoji: "☕", text: "¿Un café?", bg: "bg-orange-100 text-orange-900" },
  { id: "ayuda", emoji: "🆘", text: "Necesito ayuda", bg: "bg-red-100 text-red-900" },
  { id: "pendiente", emoji: "⏳", text: "En proceso…", bg: "bg-slate-100 text-slate-900" },
  { id: "ok", emoji: "👌", text: "Todo en orden", bg: "bg-teal-100 text-teal-900" },
  { id: "idea", emoji: "💡", text: "¡Tengo una idea!", bg: "bg-lime-100 text-lime-900" },
  { id: "fuego", emoji: "🔥", text: "¡Está en llamas!", bg: "bg-rose-100 text-rose-900" },
  { id: "animo", emoji: "💪", text: "¡Ánimo equipo!", bg: "bg-indigo-100 text-indigo-900" },
  { id: "descanso", emoji: "😴", text: "A descansar", bg: "bg-violet-100 text-violet-900" },
  { id: "saludo", emoji: "👋", text: "¡Hola equipo!", bg: "bg-cyan-100 text-cyan-900" },
];

const STICKER_RE = /^:sticker:([a-z0-9-]{1,30}):$/;

/** El cuerpo con el que se guarda un sticker. */
export function stickerBody(id: string): string {
  return `:sticker:${id}:`;
}

/** El sticker de un mensaje, si el mensaje ES un sticker (y existe en el catálogo). */
export function parseSticker(body: string): Sticker | null {
  const m = STICKER_RE.exec(body.trim());
  return m ? (STICKERS.find((s) => s.id === m[1]) ?? null) : null;
}

/** Hasta 3 emojis solos (sin texto): se pintan grandes, como en cualquier mensajero. */
const ONLY_EMOJI_RE = /^(?:\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u;
export function isBigEmoji(body: string): boolean {
  const t = body.trim();
  return t.length > 0 && t.length <= 24 && ONLY_EMOJI_RE.test(t);
}

/** Texto corto para la lista de chats y avisos (un sticker se ve como «🙏 ¡Gracias!»). */
export function previewBody(body: string): string {
  const s = parseSticker(body);
  return s ? `${s.emoji} ${s.text}` : body;
}
