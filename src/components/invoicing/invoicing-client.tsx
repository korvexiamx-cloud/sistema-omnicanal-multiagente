"use client";

import { CHANNEL_LABEL } from "@/lib/channels";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileDown, ImagePlus, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { cn } from "@/lib/utils";
import { CURRENCIES } from "@/lib/money";
import { activeOfferCents, effectivePriceCents } from "@/lib/catalog-offer";
import {
  computeTotals,
  INVOICE_DOC_LABEL,
  INVOICE_DOC_TYPES,
  INVOICE_STATUS_LABEL,
  INVOICE_STATUSES,
  lineTotalCents,
  MAX_INVOICE_IMAGES,
  type InvoiceDocType,
  type InvoiceDto,
  type InvoiceProfileDto,
  type InvoiceStatus,
} from "@/lib/invoice";
import { formatMoney, InvoicePreview } from "./invoice-document";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Tab = "documentos" | "marca";

const SELECT_CLASS =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";
const AREA_CLASS =
  "flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-text-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";

const STATUS_TONE: Record<InvoiceStatus, string> = {
  pendiente: "bg-warning-tint text-warning-text",
  pagada: "bg-success-tint text-success-text",
  cancelada: "bg-danger-tint text-danger-text",
};

async function errorMessage(res: Response | null, fallback: string) {
  const body = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ?? fallback;
}

function toCents(v: string): number {
  const n = parseFloat(v.replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0;
}

function todayInput() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

/** Día local (AAAA-MM-DD) de una fecha ISO guardada. */
function isoToInput(iso: string) {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

function centsToInput(c: number) {
  return (c / 100).toFixed(2);
}

function addDaysInput(from: string, days: number, months = 0) {
  const d = new Date(`${from}T12:00:00`);
  if (months) d.setMonth(d.getMonth() + months);
  d.setDate(d.getDate() + days);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

const DUE_PRESETS = [
  { label: "1 día", days: 1, months: 0 },
  { label: "15 días", days: 15, months: 0 },
  { label: "1 semana", days: 7, months: 0 },
  { label: "2 semanas", days: 14, months: 0 },
  { label: "1 mes", days: 0, months: 1 },
];

const PAYMENT_METHODS = [
  "Transferencia",
  "Efectivo",
  "Tarjeta de crédito/débito",
  "Depósito bancario",
  "Link de pago",
  "Cheque",
];
const OTHER_PAYMENT = "__otra__";

type ContactOption = {
  id: string;
  name: string;
  phone: string | null;
  channel: string;
  externalId: string | null;
};

type CatalogOption = {
  id: string;
  name: string;
  priceCents: number | null;
  offerPriceCents?: number | null;
  /** IVA que se suma a este artículo (800 = 8 %, 1600 = 16 %); null = sin definir. */
  taxRateBp?: number | null;
  currency: string | null;
  available: boolean;
};

/** Mediodía local de la fecha elegida: evita que el huso la corra de día. */
function dayToIso(v: string) {
  return new Date(`${v}T12:00:00`).toISOString();
}

export function InvoicingClient() {
  const [tab, setTab] = useState<Tab>("documentos");
  const [profile, setProfile] = useState<InvoiceProfileDto | null>(null);
  const [invoices, setInvoices] = useState<InvoiceDto[] | null>(null);
  const [editing, setEditing] = useState(false);
  // Documento que se está editando; null = el formulario (si está abierto) emite uno nuevo.
  const [editingInvoice, setEditingInvoice] = useState<InvoiceDto | null>(null);
  const [preview, setPreview] = useState<InvoiceDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    const [p, i] = await Promise.all([
      fetch("/api/invoices/profile").catch(() => null),
      fetch("/api/invoices").catch(() => null),
    ]);
    if (!p?.ok) {
      setLoadFailed(true);
      return;
    }
    setProfile(((await p.json()) as { profile: InvoiceProfileDto }).profile);
    setInvoices(i?.ok ? ((await i.json()) as { invoices: InvoiceDto[] }).invoices : []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(inv: InvoiceDto, status: InvoiceStatus) {
    setError(null);
    const res = await fetch(`/api/invoices/${inv.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    }).catch(() => null);
    if (!res?.ok) return setError(await errorMessage(res, "No se pudo cambiar el estado."));
    await load();
  }

  async function sendToClient(inv: InvoiceDto, format: "text" | "pdf" = "text") {
    if (
      !await confirmDialog(
        `¿Mandar ${INVOICE_DOC_LABEL[inv.docType].toLowerCase()} ${inv.number} ${format === "pdf" ? "en PDF " : ""}por el chat a ${inv.clientName}?`
      )
    )
      return;
    setError(null);
    setNotice(null);
    setSendingId(inv.id);
    const res = await fetch(`/api/invoices/${inv.id}/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ format }),
    }).catch(() => null);
    setSendingId(null);
    if (!res?.ok) return setError(await errorMessage(res, "No se pudo mandar el documento."));
    setNotice(`${inv.number} enviado a ${inv.clientName}.`);
  }

  async function remove(inv: InvoiceDto) {
    if (!await confirmDialog(`¿Eliminar ${INVOICE_DOC_LABEL[inv.docType].toLowerCase()} ${inv.number}? El folio no se reutiliza.`)) return;
    setError(null);
    const res = await fetch(`/api/invoices/${inv.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setError(await errorMessage(res, "No se pudo eliminar."));
    await load();
  }

  if (loadFailed)
    return (
      <div className="space-y-2 text-sm">
        <p className="text-text-3">No se pudo cargar los recibos.</p>
        <button className="underline" onClick={() => void load()}>
          Reintentar
        </button>
      </div>
    );
  if (!profile || !invoices) return <p className="text-sm text-text-3">Cargando…</p>;

  const brandReady = profile.businessName.trim() !== "";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b">
        <div className="flex gap-1" role="tablist" aria-label="Recibos">
          {(["documentos", "marca"] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                setTab(t);
                setEditing(false);
                setEditingInvoice(null);
              }}
              role="tab"
              aria-selected={tab === t}
              className={cn(
                "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold uppercase transition-colors",
                tab === t
                  ? "border-brand text-brand-text"
                  : "border-transparent text-text-2 hover:text-foreground"
              )}
            >
              {t === "documentos" ? "Documentos" : "Mi marca"}
            </button>
          ))}
        </div>
        {tab === "documentos" && !editing && (
          <Button className="mb-1.5" onClick={() => (brandReady ? setEditing(true) : setTab("marca"))}>
            <Plus className="h-4 w-4" /> Nuevo documento
          </Button>
        )}
      </div>

      {error && <p className="text-sm text-danger-text">{error}</p>}
      {notice && <p className="text-sm text-success-text">{notice}</p>}

      {tab === "marca" && (
        <ProfileForm
          profile={profile}
          // Con autoguardado no se cambia de pestaña al guardar: la persona sigue editando.
          onSaved={(p) => setProfile(p)}
        />
      )}

      {tab === "documentos" && editing && (
        <InvoiceForm
          profile={profile}
          initial={editingInvoice ?? undefined}
          onCancel={() => {
            setEditing(false);
            setEditingInvoice(null);
          }}
          onCreated={async (inv) => {
            setEditing(false);
            setEditingInvoice(null);
            await load();
            setPreview(inv);
          }}
        />
      )}

      {tab === "documentos" && !editing && (
        <>
          {!brandReady && (
            <div className="rounded-lg border border-dashed p-5 text-sm text-text-2">
              Antes de emitir tu primer documento, configura tu marca: nombre del negocio, logo y datos fiscales.{" "}
              <button className="font-semibold text-brand underline" onClick={() => setTab("marca")}>
                Ir a Mi marca
              </button>
            </div>
          )}
          {invoices.length === 0 ? (
            <p className="text-sm text-text-3">Aún no has emitido documentos.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-subtle text-xs uppercase tracking-wider text-text-3">
                  <tr>
                    <th className="px-3 py-2">N.º</th>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">Cliente</th>
                    <th className="px-3 py-2">Fecha</th>
                    <th className="px-3 py-2 text-right">Total</th>
                    <th className="px-3 py-2">Estado</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="border-t">
                      <td className="px-3 py-2 font-mono">{inv.number}</td>
                      <td className="px-3 py-2">{INVOICE_DOC_LABEL[inv.docType]}</td>
                      <td className="px-3 py-2">{inv.clientName}</td>
                      <td className="px-3 py-2">
                        {new Date(inv.issueDate).toLocaleDateString("es-MX")}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {formatMoney(inv.totalCents, inv.currency)}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          aria-label="Estado"
                          value={inv.status}
                          onChange={(e) => void setStatus(inv, e.target.value as InvoiceStatus)}
                          className={cn("rounded-full border-0 px-2 py-1 text-xs font-semibold", STATUS_TONE[inv.status])}
                        >
                          {INVOICE_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {INVOICE_STATUS_LABEL[s]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {inv.status !== "cancelada" && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={sendingId === inv.id}
                              onClick={() => void sendToClient(inv)}
                            >
                              <Send className="h-3.5 w-3.5" /> {sendingId === inv.id ? "Enviando…" : "Enviar"}
                            </Button>{" "}
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={sendingId === inv.id}
                              title="Mandarlo como archivo PDF por el chat"
                              onClick={() => void sendToClient(inv, "pdf")}
                            >
                              <FileDown className="h-3.5 w-3.5" /> Enviar PDF
                            </Button>{" "}
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          title="Editar el documento"
                          onClick={() => {
                            setNotice(null);
                            setError(null);
                            setEditingInvoice(inv);
                            setEditing(true);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" /> Editar
                        </Button>{" "}
                        <Button size="sm" variant="outline" onClick={() => setPreview(inv)}>
                          Ver / imprimir
                        </Button>{" "}
                        <a
                          href={`/api/invoices/${inv.id}/pdf`}
                          download
                          title="Descargar el PDF"
                          className="inline-flex h-8 items-center rounded-md border px-2.5 text-xs font-medium hover:bg-accent"
                        >
                          PDF
                        </a>{" "}
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Eliminar"
                          onClick={() => void remove(inv)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {preview && (
        <InvoicePreview
          invoice={preview}
          logoDataUrl={profile.logoDataUrl}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}

/** Reduce el logo a ≤ 400 px de lado: cabe en el tope de 300 KB sin pedirle nada al usuario. */
async function resizeLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const el = new Image();
      el.onload = () => ok(el);
      el.onerror = () => fail(new Error("No se pudo leer la imagen"));
      el.src = url;
    });
    const scale = Math.min(1, 400 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ProfileForm({
  profile,
  onSaved,
}: {
  profile: InvoiceProfileDto;
  onSaved: (p: InvoiceProfileDto) => void;
}) {
  const [f, setF] = useState(profile);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof InvoiceProfileDto>(k: K, v: InvoiceProfileDto[K]) =>
    setF((prev) => ({ ...prev, [k]: v }));
  const setOpt = <K extends keyof InvoiceProfileDto["receiptOptions"]>(k: K, v: InvoiceProfileDto["receiptOptions"][K]) =>
    setF((prev) => ({ ...prev, receiptOptions: { ...prev.receiptOptions, [k]: v } }));

  async function onLogo(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      return setError("El logo debe ser PNG, JPG o WebP.");
    }
    try {
      set("logoDataUrl", await resizeLogo(file));
    } catch {
      setError("No se pudo leer esa imagen.");
    }
  }

  // Autoguardado de la marca de recibos y facturas. Sin nombre del negocio no se guarda (queda el último válido).
  const lastValid = useRef<InvoiceProfileDto | null>(null);
  if (f.businessName.trim() !== "") lastValid.current = f;
  const { status, retry } = useAutosave({
    value: lastValid.current,
    ready: lastValid.current !== null,
    save: async (v) => {
      if (!v) return true;
      setError(null);
      const { nextFolio: _omit, ...body } = v;
      void _omit;
      const res = await fetch("/api/invoices/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null);
      if (!res?.ok) {
        setError(await errorMessage(res, "No se pudo guardar."));
        return false;
      }
      onSaved(((await res.json()) as { profile: InvoiceProfileDto }).profile);
      return true;
    },
    delay: 1000,
  });

  return (
    <div className="space-y-5 rounded-lg border border-border-strong bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-20 w-40 items-center justify-center rounded-md border bg-white">
          {f.logoDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={f.logoDataUrl} alt="Logo" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-text-3">Sin logo</span>
          )}
        </div>
        <div className="space-y-2">
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Subir logo"
            onChange={(e) => void onLogo(e.target.files?.[0])}
            className="block text-sm"
          />
          {f.logoDataUrl && (
            <Button size="sm" variant="outline" onClick={() => set("logoDataUrl", null)}>
              Quitar logo
            </Button>
          )}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre del negocio (marca)">
          <Input value={f.businessName} maxLength={120} onChange={(e) => set("businessName", e.target.value)} />
        </Field>
        <Field label="Razón social">
          <Input value={f.legalName} maxLength={160} onChange={(e) => set("legalName", e.target.value)} />
        </Field>
        <Field label="RFC / ID fiscal">
          <Input value={f.taxId} maxLength={40} onChange={(e) => set("taxId", e.target.value)} />
        </Field>
        <Field label="Teléfono">
          <Input value={f.phone} maxLength={40} onChange={(e) => set("phone", e.target.value)} />
        </Field>
        <Field label="Correo">
          <Input value={f.email} maxLength={120} onChange={(e) => set("email", e.target.value)} />
        </Field>
        <Field label="Sitio web">
          <Input value={f.website} maxLength={120} onChange={(e) => set("website", e.target.value)} />
        </Field>
        <Field label="Dirección" className="sm:col-span-2">
          <textarea className={AREA_CLASS} rows={2} maxLength={300} value={f.address} onChange={(e) => set("address", e.target.value)} />
        </Field>
        <Field label="Color de la marca">
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Color de la marca"
              value={f.accentColor}
              onChange={(e) => set("accentColor", e.target.value)}
              className="h-9 w-12 cursor-pointer rounded border"
            />
            <span className="font-mono text-xs text-text-3">{f.accentColor}</span>
          </div>
        </Field>
        <Field label="Prefijo del folio (opcional, ej. FAC)">
          <Input value={f.folioPrefix} maxLength={10} onChange={(e) => set("folioPrefix", e.target.value)} />
        </Field>
        <Field label="Moneda por defecto">
          <select className={SELECT_CLASS} value={f.currency} onChange={(e) => set("currency", e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="IVA por defecto (%)">
          <Input
            type="number"
            min={0}
            max={100}
            step="0.01"
            value={f.defaultTaxRateBp / 100}
            onChange={(e) => set("defaultTaxRateBp", Math.round((parseFloat(e.target.value) || 0) * 100))}
          />
        </Field>
        <label className="flex cursor-pointer items-start gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 rounded border-border-strong"
            checked={f.autoReceiptOnPayment}
            onChange={(e) => set("autoReceiptOnPayment", e.target.checked)}
          />
          <span>
            <span className="font-medium">Generar un recibo automáticamente al procesarse un pago</span>
          </span>
        </label>
        <Field label="Datos para pagar (banco, CLABE, etc.)" className="sm:col-span-2">
          <textarea className={AREA_CLASS} rows={3} maxLength={600} value={f.paymentInstructions} onChange={(e) => set("paymentInstructions", e.target.value)} />
        </Field>
        <Field label="Pie de página (gracias, garantía, términos)" className="sm:col-span-2">
          <textarea className={AREA_CLASS} rows={2} maxLength={600} value={f.footerNote} onChange={(e) => set("footerNote", e.target.value)} />
        </Field>
      </div>

      <CollapsibleSection
        title="Resumen completo del pago (opcional)"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Régimen fiscal">
            <Input value={f.receiptOptions.fiscalRegime} maxLength={120} onChange={(e) => setOpt("fiscalRegime", e.target.value)} />
          </Field>
          <Field label="Sucursal / punto de venta">
            <Input value={f.receiptOptions.branch} maxLength={120} onChange={(e) => setOpt("branch", e.target.value)} />
          </Field>
          <Field label="Quién atiende (por defecto)">
            <Input value={f.receiptOptions.signer} maxLength={120} placeholder="p. ej. Caja, Recepción" onChange={(e) => setOpt("signer", e.target.value)} />
          </Field>
          <Field label="Redes sociales">
            <Input value={f.receiptOptions.social} maxLength={300} placeholder="@tunegocio · facebook.com/tunegocio" onChange={(e) => setOpt("social", e.target.value)} />
          </Field>
          <Field label="Mensaje de agradecimiento" className="sm:col-span-2">
            <Input value={f.receiptOptions.thankYou} maxLength={300} placeholder="¡Gracias por tu preferencia!" onChange={(e) => setOpt("thankYou", e.target.value)} />
          </Field>
          <Field label="Términos, garantía y política de devoluciones" className="sm:col-span-2">
            <textarea className={AREA_CLASS} rows={3} maxLength={800} value={f.receiptOptions.terms} onChange={(e) => setOpt("terms", e.target.value)} />
          </Field>
          <label className="flex cursor-pointer items-start gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-border-strong"
              checked={f.receiptOptions.showPaymentSummary}
              onChange={(e) => setOpt("showPaymentSummary", e.target.checked)}
            />
            <span>
              <span className="font-medium">Mostrar el bloque «Resumen del pago» en los documentos</span>
            </span>
          </label>
        </div>
      </CollapsibleSection>
      {error && <p className="text-sm text-danger-text">{error}</p>}
      {f.businessName.trim() === "" && <p className="text-xs text-warning-text">Escribe el nombre del negocio para guardar.</p>}
      <SaveIndicator status={status} onRetry={retry} />
    </div>
  );
}

/* ------------------------------------------------------------------ */

type DraftItem = { description: string; quantity: string; price: string; catalogItemId?: string };

function InvoiceForm({
  profile,
  initial,
  onCancel,
  onCreated,
}: {
  profile: InvoiceProfileDto;
  /** Documento ya emitido que se edita; sin él, el formulario emite uno nuevo. */
  initial?: InvoiceDto;
  onCancel: () => void;
  onCreated: (inv: InvoiceDto) => void | Promise<void>;
}) {
  const [docType, setDocType] = useState<InvoiceDocType>(initial?.docType ?? "recibo");
  const [status, setStatus] = useState<InvoiceStatus>(initial?.status ?? "pagada");
  const [client, setClient] = useState({
    name: initial?.clientName ?? "",
    taxId: initial?.clientTaxId ?? "",
    email: initial?.clientEmail ?? "",
    phone: initial?.clientPhone ?? "",
    address: initial?.clientAddress ?? "",
  });
  // Contacto elegido de la lista: es lo que permite mandarle el documento por chat.
  const [contactId, setContactId] = useState<string | null>(initial?.contactId ?? null);
  const [issueDate, setIssueDate] = useState(initial ? isoToInput(initial.issueDate) : todayInput());
  const [dueDate, setDueDate] = useState(initial?.dueDate ? isoToInput(initial.dueDate) : "");
  const [currency, setCurrency] = useState(initial?.currency ?? profile.currency);
  const [items, setItems] = useState<DraftItem[]>(
    initial
      ? initial.items.map((i) => ({
          description: i.description,
          quantity: String(i.quantity),
          price: centsToInput(i.unitCents),
          ...(i.catalogItemId ? { catalogItemId: i.catalogItemId } : {}),
        }))
      : [{ description: "", quantity: "1", price: "" }]
  );
  // Fotos del documento (ids ya subidos); salen en la hoja y en el PDF.
  const [images, setImages] = useState<string[]>(initial?.images.map((i) => i.assetId) ?? []);
  const [uploading, setUploading] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const [discount, setDiscount] = useState(initial && initial.discountCents > 0 ? centsToInput(initial.discountCents) : "");
  const [taxPct, setTaxPct] = useState(String((initial?.taxRateBp ?? profile.defaultTaxRateBp) / 100));
  const [paymentMethod, setPaymentMethod] = useState(initial?.paymentMethod ?? "");
  // Datos del pago (opcionales): fecha, referencia, abono y quién atendió.
  const [pay, setPay] = useState({
    paidAt: initial?.paymentInfo?.paidAt ?? "",
    reference: initial?.paymentInfo?.reference ?? "",
    amountPaid:
      initial?.paymentInfo?.amountPaidCents !== undefined ? centsToInput(initial.paymentInfo.amountPaidCents) : "",
    attendedBy: initial?.paymentInfo?.attendedBy ?? "",
  });
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<CatalogOption[]>([]);
  const [contactQuery, setContactQuery] = useState("");
  const [contactResults, setContactResults] = useState<ContactOption[]>([]);
  const [otherPayment, setOtherPayment] = useState(!!initial?.paymentMethod && !PAYMENT_METHODS.includes(initial.paymentMethod));
  // Miembro del equipo responsable de la cotización o la venta (por defecto, quien la emite).
  const [members, setMembers] = useState<{ userId: string; name: string }[]>([]);
  const [responsible, setResponsible] = useState<string | null | undefined>(initial ? initial.responsibleUserId : undefined);

  useEffect(() => {
    void fetch("/api/invoices/responsibles")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { members?: { userId: string; name: string }[] } | null) => setMembers(b?.members ?? []))
      .catch(() => undefined);
  }, []);

  // Catálogo: si la instancia no lo tiene encendido responde 404 y el selector no aparece.
  useEffect(() => {
    void fetch("/api/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { items?: CatalogOption[] } | null) =>
        setCatalog((b?.items ?? []).filter((i) => i.available && i.priceCents != null))
      )
      .catch(() => undefined);
  }, []);

  // Búsqueda de contactos con un pequeño debounce.
  useEffect(() => {
    const q = contactQuery.trim();
    if (q.length < 2) {
      setContactResults([]);
      return;
    }
    const t = setTimeout(() => {
      void fetch(`/api/contacts?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { contacts?: ContactOption[] } | null) => setContactResults((b?.contacts ?? []).slice(0, 8)))
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [contactQuery]);

  function pickContact(c: ContactOption) {
    setClient((prev) => ({ ...prev, name: c.name, phone: c.phone ?? prev.phone }));
    setContactId(c.id);
    setContactQuery("");
    setContactResults([]);
  }

  function pickCatalog(idx: number, id: string) {
    const c = catalog.find((x) => x.id === id);
    if (!c) return;
    setItem(idx, { description: c.name, price: ((effectivePriceCents(c) ?? 0) / 100).toFixed(2), catalogItemId: c.id });
    // El documento toma el IVA del artículo elegido (si lo tiene definido).
    if (c.taxRateBp != null) setTaxPct(String(c.taxRateBp / 100));
    if (c.currency && (CURRENCIES as readonly string[]).includes(c.currency)) setCurrency(c.currency);
  }

  const parsedItems = items.map((i) => ({
    description: i.description.trim(),
    quantity: parseFloat(i.quantity) || 0,
    unitCents: toCents(i.price),
    ...(i.catalogItemId ? { catalogItemId: i.catalogItemId } : {}),
  }));
  const taxRateBp = Math.round((parseFloat(taxPct) || 0) * 100);
  const totals = useMemo(
    () => computeTotals(parsedItems, toCents(discount), taxRateBp),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, discount, taxPct]
  );

  function setItem(idx: number, patch: Partial<DraftItem>) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  async function addImages(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    setUploading(true);
    for (const file of Array.from(files)) {
      if (images.length >= MAX_INVOICE_IMAGES) break;
      if (!/^image\//.test(file.type)) {
        setError("Sube imágenes (JPG, PNG o WebP).");
        continue;
      }
      if (file.size > 6 * 1024 * 1024) {
        setError("Una imagen pesa más de 6 MB.");
        continue;
      }
      const res = await fetch("/api/invoices/images", { method: "POST", body: file }).catch(() => null);
      if (!res?.ok) {
        setError(await errorMessage(res, "No se pudo subir la imagen."));
        continue;
      }
      const b = (await res.json()) as { image: { assetId: string } };
      setImages((prev) => (prev.length < MAX_INVOICE_IMAGES ? [...prev, b.image.assetId] : prev));
    }
    setUploading(false);
    if (imageInput.current) imageInput.current.value = "";
  }

  async function submit() {
    setError(null);
    const valid = parsedItems.filter((i) => i.description !== "" && i.quantity > 0);
    if (client.name.trim() === "") return setError("Falta el nombre del cliente.");
    if (valid.length === 0) return setError("Agrega al menos un concepto con descripción y cantidad.");
    setSaving(true);
    const res = await fetch(initial ? `/api/invoices/${initial.id}` : "/api/invoices", {
      method: initial ? "PUT" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        docType,
        status,
        clientName: client.name,
        clientTaxId: client.taxId,
        clientEmail: client.email,
        clientPhone: client.phone,
        clientAddress: client.address,
        issueDate: dayToIso(issueDate),
        dueDate: dueDate ? dayToIso(dueDate) : null,
        currency,
        items: valid,
        images,
        discountCents: toCents(discount),
        taxRateBp,
        paymentMethod,
        notes,
        contactId,
        ...(pay.paidAt || pay.reference.trim() || pay.amountPaid.trim() || pay.attendedBy.trim()
          ? {
              paymentInfo: {
                ...(pay.paidAt ? { paidAt: pay.paidAt } : {}),
                ...(pay.reference.trim() ? { reference: pay.reference.trim() } : {}),
                ...(pay.amountPaid.trim() ? { amountPaidCents: toCents(pay.amountPaid) } : {}),
                ...(pay.attendedBy.trim() ? { attendedBy: pay.attendedBy.trim() } : {}),
              },
            }
          : {}),
        // undefined = el servidor usa a quien emite; null = sin responsable.
        ...(responsible !== undefined ? { responsibleUserId: responsible } : {}),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) return setError(await errorMessage(res, initial ? "No se pudo guardar el documento." : "No se pudo emitir el documento."));
    await onCreated(((await res.json()) as { invoice: InvoiceDto }).invoice);
  }

  return (
    <div className="space-y-5 rounded-lg border p-4 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Tipo de documento">
          <select
            className={SELECT_CLASS}
            value={docType}
            onChange={(e) => {
              const next = e.target.value as InvoiceDocType;
              setDocType(next);
              // Una cotización nace con 15 días de vigencia (se puede cambiar o quitar).
              if (next === "cotizacion" && !dueDate) setDueDate(addDaysInput(issueDate, 15, 0));
            }}
          >
            {INVOICE_DOC_TYPES.map((t) => (
              <option key={t} value={t}>
                {INVOICE_DOC_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Estado">
          <select className={SELECT_CLASS} value={status} onChange={(e) => setStatus(e.target.value as InvoiceStatus)}>
            {INVOICE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {INVOICE_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Moneda">
          <select className={SELECT_CLASS} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Fecha de emisión">
          <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </Field>
        {members.length > 0 && (
          <Field label="Responsable (miembro del equipo)">
            <select
              className={SELECT_CLASS}
              value={responsible === undefined ? "__me" : (responsible ?? "")}
              onChange={(e) => setResponsible(e.target.value === "__me" ? undefined : e.target.value || null)}
            >
              <option value="__me">Yo</option>
              <option value="">Sin responsable</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={docType === "cotizacion" ? "Vigencia: válida hasta (opcional)" : "Vencimiento (opcional)"}>
          <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          <div className="flex flex-wrap gap-1.5 pt-1">
            {DUE_PRESETS.map((p) => (
              <Button
                key={p.label}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDueDate(addDaysInput(issueDate, p.days, p.months))}
              >
                {p.label}
              </Button>
            ))}
            {dueDate && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setDueDate("")}>
                Quitar
              </Button>
            )}
          </div>
        </Field>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-bold">Cliente</h3>
        <div className="relative mb-3">
          <Input
            placeholder="Buscar en contactos (nombre, teléfono, ID de Telegram, Messenger o Instagram)… o escribe los datos abajo"
            aria-label="Buscar contacto"
            value={contactQuery}
            onChange={(e) => setContactQuery(e.target.value)}
          />
          {contactResults.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-md border bg-background shadow-md">
              {contactResults.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => pickContact(c)}
                    className="flex w-full justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-subtle"
                  >
                    <span className="font-medium">{c.name}</span>
                    <span className="text-text-3">
                      {(CHANNEL_LABEL as Record<string, string>)[c.channel] ?? c.channel} · {c.phone ?? c.externalId ?? ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre del cliente">
            <Input value={client.name} maxLength={160} onChange={(e) => {
                setClient({ ...client, name: e.target.value });
                setContactId(null);
              }}
            />
          </Field>
          <Field label="RFC / ID fiscal">
            <Input value={client.taxId} maxLength={40} onChange={(e) => setClient({ ...client, taxId: e.target.value })} />
          </Field>
          <Field label="Correo">
            <Input value={client.email} maxLength={120} onChange={(e) => setClient({ ...client, email: e.target.value })} />
          </Field>
          <Field label="Teléfono">
            <Input value={client.phone} maxLength={40} onChange={(e) => setClient({ ...client, phone: e.target.value })} />
          </Field>
          <Field label="Dirección" className="sm:col-span-2">
            <Input value={client.address} maxLength={300} onChange={(e) => setClient({ ...client, address: e.target.value })} />
          </Field>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-bold">Conceptos</h3>
        <div className="space-y-2">
          {items.map((it, idx) => (
            <div key={idx} className="space-y-1.5">
              {catalog.length > 0 && (
                <select
                  aria-label="Elegir del catálogo"
                  className={SELECT_CLASS}
                  value=""
                  onChange={(e) => pickCatalog(idx, e.target.value)}
                >
                  <option value="">Elegir del catálogo… (o escribe el concepto)</option>
                  {catalog.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {formatMoney(effectivePriceCents(c) ?? 0, c.currency ?? "MXN")}{activeOfferCents(c) != null ? " (oferta)" : ""}
                    </option>
                  ))}
                </select>
              )}
              <div className="grid grid-cols-[1fr_72px_110px_auto] items-center gap-2 sm:grid-cols-[1fr_90px_130px_110px_auto]">
              <div className="flex items-center gap-2">
                {it.catalogItemId && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/invoices/product-image/${it.catalogItemId}`}
                    alt=""
                    className="h-9 w-9 shrink-0 rounded border object-cover"
                    onError={(e) => (e.currentTarget.style.display = "none")}
                  />
                )}
                <Input
                  placeholder="Descripción"
                  aria-label="Descripción"
                  value={it.description}
                  maxLength={300}
                  // Si lo reescribe, ya no es el artículo del catálogo: se suelta el producto (y su foto).
                  onChange={(e) => setItem(idx, { description: e.target.value, catalogItemId: undefined })}
                />
              </div>
              <Input
                type="number"
                min={0}
                step="any"
                aria-label="Cantidad"
                value={it.quantity}
                onChange={(e) => setItem(idx, { quantity: e.target.value })}
              />
              <Input
                type="number"
                min={0}
                step="0.01"
                placeholder="Precio"
                aria-label="Precio unitario"
                value={it.price}
                onChange={(e) => setItem(idx, { price: e.target.value })}
              />
              <span className="hidden text-right text-[13px] font-semibold sm:block">
                {formatMoney(lineTotalCents(parsedItems[idx]!), currency)}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Quitar concepto"
                disabled={items.length === 1}
                onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
              </div>
            </div>
          ))}
        </div>
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          onClick={() => setItems((prev) => [...prev, { description: "", quantity: "1", price: "" }])}
        >
          <Plus className="h-4 w-4" /> Agregar concepto
        </Button>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-bold">Imágenes del documento</h3>
        <div className="flex flex-wrap items-center gap-3">
          {images.map((assetId) => (
            <div key={assetId} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/invoices/images/${assetId}`} alt="" className="h-20 w-20 rounded-md border object-cover" />
              <button
                type="button"
                aria-label="Quitar imagen"
                className="absolute -right-1.5 -top-1.5 rounded-full bg-background p-1 shadow ring-1 ring-border"
                onClick={() => setImages((prev) => prev.filter((x) => x !== assetId))}
              >
                <Trash2 className="h-3 w-3 text-destructive" />
              </button>
            </div>
          ))}
          {images.length < MAX_INVOICE_IMAGES && (
            <>
              <input
                ref={imageInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                aria-label="Agregar imágenes al documento"
                className="hidden"
                onChange={(e) => void addImages(e.target.files)}
              />
              <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => imageInput.current?.click()}>
                <ImagePlus className="h-4 w-4" />
                {uploading ? "Subiendo…" : "Agregar imagen"}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-4">
          <Field label="Forma de pago">
            <select
              className={SELECT_CLASS}
              value={otherPayment ? OTHER_PAYMENT : paymentMethod}
              onChange={(e) => {
                const v = e.target.value;
                setOtherPayment(v === OTHER_PAYMENT);
                setPaymentMethod(v === OTHER_PAYMENT ? "" : v);
              }}
            >
              <option value="">Seleccionar…</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
              <option value={OTHER_PAYMENT}>Otra…</option>
            </select>
            {otherPayment && (
              <Input
                className="mt-2"
                value={paymentMethod}
                maxLength={80}
                placeholder="Escribe la forma de pago"
                onChange={(e) => setPaymentMethod(e.target.value)}
              />
            )}
          </Field>
          <Field label="Notas">
            <textarea className={AREA_CLASS} rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {docType !== "cotizacion" && (
            <CollapsibleSection title="Datos del pago (opcional)">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Fecha de pago">
                  <Input type="date" value={pay.paidAt} onChange={(e) => setPay({ ...pay, paidAt: e.target.value })} />
                </Field>
                <Field label="Referencia / folio de la operación">
                  <Input value={pay.reference} maxLength={120} onChange={(e) => setPay({ ...pay, reference: e.target.value })} />
                </Field>
                <Field label="Importe pagado (abono)">
                  <Input type="number" min={0} step="0.01" value={pay.amountPaid} onChange={(e) => setPay({ ...pay, amountPaid: e.target.value })} />
                </Field>
                <Field label="Atendió">
                  <Input value={pay.attendedBy} maxLength={120} onChange={(e) => setPay({ ...pay, attendedBy: e.target.value })} />
                </Field>
              </div>
            </CollapsibleSection>
          )}
        </div>
        <div className="space-y-3 rounded-md bg-subtle p-4 text-[13px]">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Descuento">
              <Input type="number" min={0} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </Field>
            <Field label="IVA (%)">
              <Input type="number" min={0} max={100} step="0.01" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-between"><span>Subtotal</span><span>{formatMoney(totals.subtotalCents, currency)}</span></div>
          {totals.discountCents > 0 && (
            <div className="flex justify-between"><span>Descuento</span><span>-{formatMoney(totals.discountCents, currency)}</span></div>
          )}
          <div className="flex justify-between"><span>IVA</span><span>{formatMoney(totals.taxCents, currency)}</span></div>
          <div className="flex justify-between border-t pt-2 text-[15px] font-extrabold">
            <span>Total</span><span>{formatMoney(totals.totalCents, currency)}</span>
          </div>
        </div>
      </div>

      {error && <p className="text-sm text-danger-text">{error}</p>}
      <div className="flex gap-2">
        <Button onClick={() => void submit()} disabled={saving}>
          {saving ? (initial ? "Guardando…" : "Emitiendo…") : initial ? "Guardar cambios" : "Emitir y ver documento"}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          Cancelar
        </Button>
        <Badge className="ml-auto self-center">
          {initial ? initial.number : `Folio ${profile.folioPrefix ? `${profile.folioPrefix}-` : ""}${String(profile.nextFolio).padStart(4, "0")}`}
        </Badge>
      </div>
    </div>
  );
}
