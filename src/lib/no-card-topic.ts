/**
 * Temas en los que NO se adjuntan fichas de catálogo por haber nombrado un artículo: reembolsos, cancelaciones,
 * garantías, facturas, quejas y regateo. Ahí lo que el cliente necesita es la respuesta (o una negativa honesta), y la
 * ficha del artículo solo estorba: además, al repetir palabras de la ficha, el recorte de eco podía borrar la respuesta
 * real y dejar solo la ficha. Si el cliente pregunta el precio (o pide ver un artículo), eso sigue funcionando aparte.
 * Sin vocabulario de ningún giro.
 */
const TOPIC =
  /\b(?:reembols\w*|devoluci\w*|devolver\w*|cancelaci\w*|cancelar\w*|garanti\w*|factur\w*|queja\w*|reclam\w*|profeco|denunci\w*|demand\w*|descuento\w*|rebaja\w*|competencia|me\s+(?:lo\s+)?dejan\s+mas\s+barat\w*|refund\w*|warrant\w*|discount\w*|complain\w*)\b/;

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export function isNoCardTopic(text: string | null | undefined): boolean {
  return !!text && TOPIC.test(norm(text));
}
