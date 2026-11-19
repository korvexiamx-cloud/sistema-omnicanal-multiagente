"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  INVOICE_DOC_LABEL,
  INVOICE_STATUS_LABEL,
  invoiceFileBase,
  lineTotalCents,
  type InvoiceDto,
} from "@/lib/invoice";
import { paymentSummaryRows, EMPTY_RECEIPT_OPTIONS } from "@/lib/receipt-options";

export function formatMoney(cents: number, currency: string) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(cents / 100);
}

function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString("es-MX", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

/** Foto del artículo del Catálogo de un concepto; si ya no tiene imagen, no se pinta nada. */
function ProductThumb({ itemId }: { itemId: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/invoices/product-image/${itemId}`}
      alt=""
      className="h-12 w-12 shrink-0 rounded object-cover"
      style={{ border: "1px solid #e5e7eb" }}
      onError={() => setOk(false)}
    />
  );
}

/** Líneas de texto que el emisor/cliente dejó vacías no ocupan renglón. */
function Lines({ lines }: { lines: (string | null | undefined)[] }) {
  return (
    <>
      {lines
        .filter((l): l is string => !!l && l.trim() !== "")
        .map((l, i) => (
          <div key={i} className="whitespace-pre-line">
            {l}
          </div>
        ))}
    </>
  );
}

/**
 * La hoja del documento. Colores en línea y no por tokens del tema: un recibo
 * es papel blanco con tinta oscura aunque el CRM esté en modo oscuro.
 */
function InvoiceSheet({
  invoice,
  logoDataUrl,
}: {
  invoice: InvoiceDto;
  logoDataUrl: string | null;
}) {
  const { issuer: iss } = invoice;
  const extras = iss.extras ?? EMPTY_RECEIPT_OPTIONS;
  const summary = paymentSummaryRows({
    docType: invoice.docType,
    status: invoice.status,
    totalCents: invoice.totalCents,
    paymentMethod: invoice.paymentMethod,
    paymentInfo: invoice.paymentInfo ?? null,
    options: extras,
    issueDateIso: invoice.issueDate,
    money: (c) => formatMoney(c, invoice.currency),
    formatDay,
  });
  const accent = iss.accentColor;
  const title = INVOICE_DOC_LABEL[invoice.docType].toUpperCase();
  return (
    <div
      className="invoice-sheet mx-auto w-full max-w-[794px] bg-white p-8 text-[13px] leading-relaxed sm:p-12"
      style={{ color: "#1a1a1a" }}
    >
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="flex min-w-0 items-start gap-4">
          {logoDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoDataUrl} alt="" className="max-h-20 max-w-[160px] object-contain" />
          )}
          <div className="min-w-0">
            <div className="text-[18px] font-bold" style={{ color: accent }}>
              {iss.businessName || "Tu negocio"}
            </div>
            <div style={{ color: "#555" }}>
              <Lines
                lines={[
                  iss.legalName,
                  iss.taxId && `RFC / ID fiscal: ${iss.taxId}`,
                  extras.fiscalRegime && `Régimen fiscal: ${extras.fiscalRegime}`,
                  extras.branch && `Sucursal: ${extras.branch}`,
                  iss.address,
                  iss.phone,
                  iss.email,
                  iss.website,
                ]}
              />
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[22px] font-extrabold tracking-wide" style={{ color: accent }}>
            {title}
          </div>
          <div className="font-mono text-[14px] font-semibold">N.º {invoice.number}</div>
          <div style={{ color: "#555" }}>Fecha: {formatDay(invoice.issueDate)}</div>
          {invoice.dueDate && (
            <div style={{ color: "#555" }}>
              {invoice.docType === "cotizacion" ? "Válida hasta" : "Vence"}: {formatDay(invoice.dueDate)}
            </div>
          )}
          <div
            className="mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase"
            style={{ border: `1px solid ${accent}`, color: accent }}
          >
            {INVOICE_STATUS_LABEL[invoice.status]}
          </div>
        </div>
      </div>

      <div className="mt-8 rounded-md p-4" style={{ background: "#f6f7f9" }}>
        <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: "#777" }}>
          Cliente
        </div>
        <div className="text-[15px] font-semibold">{invoice.clientName}</div>
        <div style={{ color: "#555" }}>
          <Lines
            lines={[
              invoice.clientTaxId && `RFC / ID fiscal: ${invoice.clientTaxId}`,
              invoice.clientAddress,
              invoice.clientPhone,
              invoice.clientEmail,
            ]}
          />
        </div>
      </div>

      <table className="mt-6 w-full border-collapse">
        <thead>
          <tr style={{ background: accent, color: "#fff" }}>
            <th className="px-3 py-2 text-left font-semibold">Concepto</th>
            <th className="px-3 py-2 text-right font-semibold">Cant.</th>
            <th className="px-3 py-2 text-right font-semibold">Precio</th>
            <th className="px-3 py-2 text-right font-semibold">Importe</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((it, i) => (
            <tr key={i} style={{ borderBottom: "1px solid #e5e7eb" }}>
              <td className="px-3 py-2">
                <div className="flex items-center gap-3">
                  {it.catalogItemId && <ProductThumb itemId={it.catalogItemId} />}
                  <span>{it.description}</span>
                </div>
              </td>
              <td className="px-3 py-2 text-right">{it.quantity}</td>
              <td className="px-3 py-2 text-right">{formatMoney(it.unitCents, invoice.currency)}</td>
              <td className="px-3 py-2 text-right">
                {formatMoney(lineTotalCents(it), invoice.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 ml-auto w-full max-w-[280px] space-y-1">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatMoney(invoice.subtotalCents, invoice.currency)}</span>
        </div>
        {invoice.discountCents > 0 && (
          <div className="flex justify-between">
            <span>Descuento</span>
            <span>-{formatMoney(invoice.discountCents, invoice.currency)}</span>
          </div>
        )}
        {invoice.taxRateBp > 0 && (
          <div className="flex justify-between">
            <span>IVA ({invoice.taxRateBp / 100} %)</span>
            <span>{formatMoney(invoice.taxCents, invoice.currency)}</span>
          </div>
        )}
        <div
          className="flex justify-between pt-2 text-[16px] font-extrabold"
          style={{ borderTop: `2px solid ${accent}` }}
        >
          <span>Total</span>
          <span>{formatMoney(invoice.totalCents, invoice.currency)}</span>
        </div>
      </div>

      {summary.length > 0 && (
        <div className="mt-6 rounded-md p-4" style={{ background: "#f6f7f9" }}>
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: "#777" }}>
            Resumen del pago
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
            {summary.map((r) => (
              <div key={r.label} className="contents">
                <dt style={{ color: "#555" }}>{r.label}</dt>
                <dd className="text-right font-medium">{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="mt-8 space-y-3" style={{ color: "#444" }}>
        {invoice.paymentMethod && summary.length === 0 && (
          <div>
            <b>Forma de pago:</b> {invoice.paymentMethod}
          </div>
        )}
        {iss.paymentInstructions && (
          <div className="whitespace-pre-line">
            <b>Datos para pagar:</b>
            {"\n"}
            {iss.paymentInstructions}
          </div>
        )}
        {invoice.notes && (
          <div className="whitespace-pre-line">
            <b>Notas:</b>
            {"\n"}
            {invoice.notes}
          </div>
        )}
      </div>

      {invoice.images.length > 0 && (
        <div className="mt-6">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: "#777" }}>
            Imágenes
          </div>
          <div className="flex flex-wrap gap-3">
            {invoice.images.map((img) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={img.assetId}
                src={`/api/invoices/images/${img.assetId}`}
                alt=""
                className="max-h-56 max-w-full rounded object-contain"
                style={{ border: "1px solid #e5e7eb" }}
              />
            ))}
          </div>
        </div>
      )}

      {extras.terms && (
        <div className="mt-6 whitespace-pre-line text-[12px]" style={{ color: "#555" }}>
          <b>Términos y garantía:</b>
          {"\n"}
          {extras.terms}
        </div>
      )}

      {(iss.footerNote || extras.thankYou || extras.social) && (
        <div
          className="mt-10 space-y-1 whitespace-pre-line pt-4 text-center text-[12px]"
          style={{ borderTop: "1px solid #e5e7eb", color: "#777" }}
        >
          {extras.thankYou && <div className="font-semibold">{extras.thankYou}</div>}
          {iss.footerNote && <div>{iss.footerNote}</div>}
          {extras.social && <div>{extras.social}</div>}
        </div>
      )}
    </div>
  );
}

/**
 * `@page { margin: 0 }` es lo que quita el encabezado y el pie del navegador
 * (fecha, título y la ruta del CRM): el margen del papel lo da la hoja misma.
 * Un pie propio con solo el sitio del negocio se repite en cada página.
 */
const PRINT_CSS = `
@page { margin: 0; }
.invoice-print-footer { display: none; }
@media print {
  body > *:not(.invoice-print-root) { display: none !important; }
  .invoice-print-root { position: static !important; overflow: visible !important; background: #fff !important; padding: 0 !important; }
  .invoice-toolbar { display: none !important; }
  .invoice-sheet { box-shadow: none !important; padding: 12mm 12mm 18mm !important; max-width: none !important; }
  .invoice-print-footer { display: block; position: fixed; left: 0; right: 0; bottom: 7mm; text-align: center; font-size: 11px; color: #777; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;

/** Al guardar como PDF el navegador usa el título de la página como nombre del archivo. */
function printWithFileName(invoice: InvoiceDto) {
  const previous = document.title;
  const restore = () => {
    document.title = previous;
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  document.title = invoiceFileBase(invoice);
  window.print();
}

/** «https://example.com/» → «example.com». */
function siteLabel(website: string) {
  return website.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

/**
 * Vista previa a pantalla completa. Se monta en <body> (portal) para que, al
 * imprimir, el CSS oculte el resto de la app sin que el contenedor con scroll
 * del CRM recorte la hoja a una sola página. "Guardar como PDF" es el destino
 * PDF del diálogo de impresión del navegador: sin dependencias nuevas.
 */
export function InvoicePreview({
  invoice,
  logoDataUrl,
  onClose,
}: {
  invoice: InvoiceDto;
  logoDataUrl: string | null;
  onClose: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!mounted) return null;
  return createPortal(
    <div className="invoice-print-root fixed inset-0 z-[70] overflow-auto bg-black/60 p-3 sm:p-8">
      <style>{PRINT_CSS}</style>
      <div className="invoice-toolbar mx-auto mb-3 flex max-w-[794px] items-center justify-between gap-2">
        <span className="text-sm font-semibold text-white">
          {INVOICE_DOC_LABEL[invoice.docType]} {invoice.number}
        </span>
        <div className="flex gap-2">
          <Button onClick={() => printWithFileName(invoice)}>
            <Printer className="h-4 w-4" /> Imprimir / PDF
          </Button>
          <Button variant="secondary" onClick={onClose} aria-label="Cerrar">
            <X className="h-4 w-4" /> Cerrar
          </Button>
        </div>
      </div>
      <InvoiceSheet invoice={invoice} logoDataUrl={logoDataUrl} />
      {siteLabel(invoice.issuer.website) && (
        <div className="invoice-print-footer">{siteLabel(invoice.issuer.website)}</div>
      )}
    </div>,
    document.body
  );
}
