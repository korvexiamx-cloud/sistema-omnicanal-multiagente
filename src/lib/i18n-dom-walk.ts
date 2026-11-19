import type { Translator } from "@/lib/i18n-dom";

/**
 * Recorre el DOM y traduce texto y atributos visibles con `tr`, y sigue vigilando los cambios (React pinta listas,
 * diálogos y datos que cargan después). Devuelve la función que lo detiene. Sin dependencias de React.
 *
 * - Atributos: placeholder, title, aria-label, alt.
 * - Se salta código, campos de texto y todo lo marcado con `data-no-translate` (contenido del negocio).
 */

const TRANSLATED_ATTRS = ["placeholder", "title", "aria-label", "alt"] as const;
const SKIP = "script,style,noscript,textarea,code,pre,svg,[data-no-translate],[contenteditable='true']";

export function startDomTranslation(root: HTMLElement, tr: Translator): () => void {
  // Lo que ya dejamos traducido por nodo/atributo: evita reprocesar y ciclos con el observador.
  const doneText = new WeakMap<Node, string>();
  const doneAttr = new WeakMap<Element, Record<string, string>>();

  const skipped = (el: Element | null) => (el ? el.closest(SKIP) !== null : false);

  function text(node: Text) {
    const value = node.nodeValue;
    if (!value || !value.trim()) return;
    if (doneText.get(node) === value) return;
    if (skipped(node.parentElement)) return;
    const out = tr(value);
    if (out !== value) node.nodeValue = out;
    doneText.set(node, out);
  }

  function attrs(el: Element) {
    if (skipped(el)) return;
    let done = doneAttr.get(el);
    for (const a of TRANSLATED_ATTRS) {
      const v = el.getAttribute(a);
      if (!v || !v.trim()) continue;
      if (done?.[a] === v) continue;
      const out = tr(v);
      if (out !== v) el.setAttribute(a, out);
      if (!done) {
        done = {};
        doneAttr.set(el, done);
      }
      done[a] = out;
    }
  }

  function walk(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) return text(node as Text);
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (skipped(el)) return;
    attrs(el);
    const w = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n: Node | null = w.nextNode();
    while (n) {
      if (n.nodeType === Node.TEXT_NODE) text(n as Text);
      else attrs(n as Element);
      n = w.nextNode();
    }
  }

  // Varios cambios seguidos se procesan una sola vez por cuadro.
  let queued = new Set<Node>();
  let raf = 0;
  const flush = () => {
    raf = 0;
    const batch = queued;
    queued = new Set();
    for (const n of batch) if (n.isConnected) walk(n);
  };

  walk(root);
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "childList") r.addedNodes.forEach((n) => queued.add(n));
      else queued.add(r.target);
    }
    if (queued.size && !raf) raf = requestAnimationFrame(flush);
  });
  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...TRANSLATED_ATTRS],
  });

  return () => {
    observer.disconnect();
    if (raf) cancelAnimationFrame(raf);
  };
}
