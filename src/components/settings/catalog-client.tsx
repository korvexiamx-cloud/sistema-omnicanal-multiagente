"use client";

import { parseDurationMinutes } from "@/lib/duration";
import { CatalogPartyEditor, NO_PARTY_EFFECT, PartyFields, type PartyValue } from "@/components/settings/catalog-party-editor";
import { CatalogTeamPicker } from "@/components/settings/catalog-team-picker";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  Car,
  ChevronDown,
  ImageOff,
  Link as LinkIcon,
  Package,
  Plane,
  Plus,
  Trash2,
  Upload,
  Wrench,
  Pencil,
  Monitor,
  Smartphone,
  GraduationCap,
  Ticket,
  Repeat,
  UtensilsCrossed,
  BedDouble,
  CreditCard,
  Sparkles,
  HeartPulse,
  Flower2,
  Scissors,
  PawPrint,
  Cog,
  HardHat,
} from "lucide-react";
import { CatalogMediaSection } from "@/components/settings/catalog-media-section";
import { SendPreviewPanel } from "@/components/settings/send-preview-panel";
import {
  CATALOG_KINDS,
  CATALOG_KIND_META,
  PRICE_MODE_KEY,
  SETUP_FEE_KEY,
  catalogSetupFeeCents,
  PRICE_MODES,
  PRICE_UNIT_KEY,
  catalogPriceMode,
  catalogPriceUnit,
  priceModePrefix,
  type PriceMode,
  cleanAttributes,
  resolveKind,
  type CatalogField,
  type CatalogKind,
} from "@/lib/catalog-kinds";
import { CURRENCIES, parseMoneyField } from "@/lib/money";
import { CatalogAttributeField } from "@/components/settings/catalog-attribute-field";
import { describeAttribute, pastInfo, validateAttr } from "@/lib/catalog-attr";
import { activeOfferCents, effectivePriceCents, offerError, offerPercentOff } from "@/lib/catalog-offer";
import { TAX_RATE_PRESETS, itemRateBp, taxActive, taxPctLabel, totalWithTaxCents } from "@/lib/catalog-tax";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatPhone } from "@/lib/utils";

type Kind = CatalogKind;
type Attributes = Record<string, string | number | null>;

type CatalogItem = {
  id: string;
  kind: Kind;
  name: string;
  description: string | null;
  category: string | null;
  priceCents: number | null;
  /** Precio de oferta opcional (menor al original); null = sin oferta. */
  offerPriceCents: number | null;
  /** IVA que se suma (800 = 8 %, 1600 = 16 %); 0 = sin IVA; null = sin definir. */
  taxRateBp: number | null;
  currency: string | null;
  imageMime: string | null;
  videoMime: string | null;
  linkUrl: string | null;
  stock: number | null;
  attributes: Attributes | null;
  available: boolean;
  /** «Se agenda con cita»: genera su servicio de agenda. */
  bookable: boolean;
  /** «Con videollamada»: la cita sale con su propio enlace de Google Meet. */
  videoCall?: boolean;
  /** ¿Se puede emitir factura de este artículo? */
  invoiceable: boolean;
  updatedAt: string;
};


/** Lo que se puede cambiar desde el modo edición de un artículo. */
type EditPatch = {
  name: string;
  category: string | null;
  description: string | null;
  attributes: Attributes | null;
};

/** Ícono de cada sección; textos y campos viven en `lib/catalog-kinds.ts`. */
const KIND_ICON: Record<Kind, typeof Package> = {
  producto: Package,
  servicio: Wrench,
  vehiculo: Car,
  inmueble: Building2,
  viaje: Plane,
  plataforma: Monitor,
  dispositivo: Smartphone,
  curso: GraduationCap,
  evento: Ticket,
  suscripcion: Repeat,
  alimento: UtensilsCrossed,
  hospedaje: BedDouble,
  financiero: CreditCard,
  salud: HeartPulse,
  flores: Flower2,
  belleza: Scissors,
  mascotas: PawPrint,
  automotriz: Cog,
  construccion: HardHat,
  otro: Sparkles,
};

/** Sección vigente de un artículo; una que ya no existe (p. ej. guardada antes) se ve como «Otro». */
const KIND_META = CATALOG_KIND_META;
const displayKind = (k: string): Kind => resolveKind(k);
const KIND_ORDER: readonly Kind[] = CATALOG_KINDS;
const KIND_FIELDS: Record<Kind, CatalogField[]> = Object.fromEntries(
  CATALOG_KINDS.map((k) => [k, CATALOG_KIND_META[k].fields])
) as Record<Kind, CatalogField[]>;

type Tab = "articulos" | "nuevo";

/**
 * Solo para vistas previas: centavos o null. Para GUARDAR se usa
 * `parseMoneyField`, que rechaza lo inválido con un mensaje en vez de volverlo
 * null (eso borraba el precio al guardar).
 */
function moneyToCents(v: string): number | null {
  const r = parseMoneyField(v);
  return r.ok ? r.cents : null;
}

const selectClass =
  "flex h-9 items-center rounded-md border border-input bg-background px-2 text-sm shadow-sm transition-[border-color,box-shadow] focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";

/** `updatedAt` como sufijo de caché: sube una foto nueva y el navegador la ve. */
function imageSrc(item: CatalogItem): string {
  return `/api/catalog/${item.id}/image?v=${new Date(item.updatedAt).getTime()}`;
}

/** Devuelve el mensaje de error si la subida falla, o null si quedó bien — nunca falla en silencio. */
function uploadImage(
  id: string,
  file: File,
  onProgress?: (pct: number) => void
): Promise<string | null> {
  return uploadFile(`/api/catalog/${id}/image`, file, onProgress);
}

function uploadVideo(
  id: string,
  file: File,
  onProgress?: (pct: number) => void
): Promise<string | null> {
  return uploadFile(`/api/catalog/${id}/video`, file, onProgress);
}

/**
 * XHR en vez de `fetch`: es el único cliente HTTP del navegador que reporta
 * progreso de subida (`upload.onprogress`) — necesario para que el usuario
 * vea algo mientras sube un video pesado en vez de una pantalla congelada.
 */
function uploadFile(
  url: string,
  file: File,
  onProgress?: (pct: number) => void
): Promise<string | null> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(null);
        return;
      }
      const body = (() => {
        try {
          return JSON.parse(xhr.responseText);
        } catch {
          return null;
        }
      })();
      resolve(body?.error?.message ?? `No se pudo subir el archivo (${xhr.status})`);
    };
    xhr.onerror = () =>
      resolve("No se pudo subir el archivo: revisa tu conexión e intenta de nuevo.");
    xhr.ontimeout = () =>
      resolve("La subida tardó demasiado: revisa tu conexión e intenta de nuevo.");
    xhr.timeout = 5 * 60 * 1000;
    xhr.send(file);
  });
}

/** Copia de los atributos con la unidad del precio puesta (o quitada si va vacía). */
function withPriceUnit(attributes: Attributes | null, unit: string): Attributes | null {
  const next: Attributes = { ...(attributes ?? {}) };
  if (unit) next[PRICE_UNIT_KEY] = unit;
  else delete next[PRICE_UNIT_KEY];
  return Object.keys(next).length > 0 ? next : null;
}

/** Copia de los atributos con el tipo de precio puesto («fijo» = sin clave). */
function withPriceMode(attributes: Attributes | null, mode: PriceMode): Attributes | null {
  const next: Attributes = { ...(attributes ?? {}) };
  if (mode !== "fijo") next[PRICE_MODE_KEY] = mode;
  else delete next[PRICE_MODE_KEY];
  return Object.keys(next).length > 0 ? next : null;
}

/** Copia de los atributos con el cargo inicial puesto (en centavos) o quitado si va vacío. */
function withSetupFee(attributes: Attributes | null, cents: number | null): Attributes | null {
  const next: Attributes = { ...(attributes ?? {}) };
  if (cents != null && cents > 0) next[SETUP_FEE_KEY] = cents;
  else delete next[SETUP_FEE_KEY];
  return Object.keys(next).length > 0 ? next : null;
}

/** Duraciones frecuentes de una cita, en minutos (el campo acepta cualquier otro valor). */
const DURATION_PRESETS = [15, 30, 45, 60, 90, 120, 180, 240];

/** Unidades de precio que cubren a varias personas o todo junto; el resto es por UNA persona. */
const GROUP_UNITS = new Set(["por pareja", "por grupo", "por mesa", "por habitación", "paquete completo", "precio total", "por mes", "por semana", "por noche"]);

/** Etiqueta del selector de unidad: aclara que «por consulta», «por sesión»… es por 1 persona, no por grupo. */
function unitLabel(u: string): string {
  return GROUP_UNITS.has(u) || u === "por persona" ? u : `${u} · 1 persona`;
}

/**
 * Precio y tipo de cobro de un artículo, para verlos sin abrirlo: «$200.00 · por persona». Con oferta vigente muestra el
 * precio normal tachado y el de oferta. La unidad es la que se eligió al darlo de alta («por hora», «por persona»…);
 * sin precio dice «Sin precio» para que se note que falta.
 */
function PriceSummary({ item }: { item: { priceCents: number | null; offerPriceCents: number | null; currency: string | null; attributes: Attributes | null } }) {
  const effective = effectivePriceCents(item);
  if (effective == null) return <span className="text-xs text-text-3">Sin precio</span>;
  const fmt = (c: number) => (c / 100).toLocaleString("es-MX", { style: "currency", currency: item.currency || "MXN" });
  const unit = catalogPriceUnit(item.attributes);
  const setupFee = catalogSetupFeeCents(item.attributes);
  const offer = activeOfferCents(item);
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-sm">
      {offer != null && item.priceCents != null && (
        <span className="text-xs text-muted-foreground line-through">{fmt(item.priceCents)}</span>
      )}
      <span className="font-semibold tabular-nums">
        {priceModePrefix(catalogPriceMode(item.attributes))}
        {fmt(effective)}
      </span>
      {unit && <Badge variant="secondary">{unitLabel(unit)}</Badge>}
      {setupFee != null && <span className="text-xs text-muted-foreground">+ {fmt(setupFee)} cargo inicial</span>}
    </span>
  );
}

/** «90» → «1 h 30 min»; «180» → «3 h»; «45» → «45 min». */
function formatMinutes(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

/** Duración en horas y minutos; el valor es el total en minutos (como texto). */
function DurationInput({
  id,
  value,
  onChange,
  small,
}: {
  id: string;
  value: string;
  onChange: (totalMinutes: string) => void;
  small?: boolean;
}) {
  const total = Number(value) || 0;
  const h = Math.floor(total / 60);
  const m = total % 60;
  const cls = cn(small ? "h-7 w-16 text-xs" : "h-8 w-20");
  const unit = small ? "text-xs text-muted-foreground" : "text-sm text-muted-foreground";
  const emit = (hh: number, mm: number) => {
    const t = hh * 60 + mm;
    onChange(t > 0 ? String(t) : "");
  };
  return (
    <>
      <Input
        id={id}
        inputMode="numeric"
        placeholder="0"
        aria-label="Horas"
        className={cls}
        value={total > 0 || h > 0 ? String(h) : ""}
        onChange={(e) => emit(Number(e.target.value.replace(/\D/g, "")) || 0, m)}
      />
      <span className={unit}>h</span>
      <Input
        inputMode="numeric"
        placeholder="0"
        aria-label="Minutos"
        className={cls}
        value={total > 0 ? String(m) : ""}
        onChange={(e) => emit(h, Math.min(59, Number(e.target.value.replace(/\D/g, "")) || 0))}
      />
      <span className={unit}>min</span>
      {total > 0 && <span className={unit}>= {formatMinutes(total)}</span>}
    </>
  );
}

/** Texto que se guarda en el atributo «duracion» (lo que lee la agenda con `parseDurationMinutes`). */
function durationText(minutes: number): string {
  // Forma canónica del campo «duración» (la misma que guarda el campo tipado y lee la agenda).
  if (minutes % 60 === 0) return minutes === 60 ? "1 hora" : `${minutes / 60} horas`;
  return `${minutes} minutos`;
}

/** Minutos válidos de un campo de texto (entero 5–1440) o null. */
function parseMinutesField(v: string): number | null {
  const n = Number(v.trim());
  return Number.isInteger(n) && n >= 5 && n <= 1440 ? n : null;
}

export function CatalogClient() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>("articulos");
  const [filter, setFilter] = useState<Kind | "todos">("todos");
  const [uploadError, setUploadError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/catalog").catch(() => null);
    if (res?.ok) setItems((await res.json()).items);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function remove(id: string) {
    await fetch(`/api/catalog/${id}`, { method: "DELETE" }).catch(() => null);
    void refetch();
  }

  async function edit(id: string, patch: EditPatch) {
    await fetch(`/api/catalog/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
    await refetch();
  }

  async function toggleAvailable(item: CatalogItem) {
    await fetch(`/api/catalog/${item.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ available: !item.available }),
    }).catch(() => null);
    void refetch();
  }

  async function toggleBookable(item: CatalogItem) {
    await fetch(`/api/catalog/${item.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bookable: !item.bookable }),
    }).catch(() => null);
    void refetch();
  }

  async function toggleVideoCall(item: CatalogItem) {
    await fetch(`/api/catalog/${item.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ videoCall: !item.videoCall }),
    }).catch(() => null);
    void refetch();
  }

  async function toggleInvoiceable(item: CatalogItem) {
    await fetch(`/api/catalog/${item.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invoiceable: !item.invoiceable }),
    }).catch(() => null);
    void refetch();
  }

  async function setStock(id: string, stock: number | null) {
    await fetch(`/api/catalog/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stock }),
    }).catch(() => null);
    void refetch();
  }

  async function setPrice(
    id: string,
    patch: {
      priceCents: number | null;
      offerPriceCents?: number | null;
      taxRateBp?: number | null;
      currency?: string;
      attributes?: Attributes | null;
    }
  ): Promise<string | null> {
    const res = await fetch(`/api/catalog/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      return body?.error?.message ?? "No se pudo guardar el precio";
    }
    void refetch();
    return null;
  }

  async function setLink(id: string, linkUrl: string | null) {
    await fetch(`/api/catalog/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ linkUrl }),
    }).catch(() => null);
    void refetch();
  }

  async function sellToContact(id: string, contactId: string): Promise<string | null> {
    const res = await fetch(`/api/catalog/${id}/sell`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ contactId }),
    }).catch(() => null);
    if (!res) return "No se pudo registrar la venta";
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      return body?.error?.message ?? "No se pudo registrar la venta";
    }
    await refetch();
    return null;
  }

  const byKind = useMemo(() => {
    const map = new Map<Kind, CatalogItem[]>();
    for (const kind of KIND_ORDER) map.set(kind, []);
    for (const item of items) map.get(displayKind(item.kind))?.push(item);
    return map;
  }, [items]);

  if (!loaded) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Cargando…
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <header className="border-b px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="text-[17px] font-bold tracking-tight">Catálogo</h2>
      </header>

      {uploadError && (
        <div className="mx-4 mt-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive sm:mx-6">
          {uploadError}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => setUploadError(null)}
          >
            Cerrar
          </button>
        </div>
      )}

      <div className="flex gap-1 border-b px-4 sm:px-6" role="tablist" aria-label="Secciones del catálogo">
        {(
          [
            { id: "articulos", label: "Artículos" },
            { id: "nuevo", label: "Nuevo artículo" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold uppercase transition-colors",
              tab === t.id
                ? "border-brand text-brand-text"
                : "border-transparent text-text-2 hover:text-foreground"
            )}
          >
            {t.label}
            {t.id === "articulos" && items.length > 0 && (
              <span className="ml-1.5 text-text-3">({items.length})</span>
            )}
          </button>
        ))}
      </div>

      <div className="w-full p-4 sm:px-6 sm:py-4">
        {tab === "nuevo" ? (
          <NewItemCard
            onCreated={() => {
              void refetch();
              setTab("articulos");
            }}
            onUploadError={setUploadError}
          />
        ) : items.length === 0 ? (
          <Card>
            <CardContent className="space-y-3 py-10 text-center text-sm text-muted-foreground">
              <p>Sin artículos todavía: agrega lo que el agente puede ofrecer.</p>
              <Button size="sm" onClick={() => setTab("nuevo")}>
                <Plus className="h-4 w-4" /> Nuevo artículo
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por sección">
              <FilterChip active={filter === "todos"} onClick={() => setFilter("todos")}>
                Todos <span className="text-text-3">{items.length}</span>
              </FilterChip>
              {KIND_ORDER.map((kind) => {
                const count = byKind.get(kind)?.length ?? 0;
                if (count === 0) return null;
                const Icon = KIND_ICON[kind];
                return (
                  <FilterChip
                    key={kind}
                    active={filter === kind}
                    onClick={() => setFilter(kind)}
                  >
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                    {KIND_META[kind].label} <span className="text-text-3">{count}</span>
                  </FilterChip>
                );
              })}
            </div>

            <ul className="space-y-2">
              {(filter === "todos" ? items : (byKind.get(filter) ?? [])).map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  onEdit={(patch) => edit(item.id, patch)}
                  onToggleAvailable={() => void toggleAvailable(item)}
                  onToggleBookable={() => void toggleBookable(item)}
                  onToggleInvoiceable={() => void toggleInvoiceable(item)}
                  onToggleVideoCall={() => void toggleVideoCall(item)}
                  onSetStock={(stock) => void setStock(item.id, stock)}
                  onSetPrice={(patch) => setPrice(item.id, patch)}
                  onSetLink={(linkUrl) => void setLink(item.id, linkUrl)}
                  onMediaChanged={() => void refetch()}
                  onRemove={() => void remove(item.id)}
                  onSell={(contactId) => sellToContact(item.id, contactId)}
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
        active
          ? "border-brand bg-brand-tint text-brand-text"
          : "border-border text-text-2 hover:border-border-strong"
      )}
    >
      {children}
    </button>
  );
}

function ItemRow({
  item,
  onEdit,
  onToggleAvailable,
  onToggleBookable,
  onToggleInvoiceable,
  onToggleVideoCall,
  onSetStock,
  onSetPrice,
  onSetLink,
  onMediaChanged,
  onRemove,
  onSell,
}: {
  item: CatalogItem;
  onEdit: (patch: EditPatch) => Promise<void>;
  onToggleAvailable: () => void;
  onToggleBookable: () => void;
  onToggleInvoiceable: () => void;
  onToggleVideoCall: () => void;
  onSetStock: (stock: number | null) => void;
  onSetPrice: (patch: {
    priceCents: number | null;
    offerPriceCents?: number | null;
    taxRateBp?: number | null;
    currency?: string;
    attributes?: Attributes | null;
  }) => Promise<string | null>;
  onSetLink: (linkUrl: string | null) => void;
  /** La multimedia cambió (subida, borrado, orden): refresca el artículo (miniatura principal). */
  onMediaChanged: () => void;
  onRemove: () => void;
  /** Registra la venta/asignación a un contacto; null = ok, string = error a mostrar. */
  onSell: (contactId: string) => Promise<string | null>;
}) {
  // Sube al cambiar la multimedia: la vista previa de envío se vuelve a pedir.
  const [mediaVersion, setMediaVersion] = useState(0);
  const [stockDraft, setStockDraft] = useState(
    item.stock != null ? String(item.stock) : ""
  );
  useEffect(
    () => setStockDraft(item.stock != null ? String(item.stock) : ""),
    [item.stock]
  );
  const savedDuration = parseDurationMinutes(item.attributes?.duracion);
  const [durationDraft, setDurationDraft] = useState(savedDuration ? String(savedDuration) : "");
  const [durationMsg, setDurationMsg] = useState<string | null>(null);
  useEffect(() => setDurationDraft(savedDuration ? String(savedDuration) : ""), [savedDuration]);
  const durationChanged = durationDraft.trim() !== (savedDuration ? String(savedDuration) : "");
  const stockChanged =
    stockDraft.trim() !== (item.stock != null ? String(item.stock) : "");
  const initialPrice = item.priceCents != null ? String(item.priceCents / 100) : "";
  const [priceDraft, setPriceDraft] = useState(initialPrice);
  const [currencyDraft, setCurrencyDraft] = useState(item.currency || "MXN");
  const initialOffer = item.offerPriceCents != null ? String(item.offerPriceCents / 100) : "";
  const [offerDraft, setOfferDraft] = useState(initialOffer);
  const [offerMsg, setOfferMsg] = useState<string | null>(null);
  const initialTax = item.taxRateBp != null ? String(item.taxRateBp) : "";
  const [taxDraft, setTaxDraft] = useState(initialTax);
  const savedUnit = catalogPriceUnit(item.attributes) ?? "";
  const [unitDraft, setUnitDraft] = useState(savedUnit);
  useEffect(() => setUnitDraft(savedUnit), [savedUnit]);
  const savedMode = catalogPriceMode(item.attributes);
  const [modeDraft, setModeDraft] = useState<PriceMode>(savedMode);
  useEffect(() => setModeDraft(savedMode), [savedMode]);
  const savedSetup = catalogSetupFeeCents(item.attributes);
  const savedSetupText = savedSetup != null ? String(savedSetup / 100) : "";
  const [setupDraft, setSetupDraft] = useState(savedSetupText);
  useEffect(() => setSetupDraft(savedSetupText), [savedSetupText]);
  const unitOptions = KIND_META[displayKind(item.kind)].priceUnits;
  useEffect(() => {
    setPriceDraft(item.priceCents != null ? String(item.priceCents / 100) : "");
    setOfferDraft(item.offerPriceCents != null ? String(item.offerPriceCents / 100) : "");
    setCurrencyDraft(item.currency || "MXN");
    setTaxDraft(item.taxRateBp != null ? String(item.taxRateBp) : "");
  }, [item.priceCents, item.offerPriceCents, item.taxRateBp, item.currency]);
  const priceChanged =
    priceDraft.trim() !== initialPrice ||
    offerDraft.trim() !== initialOffer ||
    taxDraft !== initialTax ||
    currencyDraft !== (item.currency || "MXN") ||
    unitDraft !== savedUnit ||
    modeDraft !== savedMode ||
    setupDraft.trim() !== savedSetupText;

  const [linkDraft, setLinkDraft] = useState(item.linkUrl ?? "");
  useEffect(() => setLinkDraft(item.linkUrl ?? ""), [item.linkUrl]);
  const linkChanged = linkDraft.trim() !== (item.linkUrl ?? "");

  const [sellOpen, setSellOpen] = useState(false);
  const [sellQuery, setSellQuery] = useState("");
  const [sellResults, setSellResults] = useState<{ id: string; name: string; phone: string | null }[]>([]);
  const [sellBusy, setSellBusy] = useState(false);
  const [sellError, setSellError] = useState<string | null>(null);

  useEffect(() => {
    if (!sellOpen || sellQuery.trim().length < 2) {
      setSellResults([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/contacts?q=${encodeURIComponent(sellQuery.trim())}`).catch(
        () => null
      );
      if (cancelled || !res?.ok) return;
      const body = await res.json();
      setSellResults(
        (body.contacts ?? []).map((c: { id: string; name: string; phone: string | null }) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
        }))
      );
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [sellOpen, sellQuery]);

  async function sell(contactId: string) {
    setSellBusy(true);
    setSellError(null);
    const err = await onSell(contactId);
    setSellBusy(false);
    if (err) {
      setSellError(err);
      return;
    }
    setSellOpen(false);
    setSellQuery("");
    setSellResults([]);
  }

  const [editing, setEditing] = useState(false);
  // Cada artículo va contraído por defecto: la lista se lee de un vistazo y el detalle se abre al tocarlo.
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nameDraft, setNameDraft] = useState(item.name);
  const [categoryDraft, setCategoryDraft] = useState(item.category ?? "");
  const [descDraft, setDescDraft] = useState(item.description ?? "");
  const [attrDraft, setAttrDraft] = useState<Record<string, string>>({});
  const [editError, setEditError] = useState<string | null>(null);

  function startEditing() {
    setEditError(null);
    setOpen(true);
    setNameDraft(item.name);
    setCategoryDraft(item.category ?? "");
    setDescDraft(item.description ?? "");
    setAttrDraft(
      Object.fromEntries(
        KIND_FIELDS[displayKind(item.kind)].map((f) => [f.key, String(cleanAttributes(item.attributes)[f.key] ?? "")])
      )
    );
    setEditing(true);
  }

  async function saveEdit() {
    // Lo que se cambió debe encajar con el tipo del campo; el texto libre antiguo que nadie tocó se conserva tal cual.
    const saved = cleanAttributes(item.attributes);
    for (const f of KIND_FIELDS[displayKind(item.kind)]) {
      const v = (attrDraft[f.key] ?? "").trim();
      if (v && v !== String(saved[f.key] ?? "")) {
        const problem = validateAttr(f, v, { defaultCurrency: item.currency ?? undefined });
        if (problem) {
          setEditError(problem);
          return;
        }
      }
    }
    setSaving(true);
    // Se conservan los atributos que este formulario no muestra.
    const attributes: Attributes = cleanAttributes(item.attributes);
    for (const f of KIND_FIELDS[displayKind(item.kind)]) {
      const v = (attrDraft[f.key] ?? "").trim();
      if (v) attributes[f.key] = v;
      else delete attributes[f.key];
    }
    await onEdit({
      name: nameDraft.trim(),
      category: categoryDraft.trim() || null,
      description: descDraft.trim() || null,
      attributes: Object.keys(attributes).length > 0 ? attributes : null,
    });
    setSaving(false);
    setEditing(false);
  }

  const attributeEntries = Object.entries(cleanAttributes(item.attributes)).filter(
    ([k, v]) => v !== null && v !== "" && k !== PRICE_UNIT_KEY && k !== PRICE_MODE_KEY && k !== SETUP_FEE_KEY
  );
  const past = pastInfo(item.kind, cleanAttributes(item.attributes));

  return (
    <li id={`catalog-item-${item.id}`} tabIndex={-1} className="flex items-start gap-3 rounded-md border p-3 outline-none">
      <div className="min-w-0 flex-1 text-sm">
        {editing ? (
          <div className="space-y-2 rounded-md border bg-subtle p-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`edit-name-${item.id}`}>Nombre</Label>
                <Input
                  id={`edit-name-${item.id}`}
                  value={nameDraft}
                  maxLength={200}
                  onChange={(e) => setNameDraft(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`edit-cat-${item.id}`}>Categoría</Label>
                <Input
                  id={`edit-cat-${item.id}`}
                  value={categoryDraft}
                  maxLength={100}
                  onChange={(e) => setCategoryDraft(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`edit-desc-${item.id}`}>Descripción</Label>
              <Textarea
                id={`edit-desc-${item.id}`}
                rows={6}
                maxLength={2000}
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
              />
              <p className="text-right text-xs text-text-3">{descDraft.length}/2000</p>
            </div>
            {KIND_FIELDS[displayKind(item.kind)].length > 0 && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {KIND_FIELDS[displayKind(item.kind)].map((f) => (
                  <CatalogAttributeField
                    key={f.key}
                    field={f}
                    idPrefix={`edit-${item.id}`}
                    value={attrDraft[f.key] ?? ""}
                    siblings={attrDraft}
                    defaultCurrency={item.currency ?? undefined}
                    onChange={(v) => {
                      setEditError(null);
                      setAttrDraft((d) => ({ ...d, [f.key]: v }));
                    }}
                  />
                ))}
              </div>
            )}
            {editError && (
              <p role="alert" className="text-xs text-destructive">
                {editError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" size="sm" disabled={saving} onClick={() => setEditing(false)}>
                Cancelar
              </Button>
              <Button size="sm" disabled={saving || !nameDraft.trim()} onClick={() => void saveEdit()}>
                {saving ? "Guardando…" : "Guardar cambios"}
              </Button>
            </div>
          </div>
        ) : (
          <>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={open ? `Contraer ${item.name}` : `Ver detalle de ${item.name}`}
            className="-ml-1 rounded p-0.5 text-text-3 hover:bg-muted hover:text-foreground"
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
          </button>
          <p className="font-medium">{item.name}</p>
          {item.category && <Badge variant="secondary">{item.category}</Badge>}
          <Badge
            variant={item.available && item.stock !== 0 ? "secondary" : "warning"}
          >
            {!item.available
              ? "Pausado"
              : item.stock === 0
                ? "Agotado"
                : "Disponible"}
          </Badge>
          <PriceSummary item={item} />
        </div>
        {open && item.description && (
          <p className="mt-0.5 text-muted-foreground">{item.description}</p>
        )}
        {open && attributeEntries.length > 0 && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {attributeEntries
              .map(([k, v]) => {
                const d = describeAttribute(item.kind, k, v, { defaultCurrency: item.currency ?? undefined, past });
                return `${d.label}: ${d.text}`;
              })
              .join(" · ")}
          </p>
        )}
          </>
        )}
        {(open || editing) && (
          <>
        {item.linkUrl && (
          <a
            href={item.linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-0.5 flex items-center gap-1 text-xs text-brand-text underline"
          >
            <LinkIcon className="h-3 w-3" /> Ver enlace
          </a>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Label htmlFor={`price-${item.id}`} className="text-xs font-normal text-muted-foreground">
            Precio:
          </Label>
          <Input
            id={`price-${item.id}`}
            inputMode="decimal"
            placeholder="a consultar"
            className="h-7 w-24 text-xs"
            value={priceDraft}
            onChange={(e) => setPriceDraft(e.target.value)}
          />
          <select
            aria-label="Tipo de precio"
            title="Precio fijo, o «desde» / «a partir de» cuando el costo final depende de cada caso."
            className={cn(selectClass, "h-7 px-1.5 text-xs")}
            value={modeDraft}
            onChange={(e) => setModeDraft(e.target.value as PriceMode)}
          >
            {PRICE_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Moneda"
            className={cn(selectClass, "h-7 px-1.5 text-xs")}
            value={currencyDraft}
            onChange={(e) => setCurrencyDraft(e.target.value)}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {unitOptions.length > 0 && (
            <select
              aria-label="Unidad del precio"
              className={cn(selectClass, "h-7 px-1.5 text-xs")}
              value={unitDraft}
              onChange={(e) => setUnitDraft(e.target.value)}
            >
              <option value="">sin unidad</option>
              {unitOptions.map((u) => (
                <option key={u} value={u}>
                  {unitLabel(u)}
                </option>
              ))}
            </select>
          )}
          <Label htmlFor={`offer-${item.id}`} className="ml-2 text-xs font-normal text-muted-foreground">
            Oferta:
          </Label>
          <Input
            id={`offer-${item.id}`}
            inputMode="decimal"
            placeholder="sin oferta"
            title="Opcional. Debe ser menor al precio original; el original se muestra tachado."
            className="h-7 w-24 text-xs"
            value={offerDraft}
            onChange={(e) => {
              setOfferDraft(e.target.value);
              setOfferMsg(null);
            }}
          />
          <Label htmlFor={`tax-${item.id}`} className="ml-2 text-xs font-normal text-muted-foreground">
            IVA:
          </Label>
          <select
            id={`tax-${item.id}`}
            title="IVA que se suma al precio de este artículo. El cliente ve el total con IVA y Stripe cobra el total."
            className={cn(selectClass, "h-7 px-1.5 text-xs")}
            value={taxDraft}
            onChange={(e) => setTaxDraft(e.target.value)}
          >
            <option value="">sin definir</option>
            {TAX_RATE_PRESETS.map((t) => (
              <option key={t.bp} value={String(t.bp)}>
                {t.label}
              </option>
            ))}
            {taxDraft !== "" && !TAX_RATE_PRESETS.some((t) => String(t.bp) === taxDraft) && (
              <option value={taxDraft}>+ {taxPctLabel(Number(taxDraft))} IVA</option>
            )}
          </select>
          <label
            className="flex items-center gap-1 text-xs text-muted-foreground"
            title="Pago único opcional, además del precio: setup, alta, instalación…"
          >
            Cargo inicial:
            <Input
              inputMode="decimal"
              className="h-7 w-24 px-2 text-xs"
              placeholder="sin cargo"
              value={setupDraft}
              onChange={(e) => setSetupDraft(e.target.value)}
            />
          </label>
          {priceChanged && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7"
              onClick={async () => {
                const priceF = parseMoneyField(priceDraft, "El precio");
                const offerF = parseMoneyField(offerDraft, "El precio de oferta");
                const setupF = parseMoneyField(setupDraft, "El cargo inicial");
                if (!priceF.ok || !offerF.ok || !setupF.ok) {
                  setOfferMsg(
                    !priceF.ok ? priceF.message : !offerF.ok ? offerF.message : !setupF.ok ? setupF.message : null
                  );
                  return;
                }
                const price = priceF.cents;
                const offer = offerF.cents;
                const problem = offerError(price, offer);
                if (problem) {
                  setOfferMsg(problem);
                  return;
                }
                setOfferMsg(null);
                const err = await onSetPrice({
                  priceCents: price,
                  offerPriceCents: offer,
                  taxRateBp: taxDraft === "" ? null : Number(taxDraft),
                  currency: currencyDraft,
                  attributes: withSetupFee(withPriceMode(withPriceUnit(item.attributes, unitDraft), modeDraft), setupF.cents),
                });
                if (err) setOfferMsg(err);
              }}
            >
              Guardar
            </Button>
          )}
        </div>
        {offerMsg && <p className="mt-1 text-xs text-destructive">{offerMsg}</p>}
        {taxActive(item) && effectivePriceCents(item) != null && (
          <p className="mt-1 text-xs text-muted-foreground">
            + IVA {taxPctLabel(itemRateBp(item))}: el cliente paga{" "}
            <span className="font-semibold text-foreground">
              {(totalWithTaxCents(effectivePriceCents(item)!, item) / 100).toLocaleString("es-MX", {
                style: "currency",
                currency: item.currency || "MXN",
              })}
            </span>
            {activeOfferCents(item) != null ? " (con la oferta)" : ""}
          </p>
        )}
        {(() => {
          const off = activeOfferCents(item);
          if (off == null || item.priceCents == null) return null;
          const fmt = (c: number) =>
            (c / 100).toLocaleString("es-MX", { style: "currency", currency: item.currency || "MXN" });
          return (
            <p className="mt-1 flex items-center gap-1.5 text-xs">
              <span className="rounded-full bg-danger-tint px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-danger-text">
                Oferta{offerPercentOff(item) ? ` -${offerPercentOff(item)}%` : ""}
              </span>
              <span className="text-muted-foreground line-through">{fmt(item.priceCents)}</span>
              <span className="font-semibold">{fmt(off)}</span>
            </p>
          );
        })()}

        <div className="mt-1.5 flex items-center gap-1.5">
          <Label htmlFor={`stock-${item.id}`} className="text-xs font-normal text-muted-foreground">
            Cupos/stock:
          </Label>
          <Input
            id={`stock-${item.id}`}
            inputMode="numeric"
            placeholder="sin límite"
            className="h-7 w-24 text-xs"
            value={stockDraft}
            onChange={(e) => setStockDraft(e.target.value)}
          />
          {stockChanged && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7"
              onClick={() => {
                const n = stockDraft.trim();
                onSetStock(n === "" ? null : Number(n));
              }}
            >
              Guardar
            </Button>
          )}
          {item.stock !== 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={() => {
                setSellOpen((v) => !v);
                setSellError(null);
              }}
            >
              Vender / asignar
            </Button>
          )}
          {item.stock === 0 && (
            <span className="text-xs text-muted-foreground">Sin cupos/stock</span>
          )}
        </div>

        <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-border-strong"
            checked={item.bookable}
            onChange={onToggleBookable}
          />
          Se agenda con cita
        </label>
        {item.bookable && (
          <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-border-strong"
              checked={item.videoCall === true}
              onChange={onToggleVideoCall}
            />
            Con videollamada (Google Meet)
            <span className="text-xs text-muted-foreground">(cada cita sale con su enlace)</span>
          </label>
        )}
        <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-border-strong"
            checked={item.invoiceable}
            onChange={onToggleInvoiceable}
          />
          Facturable
          {!item.invoiceable && <span className="text-xs text-muted-foreground">(no se emite factura de este artículo)</span>}
        </label>
        {item.bookable && (
          <>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Label htmlFor={`dur-${item.id}`} className="text-xs font-normal text-muted-foreground">
                Duración:
              </Label>
              <DurationInput id={`dur-${item.id}`} value={durationDraft} onChange={setDurationDraft} small />
              <select
                aria-label="Duraciones frecuentes"
                className="h-7 rounded-md border bg-background px-1.5 text-xs"
                value=""
                onChange={(e) => e.target.value && setDurationDraft(e.target.value)}
              >
                <option value="">Elegir…</option>
                {DURATION_PRESETS.map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes(m)}
                  </option>
                ))}
              </select>
              {durationChanged && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7"
                  onClick={async () => {
                    const m = parseMinutesField(durationDraft);
                    if (m == null) {
                      setDurationMsg("Pon una duración de 5 minutos a 24 horas.");
                      return;
                    }
                    setDurationMsg(null);
                    const err = await onSetPrice({
                      priceCents: item.priceCents,
                      attributes: { ...(item.attributes ?? {}), duracion: durationText(m) },
                    });
                    if (err) setDurationMsg(err);
                  }}
                >
                  Guardar
                </Button>
              )}
            </div>
            {durationMsg && <p className="mt-1 text-xs text-destructive">{durationMsg}</p>}
            <p className="mt-1 text-xs text-text-3">
              {savedDuration
                ? `Cada cita dura ${formatMinutes(savedDuration)}. El agente ofrece horarios donde cabe en la agenda de cada profesional.`
                : "Falta la duración: sin ella la cita no se puede calcular con precisión. Ponla aquí; es el único lugar donde se define."}
            </p>
          </>
        )}
        {item.bookable && (
          <CatalogPartyEditor
            itemId={item.id}
            durationMinutes={savedDuration}
            priceCents={effectivePriceCents(item)}
            currency={item.currency}
          />
        )}
        {item.bookable && <CatalogTeamPicker itemId={item.id} />}

        {sellOpen && (
          <div className="mt-1.5 rounded-md border bg-muted/30 p-2">
            <p className="mb-1 text-xs text-muted-foreground">
              Busca al contacto que compró/recibió este artículo — es opcional, solo lleva la
              cuenta y descuenta el cupo si tiene límite.
            </p>
            <Input
              autoFocus
              placeholder="Nombre o teléfono…"
              className="h-7 text-xs"
              value={sellQuery}
              onChange={(e) => setSellQuery(e.target.value)}
            />
            {sellError && <p className="mt-1 text-xs text-destructive">{sellError}</p>}
            {sellResults.length > 0 && (
              <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
                {sellResults.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      disabled={sellBusy}
                      className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left text-xs hover:bg-accent disabled:opacity-50"
                      onClick={() => void sell(c.id)}
                    >
                      <span>{c.name}</span>
                      {c.phone && (
                        <span className="text-muted-foreground">{formatPhone(c.phone)}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mt-1.5 flex items-center gap-1.5">
          <Label htmlFor={`link-${item.id}`} className="text-xs font-normal text-muted-foreground">
            Enlace:
          </Label>
          <Input
            id={`link-${item.id}`}
            placeholder="https://…"
            className="h-7 flex-1 text-xs"
            value={linkDraft}
            onChange={(e) => setLinkDraft(e.target.value)}
          />
          {linkChanged && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7"
              onClick={() => {
                const v = linkDraft.trim();
                onSetLink(v === "" ? null : v);
              }}
            >
              Guardar
            </Button>
          )}
        </div>
              <CatalogMediaSection
          itemId={item.id}
          onChanged={() => {
            setMediaVersion((v) => v + 1);
            onMediaChanged();
          }}
          leading={
            item.imageMime ? (
              // eslint-disable-next-line @next/next/no-img-element -- foto propia servida por la app, no un dominio remoto que optimizar.
              <img src={imageSrc(item)} alt={item.name} className="h-full w-full rounded-md border object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center rounded-md border border-dashed text-muted-foreground">
                <ImageOff className="h-5 w-5" />
              </div>
            )
          }
        />
        <SendPreviewPanel endpoint={`/api/catalog/${item.id}/preview`} refreshKey={`${mediaVersion}|${JSON.stringify(item)}`} />
          </>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button variant="ghost" size="sm" disabled={editing} onClick={startEditing}>
          <Pencil className="h-3.5 w-3.5" />
          Editar
        </Button>
        <Button variant="ghost" size="sm" onClick={onToggleAvailable}>
          {item.available ? "Pausar" : "Reactivar"}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Eliminar artículo"
          onClick={onRemove}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </li>
  );
}

function NewItemCard({
  onCreated,
  onUploadError,
}: {
  onCreated: () => void;
  onUploadError: (message: string | null) => void;
}) {
  const [kind, setKind] = useState<Kind>("producto");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [offer, setOffer] = useState("");
  const [offerMsg, setOfferMsg] = useState<string | null>(null);
  const [taxRate, setTaxRate] = useState("");
  const [currency, setCurrency] = useState<string>("MXN");
  const [priceUnit, setPriceUnit] = useState<string>(KIND_META.producto.priceUnits[0] ?? "");
  const [priceMode, setPriceMode] = useState<PriceMode>("fijo");
  const [setupFee, setSetupFee] = useState("");
  const [link, setLink] = useState("");
  const [stock, setStock] = useState("");
  const [available, setAvailable] = useState(true);
  const [bookable, setBookable] = useState(false);
  const [invoiceable, setInvoiceable] = useState(true);
  const [videoCall, setVideoCall] = useState(false);
  const [duration, setDuration] = useState("");
  const [party, setParty] = useState<PartyValue>(NO_PARTY_EFFECT);
  const [image, setImage] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  function setAttr(key: string, value: string) {
    setAttrs((prev) => ({ ...prev, [key]: value }));
  }

  async function add() {
    if (!name.trim()) return;
    const priceF = parseMoneyField(price, "El precio");
    const offerF = parseMoneyField(offer, "El precio de oferta");
    const setupF = parseMoneyField(setupFee, "El cargo inicial");
    if (!priceF.ok || !offerF.ok || !setupF.ok) {
      setOfferMsg(!priceF.ok ? priceF.message : !offerF.ok ? offerF.message : !setupF.ok ? setupF.message : null);
      return;
    }
    const offerCents = offerF.cents;
    const problem = offerError(priceF.cents, offerCents);
    if (problem) {
      setOfferMsg(problem);
      return;
    }
    setOfferMsg(null);
    const durationMin = bookable ? parseMinutesField(duration) : null;
    if (bookable && durationMin == null) {
      onUploadError("Un artículo que se agenda con cita necesita su duración en minutos (de 5 a 1440).");
      return;
    }
    const priceCents = priceF.cents ?? undefined;
    const stockNum = stock.trim() ? Number(stock) : undefined;
    const attributes: Attributes = {};
    for (const field of KIND_FIELDS[kind]) {
      const v = attrs[field.key]?.trim();
      if (!v) continue;
      const problem = validateAttr(field, v, { defaultCurrency: currency });
      if (problem) {
        onUploadError(problem);
        return;
      }
      attributes[field.key] = v;
    }
    if (priceUnit && KIND_META[kind].priceUnits.includes(priceUnit)) {
      attributes[PRICE_UNIT_KEY] = priceUnit;
    }
    if (priceMode !== "fijo") attributes[PRICE_MODE_KEY] = priceMode;
    if (setupF.cents != null && setupF.cents > 0) attributes[SETUP_FEE_KEY] = setupF.cents;
    if (durationMin != null) attributes.duracion = durationText(durationMin);
    const res = await fetch("/api/catalog", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind,
        name,
        description: description || undefined,
        category: category || undefined,
        priceCents,
        offerPriceCents: offerCents ?? undefined,
        taxRateBp: taxRate === "" ? undefined : Number(taxRate),
        currency,
        linkUrl: link.trim() || undefined,
        stock:
          stockNum != null && !Number.isNaN(stockNum) ? stockNum : undefined,
        available,
        bookable,
        videoCall: bookable && videoCall,
        invoiceable,
        attributes: Object.keys(attributes).length > 0 ? attributes : undefined,
      }),
    }).catch(() => null);
    // La foto se sube DESPUÉS de crear: el artículo necesita existir primero
    // para tener dónde guardarla — mismo motivo que un favicon no se sube
    // antes de que la organización tenga id.
    if (res?.ok && bookable && (party.extraMinutesPerPerson > 0 || party.pricePerPerson)) {
      const { item } = (await res.clone().json()) as { item: { id: string } };
      const pr = await fetch(`/api/catalog/${item.id}/party`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(party),
      }).catch(() => null);
      if (!pr?.ok) onUploadError("El artículo se creó, pero no se pudo guardar el tiempo y cobro por persona; edítalo en el artículo.");
    }
    if (res?.ok && (image || video)) {
      const { item } = await res.json();
      if (image) {
        const err = await uploadImage(item.id, image);
        if (err) onUploadError(err);
      }
      if (video) {
        const err = await uploadVideo(item.id, video);
        if (err) onUploadError(err);
      }
    }
    setName("");
    setDescription("");
    setCategory("");
    setPrice("");
    setOffer("");
    setTaxRate("");
    setCurrency("MXN");
    setPriceUnit(KIND_META[kind].priceUnits[0] ?? "");
    setLink("");
    setStock("");
    setAvailable(true);
    setBookable(false);
    setDuration("");
    setParty(NO_PARTY_EFFECT);
    setImage(null);
    setVideo(null);
    setAttrs({});
    onCreated();
  }

  return (
    <Card>
      <CardContent className="space-y-6 pt-6">
        <div>
          <h3 className="text-[15px] font-bold tracking-tight">Nuevo artículo</h3>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {KIND_ORDER.map((k) => {
            const meta = KIND_META[k];
            const Icon = KIND_ICON[k];
            const selected = kind === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setKind(k);
                  setPriceUnit(KIND_META[k].priceUnits[0] ?? "");
                }}
                className={cn(
                  "flex flex-col items-center gap-1.5 rounded-lg border p-3 text-center transition-colors",
                  selected
                    ? "border-brand bg-brand-tint"
                    : "border-border hover:border-border-strong"
                )}
              >
                <Icon
                  className={cn("h-5 w-5", selected ? "text-brand-text" : "text-muted-foreground")}
                  strokeWidth={1.8}
                />
                <span className={cn("text-xs font-semibold", selected && "text-brand-text")}>
                  {meta.label}
                </span>
              </button>
            );
          })}
        </div>

        <FormBox title="Información básica">
          <div className="space-y-1.5">
            <Label htmlFor="catalog-name">Nombre</Label>
            <Input
              id="catalog-name"
              placeholder="p. ej. Consulta general"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="catalog-category">Categoría</Label>
            <Input
              id="catalog-category"
              placeholder="p. ej. Servicios"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="catalog-description">Descripción</Label>
            <Textarea
              id="catalog-description"
              rows={3}
              placeholder="Lo que el cliente necesita saber para decidir…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </FormBox>

        <FormBox title="Precio">
          <div className="space-y-1.5">
            <Label htmlFor="catalog-price">Precio</Label>
            <div className="flex gap-1.5">
              <Input
                id="catalog-price"
                inputMode="decimal"
                placeholder="p. ej. 350"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
              <select
                aria-label="Moneda"
                className={cn(selectClass, "w-[4.5rem] shrink-0")}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="catalog-offer">Precio de oferta (opcional)</Label>
              <Input
                id="catalog-offer"
                inputMode="decimal"
                placeholder="sin oferta"
                value={offer}
                onChange={(e) => {
                  setOffer(e.target.value);
                  setOfferMsg(null);
                }}
              />
              {offerMsg && <p className="text-xs text-destructive">{offerMsg}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="catalog-tax">IVA de este precio</Label>
              <select
                id="catalog-tax"
                className={cn(selectClass, "w-full")}
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
              >
                <option value="">sin definir</option>
                {TAX_RATE_PRESETS.map((t) => (
                  <option key={t.bp} value={String(t.bp)}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="catalog-setup-fee">Cargo inicial (opcional)</Label>
              <Input
                id="catalog-setup-fee"
                inputMode="decimal"
                placeholder="Ej. 1000"
                value={setupFee}
                onChange={(e) => setSetupFee(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="catalog-price-mode">Tipo de precio</Label>
              <select
                id="catalog-price-mode"
                className={cn(selectClass, "w-full")}
                value={priceMode}
                onChange={(e) => setPriceMode(e.target.value as PriceMode)}
              >
                {PRICE_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            {KIND_META[kind].priceUnits.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="catalog-price-unit">El precio es…</Label>
                <select
                  id="catalog-price-unit"
                  className={cn(selectClass, "w-full")}
                  value={priceUnit}
                  onChange={(e) => setPriceUnit(e.target.value)}
                >
                  <option value="">sin unidad</option>
                  {KIND_META[kind].priceUnits.map((u) => (
                    <option key={u} value={u}>
                      {unitLabel(u)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </FormBox>

        {KIND_FIELDS[kind].length > 0 && (
          <div className="space-y-3 rounded-lg border bg-subtle p-4">
            <div>
              <p className="text-sm font-semibold uppercase">Detalles de {KIND_META[kind].label.toLowerCase()}</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {KIND_FIELDS[kind].map((field) => (
                <CatalogAttributeField
                  key={`${kind}-${field.key}`}
                  field={field}
                  idPrefix="catalog-attr"
                  value={attrs[field.key] ?? ""}
                  siblings={attrs}
                  defaultCurrency={currency}
                  onChange={(v) => setAttr(field.key, v)}
                />
              ))}
            </div>
          </div>
        )}

        <FormBox
          title="Multimedia y enlace"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="catalog-image">Foto (opcional)</Label>
              <input
                ref={fileInput}
                id="catalog-image"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => setImage(e.target.files?.[0] ?? null)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={() => fileInput.current?.click()}
              >
                <Upload className="h-4 w-4" />
                {image ? image.name : "Elegir imagen…"}
              </Button>
              <p className="text-xs text-muted-foreground">PNG, JPEG o WebP, máx. 5 MB.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="catalog-video">Video (opcional)</Label>
              <input
                ref={videoInput}
                id="catalog-video"
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => setVideo(e.target.files?.[0] ?? null)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={() => videoInput.current?.click()}
              >
                <Upload className="h-4 w-4" />
                {video ? video.name : "Elegir video…"}
              </Button>
              <p className="text-xs text-muted-foreground">Cualquier formato (lo comprimimos automáticamente).</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="catalog-link">Enlace (opcional)</Label>
            <Input
              id="catalog-link"
              placeholder="https://… catálogo en línea, tienda, más información"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </div>
        </FormBox>

        <FormBox title="Disponibilidad y opciones">
          <div className="space-y-1.5">
            <Label htmlFor="catalog-stock">Cupos/stock (opcional)</Label>
            <Input
              id="catalog-stock"
              inputMode="numeric"
              className="sm:max-w-xs"
              placeholder="Deja vacío si no aplica"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border-strong"
                checked={available}
                onChange={(e) => setAvailable(e.target.checked)}
              />
              Disponible desde ahora
            </label>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border-strong"
                checked={bookable}
                onChange={(e) => setBookable(e.target.checked)}
              />
              Se agenda con cita
            </label>
            {bookable && (
              <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border-strong"
                  checked={videoCall}
                  onChange={(e) => setVideoCall(e.target.checked)}
                />
                Con videollamada (Google Meet)
              </label>
            )}
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border-strong"
                checked={invoiceable}
                onChange={(e) => setInvoiceable(e.target.checked)}
              />
              Facturable
            </label>
          </div>
          {bookable && (
          <div className="flex items-center gap-1.5">
            <Label htmlFor="new-duration" className="text-xs font-normal text-muted-foreground">
              Duración:
            </Label>
            <DurationInput id="new-duration" value={duration} onChange={setDuration} />
          </div>
        )}
          {bookable && (
          <PartyFields
            value={party}
            onChange={setParty}
            durationMinutes={parseMinutesField(duration)}
            priceCents={price.trim() ? moneyToCents(price) : null}
            currency={currency}
          />
        )}
        </FormBox>

        <Button size="sm" onClick={() => void add()} disabled={!name.trim()}>
          <Plus className="h-4 w-4" /> Agregar artículo
        </Button>
      </CardContent>
    </Card>
  );
}

/** Sección encajonada del formulario de «Nuevo artículo» (mismo aspecto que «Detalles de…»). */
function FormBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-lg border bg-subtle p-4">
      <p className="text-sm font-semibold uppercase">{title}</p>
      {children}
    </section>
  );
}
