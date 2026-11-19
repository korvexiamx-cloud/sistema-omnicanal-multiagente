/**
 * Quita de un texto saliente las etiquetas internas «[id:…]» con las que el prompt identifica los artículos del
 * catálogo. El modelo a veces las copia tal cual al escribirle al cliente («Nissan Versa por $239,000 [id:cat_…]»).
 * Módulo puro; si el texto no trae ninguna etiqueta lo devuelve igual.
 */
const ID_TAG_RE = /[ \t]*\[id:[^\]\n]{1,80}\]/gi;

export function stripInternalIds(text: string): string {
  if (!/\[id:/i.test(text)) return text;
  return text.replace(ID_TAG_RE, "").replace(/[ \t]+\n/g, "\n");
}
