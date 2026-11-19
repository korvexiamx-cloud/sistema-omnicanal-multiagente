import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { CATALOG_KINDS } from "@/lib/catalog-kinds";

/* ============================================================
 * Auth (Better Auth + plugin organization)
 * ============================================================ */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /**
   * Multi-tenant: súper-admin de INSTANCIA (crea y ve organizaciones-cliente
   * en /admin/clientes), no un rol de ninguna organización en particular.
   *
   * Se marca sola en el usuario que crea la PRIMERA organización de la
   * instancia (igual que Chatwoot: el primer registro es el admin) — ver
   * `onUserCreated` en server/auth/on-signup.ts. `SUPERADMIN_EMAILS` sigue
   * funcionando como mecanismo adicional (útil para promover a alguien más
   * después, o para instancias que ya lo configuraban así).
   */
  isSuperAdmin: boolean("is_super_admin").notNull().default(false),
  /** 2FA opcional (TOTP): el usuario lo activa desde Ajustes → Seguridad. */
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * 2FA (plugin `twoFactor` de Better Auth, método TOTP): un secreto y un set
 * de códigos de respaldo por usuario. `secret` y `backupCodes` viajan
 * cifrados por el propio plugin con `BETTER_AUTH_SECRET` — jamás en plano.
 */
export const twoFactor = pgTable("two_factor", {
  id: text("id").primaryKey(),
  secret: text("secret").notNull(),
  backupCodes: text("backup_codes").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  verified: boolean("verified").notNull().default(true),
  failedVerificationCount: integer("failed_verification_count")
    .notNull()
    .default(0),
  lockedUntil: timestamp("locked_until"),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  activeOrganizationId: text("active_organization_id"),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").unique(),
  logo: text("logo"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  metadata: text("metadata"),
  /** Con qué se cobra por defecto cuando hay más de un proveedor de pagos conectado. NULL = el primero conectado. */
  paymentProvider: text("payment_provider", { enum: ["stripe", "mercadopago", "paypal"] }),
  /**
   * Control de servicio del súper-admin de instancia (el operador) sobre una
   * organización-cliente: NADA que ver con el pipeline de venta de esa
   * organización. "suspended" corta el acceso a la app (login) y el agente
   * deja de responder — ver `requireSession` y `runAgentTurn`. Los mensajes
   * entrantes se siguen guardando (no se pierde nada del cliente del
   * negocio) — lo que se pausa es el servicio del operador al dueño.
   */
  status: text("status", { enum: ["active", "suspended"] })
    .notNull()
    .default("active"),
  suspendedAt: timestamp("suspended_at"),
  suspendedReason: text("suspended_reason"),
  /** Cobro del operador a este cliente (no un método de pago real — se lleva a mano). */
  planAmountCents: integer("plan_amount_cents"),
  planCurrency: text("plan_currency").default("MXN"),
  billingCycle: text("billing_cycle", { enum: ["semanal", "mensual", "anual", "dias", "vitalicio"] }),
  nextPaymentDueAt: timestamp("next_payment_due_at"),
  lastPaymentAt: timestamp("last_payment_at"),
  billingNotes: text("billing_notes"),
  /**
   * Plan del catálogo al que está ligado el cobro de este cliente. NULL =
   * precio personalizado (el monto se capturó a mano). Sin FK a propósito: el
   * artículo vive en el catálogo de OTRA organización (la del súper-admin) y
   * no debe bloquear ni arrastrar a esta si se borra.
   */
  planCatalogItemId: text("plan_catalog_item_id"),
  /**
   * Qué canales puede USAR esta organización, de los que la instancia tiene
   * encendidos con `CHANNELS` — un cliente que solo pagó WhatsApp no ve
   * Messenger en su Ajustes aunque la instancia lo tenga disponible para
   * otros. NULL = hereda todos los que la instancia tenga encendidos (así
   * quedan las organizaciones existentes al agregar esta columna, y las
   * instancias de un solo negocio que nunca tocan esto). Nunca amplía lo que
   * la instancia ya apagó — `getOrgEnabledChannels` intersecta con eso.
   */
  enabledChannels: jsonb("enabled_channels").$type<string[]>(),
  /**
   * ¿Esta organización tiene el Laboratorio (pruebas automáticas del agente)?
   * El súper-admin lo enciende o apaga por cliente (Ajustes → Clientes). Las
   * organizaciones existentes lo conservan encendido.
   */
  labEnabled: boolean("lab_enabled").notNull().default(true),
  /**
   * ¿Puede esta organización ver y usar la conexión de WhatsApp? Lo apaga el
   * súper-admin para cuentas de demostración. Las existentes lo conservan.
   */
  whatsappEnabled: boolean("whatsapp_enabled").notNull().default(true),
  /**
   * ¿Puede esta organización ver la pestaña Proveedor de IA (su propia API key
   * y modelo)? Apagada, el agente usa la key que el súper-admin le cargó.
   */
  aiSettingsEnabled: boolean("ai_settings_enabled").notNull().default(true),
  /**
   * Multiplicador que el operador aplica al consumo de la API de IA cuando es SU key
   * (la diferencia es su ganancia). Nunca menor a 1 (CHECK en la migración 0094);
   * 1 = se cobra al costo. El cliente solo ve el monto ya multiplicado.
   */
  aiCostMultiplier: doublePrecision("ai_cost_multiplier").notNull().default(1),
  /**
   * Igual que `aiCostMultiplier` pero para la VOZ de Fish Audio (la key la cargal operador): nunca menor a 1 (CHECK en la
   * migración 0149), 1 = al costo. Solo cuenta si el negocio tiene una key de Fish cargada por el operador.
   */
  voiceCostMultiplier: doublePrecision("voice_cost_multiplier").notNull().default(1),
  /**
   * Tope de cuentas de equipo (miembros) que esta organización puede tener,
   * según lo que pagó. NULL = sin límite (así quedan las organizaciones
   * existentes al agregar esta columna). Lo revisa `POST /api/settings/team`
   * antes de dar de alta una cuenta nueva; lo pone el súper-admin (Ajustes →
   * Clientes), no lo elige el propio cliente.
   */
  maxUsers: integer("max_users"),
  /**
   * Tope de sucursales (agenda_location) que puede tener, según su plan. NULL =
   * sin límite. Lo revisa `POST /api/calendar/locations`; lo pone el súper-admin.
   */
  maxLocations: integer("max_locations"),
  /**
   * Firmar los mensajes de un humano con su nombre en negrita ("*Ana:* hola")
   * para que el cliente sepa quién le escribe, como la firma de agente de
   * Chatwoot. En el CRM el mensaje se guarda SIN el prefijo y se muestra con
   * el nombre de quien lo mandó (`message.sent_by_user_id`).
   */
  signHumanMessages: boolean("sign_human_messages").notNull().default(true),
  /**
   * Giro del negocio (id de `lib/business-types.ts`), OPCIONAL. Solo decide las Utilidades del menú (herramientas de
   * productividad); no toca al agente, ni sus textos, ni ningún valor de partida. NULL = sin elegir (genérico).
   */
  businessType: text("business_type"),
  /**
   * Módulos activos de ESTA cuenta (ids de `src/modules/`), p. ej. ["vehiculos"]. Los enciende el súper-admin por cliente
   * (Ajustes → Clientes). NULL o vacío = ninguno: el CRM es exactamente el de siempre. El núcleo no conoce ningún módulo;
   * solo les emite eventos genéricos (`server/modules/runtime.ts`).
   */
  modules: jsonb("modules").$type<string[]>(),
  /** 022 — nombres de campos y del rol de los perfiles profesionales (ver `lib/pro-profile.ts`). NULL = neutros. */
  proProfileConfig: jsonb("pro_profile_config"),
  /** 025 — el agente de IA puede registrar tickets (apagado por defecto). */
  aiTicketsEnabled: boolean("ai_tickets_enabled").notNull().default(false),
  /** El sistema lee los PDF/CSV/fotos que manda el cliente (sin IA) y le pasa el contexto al agente. */
  docUnderstandingEnabled: boolean("doc_understanding_enabled").notNull().default(true),
  /**
   * Quién paga la API de IA de este negocio: 'pendiente' (nadie eligió: no hay IA), 'own' (su propia key) o 'operator'
   * (la del operador, que se cobra aparte). NULL = como siempre: su key si la hay, si no la de la instancia (`lib/ai-source.ts`).
   */
  aiSource: text("ai_source", { enum: ["pendiente", "own", "operator"] }),
  /** Igual que `aiSource`, para la voz (transcribir y hablar). */
  voiceSource: text("voice_source", { enum: ["pendiente", "own", "operator"] }),
  /**
   * Hasta qué momento ya se COBRÓ el consumo de IA y voz de este negocio (migración 0174). Lo que se consumió después se
   * suma a la siguiente factura de Stripe (`server/ai/usage-charge.ts`). Los negocios que ya existían arrancan en la fecha de
   * la migración: su historial anterior nunca se cobra de nuevo.
   */
  usageBilledUpto: timestamp("usage_billed_upto").notNull().defaultNow(),
  /** Factura (o cobro) de Stripe que avanzó `usageBilledUpto` por última vez: hace idempotente el avance. */
  usageBilledRef: text("usage_billed_ref"),
  /**
   * Pipeline flexible — cuando el cliente ya conversa, el lead sale de la primera
   * etapa abierta a la siguiente. Cada negocio arma su embudo: puede apagarlo si
   * su segunda etapa no significa "ya está conversando".
   */
  autoAdvanceStage: boolean("auto_advance_stage").notNull().default(true),
  /** Firmar también las respuestas de la IA con el nombre del agente ("*ZOÉ:* hola"). */
  signAiMessages: boolean("sign_ai_messages").notNull().default(true),
  /**
   * Asignar cada conversación nueva al siguiente agente por turnos. El cursor
   * avanza con un UPDATE atómico, así dos mensajes simultáneos no le tocan al
   * mismo agente.
   */
  autoAssign: boolean("auto_assign").notNull().default(false),
  assignCursor: integer("assign_cursor").notNull().default(0),
  /**
   * Cuántos agentes de IA puede tener este negocio (el principal cuenta). Nunca menos de 1 (CHECK en la migración 0138).
   * Lo pone el operador desde el panel de administración; el cliente no lo cambia.
   */
  maxAgents: integer("max_agents").notNull().default(1),
  /** Cómo se reparten las conversaciones nuevas: turnos | menos_asignadas | aleatorio | con_cita | fijo. */
  assignMode: text("assign_mode").notNull().default("turnos"),
  /** Modo «fijo»: la persona (user.id) a la que van SIEMPRE los chats nuevos. */
  assignFixedUserId: text("assign_fixed_user_id"),
  /**
   * Quién atiende una cita cuando el cliente no pide a nadie:
   * menos_citas_dia | turnos | orden | aleatorio.
   */
  bookingAssignMode: text("booking_assign_mode").notNull().default("menos_citas_dia"),
  /**
   * Primera visita: ids de `agenda_professional` que atienden primero a los clientes nuevos (se turnan una y una; si
   * al cliente lo recomendaron con otra persona, se respeta). NULL o vacío = sin regla. Ver `server/agenda/first-visit.ts`.
   */
  firstVisitProfessionalIds: jsonb("first_visit_professional_ids").$type<string[] | null>(),
  /**
   * Cierre de venta por código: al confirmarse un pago cobrado por un artículo del catálogo, el sistema registra la
   * venta y descuenta su inventario. Apagado de fábrica: ningún negocio cambia hasta que se encienda.
   */
  autoRecordSales: boolean("auto_record_sales").notNull().default(false),
});

export const member = pgTable("member", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("member"),
  /**
   * 024 — Rol configurable asignado (`role_definition.id`). NULL = el rol base
   * de `role` (los miembros de siempre conservan su acceso). `role` sigue
   * siendo owner/admin/member: es lo que entiende Better Auth y `isManager`.
   */
  roleId: text("role_id"),
  /** 026 — Última vez que la persona tuvo la app abierta (estado «en línea» del chat de equipo). */
  lastSeenAt: timestamp("last_seen_at"),
  /** Acceso desactivado por el súper-admin de instancia; NULL = con acceso. */
  disabledAt: timestamp("disabled_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const invitation = pgTable("invitation", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role"),
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at").notNull(),
  inviterId: text("inviter_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ============================================================
 * Dominio (toda tabla lleva organization_id NOT NULL + índice org-first)
 * ============================================================ */

export const contact = pgTable(
  "contact",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /**
     * Llave de resolución WhatsApp (003): teléfono normalizado (521→52) o
     * `bsuid:<id>` cuando Meta no manda wa_id. Estable de por vida.
     */
    /**
     * 014: canal por el que vive este contacto. Aditivo y con default: toda
     * fila existente sigue significando exactamente lo mismo.
     */
    channel: text("channel", { enum: ["whatsapp", "instagram", "messenger", "telegram", "email", "webchat"] })
      .notNull()
      .default("whatsapp"),
    /**
     * Llave de resolucion. WhatsApp: telefono normalizado (521 a 52) o
     * `bsuid:<id>`. Instagram (014): `ig:<IGSID>`. Estable de por vida.
     * El nombre `wa_identity` se conserva porque es contrato publicado:
     * `/api/bot/context?waIdentity=...` lo recibe y lo devuelve, y hay
     * cerebros externos que dependen de el.
     */
    waIdentity: text("wa_identity").notNull(),
    /** Teléfono como ATRIBUTO opcional (003): falta en contactos BSUID. */
    phone: text("phone"),
    /** Business-Scoped User ID si se conoce (003). */
    waUserId: text("wa_user_id"),
    name: text("name").notNull(),
    /**
     * Quién puso este nombre.
     *
     * `perfil` = lo trajo WhatsApp y puede seguir actualizandose solo;
     * `manual` = lo escribio una persona en el CRM y NADIE lo pisa.
     *
     * Existe porque las dos cosas se necesitan a la vez: un contacto que
     * cambia su nombre de WhatsApp tiene que reflejarse (#51), y el operador
     * que renombro a alguien como "Juan - obra Polanco" no puede perder ese
     * trabajo con el siguiente mensaje.
     */
    nameSource: text("name_source", { enum: ["perfil", "manual"] })
      .notNull()
      .default("perfil"),
    notes: text("notes"),
    /**
     * Ficha de calificación que levanta un cerebro externo por
     * `PUT /api/bot/ficha`. Es un objeto libre a propósito: los datos que
     * importan de un lead los define cada negocio (un negocio querrá
     * "servicio de interés", otro "zona"), y cablearlos como columnas
     * obligaría a migrar el CRM cada vez que alguien cambia su cuestionario.
     * Merge campo a campo; `null` explícito borra la clave.
     */
    ficha: jsonb("ficha").$type<Record<string, unknown>>(),
    /**
     * De dónde salió el prospecto. NULL = nadie la capturó, y entonces la API
     * la deduce. Así no hace falta backfill ni marcar en falso los contactos
     * que ya existían.
     */
    source: text("source", {
      enum: ["anuncio", "organico", "referido", "conocido", "otro"],
    }),
    archivedAt: timestamp("archived_at"),
    /**
     * Foto de perfil, guardada en el volumen propio (`MEDIA_DIR/<org>/contacts/`)
     * ya reducida a ~128 px: las URLs de Meta y Telegram caducan, así que nunca
     * se guarda una URL temporal. `photo_path` = nombre del archivo; NULL = sin foto.
     */
    photoPath: text("photo_path"),
    /** Cuándo cambió la imagen (versiona la URL para que el navegador no use una vieja). */
    photoUpdatedAt: timestamp("photo_updated_at"),
    /** Último intento de refrescarla desde el canal: tope de una vez cada 7 días, haya salido bien o no. */
    photoCheckedAt: timestamp("photo_checked_at"),
    /** true = la subió una persona del equipo: el canal ya no la pisa. */
    photoManual: boolean("photo_manual").notNull().default(false),
    /**
     * Bloqueo INTERNO del CRM (no toca la plataforma de origen): NULL = no está
     * bloqueado. Bloqueado = el agente calla, no se le manda nada y sus mensajes
     * se guardan sin avisar. El historial completo vive en `contact_block_event`.
     */
    blockedAt: timestamp("blocked_at"),
    blockedReason: text("blocked_reason"),
    blockedNote: text("blocked_note"),
    blockedByUserId: text("blocked_by_user_id"),
    /** Nombre de quien bloqueó, al momento del bloqueo (se lee igual aunque esa persona cambie o salga). */
    blockedByName: text("blocked_by_name"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    // 014: el canal entra en la llave. Sin el, un IGSID que coincidiera con
    // un telefono normalizado mezclaria dos personas en silencio.
    uniqueIndex("contact_org_channel_identity_uq").on(
      t.organizationId,
      t.channel,
      t.waIdentity
    ),
    index("contact_org_wa_user_id_idx").on(t.organizationId, t.waUserId),
    index("contact_org_name_idx").on(t.organizationId, t.name),
  ]
);

/**
 * Tarea de seguimiento sobre un contacto/cliente (pedido directo del dueño,
 * 2026-09-28): lo que un miembro del equipo tiene que hacer respecto a esa
 * persona (llamar, mandar cotización, confirmar cita…), con 3 estados fijos
 * — pendiente, en proceso, realizada — que el dueño pidió textualmente.
 */
export const task = pgTable(
  "task",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** 025 — Opcional: una tarea interna puede no ser de ningún contacto. */
    contactId: text("contact_id").references(() => contact.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    dueDate: timestamp("due_date"),
    /** `realizada` se muestra como «Completada» (el valor se conserva por los datos existentes). */
    status: text("status", { enum: ["pendiente", "en_proceso", "realizada", "cancelada"] })
      .notNull()
      .default("pendiente"),
    /** 025 — baja | media | alta | urgente. */
    priority: text("priority", { enum: ["baja", "media", "alta", "urgente"] })
      .notNull()
      .default("media"),
    /** 025 — Vínculos opcionales con otros objetos del CRM. */
    ticketId: text("ticket_id"),
    leadId: text("lead_id"),
    conversationId: text("conversation_id"),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** A quién se le encargó; null = sin asignar a nadie en particular. */
    assignedToUserId: text("assigned_to_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("task_org_status_idx").on(t.organizationId, t.status),
    index("task_org_contact_idx").on(t.organizationId, t.contactId),
  ]
);

/**
 * Etiqueta libre para distinguir contactos (pedido del dueño, 2026-09-30):
 * independiente del pipeline y de las tareas. Un contacto puede tener varias
 * y una etiqueta puede estar en varios contactos (tabla `contact_tag`).
 */
export const tag = pgTable(
  "tag",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("blue"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tag_org_name_uidx").on(t.organizationId, t.name)]
);

/** Historial de bloqueos y desbloqueos de un contacto (quién, cuándo y por qué). */
export const contactBlockEvent = pgTable(
  "contact_block_event",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    action: text("action", { enum: ["block", "unblock"] }).notNull(),
    reason: text("reason"),
    note: text("note"),
    actorUserId: text("actor_user_id"),
    /** Nombre al momento del hecho: el historial se lee igual aunque la persona cambie o salga. */
    actorName: text("actor_name"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("contact_block_event_contact_idx").on(t.contactId, t.createdAt)]
);

export const contactTag = pgTable(
  "contact_tag",
  {
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.contactId, t.tagId] }),
    index("contact_tag_tag_idx").on(t.tagId),
  ]
);

export const pipelineStage = pgTable(
  "pipeline_stage",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    /** open = etapa normal · won / lost = anclas no borrables */
    kind: text("kind", { enum: ["open", "won", "lost"] })
      .notNull()
      .default("open"),
    /**
     * Etapa del equipo: ahí caen solos los contactos que son del equipo (modo staff) y no reciben seguimientos.
     * A lo más una por organización.
     */
    isStaff: boolean("is_staff").notNull().default(false),
    /**
     * Instrucciones que se agregan al prompt del agente SOLO cuando el lead
     * está en esta etapa (p. ej. "en DIAGNÓSTICO, prioriza entender el
     * problema antes de hablar de precio"). NULL/vacío = la etapa no cambia
     * el comportamiento base.
     */
    agentInstructions: text("agent_instructions"),
    /**
     * Mensaje de retargeting/inactividad propio de esta etapa. NULL = usa el
     * mensaje general de `agent_profile` (Ajustes del agente → Automatización).
     * El on/off y el tiempo de espera siguen siendo los mismos para toda la
     * organización — solo el TEXTO cambia según la etapa del lead, para que
     * un prospecto en "Diagnóstico" y uno en "Propuesta enviada" no reciban
     * el mismo empujón genérico.
     */
    retargetingMessage: text("retargeting_message"),
    inactivityMessage: text("inactivity_message"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("stage_org_pos_idx").on(t.organizationId, t.position)]
);

export const lead = pgTable(
  "lead",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    stageId: text("stage_id")
      .notNull()
      .references(() => pipelineStage.id),
    position: integer("position").notNull().default(0),
    /**
     * Monto de la negociación en CENTAVOS ENTEROS. NULL = nadie lo capturó, que
     * no es lo mismo que cero: un trato sin monto no vale $0, simplemente no se
     * sabe, y el tablero lo dice con palabras en vez de sumar un cero.
     */
    amountCents: integer("amount_cents"),
    /** Moneda del monto; la del negocio al capturarlo (Ajustes → Marca). */
    currency: text("currency"),
    /**
     * Prioridad de cierre. NULL = nadie la ha decidido, que NO es lo mismo que
     * "media": nada la escribe automáticamente, así que el dueño puede confiar
     * en que lo que ve es lo que él puso.
     */
    priority: text("priority", { enum: ["alta", "media", "baja"] }),
    priorityUpdatedAt: timestamp("priority_updated_at"),
    /** TRUE = la intención (prioridad) la fijó una persona: el cálculo automático ya no la toca. */
    priorityManual: boolean("priority_manual").notNull().default(false),
    lastActivityAt: timestamp("last_activity_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("lead_contact_uq").on(t.contactId),
    index("lead_org_stage_idx").on(t.organizationId, t.stageId, t.position),
  ]
);

/**
 * Historial de servicios / compras de un contacto: lo que quiso, agendó o compró, con el concepto del Catálogo.
 * El contacto sigue teniendo UN solo trato (lead) en el pipeline; esto es la lista que cuelga de él, para que un
 * cliente pueda comprar una cosa, varias a la vez o en momentos distintos sin partir su tarjeta.
 *
 * Las filas que nacen de una cita llevan `booking_id` (único: una cita = una fila) y su estado se DERIVA de la cita
 * al leer (agendada / realizada / cancelada), así que no hay nada que sincronizar. `concept` es una foto del nombre
 * (sobrevive a renombrar o borrar el artículo del Catálogo); `amount_cents` también es foto, solo para informes.
 */
export const leadItem = pgTable(
  "lead_item",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    catalogItemId: text("catalog_item_id").references(() => catalogItem.id, { onDelete: "set null" }),
    bookingId: text("booking_id").references(() => booking.id, { onDelete: "set null" }),
    concept: text("concept").notNull(),
    amountCents: integer("amount_cents"),
    currency: text("currency"),
    /** Solo manda en filas SIN cita; con cita el estado sale de la cita. */
    status: text("status", { enum: ["interesado", "agendado", "comprado", "cancelado"] })
      .notNull()
      .default("interesado"),
    source: text("source", { enum: ["manual", "cita"] })
      .notNull()
      .default("manual"),
    /** Cuándo pasó (la fecha de la cita, o cuando se registró a mano). */
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("lead_item_booking_uq").on(t.bookingId),
    index("lead_item_contact_idx").on(t.organizationId, t.contactId, t.occurredAt),
  ]
);

/**
 * Bitácora de movimientos de etapa: append-only. Nada se actualiza ni se borra;
 * corregir un dato es agregar un movimiento nuevo.
 *
 * Es el cimiento de todo lo histórico: sin ella el CRM solo sabe dónde está
 * cada lead HOY, y "¿cuánto cerré en julio?" no tiene respuesta.
 *
 * Regla dura: la ÚNICA puerta que escribe aquí —y que escribe `lead.stage_id`—
 * es `src/server/leads/stage-history.ts`. Un unit test de vigilancia falla si
 * aparece otra escritura, porque un camino que mueva el lead sin registrar el
 * evento no truena: solo hace que las gráficas mientan meses después.
 */
export const leadStageEvent = pgTable(
  "lead_stage_event",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => lead.id, { onDelete: "cascade" }),
    /** Denormalizado a propósito: casi toda agregación cruza con el contacto,
     *  y el join extra se pagaría en cada consulta. */
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    /** NULL = el lead nació en `toStage` (evento de creación). */
    fromStageId: text("from_stage_id").references(() => pipelineStage.id, {
      onDelete: "set null",
    }),
    fromStageName: text("from_stage_name"),
    toStageId: text("to_stage_id").references(() => pipelineStage.id, {
      onDelete: "set null",
    }),
    /** Snapshots: sobreviven al renombre y al borrado de la etapa, para que
     *  reorganizar el tablero de hoy no reescriba el embudo del pasado. */
    toStageName: text("to_stage_name").notNull(),
    toStageKind: text("to_stage_kind", { enum: ["open", "won", "lost"] })
      .notNull()
      .default("open"),
    /** Cuándo PASÓ (no cuándo se registró). */
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
    /** NULL = no lo movió una persona (bot, sistema, migración). */
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    source: text("source", {
      enum: ["dueno", "bot", "sistema", "migracion"],
    })
      .notNull()
      .default("dueno"),
    /** true = fecha SEMBRADA en la migración, no observada. Cuenta para los
     *  totales pero jamás para promedios de tiempo. */
    approximate: boolean("approximate").notNull().default(false),
    lossReason: text("loss_reason", {
      enum: [
        "precio",
        "no_es_perfil",
        "sin_presupuesto",
        "eligio_otro",
        "nunca_contesto",
        "otro",
      ],
    }),
    lossNote: text("loss_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("lse_org_occurred_idx").on(t.organizationId, t.occurredAt),
    index("lse_lead_occurred_idx").on(t.leadId, t.occurredAt),
    index("lse_org_kind_occurred_idx").on(
      t.organizationId,
      t.toStageKind,
      t.occurredAt
    ),
    // Perder un trato sin motivo es imposible a nivel de BASE, no por
    // disciplina de cada ruta. La excepción es la siembra de la migración: no
    // puede inventar un motivo que nadie capturó.
    check(
      "lse_loss_reason_ck",
      sql`${t.toStageKind} <> 'lost' OR ${t.approximate} = true OR ${t.lossReason} IS NOT NULL`
    ),
  ]
);

/**
 * Equipos/áreas de la organización (Ventas, Mantenimiento…): agrupan agentes
 * humanos para asignarles conversaciones, como los Teams de Chatwoot.
 */
export const team = pgTable(
  "team",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** 'group' = equipo de Ajustes; 'direct' = mensaje privado entre dos personas (oculto en Ajustes y asignaciones). */
    kind: text("kind").$type<"group" | "direct">().notNull().default("group"),
    /** Foto del equipo (data-URL JPEG 256 px); se ve en el chat de equipo. Null = iniciales. */
    photoUrl: text("photo_url"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("team_org_name_uq").on(t.organizationId, t.name)]
);

export const teamMember = pgTable(
  "team_member",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex("team_member_uq").on(t.teamId, t.userId)]
);

/**
 * Chat interno de cada equipo: solo lo leen y escriben los miembros del
 * equipo (`team_member`). Texto plano; nada de esto toca a un cliente ni un
 * canal externo.
 */
export const teamMessage = pgTable(
  "team_message",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    /** Null si el autor ya no existe: el mensaje se conserva como "Ex miembro". */
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    /** Ids de las personas nombradas con @ en el mensaje (para avisarles). */
    mentionedUserIds: jsonb("mentioned_user_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** 026 — Referencias a objetos del CRM: [{type: task|ticket|invoice|receipt, id}]. */
    refs: jsonb("refs").$type<{ type: string; id: string }[]>().notNull().default(sql`'[]'::jsonb`),
    /** 026 — Archivos e imágenes: [{id, name, mime, size, kind}]; viven en MEDIA_DIR/<org>/team-chat/<mensaje>/. */
    attachments: jsonb("attachments")
      .$type<{ id: string; name: string; mime: string; size: number; kind: "image" | "video" | "file" }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("team_message_team_created_idx").on(t.teamId, t.createdAt)]
);

/** Hasta dónde leyó cada persona el chat de un equipo (para el contador de no leídos). */
export const teamChatRead = pgTable(
  "team_chat_read",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("team_chat_read_uq").on(t.teamId, t.userId)]
);

export const conversation = pgTable(
  "conversation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    /** Conversación del Laboratorio: jamás toca la API de WhatsApp. */
    isTest: boolean("is_test").notNull().default(false),
    /**
     * 014: canal de la conversacion. Denormalizado del contacto a proposito:
     * el ruteo de salida y el filtro de la bandeja lo leen en cada mensaje.
     */
    channel: text("channel", { enum: ["whatsapp", "instagram", "messenger", "telegram", "email", "webchat"] })
      .notNull()
      .default("whatsapp"),
    /**
     * 014: identificador del hilo en la plataforma de origen (Correo lo usa
     * para el hilo; WhatsApp, Messenger e Instagram responden por id: null).
     */
    channelThreadRef: text("channel_thread_ref"),
    aiEnabled: boolean("ai_enabled").notNull().default(true),
    /** Agente humano responsable y equipo (área) — NULL = sin asignar. */
    assignedUserId: text("assigned_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    assignedTeamId: text("assigned_team_id").references(() => team.id, {
      onDelete: "set null",
    }),
    handoffAt: timestamp("handoff_at"),
    handoffReason: text("handoff_reason", {
      // 008: manual_reply = el dueño respondió desde la app del teléfono.
      // hostilidad = el lead se puso agresivo y el agente se retiró.
      enum: [
        "cliente",
        "modelo",
        "error",
        "ventana",
        "hostilidad",
        "manual_reply",
        // El cliente pidió no recibir más mensajes (baja explícita): ver server/ai/opt-out.ts.
        "baja",
        // Se le mandó el link de pago y el negocio quiere atención de una persona desde ahí.
        "pago",
      ],
    }),
    /**
     * Cola «Atiéndelo»: cuándo una persona TOMÓ la conversación escalada
     * (botón «Tomar»). NULL = nadie la tomó. Se vacía al escalar de nuevo y al
     * devolverla a la IA. `handoff_at` sigue siendo desde cuándo espera.
     */
    handoffTakenAt: timestamp("handoff_taken_at"),
    /** Nota del equipo al devolver el chat a la IA («ya le confirmé el precio»): contexto interno para el agente. */
    aiReturnNote: text("ai_return_note"),
    lastInboundAt: timestamp("last_inbound_at"),
    lastMessageAt: timestamp("last_message_at"),
    /** Última vez que SALIÓ un mensaje (agente o humano) — dispara retargeting/inactividad. */
    lastOutboundAt: timestamp("last_outbound_at"),
    /**
     * NULL = nada pendiente. Se llena cuando se manda el recordatorio único
     * de retargeting; se vacía en cuanto el cliente vuelve a escribir (ver
     * `server/inbox/ingest.ts`) para que la próxima vez que se quede callado
     * pueda recibir uno nuevo.
     */
    retargetingSentAt: timestamp("retargeting_sent_at"),
    /** Cuántos recordatorios de inactividad van en esta racha de silencio — se resetea al responder. */
    inactivityRemindersSent: integer("inactivity_reminders_sent").notNull().default(0),
    /**
     * Se llena cuando el cliente dijo que no quiere o que está evaluando
     * (ver `server/ai/followup-intent.ts`): retargeting e inactividad no
     * le escriben más. Un humano puede reactivarlo poniéndolo en NULL.
     */
    followupsPausedAt: timestamp("followups_paused_at"),
    /** Cuándo se mandó el «¿cómo te fue?» tras una venta (negocios sin citas). NULL = no se ha mandado. */
    postSaleSentAt: timestamp("post_sale_sent_at"),
    /**
     * Ventana gratis de 72 h de un anuncio Click-to-WhatsApp: hasta cuándo Meta no cobra los mensajes que
     * le mandamos a esta persona. Se fija cuando llega un mensaje con `referral` (o se renueva con uno nuevo).
     * NULL = la conversación no vino de un anuncio.
     */
    adWindowUntil: timestamp("ad_window_until"),
    unreadCount: integer("unread_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    // Una conversación real por contacto; las de prueba no compiten.
    uniqueIndex("conversation_org_contact_real_uq")
      .on(t.organizationId, t.contactId)
      .where(sql`${t.isTest} = false`),
    index("conversation_org_last_idx").on(t.organizationId, t.lastMessageAt),
    // Cola «Atiéndelo»: solo las escaladas, por antigüedad de espera.
    index("conversation_org_handoff_idx")
      .on(t.organizationId, t.handoffAt)
      .where(sql`${t.handoffAt} is not null`),
  ]
);

export const message = pgTable(
  "message",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    /**
     * ID de WhatsApp/canal — idempotencia. Nullable en salientes de prueba.
     * UNIQUE compuesto con organizationId (abajo): el mismo id de mensaje
     * puede repetirse entre organizaciones distintas (p. ej. Telegram usa
     * chatId=userId, que es el mismo humano hablando con bots de tenants
     * distintos) y NO debe chocar entre ellas.
     */
    waMessageId: text("wa_message_id"),
    direction: text("direction", { enum: ["in", "out"] }).notNull(),
    type: text("type").notNull().default("text"),
    text: text("text"),
    status: text("status", {
      enum: ["pending", "sent", "delivered", "read", "failed"],
    })
      .notNull()
      .default("pending"),
    error: text("error"),
    /** Quién lo mandó, si fue un humano desde el CRM (NULL: IA, cliente o el teléfono). */
    sentByUserId: text("sent_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    aiGenerated: boolean("ai_generated").notNull().default(false),
    /**
     * 008 — Origen del saliente: IA (bot), operador del CRM, manual desde la
     * app de WhatsApp Business del teléfono (echo), o plantilla. En entrantes
     * queda el default y la UI lo ignora.
     */
    origin: text("origin", {
      enum: ["ai", "operator", "manual", "template"],
    })
      .notNull()
      .default("operator"),
    /** 008 — Adjunto del mensaje (imagen, doc, ubicación…), si lo hay. */
    mediaAssetId: text("media_asset_id").references(() => mediaAsset.id, {
      onDelete: "set null",
    }),
    /** Reacción (emoji) que el negocio puso a este mensaje (Messenger/Instagram); NULL = ninguna. */
    reactionOut: text("reaction_out"),
    /** Reacción (emoji) que el cliente puso a este mensaje; NULL = ninguna. */
    reactionIn: text("reaction_in"),
    waTimestamp: timestamp("wa_timestamp"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("message_org_conv_idx").on(
      t.organizationId,
      t.conversationId,
      t.createdAt
    ),
    // Vista previa y último mensaje por conversación: filtra solo por
    // conversation_id, así que el índice de arriba (que abre con la
    // organización) no sirve y Postgres ordenaba todos los mensajes del hilo.
    index("message_conv_created_idx").on(t.conversationId, t.createdAt.desc()),
    // Idempotencia POR TENANT: el mismo wa_message_id no debe chocar entre
    // organizaciones distintas (ver comentario en waMessageId arriba).
    uniqueIndex("message_org_wa_message_id_uq").on(
      t.organizationId,
      t.waMessageId
    ),
  ]
);

/**
 * 008 — Adjuntos: archivo (imagen/video/audio/documento/sticker) copiado al
 * volumen local (`MEDIA_DIR`) o contenido estructurado (location/contacts) en
 * `payload`. Meta expira sus archivos (~30 días): el disco propio es la
 * fuente durable (constitución II: sin S3/R2).
 */
export const mediaAsset = pgTable(
  "media_asset",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", {
      enum: [
        "image",
        "video",
        "audio",
        "document",
        "sticker",
        "location",
        "contacts",
      ],
    }).notNull(),
    /** media id de Graph (entrantes/salientes subidos); NULL en location/contacts. */
    waMediaId: text("wa_media_id"),
    mimeType: text("mime_type"),
    fileName: text("file_name"),
    fileSize: integer("file_size"),
    caption: text("caption"),
    /** location {latitude, longitude, name?, address?} o contacts (subset). */
    payload: jsonb("payload"),
    /** Lectura automática del archivo (`Insight` de lib/doc-insight.ts); NULL = no se analizó. */
    analysis: jsonb("analysis"),
    /** Ruta relativa dentro de MEDIA_DIR; NULL si aún no descargado o no aplica. */
    storagePath: text("storage_path"),
    fetchStatus: text("fetch_status", {
      enum: ["available", "pending", "failed"],
    })
      .notNull()
      .default("pending"),
    fetchError: text("fetch_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("media_asset_org_idx").on(t.organizationId, t.createdAt),
    index("media_asset_wa_media_idx").on(t.waMediaId),
  ]
);

export const metaCredentials = pgTable(
  "meta_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    wabaId: text("waba_id").notNull(),
    phoneNumberId: text("phone_number_id").notNull(),
    displayPhoneNumber: text("display_phone_number"),
    verifiedName: text("verified_name"),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("meta_credentials_org_uq").on(t.organizationId),
    // El webhook enruta por phone_number_id: debe ser único en la instancia.
    uniqueIndex("meta_credentials_phone_uq").on(t.phoneNumberId),
  ]
);

/**
 * Ajustes de INSTANCIA (no de organización) guardados cifrados: hoy, las
 * credenciales de la app de Meta con la que la instancia actúa como Tech
 * Provider. Se editan desde /admin/meta; las variables de entorno quedan como
 * respaldo. Un solo valor JSON cifrado por clave.
 */
export const platformSetting = pgTable("platform_setting", {
  key: text("key").primaryKey(),
  valueCipher: text("value_cipher").notNull(),
  valueIv: text("value_iv").notNull(),
  valueTag: text("value_tag").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * 014 - Credenciales del canal de Instagram. Tabla explicita (no un jsonb
 * generico) porque unas credenciales tienen forma fija y conocida: asi
 * conservan tipado e indices. El token se cifra con los mismos helpers que el
 * de WhatsApp; un segundo mecanismo de cifrado seria un segundo mecanismo que
 * auditar.
 */
export const instagramCredentials = pgTable(
  "instagram_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Origen de los mensajes: siempre la app de Meta (Graph API). */
    source: text("source", { enum: ["meta"] }).notNull(),
    /** IG_ID del perfil profesional: por el enruta el webhook. */
    igUserId: text("ig_user_id").notNull(),
    username: text("username"),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("instagram_credentials_org_uq").on(t.organizationId),
    uniqueIndex("instagram_credentials_ig_user_uq").on(t.igUserId),
  ]
);

/**
 * 017 — Credenciales del canal de Messenger: la página de Facebook y su token
 * de acceso, cifrado con el mismo AES-256-GCM que los demás. Tabla propia y
 * explícita, como la de Instagram: unas credenciales tienen forma fija y
 * conocida, y esconderlas en un jsonb perdería el tipado y los índices.
 */
export const messengerCredentials = pgTable(
  "messenger_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Origen de los mensajes: siempre la app de Meta (Graph API). */
    source: text("source", { enum: ["meta"] })
      .notNull()
      .default("meta"),
    /**
     * ID de la página de Facebook: por él enruta el webhook de Meta
     * (`entry[].id`).
     */
    pageId: text("page_id"),
    pageName: text("page_name"),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("messenger_credentials_org_uq").on(t.organizationId),
    uniqueIndex("messenger_credentials_page_uq").on(t.pageId),
  ]
);

/**
 * Canal de Telegram. Mucho más simple que los de Meta: un solo secreto (el
 * token del bot de @BotFather, sin OAuth ni doble ID), y el propio CRM
 * registra su webhook llamando a `setWebhook` — el dueño nunca pega una URL
 * a mano en ningún dashboard.
 *
 * `webhookToken` (segmento de la URL) y `webhookSecret` (header
 * `X-Telegram-Bot-Api-Secret-Token`) son DOS secretos generados por el
 * servidor, no por Telegram — mismo patrón de dos capas que WhatsApp/
 * Instagram, adaptado a una API que no ofrece firma propia.
 */
export const telegramCredentials = pgTable(
  "telegram_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    botTokenCipher: text("bot_token_cipher").notNull(),
    botTokenIv: text("bot_token_iv").notNull(),
    botTokenTag: text("bot_token_tag").notNull(),
    botUsername: text("bot_username"),
    webhookToken: text("webhook_token").notNull(),
    webhookSecret: text("webhook_secret").notNull(),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("telegram_credentials_org_uq").on(t.organizationId),
    uniqueIndex("telegram_credentials_webhook_token_uq").on(t.webhookToken),
  ]
);

/**
 * Chat web: el widget que el negocio pega en su página. UNA fila por organización.
 * `siteKey` es público (va en el código que se pega) y solo sirve para elegir a quién
 * pertenece el chat; lo que protege cada conversación es el `visitorId` secreto del
 * visitante. `allowedOrigins` (orígenes separados por salto de línea; vacío = cualquiera)
 * limita en qué páginas se puede mostrar el widget.
 */
export const webchatSettings = pgTable(
  "webchat_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    siteKey: text("site_key").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    title: text("title").notNull().default("Chatea con nosotros"),
    welcome: text("welcome").notNull().default("¡Hola! ¿En qué te podemos ayudar?"),
    color: text("color").notNull().default("#0d5bff"),
    position: text("position", { enum: ["right", "left"] }).notNull().default("right"),
    askName: boolean("ask_name").notNull().default(false),
    allowedOrigins: text("allowed_origins").notNull().default(""),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("webchat_settings_org_uq").on(t.organizationId),
    uniqueIndex("webchat_settings_site_key_uq").on(t.siteKey),
  ]
);

/**
 * Modo clientes: las personas que el negocio registra como CLIENTES con su ID en cada canal (igual que el equipo en
 * Modo staff, `agenda_professional`): cuando alguien escribe desde uno de esos IDs el agente lo reconoce solo y sigue su
 * prompt de soporte. `notes` = lo que el agente sabe de su cuenta (plan, contrato, folio…). Por organización.
 */
export const agentClient = pgTable(
  "agent_client",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    telegramId: text("telegram_id"),
    messengerId: text("messenger_id"),
    instagramId: text("instagram_id"),
    phone: text("phone"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("agent_client_org_idx").on(t.organizationId)]
);

/**
 * Canal de Correo por IMAP/SMTP. Una casilla por organización: el CRM lee la
 * bandeja de entrada cada minuto (sin webhook: el correo no lo tiene) y
 * responde por SMTP. La contraseña (de aplicación) va cifrada en reposo.
 *
 * `lastUid` es el último mensaje ya importado de INBOX y `uidValidity` la
 * versión del buzón: si el servidor la cambia, los UID viejos ya no valen y
 * se vuelve a empezar desde "ahora" (nunca se reimporta historial).
 */
export const emailCredentials = pgTable(
  "email_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    address: text("address").notNull(),
    displayName: text("display_name"),
    imapHost: text("imap_host").notNull(),
    imapPort: integer("imap_port").notNull().default(993),
    imapSecure: boolean("imap_secure").notNull().default(true),
    smtpHost: text("smtp_host").notNull(),
    smtpPort: integer("smtp_port").notNull().default(465),
    smtpSecure: boolean("smtp_secure").notNull().default(true),
    username: text("username").notNull(),
    passwordCipher: text("password_cipher").notNull(),
    passwordIv: text("password_iv").notNull(),
    passwordTag: text("password_tag").notNull(),
    lastUid: integer("last_uid"),
    uidValidity: text("uid_validity"),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    lastError: text("last_error"),
    lastPolledAt: timestamp("last_polled_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("email_credentials_org_uq").on(t.organizationId)]
);

export const agentProfile = pgTable(
  "agent_profile",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /**
     * El agente PRINCIPAL del negocio (uno por organización; el de siempre). Los demás son extras que el operador autoriza
     * con `organization.max_agents`. Lo que es del negocio entero (modo staff, avisos al equipo, plantilla de propuesta,
     * API del bot, Laboratorio) se lee del principal.
     */
    isPrimary: boolean("is_primary").notNull().default(false),
    enabled: boolean("enabled").notNull().default(false),
    name: text("name").notNull().default("Asistente"),
    tone: text("tone"),
    instructions: text("instructions"),
    escalationRules: text("escalation_rules"),
    greeting: text("greeting"),
    /**
     * Notas de voz: ¿el agente las entiende (transcribe)? `null` = automático:
     * encendido si hay una key de audio disponible. `false` = el negocio las
     * apagó aunque haya key.
     */
    voiceNotesEnabled: boolean("voice_notes_enabled"),
    /** Texto que se manda cuando no se puede escuchar un audio; `null` = el de por defecto. */
    voiceNotesFallbackText: text("voice_notes_fallback_text"),
    /**
     * Respuesta hablada: ¿el agente contesta con nota de voz cuando el cliente
     * escribió con una? `null` = automático (según `AI_VOICE_REPLIES` de la
     * instancia). `true`/`false` = el negocio lo decidió en Ajustes → IA, sin
     * importar la variable de entorno.
     */
    voiceRepliesEnabled: boolean("voice_replies_enabled"),
    /** Modelo de TTS de OpenAI para la respuesta hablada; `null` = el de la instancia (`AUDIO_TTS_MODEL`). */
    ttsModel: text("tts_model"),
    /** Voz del TTS de OpenAI; `null` = la de la instancia (`AUDIO_TTS_VOICE`). */
    ttsVoice: text("tts_voice"),
    /** Quién genera la voz de las respuestas: OpenAI (por defecto) o Fish Audio (key y voz propias). */
    ttsProvider: text("tts_provider", { enum: ["openai", "fish"] }).notNull().default("openai"),
    /** ID de la voz de Fish Audio (`reference_id`); solo se usa con `ttsProvider = "fish"`. */
    fishVoiceId: text("fish_voice_id"),
    /** Modelo de Fish Audio; `null` = el predeterminado (s2.1-pro). */
    fishModel: text("fish_model"),
    /** Personificación: quién es el agente, su rol y su forma de ser. */
    persona: text("persona"),
    /** Objetivo principal de la conversación. */
    objective: text("objective"),
    /** Datos y reglas que el agente siempre debe tener presentes al responder. */
    keyInfo: text("key_info"),
    /** Lo que el agente NUNCA debe hacer. Va como regla dura en el prompt. */
    doNot: text("do_not"),
    /**
     * Modo prompt libre: "raw" reemplaza persona/objective/tone/keyInfo/
     * instructions/doNot/escalationRules/greeting/responseLength/useEmojis por
     * el texto único de `rawPrompt` al armar el system prompt — el resto
     * (KB, catálogo, agenda, etapas, esquema de acciones) se sigue agregando
     * igual, mecánicamente, sin importar el modo. "structured" (default) es
     * el comportamiento de siempre, campo por campo.
     */
    /** Canales donde la IA NO responde (p. ej. ["telegram"]): ahí solo contesta una persona. [] = en todos. */
    aiDisabledChannels: jsonb("ai_disabled_channels").$type<string[]>().notNull().default([]),
    /**
     * Cómo decide el agente: "legacy" = atajos de CÓDIGO antes del modelo (agenda, saludos…), como siempre;
     * "agent" = el modelo decide con las acciones de agenda y el código conserva solo las barreras duras.
     */
    agentMode: text("agent_mode", { enum: ["legacy", "agent"] }).notNull().default("legacy"),
    /** Modo staff por casillas (qué se puede consultar y cómo se contesta); null = valores por defecto. Ver `lib/staff-config.ts`. */
    staffConfig: jsonb("staff_config").$type<Record<string, unknown> | null>(),
    /** Modo clientes (qué se le da a un CLIENTE y cómo se le reconoce); POR AGENTE; null = apagado. Ver `lib/client-config.ts`. */
    clientConfig: jsonb("client_config").$type<Record<string, unknown> | null>(),
    /** A quién avisa por Telegram cada evento (cita, pago, ayuda). NULL = valores de fábrica. Ver `lib/notify-config.ts`. */
    notifyConfig: jsonb("notify_config").$type<Record<string, unknown> | null>(),
    /** Mensajes fijos propios (título + texto) que el agente manda tal cual. Ver `lib/fixed-messages.ts`. */
    customMessages: jsonb("custom_messages").$type<unknown[] | null>(),
    /** Reglas de traspaso a una persona (frases del cliente → pasa a una persona, lo decide el código). Ver `lib/handoff-rules.ts`. */
    handoffRules: jsonb("handoff_rules").$type<unknown[] | null>(),
    /** Textos fijos que el negocio cambió (despedida, cancelar, reagendar). Ver `lib/fixed-messages.ts`. */
    fixedMessages: jsonb("fixed_messages").$type<Record<string, string> | null>(),
    /** Adjuntos de esos textos fijos del sistema, por id (despedida, cancelar, link de pago…). NULL = ninguno. */
    fixedAttachments: jsonb("fixed_attachments").$type<Record<string, unknown[]> | null>(),
    /** Ids de los mensajes fijos de fábrica que el negocio QUITÓ (despedida, link de pago): el código no los manda. */
    hiddenFixed: jsonb("hidden_fixed").$type<string[] | null>(),
    /** Al mandar el link de pago, la conversación pasa a una persona (el agente deja de contestar). */
    handoffOnPaymentLink: boolean("handoff_on_payment_link").notNull().default(false),
    /** ¿Este agente puede mandar links de pago? Apagado, la acción de cobro no existe para él (de fábrica NO: migración 0173; los agentes anteriores a ella conservan lo que tenían). */
    paymentLinksEnabled: boolean("payment_links_enabled").notNull().default(false),
    /** Al confirmarse el pago (Stripe), la conversación pasa a una persona. */
    handoffOnPaymentPaid: boolean("handoff_on_payment_paid").notNull().default(false),
    /** Seguimientos reescritos por la IA con memoria de la conversación. Apagado = el texto fijo del negocio, tal cual. */
    followupAi: boolean("followup_ai").notNull().default(false),
    /** Retargeting: false = texto fijo del negocio, tal cual; true = la IA lo reescribe con la conversación. */
    retargetingAi: boolean("retargeting_ai").notNull().default(false),
    /** Seguimiento por inactividad: false = texto fijo; true = la IA lo reescribe. */
    inactivityAi: boolean("inactivity_ai").notNull().default(false),
    promptMode: text("prompt_mode", { enum: ["structured", "raw"] })
      .notNull()
      .default("structured"),
    /** Texto único del modo prompt libre; ignorado si `promptMode` es "structured". */
    rawPrompt: text("raw_prompt"),
    /** Estilo de respuesta: longitud objetivo y si puede usar emojis. */
    responseLength: text("response_length", {
      enum: ["breve", "normal", "detallado"],
    })
      .notNull()
      .default("normal"),
    useEmojis: boolean("use_emojis").notNull().default(false),
    /**
     * Retargeting: UN recordatorio de mensaje fijo si el cliente no responde
     * tras la última respuesta del agente. Pensado para un empujón a largo
     * plazo (horas), no para reactivar la charla de inmediato — para eso
     * está el seguimiento por inactividad, abajo.
     */
    retargetingEnabled: boolean("retargeting_enabled").notNull().default(false),
    retargetingDelayHours: integer("retargeting_delay_hours").notNull().default(24),
    retargetingMessage: text("retargeting_message"),
    /** true = no manda retargeting si la conversación está con atención humana (handoff o IA apagada). */
    retargetingSkipHandoff: boolean("retargeting_skip_handoff").notNull().default(true),
    /** Etapas ABIERTAS donde sí se manda. NULL = todas las etapas abiertas. */
    retargetingStageIds: jsonb("retargeting_stage_ids").$type<string[]>(),
    /** Plantilla de la propuesta formal (ver `lib/proposal.ts`); NULL = la de ejemplo. */
    proposalTemplate: jsonb("proposal_template").$type<Record<string, unknown>>(),
    /**
     * Seguimiento por inactividad: recordatorios más cortos (minutos) y
     * repetibles hasta `inactivityMaxReminders` — para no dejar morir una
     * conversación que quedó a medias.
     */
    inactivityEnabled: boolean("inactivity_enabled").notNull().default(false),
    inactivityDelayMinutes: integer("inactivity_delay_minutes").notNull().default(15),
    inactivityMessage: text("inactivity_message"),
    inactivityMaxReminders: integer("inactivity_max_reminders").notNull().default(1),
    inactivitySkipHandoff: boolean("inactivity_skip_handoff").notNull().default(true),
    inactivityStageIds: jsonb("inactivity_stage_ids").$type<string[]>(),
    /**
     * Protecciones de respuesta (encendidas por defecto). `avoidRepeats`: si el
     * modelo repite casi textual un mensaje reciente, se pide otra versión.
     * `neverSilent`: si el modelo elige no responder ante un mensaje real, se
     * pide una respuesta. Apagarlas devuelve el comportamiento crudo del modelo.
     */
    avoidRepeats: boolean("avoid_repeats").notNull().default(true),
    neverSilent: boolean("never_silent").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("agent_profile_org_idx").on(t.organizationId),
    // UN principal por organización (los extras no lo son).
    uniqueIndex("agent_profile_org_primary_uq").on(t.organizationId).where(sql`${t.isPrimary}`),
  ]
);

/**
 * Qué agente atiende cada CANAL (whatsapp, instagram…). Un canal tiene UN agente (índice único); un agente puede estar
 * en varios canales. Un canal sin fila usa el agente principal. Ver `server/agents/resolve.ts`.
 */
export const agentChannel = pgTable(
  "agent_channel",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    agentProfileId: text("agent_profile_id")
      .notNull()
      .references(() => agentProfile.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("agent_channel_org_channel_uq").on(t.organizationId, t.channel),
    index("agent_channel_agent_idx").on(t.agentProfileId),
  ]
);

export const kbEntry = pgTable(
  "kb_entry",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /**
     * 019 — documentos como fuente: "pdf" y "url" extraen texto a `content`
     * igual que "block" (mismo render, `renderKb` no distingue); "nocodb" es
     * un conector opcional (fila espejo en `kb_nocodb_source`, constitución
     * II) cuyo `content` es una foto de texto de la última sincronización.
     */
    kind: text("kind", { enum: ["qa", "block", "pdf", "url", "nocodb", "csv"] }).notNull(),
    question: text("question"),
    answer: text("answer"),
    content: text("content"),
    /**
     * MIME de la imagen o video adjunto a esta entrada (mismo patrón que
     * `catalogItem.imageMime`): el archivo vive en `MEDIA_DIR`, la ruta se
     * deriva del id de la entrada, no se guarda. NULL = sin adjunto. Solo
     * aplica a entradas "qa" — cuando el agente use esta respuesta, además
     * del texto manda este archivo.
     */
    mediaMime: text("media_mime"),
    /**
     * Enlace opcional de una entrada "qa": el agente lo incluye en su respuesta.
     */
    linkUrl: text("link_url"),
    /**
     * Nombre del PDF adjunto a una entrada "qa" (NULL = sin PDF). El archivo
     * vive en `MEDIA_DIR` como `kb-<id>-doc`; se manda como documento.
     */
    docName: text("doc_name"),
    /**
     * Adjuntos extra de una entrada "qa" (producto/servicio del Catálogo, perfil, lugar, enlace o archivo subido):
     * ver `lib/message-attachments.ts`. NULL = ninguno.
     */
    attachments: jsonb("attachments").$type<unknown[] | null>(),
    /** Nombre original del archivo (kind = pdf). */
    fileName: text("file_name"),
    /** Ruta relativa dentro de MEDIA_DIR (kind = pdf). */
    storagePath: text("storage_path"),
    /** URL fuente (kind = url | nocodb, en este último la base de la API). */
    sourceUrl: text("source_url"),
    syncStatus: text("sync_status", { enum: ["ok", "error"] }),
    syncError: text("sync_error"),
    lastSyncedAt: timestamp("last_synced_at"),
    /** Cuándo se troceó para la búsqueda por código (`kb_chunk`); null = todavía no (se hace la primera vez que hace falta). */
    chunkedAt: timestamp("chunked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("kb_org_idx").on(t.organizationId)]
);

/**
 * Fragmentos de una fuente (PDF, CSV, página web, NocoDB cargado) para la búsqueda por código: el agente recibe solo
 * los relevantes a la pregunta, no el documento entero. `search_text` es el texto sin acentos y en minúsculas; la
 * columna `tsv` (tsvector, en español) y su índice GIN viven en la migración 0121: se calculan solos y no se declaran aquí.
 */
export const kbChunk = pgTable(
  "kb_chunk",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kbEntryId: text("kb_entry_id")
      .notNull()
      .references(() => kbEntry.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    content: text("content").notNull(),
    searchText: text("search_text").notNull(),
  },
  (t) => [index("kb_chunk_entry_idx").on(t.kbEntryId, t.position)]
);

/**
 * 019 — credenciales de una fuente NocoDB conectada a una entrada del KB.
 * Conector opcional (bandera `NOCODB`, ADR-001): token cifrado como el resto
 * de secretos (constitución I), una fila por `kb_entry` de kind "nocodb".
 */
export const kbNocodbSource = pgTable(
  "kb_nocodb_source",
  {
    id: text("id").primaryKey(),
    kbEntryId: text("kb_entry_id")
      .notNull()
      .references(() => kbEntry.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    baseUrl: text("base_url").notNull(),
    tableId: text("table_id").notNull(),
    viewId: text("view_id"),
    apiTokenCipher: text("api_token_cipher").notNull(),
    apiTokenIv: text("api_token_iv").notNull(),
    apiTokenTag: text("api_token_tag").notNull(),
    /**
     * 020 — tablas grandes (miles de filas, p. ej. artículos de leyes
     * fiscales): en vez de precargar hasta `MAX_ROWS` filas al KB estático
     * (`kb_entry.content`, lo que dejaría fuera la mayoría de la tabla sin
     * aviso), se busca en vivo por turno con el texto del último mensaje del
     * cliente contra TODAS las columnas de texto de la tabla, y solo esas
     * pocas filas encontradas se agregan al prompt de ESE turno. `content`
     * queda como una nota informativa, no como fuente real del agente.
     */
    searchOnly: boolean("search_only").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("kb_nocodb_source_entry_uq").on(t.kbEntryId)]
);

export const template = pgTable(
  "template",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    language: text("language").notNull(),
    category: text("category").notNull(),
    body: text("body").notNull(),
    status: text("status", {
      enum: ["draft", "pending", "approved", "rejected"],
    })
      .notNull()
      .default("draft"),
    rejectionReason: text("rejection_reason"),
    waTemplateId: text("wa_template_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("template_org_name_lang_uq").on(
      t.organizationId,
      t.name,
      t.language
    ),
  ]
);

/**
 * Mensajería masiva: un envío de UNA plantilla a VARIOS contactos a la vez
 * (README/roadmap: "Broadcast con opt-in verificado"). No es una cola
 * externa (Constitución II) — la campaña se procesa in-process, secuencial,
 * en la misma request que la crea; estas dos tablas existen para que ese
 * proceso sea RETOMABLE y auditable (qué se mandó, a quién, y por qué falló
 * si falló), no para desacoplar el envío en el tiempo.
 */
export const bulkMessageCampaign = pgTable(
  "bulk_message_campaign",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    templateId: text("template_id")
      .notNull()
      .references(() => template.id),
    name: text("name").notNull(),
    status: text("status", {
      enum: ["running", "done", "cancelled"],
    })
      .notNull()
      .default("running"),
    createdByUserId: text("created_by_user_id").references(() => user.id),
    totalCount: integer("total_count").notNull().default(0),
    sentCount: integer("sent_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [index("bulk_campaign_org_created_idx").on(t.organizationId, t.createdAt)]
);

export const bulkMessageRecipient = pgTable(
  "bulk_message_recipient",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => bulkMessageCampaign.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").references(() => conversation.id),
    /** Valores en orden para {{1}}..{{n}} del cuerpo, ya resueltos por contacto. */
    variables: jsonb("variables").$type<string[]>(),
    status: text("status", {
      enum: ["pending", "sent", "skipped", "failed"],
    })
      .notNull()
      .default("pending"),
    /** Por qué se saltó/falló, en lenguaje llano (p. ej. "sin teléfono ni identidad de WhatsApp"). */
    errorMessage: text("error_message"),
    messageId: text("message_id").references(() => message.id),
    sentAt: timestamp("sent_at"),
  },
  (t) => [
    index("bulk_recipient_campaign_status_idx").on(t.campaignId, t.status),
    // Un mismo contacto no entra dos veces a la MISMA campaña (selección
    // manual + filtro por etapa podrían traslaparse).
    uniqueIndex("bulk_recipient_campaign_contact_uq").on(t.campaignId, t.contactId),
  ]
);

export const agentTestRun = pgTable(
  "agent_test_run",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["running", "done", "failed"] })
      .notNull()
      .default("running"),
    score: integer("score"),
    error: text("error"),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [
    // Lock de concurrencia en BD: máximo 1 corrida activa por organización.
    uniqueIndex("test_run_org_running_uq")
      .on(t.organizationId)
      .where(sql`${t.status} = 'running'`),
    index("test_run_org_idx").on(t.organizationId, t.startedAt),
  ]
);

/* ============================================================
 * 015 — Motor de agenda (detrás de la bandera AGENDA)
 *
 * Las tablas se crean SIEMPRE, encendida o apagada la bandera: una tabla
 * vacía es inerte, y a cambio todas las instancias del mundo comparten la
 * misma estructura y la misma cadena de migraciones (ADR-001).
 * ============================================================ */

/** Un recordatorio de cita: cuánto antes, texto con ventana abierta y plantilla con ventana cerrada. */
export type CalendarReminder = {
  id: string;
  minutesBefore: number;
  message: string | null;
  templateId: string | null;
};

/** Configuración de la agenda del negocio: una fila por organización. */
export const calendarSettings = pgTable(
  "calendar_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** `{"mon":[{"start":"09:00","end":"18:00"}]}` — hora de PARED, no UTC. */
    weeklyHours: jsonb("weekly_hours").notNull(),
    slotMinutes: integer("slot_minutes").notNull().default(30),
    bufferMinutes: integer("buffer_minutes").notNull().default(0),
    minNoticeHours: integer("min_notice_hours").notNull().default(2),
    /** Aviso mínimo en minutos (la fuente de verdad); NULL = filas viejas: se usa `minNoticeHours` × 60. */
    minNoticeMinutes: integer("min_notice_minutes"),
    maxDaysAhead: integer("max_days_ahead").notNull().default(7),
    timezone: text("timezone").notNull().default("America/Mexico_City"),
    /**
     * Cómo se entrega la reunión. `enlace-fijo` no habla con nadie: es el
     * default y la razón de que encender la agenda no exija terceros.
     * Un fork agrega el suyo al catálogo del código sin tocar esta columna.
     */
    connector: text("connector").notNull().default("enlace-fijo"),
    /** Sala fija del conector `enlace-fijo`; null ⇒ citas sin link. */
    meetingLink: text("meeting_link"),
    /**
     * Recordatorios automáticos de cita (3 días / 1 día / 1 hora antes).
     * Con la ventana de 24h abierta se manda `xMessage` como texto libre; con
     * la ventana cerrada se manda `xTemplateId` (plantilla aprobada de Meta,
     * cuyo {{1}} recibe la fecha/hora ya formateada) — sin plantilla
     * configurada para ese hueco, el barrido simplemente lo salta.
     */
    remindersEnabled: boolean("reminders_enabled").notNull().default(false),
    reminder3dMessage: text("reminder_3d_message"),
    reminder3dTemplateId: text("reminder_3d_template_id").references(
      () => template.id,
      { onDelete: "set null" }
    ),
    reminder1dMessage: text("reminder_1d_message"),
    reminder1dTemplateId: text("reminder_1d_template_id").references(
      () => template.id,
      { onDelete: "set null" }
    ),
    reminder1hMessage: text("reminder_1h_message"),
    reminder1hTemplateId: text("reminder_1h_template_id").references(
      () => template.id,
      { onDelete: "set null" }
    ),
    /**
     * Recordatorios configurables: lista libre `[{id, minutesBefore, message,
     * templateId}]` (uno o varios, al tiempo que el dueño elija). Reemplaza a
     * las seis columnas fijas 3d/1d/1h de arriba, que quedan solo como respaldo
     * de la migración 0061 (que las convierte a esta lista) y ya no se leen.
     */
    reminders: jsonb("reminders").$type<CalendarReminder[]>().notNull().default([]),
    /**
     * Mensaje que el agente manda al confirmar una cita, con variables como
     * {nombre}, {servicio}, {fecha}, {hora}, {profesional}, {lugar}…
     * NULL = la plantilla por defecto de `lib/booking-confirmation.ts`.
     */
    confirmationMessage: text("confirmation_message"),
    /** Mensaje cuando una cita se mueve y cuando se cancela (mismas {variables}). NULL = la plantilla por defecto. */
    rescheduleMessage: text("reschedule_message"),
    cancelMessage: text("cancel_message"),
    /**
     * Etapa del pipeline a la que pasa el trato al agendar una cita. NULL = el
     * avance de siempre (una etapa abierta). Sin FK a propósito: si el negocio
     * borra la etapa, el sistema vuelve solo al avance de siempre.
     */
    afterBookingStageId: text("after_booking_stage_id"),
    /** Resolver una cita pasada desde la agenda (Se realizó / No asistió / Cancelar), registrando la venta. Apagado por defecto. */
    closeFlowEnabled: boolean("close_flow_enabled").notNull().default(false),
    /** Parpadeo amarillo de las citas ya terminadas que nadie ha resuelto. Apagado por defecto. */
    pendingHighlightEnabled: boolean("pending_highlight_enabled").notNull().default(false),
    /** LED rojo en el menú cuando hay una cita en curso o por resolver. Apagado por defecto. */
    attentionLedEnabled: boolean("attention_led_enabled").notNull().default(false),
    /** Bloqueo TOTAL de citas: el agente no ofrece, agenda, mueve ni cancela nada de citas. Apagado por defecto. */
    appointmentsBlocked: boolean("appointments_blocked").notNull().default(false),
    /** Por qué el negocio no atiende ciertos días (domingos, festivos…): el agente lo explica cuando piden un día cerrado. */
    closedDaysNote: text("closed_days_note"),
    /** «¿Cómo te fue?» unas horas después de terminar la cita (mensaje fijo, sin modelo). Apagado por defecto. */
    postServiceEnabled: boolean("post_service_enabled").notNull().default(false),
    /** Texto propio con {nombre} y {servicio}; null = el de por defecto. */
    postServiceMessage: text("post_service_message"),
    /** Agrupar citas: ofrecer primero los huecos pegados a una cita ya agendada ese día. Opcional; apagado. */
    clusterBookings: boolean("cluster_bookings").notNull().default(false),
    /**
     * Invitar al cliente por Google Calendar: la cita se espeja con su correo como invitado y Google le manda la
     * invitación y le actualiza o cancela el evento solo. Necesita el Google Calendar de quien atiende conectado.
     */
    inviteClients: boolean("invite_clients").notNull().default(false),
    /** Alarmas del evento «Agregar a mi calendario» (minutos antes de la cita, hasta 3); NULL = 1 día y 30 min antes. */
    calendarAlarms: jsonb("calendar_alarms").$type<number[]>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("calendar_settings_org_uq").on(t.organizationId)]
);

/**
 * Profesionales de la agenda (Profesional A, Profesional B…): cada uno tiene
 * su propio calendario, así que dos clientes pueden tener cita a la misma
 * hora con profesionales distintos. `weeklyHours` NULL = usa el horario
 * general del negocio. `userId` liga (opcional) con una cuenta del equipo.
 * Sin ningún profesional dado de alta, la agenda funciona como siempre: un
 * solo calendario.
 */
/**
 * 021 — Sucursales: negocios con más de una dirección. Empieza en 1 (o
 * ninguna, para quien no la usa) y crece cuando el dueño da de alta otra.
 * Cada una tiene su propio horario; sin `weeklyHours` propio, usa el general
 * del negocio (`calendar_settings`) — mismo patrón de herencia que ya usa
 * `agenda_professional.weeklyHours`.
 *
 * Un profesional SIN sucursal (`locationId` NULL) sigue funcionando como
 * hasta ahora: instancias de una sola sucursal nunca necesitan dar de alta
 * ninguna. Migrar a sucursales es opt-in, no una migración forzada de datos.
 */
export const agendaLocation = pgTable(
  "agenda_location",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    address: text("address"),
    /** Descripción libre del lugar (cómo es, reglas, qué incluye). */
    description: text("description"),
    /** Características en lista corta ("Pasto sintético", "Iluminación LED"…): string[]. */
    features: jsonb("features"),
    /** Aforo / personas que caben; NULL = no aplica. */
    capacity: integer("capacity"),
    /** Tarifas o condiciones en texto libre ("$600/hora, mínimo 1 hora"); lo lee el agente tal cual. */
    pricingNote: text("pricing_note"),
    googleMapsUrl: text("google_maps_url"),
    appleMapsUrl: text("apple_maps_url"),
    /** ¿Se reserva/renta el lugar mismo (salón, sala…), sin persona de por medio? */
    bookable: boolean("bookable").notNull().default(false),
    /** Duraciones que se pueden reservar, en minutos (ej. [60, 90, 120]); NULL = [60]. */
    rentalMinutes: jsonb("rental_minutes"),
    /** Cada cuántos minutos puede empezar una reserva (60 = a la hora en punto). */
    rentalStepMinutes: integer("rental_step_minutes").notNull().default(60),
    /** Tarifa por hora en centavos; NULL = sin tarifa numérica (se usa el texto de tarifas). */
    hourlyPriceCents: integer("hourly_price_cents"),
    priceCurrency: text("price_currency").notNull().default("MXN"),
    weeklyHours: jsonb("weekly_hours"),
    /**
     * Atenciones AL MISMO TIEMPO que admite el lugar (sillón, cabina, rampa…) sin importar qué
     * profesional las dé; NULL = sin límite (como siempre). Ver `lib/shared-place.ts`.
     */
    maxConcurrent: integer("max_concurrent"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("agenda_location_org_name_uq").on(t.organizationId, t.name)]
);

/**
 * Horario EXTRA por fecha: se SUMA al horario semanal de quien se indique (persona, lugar, o todo el negocio si ambos
 * van vacíos). Ver `lib/extra-hours.ts`.
 */
export const agendaExtraHours = pgTable(
  "agenda_extra_hours",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    professionalId: text("professional_id").references(() => agendaProfessional.id, { onDelete: "cascade" }),
    locationId: text("location_id").references(() => agendaLocation.id, { onDelete: "cascade" }),
    /** YYYY-MM-DD en la zona del negocio. */
    day: text("day").notNull(),
    /** HH:MM de pared. */
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    notes: text("notes"),
    createdByUserId: text("created_by_user_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("agenda_extra_hours_org_day_idx").on(t.organizationId, t.day)]
);

/** Fotos y videos de una ubicación, con orden (el primero es el principal). */
export const agendaLocationMedia = pgTable(
  "agenda_location_media",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    locationId: text("location_id")
      .notNull()
      .references(() => agendaLocation.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["image", "video"] }).notNull(),
    mime: text("mime").notNull(),
    /** Archivo en el volumen de medios (`MEDIA_DIR/<org>/<asset_id>`). */
    assetId: text("asset_id").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("agenda_location_media_loc_idx").on(t.locationId, t.position)]
);

export const agendaProfessional = pgTable(
  "agenda_professional",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    /** NULL = no está asignado a ninguna sucursal (instancia de una sola sucursal). */
    locationId: text("location_id").references(() => agendaLocation.id, { onDelete: "set null" }),
    /**
     * Lugares concretos de su ubicación que esta persona puede usar (sillón 1, 2…): number[]. NULL = cualquiera.
     * Solo importa si la ubicación tiene tope de atenciones al mismo tiempo. Ver `lib/shared-place.ts`.
     */
    placeNumbers: jsonb("place_numbers"),
    weeklyHours: jsonb("weekly_hours"),
    /** Reglas propias de esta persona; NULL = usa las del negocio (calendar_settings). */
    bufferMinutes: integer("buffer_minutes"),
    minNoticeMinutes: integer("min_notice_minutes"),
    maxDaysAhead: integer("max_days_ahead"),
    /** Perfil del agente: en qué es bueno, presentación corta y foto (URL). */
    specialty: text("specialty"),
    bio: text("bio"),
    photoUrl: text("photo_url"),
    /** Contacto directo del miembro (opcional): Telegram y teléfono. */
    telegramId: text("telegram_id"),
    /** ID de Messenger (PSID) e Instagram (IGSID) del miembro, para el modo staff. */
    messengerId: text("messenger_id"),
    instagramId: text("instagram_id"),
    phone: text("phone"),
    /**
     * 020 — Instrucciones propias del modo staff para ESTA persona (se suman
     * al prompt fijo de `buildStaffSystemPrompt`). NULL = solo el genérico.
     * Vive aquí y no en `agentProfile` porque el modo staff es por miembro,
     * no por organización: cada quien puede necesitar un tono o un dato
     * distinto ("dile a Luisa que confirme con el laboratorio antes de las
     * 2pm"), y el negocio puede ser cualquier vertical (comercio, servicios,
     * suscripciones…) — no hay una redacción única que sirva para todos.
     */
    staffPrompt: text("staff_prompt"),
    /**
     * 022 — Perfil profesional completo (todo opcional y neutral al giro).
     * `publicName` es el nombre que ve el cliente (si no, `name`); `languages`
     * es string[]; `links` es [{label,url}]; `serviceItemIds` son ids de
     * `catalog_item`; `gallery` es [{id,path}] con archivos en
     * MEDIA_DIR/<org>/team/; `hiddenFields` lista los datos que NO se muestran
     * aunque estén llenos; `showToClients` es el interruptor general (apagado
     * por defecto: nada se comparte hasta que la persona lo decide).
     */
    publicName: text("public_name"),
    title: text("title"),
    yearsExperience: integer("years_experience"),
    credentials: text("credentials"),
    bioLong: text("bio_long"),
    languages: jsonb("languages"),
    links: jsonb("links"),
    serviceItemIds: jsonb("service_item_ids"),
    gallery: jsonb("gallery"),
    hiddenFields: jsonb("hidden_fields"),
    showToClients: boolean("show_to_clients").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("agenda_professional_org_name_uq").on(t.organizationId, t.name),
    uniqueIndex("agenda_professional_org_user_uq").on(t.organizationId, t.userId),
  ]
);

/**
 * Servicios agendables con su propia duración (Servicio A 30 min, Servicio B 60,
 * Servicio C 120…). `professionalIds` vacío/NULL = cualquier profesional lo hace.
 * Sin servicios, todas las citas duran lo que diga `calendar_settings`.
 */
export const agendaService = pgTable(
  "agenda_service",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    professionalIds: jsonb("professional_ids").$type<string[]>(),
    /** Artículo del Catálogo del que sale la duración; si la tiene, el Catálogo manda (FK en la migración 0092). */
    catalogItemId: text("catalog_item_id"),
    /** Minutos que suma cada persona después de la primera (0 = el grupo no alarga la cita). */
    extraMinutesPerPerson: integer("extra_minutes_per_person").notNull().default(0),
    /** true = el monto se multiplica por las personas; false = precio fijo. */
    pricePerPerson: boolean("price_per_person").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("agenda_service_org_name_uq").on(t.organizationId, t.name)]
);

/**
 * La cita. Una sola tabla para sesiones y bloqueos manuales: un bloqueo es
 * una cita sin contacto que ocupa agenda igual.
 */
export const booking = pgTable(
  "booking",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["session", "block"] })
      .notNull()
      .default("session"),
    status: text("status", {
      enum: ["agendada", "realizada", "no_show", "cancelada"],
    })
      .notNull()
      .default("agendada"),
    source: text("source", { enum: ["manual", "ai"] })
      .notNull()
      .default("manual"),
    contactId: text("contact_id").references(() => contact.id, {
      onDelete: "cascade",
    }),
    conversationId: text("conversation_id").references(() => conversation.id, {
      onDelete: "set null",
    }),
    leadId: text("lead_id").references(() => lead.id, { onDelete: "set null" }),
    /** Instante UTC. El horario semanal es de pared; esto ya está resuelto. */
    scheduledAt: timestamp("scheduled_at").notNull(),
    /** Quién atiende (NULL: agenda de un solo calendario, o bloqueo para todos). */
    professionalId: text("professional_id").references(() => agendaProfessional.id, {
      onDelete: "set null",
    }),
    /**
     * Reserva de un LUGAR (salón, sala…): ocupa ese lugar y no a una persona.
     * Con `kind = block`, cierra el lugar (mantenimiento). NULL = lo de siempre.
     */
    locationId: text("location_id").references(() => agendaLocation.id, {
      onDelete: "set null",
    }),
    /** Qué servicio es — copia del nombre: renombrar el servicio no reescribe el pasado. */
    serviceName: text("service_name"),
    /** Capturada al crear: cambiar la configuración no reescribe el pasado. */
    durationMinutes: integer("duration_minutes").notNull(),
    /**
     * Con qué conector nació la ENTREGA. Reprogramar y cancelar hablan con
     * ESTE, no con el activo: si el negocio cambia de proveedor, las citas ya
     * confirmadas siguen viviendo donde se crearon.
     */
    connector: text("connector"),
    /** Id de la reunión/evento en el proveedor; null en `enlace-fijo`. */
    externalRef: text("external_ref"),
    /**
     * El link que se le dio al cliente. Se COPIA, no se lee de la
     * configuración: la cita es un hecho histórico, no una vista del presente.
     */
    meetingLink: text("meeting_link"),
    /**
     * El proveedor falló al crear la reunión. La cita existe igual —un tercero
     * caído no cuesta la conversión— y el operador reintenta desde "Citas".
     */
    linkPending: boolean("link_pending").notNull().default(false),
    /** Evento espejo en el Google Calendar de quien atiende (null = no conectado o no espejado). */
    gcalEventId: text("gcal_event_id"),
    /** Evento espejo en el Google Calendar de la ubicación de quien atiende. */
    gcalLocationEventId: text("gcal_location_event_id"),
    /** Conversación del Laboratorio: jamás llama a un conector real. */
    isTest: boolean("is_test").notNull().default(false),
    notes: text("notes"),
    /** Motivo interno, opcional, con el que el equipo canceló o reprogramó la cita desde el CRM. NULL = sin motivo. */
    changeReason: text("change_reason"),
    /** Personas que van en esta cita (quien agenda cuenta como 1). El servicio decide si eso cambia duración o precio. */
    partySize: integer("party_size").notNull().default(1),
    /** Nombres de quienes van con él, texto libre; null = ninguno capturado. */
    companions: text("companions"),
    /** Recordatorios ya mandados (NULL = pendiente) — evita reenvíos del barrido. */
    reminder3dSentAt: timestamp("reminder_3d_sent_at"),
    reminder1dSentAt: timestamp("reminder_1d_sent_at"),
    reminder1hSentAt: timestamp("reminder_1h_sent_at"),
    /** ids de `calendar_settings.reminders` que ya se atendieron (enviados o descartados por tarde). */
    remindersSent: jsonb("reminders_sent").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("booking_org_when_idx").on(t.organizationId, t.scheduledAt),
    index("booking_org_status_idx").on(t.organizationId, t.status),
    /**
     * Anti doble-booking ATÓMICO. La re-validación al confirmar deja una
     * ventana entre leer y escribir; esto la cierra en la BASE: dos
     * confirmaciones simultáneas del mismo instante no pueden ganar las dos, y
     * la perdedora recibe un 23505 que el servicio traduce a `slot_taken` con
     * alternativas frescas. Las citas de prueba quedan fuera: no consumen la
     * agenda real.
     */
    uniqueIndex("booking_org_active_slot_uq")
      // Por profesional: dos profesionales sí pueden tener cita a la misma
      // hora. Sin profesional (agenda de un solo calendario) coalesce lo
      // deja igual que antes: un instante, una cita.
      .on(t.organizationId, t.kind, sql`coalesce(${t.professionalId}, '')`, sql`coalesce(${t.locationId}, '')`, t.scheduledAt)
      .where(
        sql`${t.status} in ('agendada','realizada') and ${t.isTest} = false`
      ),
  ]
);

/**
 * La memoria de lo ofrecido. Es lo que hace verificable el requisito
 * innegociable: sin fila aquí, no hay reserva.
 *
 * Vive en el CRM y no en quien conduce la conversación porque el operador promete
 * "conecta TU propio cerebro": con la garantía del lado del cliente, cualquier
 * cerebro podría reservar un instante que jamás se ofreció y el CRM lo
 * aceptaría.
 */
export const offeredSlot = pgTable(
  "offered_slot",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    startUtc: timestamp("start_utc").notNull(),
    /** La etiqueta EXACTA que se le mostró al cliente. */
    label: text("label").notNull(),
    /** Lo que se le ofreció: servicio y duración, y el profesional si pidió uno. */
    serviceName: text("service_name"),
    durationMinutes: integer("duration_minutes"),
    professionalId: text("professional_id"),
    /** Si lo ofrecido es reservar un LUGAR (salón, sala…) en vez de a una persona. */
    locationId: text("location_id"),
    /** Personas para las que se calculó esta oferta (la duración ya las incluye); book_slot la toma de aquí. */
    partySize: integer("party_size").notNull().default(1),
    offeredAt: timestamp("offered_at").notNull().defaultNow(),
  },
  (t) => [index("offered_slot_conv_idx").on(t.conversationId, t.startUtc)]
);

/**
 * Google Calendar por persona o por ubicación (sincronización en los dos
 * sentidos). Exactamente UNO de `professional_id` / `location_id`. El refresh
 * token va cifrado; la app OAuth es de la instancia (variables
 * GOOGLE_OAUTH_CLIENT_ID/SECRET), no de cada negocio.
 */
export const agendaGoogleLink = pgTable(
  "agenda_google_link",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    professionalId: text("professional_id").references(() => agendaProfessional.id, { onDelete: "cascade" }),
    locationId: text("location_id").references(() => agendaLocation.id, { onDelete: "cascade" }),
    googleEmail: text("google_email"),
    refreshTokenCipher: text("refresh_token_cipher").notNull(),
    refreshTokenIv: text("refresh_token_iv").notNull(),
    refreshTokenTag: text("refresh_token_tag").notNull(),
    calendarId: text("calendar_id").notNull().default("primary"),
    status: text("status", { enum: ["connected", "error"] }).notNull().default("connected"),
    lastSyncedAt: timestamp("last_synced_at"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("agenda_google_link_pro_uq").on(t.professionalId).where(sql`${t.professionalId} is not null`),
    uniqueIndex("agenda_google_link_loc_uq").on(t.locationId).where(sql`${t.locationId} is not null`),
  ]
);

/**
 * Pagos (Stripe). Una cuenta de Stripe por organización — cada negocio cobra
 * a sus propios clientes con su propia cuenta, nunca la del operador de la
 * instancia. Dos secretos cifrados: la secret key y el firmante del webhook
 * (`whsec_...`, opcional hasta que el dueño lo pega desde su dashboard).
 *
 * `webhookToken` es el segmento secreto de la URL del webhook — generado por
 * el servidor, uno por organización (a diferencia de WhatsApp/Instagram, que
 * comparten un único token de instancia: aquí cada negocio registra SU
 * propia URL en SU propio dashboard de Stripe, así que no hay instancia que
 * compartir).
 */
export const stripeCredentials = pgTable(
  "stripe_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    secretKeyCipher: text("secret_key_cipher").notNull(),
    secretKeyIv: text("secret_key_iv").notNull(),
    secretKeyTag: text("secret_key_tag").notNull(),
    webhookSecretCipher: text("webhook_secret_cipher"),
    webhookSecretIv: text("webhook_secret_iv"),
    webhookSecretTag: text("webhook_secret_tag"),
    webhookToken: text("webhook_token").notNull(),
    /**
     * Envío automático del link al ENTRAR a esta etapa (p. ej. "Cotización
     * enviada"). NULL = apagado: el agente solo lo manda si el cliente lo
     * pide. `onDelete: set null` porque borrar la etapa no debe borrar la
     * conexión de Stripe, solo apagar el automático.
     */
    autoSendStageId: text("auto_send_stage_id").references(
      () => pipelineStage.id,
      { onDelete: "set null" }
    ),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("stripe_credentials_org_uq").on(t.organizationId),
    uniqueIndex("stripe_credentials_webhook_token_uq").on(t.webhookToken),
  ]
);

/**
 * Proveedor de IA por organización. Cada negocio (cada "agente" que se cree
 * en esta instancia multi-tenant) trae y cobra su propia API key — nunca la
 * del operador de la instancia. Las variables `AI_*`/`OPENROUTER_*` de la
 * instancia quedan como fallback (compat hacia atrás y demos): si una
 * organización no tiene fila aquí, `resolveAiConfig` cae a esas.
 */
export const aiCredentials = pgTable(
  "ai_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: ["openai", "anthropic", "openrouter"] }).notNull(),
    apiKeyCipher: text("api_key_cipher").notNull(),
    apiKeyIv: text("api_key_iv").notNull(),
    apiKeyTag: text("api_key_tag").notNull(),
    baseUrl: text("base_url"),
    model: text("model").notNull(),
    judgeModel: text("judge_model"),
    /** Quién puso la key: siempre 'operator' (la cargal operador desde el administrador y se la cobra). 'client' queda solo por compatibilidad. */
    providedBy: text("provided_by", { enum: ["client", "operator"] }).notNull().default("operator"),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ai_credentials_org_uq").on(t.organizationId)]
);

/**
 * Consumo de la API de IA por llamada (Ajustes → IA → Consumo del mes). El
 * costo es una ESTIMACIÓN con tarifas de lista (`lib/ai/pricing.ts`); la
 * factura real es la del proveedor. Sin prompts ni respuestas: solo cifras.
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["chat", "stt", "tts"] }).notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    /** Caracteres dictados (tts). */
    chars: integer("chars").notNull().default(0),
    /** Costo estimado en micro-USD (1e-6); null si no hay tarifa conocida. */
    costMicroUsd: integer("cost_micro_usd"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("ai_usage_org_created_idx").on(t.organizationId, t.createdAt)]
);

/**
 * Key de audio (transcripción/voz de OpenAI) por organización. Independiente
 * de `ai_credentials`: el modelo que conversa puede ser Anthropic, que no
 * transcribe. Cifrada como el resto de secretos.
 */
/**
 * Pago registrado a mano (efectivo, transferencia, terminal…): vive aparte de `payment_link`, que es de Stripe. Suma en
 * «Cobrado» de la pantalla de Pagos. `method` es uno de MANUAL_PAYMENT_METHODS (lib/payments-summary.ts).
 */
export const manualPayment = pgTable(
  "manual_payment",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    /** Servicio del historial al que corresponde, si se ligó. */
    leadItemId: text("lead_item_id").references(() => leadItem.id, { onDelete: "set null" }),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull(),
    method: text("method").notNull(),
    /** Cuándo se cobró (puede ser anterior a cuando se registró). */
    paidAt: timestamp("paid_at").notNull(),
    note: text("note"),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("manual_payment_org_paid_idx").on(t.organizationId, t.paidAt)]
);

/** API key de Fish Audio por organización (cifrada en reposo; solo se muestran los últimos 4). */
export const fishCredentials = pgTable(
  "fish_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    apiKeyCipher: text("api_key_cipher").notNull(),
    apiKeyIv: text("api_key_iv").notNull(),
    apiKeyTag: text("api_key_tag").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("fish_credentials_org_uq").on(t.organizationId)]
);

export const audioCredentials = pgTable(
  "audio_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    apiKeyCipher: text("api_key_cipher").notNull(),
    apiKeyIv: text("api_key_iv").notNull(),
    apiKeyTag: text("api_key_tag").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("audio_credentials_org_uq").on(t.organizationId)]
);

/**
 * Un link de cobro generado para un trato — el monto va CONGELADO al
 * crearlo (copiado de `lead.amount_cents` en ese instante): si el dueño
 * cambia el monto del trato después, el link ya mandado no debe cambiar de
 * precio bajo los pies del cliente.
 */
export const paymentLink = pgTable(
  "payment_link",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => lead.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    /**
     * Id del cobro en el proveedor (el nombre quedó de cuando solo había Stripe): payment link de Stripe,
     * preferencia de Mercado Pago u orden de PayPal. Único en toda la tabla.
     */
    stripePaymentLinkId: text("stripe_payment_link_id").notNull().unique(),
    /** Con qué proveedor se creó el link. De fábrica «stripe»: lo anterior no cambia. */
    provider: text("provider", { enum: ["stripe", "mercadopago", "paypal"] })
      .notNull()
      .default("stripe"),
    url: text("url").notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull(),
    /** Artículo del catálogo que se cobra (solo si el código lo resolvió por el catálogo); NULL = cobro libre. */
    catalogItemId: text("catalog_item_id"),
    status: text("status", { enum: ["created", "paid", "cancelled"] })
      .notNull()
      .default("created"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    paidAt: timestamp("paid_at"),
  },
  (t) => [index("payment_link_org_lead_idx").on(t.organizationId, t.leadId)]
);

/** Mercado Pago por organización (cada negocio cobra en SU cuenta; el dinero no pasa por el CRM). Secretos cifrados. */
export const mercadopagoCredentials = pgTable(
  "mercadopago_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    accessTokenCipher: text("access_token_cipher").notNull(),
    accessTokenIv: text("access_token_iv").notNull(),
    accessTokenTag: text("access_token_tag").notNull(),
    /** Clave secreta de las notificaciones (Webhooks → Clave secreta). Sin ella el webhook se rechaza. */
    webhookSecretCipher: text("webhook_secret_cipher"),
    webhookSecretIv: text("webhook_secret_iv"),
    webhookSecretTag: text("webhook_secret_tag"),
    webhookToken: text("webhook_token").notNull(),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mercadopago_credentials_org_uq").on(t.organizationId),
    uniqueIndex("mercadopago_credentials_webhook_token_uq").on(t.webhookToken),
  ]
);

/** PayPal por organización. `mode` separa pruebas (sandbox) de real; el secreto va cifrado. */
export const paypalCredentials = pgTable(
  "paypal_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    clientSecretCipher: text("client_secret_cipher").notNull(),
    clientSecretIv: text("client_secret_iv").notNull(),
    clientSecretTag: text("client_secret_tag").notNull(),
    mode: text("mode", { enum: ["sandbox", "live"] }).notNull().default("live"),
    /** ID del webhook registrado en PayPal: se necesita para verificar la firma de cada evento. */
    webhookId: text("webhook_id"),
    webhookToken: text("webhook_token").notNull(),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("paypal_credentials_org_uq").on(t.organizationId),
    uniqueIndex("paypal_credentials_webhook_token_uq").on(t.webhookToken),
  ]
);

export const agentTestCase = pgTable(
  "agent_test_case",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => agentTestRun.id, { onDelete: "cascade" }),
    persona: text("persona").notNull(),
    conversationId: text("conversation_id").references(() => conversation.id, {
      onDelete: "set null",
    }),
    transcript: jsonb("transcript"),
    veredicto: text("veredicto", { enum: ["verde", "amarillo", "rojo"] }),
    hallazgos: jsonb("hallazgos"),
    status: text("status", {
      enum: ["pending", "running", "done", "judge_failed"],
    })
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("test_case_run_idx").on(t.runId)]
);

/* ============================================================
 * 018 — Catálogo (detrás de la bandera CATALOGO)
 *
 * Mismo patrón que agenda (015) y atribución (016): la tabla se crea SIEMPRE,
 * encendida o apagada la bandera. Es lo que el agente puede recomendar por su
 * nombre — precio, disponibilidad y categoría — sin inventar nada que no
 * esté aquí, igual que el knowledge base.
 * ============================================================ */

export const catalogItem = pgTable(
  "catalog_item",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /**
     * Sección del catálogo (igual idea que los "tipos" de Chatwoot): decide
     * qué campos extra pide el formulario y cómo se muestran — no cambia el
     * contrato con el agente, que sigue leyendo texto plano vía
     * `renderCatalog`. Nuevas secciones no requieren migración: solo agregar
     * su definición de campos en el cliente.
     */
    kind: text("kind", { enum: CATALOG_KINDS })
      .notNull()
      .default("producto"),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category"),
    /**
     * Campos propios de cada sección (duración/modalidad de un servicio,
     * marca/modelo/año de un vehículo, habitaciones/baños de un inmueble…).
     * Libre a propósito — como `lead.ficha` — porque cada sección califica
     * distinto y agregar una columna por campo por sección no escala.
     */
    attributes: jsonb("attributes").$type<Record<string, string | number | null>>(),
    /**
     * Precio en CENTAVOS ENTEROS, mismo patrón que `lead.amount_cents`. NULL =
     * "precio a consultar", no $0.
     */
    priceCents: integer("price_cents"),
    /**
     * Precio de OFERTA, opcional. `priceCents` sigue siendo el precio original
     * (el que se muestra tachado); la oferta solo cuenta si es menor a él.
     * NULL = sin oferta. Ver `lib/catalog-offer.ts`.
     */
    offerPriceCents: integer("offer_price_cents"),
    /**
     * IVA que se SUMA al precio de este artículo, en centésimas de punto
     * (800 = 8 %, 1600 = 16 %). 0 = precio final, sin IVA. NULL = sin definir
     * (como antes: la ficha y el cobro no suman IVA; la cotización usa la tasa
     * del Facturador). Cada artículo trae la suya porque no todo causa lo mismo
     * (p. ej. 8 % en la frontera, 16 % en el resto).
     */
    taxRateBp: integer("tax_rate_bp"),
    /** Moneda del precio; la del negocio al capturarlo (Ajustes → Marca). */
    currency: text("currency"),
    /**
     * MIME de la foto subida (018.1 — antes era una URL externa; ahora el
     * archivo vive en `MEDIA_DIR`, igual que el favicon de marca). NULL =
     * sin foto. La ruta en disco no se guarda: se deriva del id del artículo,
     * igual que `FAVICON_ASSET` se deriva del id de la organización.
     */
    imageMime: text("image_mime"),
    /**
     * MIME del video adjunto (mismo patrón que `imageMime`, archivo separado
     * en `MEDIA_DIR` derivado del id del artículo). NULL = sin video. Un
     * artículo puede tener foto, video, ambos o ninguno.
     */
    videoMime: text("video_mime"),
    /**
     * Enlace opcional del artículo — un catálogo en línea, una tienda, la
     * ficha del viaje… Es un dato distinto de la foto subida (018.1): esta
     * es una URL externa que el negocio ya tiene y quiere reusar, no un
     * archivo que el operador guarda. Ninguna de las dos reemplaza a la otra.
     */
    linkUrl: text("link_url"),
    /**
     * Cupos/existencias restantes. NULL = no aplica (un servicio sin límite
     * de cupo, p. ej. "consulta general"); no es lo mismo que 0, que sí
     * vacía el artículo. Con NÚMERO, es lo primero que se agota: un viaje
     * con 3 lugares deja de ofrecerse en cuanto llega a 0 aunque `available`
     * siga en true, porque nadie apagó el artículo — se acabó el cupo.
     */
    stock: integer("stock"),
    /**
     * Si está disponible ahora mismo. El agente nunca ofrece un artículo con
     * `available = false`; queda en el catálogo para reactivarlo después en
     * vez de perder su descripción y precio al re-capturarlo.
     */
    /**
     * «Se agenda con cita»: el artículo es un servicio que se reserva (consulta,
     * corte, limpieza…). Prendido, genera/actualiza su servicio de agenda y la
     * duración sale de `attributes.duracion`. Apagado (producto, laptop…), no
     * genera citas.
     */
    bookable: boolean("bookable").notNull().default(false),
    /**
     * «Con videollamada»: la cita de este servicio sale con su propio enlace de Google Meet (ver
     * `agenda/gcal/mirror.ts`). Apagado, la cita usa el conector general de Ajustes → Agenda.
     */
    videoCall: boolean("video_call").notNull().default(false),
    /**
     * ¿Se puede emitir factura de este artículo? De fábrica sí. Apagado, el Facturador lo marca como «no facturable» y el
     * agente lo sabe si el cliente pregunta por factura.
     */
    invoiceable: boolean("invoiceable").notNull().default(true),
    available: boolean("available").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("catalog_item_org_idx").on(t.organizationId),
    index("catalog_item_org_available_idx").on(t.organizationId, t.available),
  ]
);

/**
 * Multimedia del artículo: varias imágenes y videos por producto, con orden.
 * El archivo vive en `MEDIA_DIR/<org>/<asset_id>` (el mismo almacenamiento de
 * siempre); `source = 'link'` guarda además el enlace de origen, pero el
 * archivo SIEMPRE se descarga y se guarda aquí (un enlace externo caduca o se
 * rompe y no se puede mandar por el canal). `catalog_item.image_mime` y
 * `video_mime` quedan como reflejo de la PRIMERA imagen / video (los leen la
 * ficha, el prompt y el envío del agente).
 */
export const catalogItemMedia = pgTable(
  "catalog_item_media",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    catalogItemId: text("catalog_item_id")
      .notNull()
      .references(() => catalogItem.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["image", "video"] }).notNull(),
    mime: text("mime").notNull(),
    /** Nombre del archivo en el volumen. Los artículos anteriores conservan el suyo (`catalog-<id>`). */
    assetId: text("asset_id").notNull(),
    source: text("source", { enum: ["upload", "link"] })
      .notNull()
      .default("upload"),
    sourceUrl: text("source_url"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("catalog_item_media_item_idx").on(t.catalogItemId, t.position)]
);

/**
 * Venta/asignación manual de un artículo del catálogo a un contacto. Existe
 * para poder llevar cuenta de a quién se le vendió qué sin depender de
 * Stripe ni del pipeline — el operador la registra a mano desde el
 * catálogo o la ficha del contacto, y ESO es lo que descuenta `stock`
 * (`server/catalog/sell.ts`, la única puerta que resta cupos).
 *
 * `catalogItemId` en `set null` y `itemName`/`priceCents` copiados: borrar el
 * artículo del catálogo después no debe borrar el historial de a quién se le
 * vendió, igual que `leadStageEvent` conserva el nombre de la etapa borrada.
 */
export const catalogItemSale = pgTable(
  "catalog_item_sale",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    catalogItemId: text("catalog_item_id").references(() => catalogItem.id, {
      onDelete: "set null",
    }),
    itemName: text("item_name").notNull(),
    priceCents: integer("price_cents"),
    currency: text("currency"),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    /** Quién la registró desde el CRM; NULL = no se sabe (dato viejo). */
    soldByUserId: text("sold_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    soldAt: timestamp("sold_at").notNull().defaultNow(),
  },
  (t) => [
    index("catalog_item_sale_org_idx").on(t.organizationId, t.soldAt),
    index("catalog_item_sale_item_idx").on(t.catalogItemId),
    index("catalog_item_sale_contact_idx").on(t.contactId),
  ]
);

/**
 * Comentarios públicos que recibe el negocio en Facebook (publicaciones de la
 * página) e Instagram (publicaciones y reels). Llegan por el webhook de Meta
 * (`feed` de la página, `comments` de Instagram). No son conversaciones: no
 * tienen ventana de 24 h ni pasan por el agente; se monitorean y se responden
 * desde la sección Comentarios.
 */
export const comment = pgTable(
  "comment",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    channel: text("channel", { enum: ["facebook", "instagram"] }).notNull(),
    /** Id del comentario en la plataforma; con la organización y el canal es único. */
    externalId: text("external_id").notNull(),
    /** Publicación donde se comentó (Instagram: id del medio). */
    postId: text("post_id"),
    /** Si es una respuesta a otro comentario, el id de ese comentario. */
    parentExternalId: text("parent_external_id"),
    authorId: text("author_id"),
    authorName: text("author_name"),
    text: text("text").notNull(),
    status: text("status", { enum: ["new", "replied", "done"] })
      .notNull()
      .default("new"),
    replyText: text("reply_text"),
    repliedAt: timestamp("replied_at"),
    repliedByUserId: text("replied_by_user_id"),
    /**
     * Mensaje privado automático (respuesta privada de Meta): `sent` se mandó,
     * `failed` Meta lo rechazó, `skipped` no se mandó a propósito (la misma
     * persona ya recibió uno en esa publicación). NULL = no aplicaba.
     */
    autoDmStatus: text("auto_dm_status", { enum: ["sent", "failed", "skipped"] }),
    autoDmError: text("auto_dm_error"),
    autoDmAt: timestamp("auto_dm_at"),
    /** Motivo por el que la respuesta pública con IA no se publicó; NULL = sin problema o no aplicaba. */
    aiReplyError: text("ai_reply_error"),
    /** El negocio le dio «me gusta» al comentario (solo Facebook: Instagram no lo permite por API). */
    liked: boolean("liked").notNull().default(false),
    /** Cuándo se escribió el comentario en la plataforma. */
    commentedAt: timestamp("commented_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("comment_org_channel_ext_uq").on(t.organizationId, t.channel, t.externalId),
    index("comment_org_status_idx").on(t.organizationId, t.status, t.commentedAt),
  ]
);

/**
 * Publicaciones en redes (Facebook e Instagram) hechas desde el CRM: un texto
 * con foto o video opcional que sale a uno o varios destinos. El archivo vive
 * en `media_asset` (disco local); cada destino lleva su propio resultado en
 * `publication_target` para poder reintentar solo el que falló.
 */
export const publication = pgTable(
  "publication",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id"),
    text: text("text").notNull().default(""),
    mediaAssetId: text("media_asset_id"),
    mediaKind: text("media_kind", { enum: ["none", "image", "video"] }).notNull().default("none"),
    status: text("status", {
      enum: ["scheduled", "publishing", "published", "partial", "failed"],
    }).notNull(),
    /** Cuándo debe salir (NULL = al momento). */
    scheduledAt: timestamp("scheduled_at"),
    publishedAt: timestamp("published_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("publication_org_idx").on(t.organizationId, t.createdAt),
    index("publication_due_idx").on(t.status, t.scheduledAt),
  ]
);

export const publicationTarget = pgTable(
  "publication_target",
  {
    id: text("id").primaryKey(),
    publicationId: text("publication_id")
      .notNull()
      .references(() => publication.id, { onDelete: "cascade" }),
    destination: text("destination", {
      enum: ["facebook_feed", "instagram_feed", "facebook_story", "instagram_story"],
    }).notNull(),
    status: text("status", { enum: ["pending", "publishing", "published", "failed"] })
      .notNull()
      .default("pending"),
    /** Id del post/medio en la plataforma. */
    platformPostId: text("platform_post_id"),
    permalink: text("permalink"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    publishedAt: timestamp("published_at"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("publication_target_dest_uq").on(t.publicationId, t.destination),
  ]
);

/**
 * Anuncios (Meta Ads): la cuenta publicitaria del negocio y el token de usuario
 * con `ads_management`, cifrado como los demás. Una por organización.
 */
export const adsCredentials = pgTable(
  "ads_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Cuenta publicitaria elegida, con el prefijo `act_`; NULL = conectado pero sin elegir. */
    adAccountId: text("ad_account_id"),
    adAccountName: text("ad_account_name"),
    currency: text("currency"),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ads_credentials_org_uq").on(t.organizationId)]
);

/** Un anuncio creado desde el CRM para promocionar una publicación de Facebook. */
export const adCampaign = pgTable(
  "ad_campaign",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id"),
    publicationId: text("publication_id"),
    /** Id de la publicación en Facebook (`pageId_postId`). */
    postId: text("post_id").notNull(),
    name: text("name").notNull(),
    /** Centavos de la moneda de la cuenta, por día. */
    dailyBudgetCents: integer("daily_budget_cents").notNull(),
    days: integer("days").notNull(),
    audience: jsonb("audience").$type<{ ageMin: number; ageMax: number; gender: "all" | "male" | "female" }>().notNull(),
    status: text("status", { enum: ["creating", "active", "paused", "failed"] }).notNull(),
    metaCampaignId: text("meta_campaign_id"),
    metaAdsetId: text("meta_adset_id"),
    metaAdId: text("meta_ad_id"),
    error: text("error"),
    startsAt: timestamp("starts_at"),
    endsAt: timestamp("ends_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("ad_campaign_org_idx").on(t.organizationId, t.createdAt)]
);

/**
 * Mensaje privado automático al comentar (Facebook e Instagram): cuando alguien
 * comenta, el negocio le manda un mensaje a su bandeja — la "respuesta privada"
 * de Meta (un mensaje por comentario, dentro de 7 días). Una fila por
 * organización; apagado por defecto.
 */
export const commentSettings = pgTable(
  "comment_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    autoDmEnabled: boolean("auto_dm_enabled").notNull().default(false),
    autoDmFacebook: boolean("auto_dm_facebook").notNull().default(true),
    autoDmInstagram: boolean("auto_dm_instagram").notNull().default(true),
    /** Texto del mensaje; `{nombre}` se reemplaza por el nombre de quien comentó. NULL = el de por defecto. */
    autoDmText: text("auto_dm_text"),
    /** Palabras que disparan el mensaje (separadas por coma). NULL/vacío = todo comentario. */
    autoDmKeywords: text("auto_dm_keywords"),
    /** Respuesta PÚBLICA al comentario, redactada por el agente de IA (se mantiene = `public_reply_mode === "ia"`). */
    aiReplyEnabled: boolean("ai_reply_enabled").notNull().default(false),
    /** Qué se publica bajo el comentario: nada, lo que redacta la IA, o un texto fijo del negocio. */
    publicReplyMode: text("public_reply_mode", { enum: ["off", "ia", "fijo"] }).notNull().default("off"),
    /** Texto de la respuesta pública en modo «fijo»; `{nombre}` se reemplaza. */
    publicReplyText: text("public_reply_text"),
    /** El mensaje privado: texto fijo (`auto_dm_text`) o redactado por la IA con el contexto del comentario. */
    autoDmMode: text("auto_dm_mode", { enum: ["fijo", "ia"] }).notNull().default("fijo"),
    /**
     * Instrucciones extra SOLO para la respuesta pública a comentarios (tono,
     * cómo reaccionar a memes/groserías/bromas, etc.). NULL/vacío = se usa el
     * comportamiento por defecto, sin nada adicional.
     */
    aiReplyPrompt: text("ai_reply_prompt"),
    /** Reacción automática a mensajes de Messenger/Instagram: apagada, solo a agradecimientos, o a todos. */
    reactionMessageMode: text("reaction_message_mode", { enum: ["off", "gracias", "todo"] }).notNull().default("off"),
    /** «Me gusta» automático a comentarios de Facebook: apagado, solo positivos, o a todos. */
    reactionCommentMode: text("reaction_comment_mode", { enum: ["off", "positivos", "todos"] }).notNull().default("off"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("comment_settings_org_uq").on(t.organizationId)]
);

/**
 * Regla de respuesta de UNA publicación: lo que se publica bajo sus comentarios y el mensaje privado, distinto al general
 * (`comment_settings`). Cada campo en NULL = «igual que lo general».
 */
export const commentPostRule = pgTable(
  "comment_post_rule",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    channel: text("channel", { enum: ["facebook", "instagram"] }).notNull(),
    /** Id de la publicación en la plataforma (el mismo que `comment.post_id`). */
    postId: text("post_id").notNull(),
    publicReplyMode: text("public_reply_mode", { enum: ["off", "ia", "fijo"] }),
    publicReplyText: text("public_reply_text"),
    /** Instrucciones para la IA solo en esta publicación (respuesta pública y mensaje privado). */
    aiReplyPrompt: text("ai_reply_prompt"),
    autoDmMode: text("auto_dm_mode", { enum: ["off", "fijo", "ia"] }),
    autoDmText: text("auto_dm_text"),
    /** Palabras que disparan las respuestas SOLO en esta publicación (coma). NULL = todo comentario de ella. */
    keywords: text("keywords"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("comment_post_rule_uq").on(t.organizationId, t.channel, t.postId)]
);

/**
 * Planes que el súper-admin ofrece a sus clientes (Clientes → Planes): precio,
 * ciclo y topes de cuentas de equipo y sucursales. Al ligar un plan a un
 * cliente se copian sus valores a la organización.
 */
export const billingPlan = pgTable(
  "billing_plan",
  {
    id: text("id").primaryKey(),
    /** Organización del súper-admin que ofrece el plan (su "catálogo" de planes). */
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull().default("MXN"),
    billingCycle: text("billing_cycle", { enum: ["semanal", "mensual", "anual", "dias", "vitalicio"] }),
    /** Duración en días cuando el ciclo es "dias" (planes de prueba); NULL en los demás. */
    durationDays: integer("duration_days"),
    /** Tope de cuentas de equipo del plan; NULL = sin límite. */
    maxUsers: integer("max_users"),
    /** Tope de sucursales del plan; NULL = sin límite. */
    maxLocations: integer("max_locations"),
    /** Agentes de IA que incluye el plan (el principal cuenta; nunca menos de 1). */
    maxAgents: integer("max_agents").notNull().default(1),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("billing_plan_org_idx").on(t.organizationId)]
);

/**
 * Pagos que un cliente (organización) le hace a la instancia por su servicio.
 * Una fila por pago registrado con "Marcar como pagado": es lo que respalda el
 * estado de cuenta / comprobante en PDF. `folio` sale de una secuencia global
 * para que sea único y consecutivo.
 */
export const clientPayment = pgTable(
  "client_payment",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    folio: integer("folio")
      .notNull()
      .default(sql`nextval('client_payment_folio_seq')`),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("MXN"),
    planName: text("plan_name"),
    method: text("method"),
    periodFrom: timestamp("period_from"),
    periodTo: timestamp("period_to"),
    notes: text("notes"),
    /** Llave de idempotencia de quien registró el pago (p. ej. referencia de Stripe); NULL = sin llave. */
    reference: text("reference"),
    paidAt: timestamp("paid_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("client_payment_folio_uq").on(t.folio),
    uniqueIndex("client_payment_org_reference_uq")
      .on(t.organizationId, t.reference)
      .where(sql`${t.reference} is not null`),
    index("client_payment_org_idx").on(t.organizationId, t.paidAt),
  ]
);

/**
 * Bitácora de acciones sensibles: quién hizo qué, sobre qué, cuándo.
 * Append-only a propósito (igual que `leadStageEvent`) — nada se actualiza ni
 * se borra; es la única forma de que la bitácora sirva como evidencia.
 *
 * No es un log de TODO lo que pasa en el CRM (eso sería ruido y un costo de
 * escritura en cada request); es para las acciones que un dueño querría poder
 * responder "¿quién hizo esto y cuándo" — cambios de rol, credenciales de
 * canal, servicio pausado/reanudado por el operador, borrado de datos de un
 * contacto. `actorUserId` NULL = lo hizo el sistema o un cerebro externo por
 * `/api/bot/*` (no una persona con sesión).
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Snapshot del email de quien actuó: sobrevive a que se borre el usuario. */
    actorEmail: text("actor_email"),
    /** Formato "recurso.verbo", p. ej. "team_member.role_changed", "whatsapp.credentials_saved". */
    action: text("action").notNull(),
    /** Tabla/entidad afectada, p. ej. "member", "meta_credentials", "contact". */
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    /** Detalle libre por acción (antes/después, motivo, etc.) — nunca un secreto en claro. */
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("audit_log_org_created_idx").on(t.organizationId, t.createdAt),
    index("audit_log_org_entity_idx").on(t.organizationId, t.entityType, t.entityId),
  ]
);

/**
 * Webhook de salida hacia automatizaciones (n8n, Make, Zapier…) por
 * organización. El CRM firma cada POST con HMAC-SHA256 usando este secreto
 * (cifrado como el resto). La otra mitad (automatización → CRM) es `/api/bot/*`.
 */
export const automationWebhook = pgTable(
  "automation_webhook",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    secretCipher: text("secret_cipher").notNull(),
    secretIv: text("secret_iv").notNull(),
    secretTag: text("secret_tag").notNull(),
    events: text("events").array().notNull().default(sql`ARRAY[]::text[]`),
    enabled: boolean("enabled").notNull().default(true),
    lastDeliveryAt: timestamp("last_delivery_at"),
    lastStatus: integer("last_status"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("automation_webhook_org_uq").on(t.organizationId)]
);

/**
 * Macros: una secuencia de acciones (mandar un texto, una ficha, etiquetar, mover de etapa…) que una persona lanza
 * a mano, con un clic, sobre la conversación abierta. `steps` se valida con `lib/automation-flows.ts`.
 */
export const automationMacro = pgTable(
  "automation_macro",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    steps: jsonb("steps").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    position: integer("position").notNull().default(0),
    createdByUserId: text("created_by_user_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("automation_macro_org_idx").on(t.organizationId, t.position)]
);

/**
 * Flujos: automatizaciones del propio CRM. Un disparador (mensaje, contacto nuevo, cambio de etapa, cita, traspaso
 * a una persona o cliente sin contestar), condiciones y una lista de pasos que puede incluir esperas. Nacen
 * APAGADOS: nada corre hasta que el dueño lo enciende.
 */
export const automationFlow = pgTable(
  "automation_flow",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    trigger: jsonb("trigger").$type<unknown>().notNull(),
    conditions: jsonb("conditions").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    steps: jsonb("steps").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    /** always | once | hourly | daily: cada cuánto puede correr para el MISMO contacto. */
    frequency: text("frequency").notNull().default("always"),
    lastRunAt: timestamp("last_run_at"),
    runCount: integer("run_count").notNull().default(0),
    createdByUserId: text("created_by_user_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("automation_flow_org_idx").on(t.organizationId, t.enabled)]
);

/**
 * Historial de corridas de una macro o un flujo. Un flujo con una espera queda en `waiting` con `resume_at`: el
 * barrido lo retoma, así que sobrevive a un reinicio. `log` guarda el resultado de cada paso (ok/error/nota).
 */
export const automationRun = pgTable(
  "automation_run",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["flow", "macro"] }).notNull(),
    flowId: text("flow_id").references(() => automationFlow.id, { onDelete: "cascade" }),
    macroId: text("macro_id").references(() => automationMacro.id, { onDelete: "set null" }),
    /** Nombre al momento de correr: el historial se lee igual si luego se renombra o borra. */
    name: text("name").notNull(),
    event: text("event"),
    conversationId: text("conversation_id"),
    contactId: text("contact_id"),
    actorUserId: text("actor_user_id"),
    status: text("status", { enum: ["running", "waiting", "ok", "failed", "skipped"] }).notNull(),
    stepIndex: integer("step_index").notNull().default(0),
    resumeAt: timestamp("resume_at"),
    error: text("error"),
    /** Foto de los pasos al arrancar: editar el flujo a media espera no desordena una corrida en curso. */
    steps: jsonb("steps").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    log: jsonb("log").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [
    index("automation_run_flow_idx").on(t.flowId, t.startedAt),
    index("automation_run_contact_idx").on(t.organizationId, t.contactId, t.flowId),
    index("automation_run_waiting_idx").on(t.resumeAt).where(sql`${t.status} = 'waiting'`),
  ]
);

/**
 * Servidores MCP (Model Context Protocol) que el agente puede consultar:
 * conectores opcionales tras la bandera `MCP` (ADR-001). El token va cifrado
 * (constitución I). `tools` es la última lista que el servidor anunció y
 * `allowed_tools` el subconjunto que el negocio autorizó expresamente: el
 * agente jamás llama una herramienta que no esté ahí.
 */
export const mcpServer = pgTable(
  "mcp_server",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    tokenCipher: text("token_cipher"),
    tokenIv: text("token_iv"),
    tokenTag: text("token_tag"),
    enabled: boolean("enabled").notNull().default(true),
    tools: jsonb("tools").$type<{ name: string; description: string; inputSchema: unknown }[]>(),
    allowedTools: text("allowed_tools").array().notNull().default(sql`ARRAY[]::text[]`),
    lastCheckedAt: timestamp("last_checked_at"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mcp_server_org_name_uq").on(t.organizationId, t.name)]
);

/* ============================================================
 * Facturador: recibos y facturas con la marca de cada organización
 * ============================================================ */

/** Marca y datos fiscales con los que una organización emite sus documentos. */
export const invoiceProfile = pgTable("invoice_profile", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .unique()
    .references(() => organization.id, { onDelete: "cascade" }),
  businessName: text("business_name").notNull().default(""),
  legalName: text("legal_name").notNull().default(""),
  taxId: text("tax_id").notNull().default(""),
  address: text("address").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  website: text("website").notNull().default(""),
  /** Logo como data URL (PNG/JPG/WebP, ≤ 300 KB): sin almacenamiento externo (Constitución II). */
  logoDataUrl: text("logo_data_url"),
  accentColor: text("accent_color").notNull().default("#0d5bff"),
  folioPrefix: text("folio_prefix").notNull().default(""),
  /** Siguiente folio a asignar; se incrementa de forma atómica al emitir. */
  nextFolio: integer("next_folio").notNull().default(1),
  currency: text("currency").notNull().default("MXN"),
  /** IVA por defecto en centésimas de punto: 1600 = 16 %. */
  defaultTaxRateBp: integer("default_tax_rate_bp").notNull().default(1600),
  paymentInstructions: text("payment_instructions").notNull().default(""),
  footerNote: text("footer_note").notNull().default(""),
  /** Emitir solo un recibo (pagado) cada vez que se procesa un pago. OPCIONAL: apagado por defecto. */
  autoReceiptOnPayment: boolean("auto_receipt_on_payment").notNull().default(false),
  /** Datos opcionales para el «Resumen del pago» (ver `lib/receipt-options.ts`). NULL = nada. */
  receiptOptions: jsonb("receipt_options").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type InvoiceItemRow = {
  description: string;
  quantity: number;
  unitCents: number;
  /** Artículo del Catálogo de donde salió la línea (su foto se ve en el documento); sin él, concepto escrito a mano. */
  catalogItemId?: string | null;
};
/** Una imagen que el documento muestra (hoja y PDF); el archivo vive en MEDIA_DIR bajo `assetId`. */
export type InvoiceImageRow = { assetId: string; mime: string };
export type InvoiceIssuerSnapshot = {
  businessName: string;
  legalName: string;
  taxId: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  accentColor: string;
  paymentInstructions: string;
  footerNote: string;
  /** Opciones del resumen de pago al emitir (documentos viejos no las traen). */
  extras?: Record<string, unknown>;
};

export const invoice = pgTable(
  "invoice",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    folio: integer("folio").notNull(),
    number: text("number").notNull(),
    docType: text("doc_type", { enum: ["recibo", "factura", "cotizacion"] })
      .notNull()
      .default("recibo"),
    status: text("status", { enum: ["pendiente", "pagada", "cancelada"] })
      .notNull()
      .default("pendiente"),
    clientName: text("client_name").notNull(),
    clientTaxId: text("client_tax_id").notNull().default(""),
    clientEmail: text("client_email").notNull().default(""),
    clientPhone: text("client_phone").notNull().default(""),
    clientAddress: text("client_address").notNull().default(""),
    issueDate: timestamp("issue_date").notNull().defaultNow(),
    dueDate: timestamp("due_date"),
    currency: text("currency").notNull().default("MXN"),
    items: jsonb("items").$type<InvoiceItemRow[]>().notNull(),
    /** Fotos del documento (hasta 4). Migración 0139. */
    images: jsonb("images").$type<InvoiceImageRow[]>().notNull().default([]),
    discountCents: integer("discount_cents").notNull().default(0),
    taxRateBp: integer("tax_rate_bp").notNull().default(0),
    subtotalCents: integer("subtotal_cents").notNull(),
    taxCents: integer("tax_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    paymentMethod: text("payment_method").notNull().default(""),
    notes: text("notes").notNull().default(""),
    /** Datos del emisor al emitir: un documento ya entregado no cambia si luego editan la marca. */
    issuer: jsonb("issuer").$type<InvoiceIssuerSnapshot>().notNull(),
    /** Datos del pago capturados al emitir (ver `lib/receipt-options.ts`). NULL = ninguno. */
    paymentInfo: jsonb("payment_info").$type<Record<string, unknown> | null>(),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Contacto al que se le puede mandar el documento por chat (null: documentos viejos o capturados a mano). */
    contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
    /**
     * Miembro del equipo RESPONSABLE de la cotización o la venta (distinto de quien la capturó): alimenta el historial
     * de cotizaciones y ventas por miembro. NULL = sin responsable.
     */
    responsibleUserId: text("responsible_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("invoice_org_responsible_idx").on(t.organizationId, t.responsibleUserId),
    uniqueIndex("invoice_org_folio_uq").on(t.organizationId, t.folio),
    index("invoice_org_created_idx").on(t.organizationId, t.createdAt),
  ]
);

/**
 * Bandeja «Ayúdame»: cuando el agente no sabe algo le pregunta al dueño en vez
 * de inventar. `open` = esperando respuesta; `answered` = el dueño contestó y
 * el agente redactó el mensaje al cliente; `closed` = se cerró sin respuesta
 * (p. ej. una persona tomó la conversación). «Pendiente» (más de 15 min sin
 * respuesta) NO se guarda: se deriva de `created_at` al leer.
 */
export const agentConsultation = pgTable(
  "agent_consultation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    context: text("context").notNull().default(""),
    status: text("status", { enum: ["open", "answered", "closed"] })
      .notNull()
      .default("open"),
    answer: text("answer"),
    answeredByUserId: text("answered_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    answeredAt: timestamp("answered_at"),
  },
  (t) => [
    index("agent_consultation_org_status_idx").on(t.organizationId, t.status, t.createdAt),
    index("agent_consultation_conv_idx").on(t.conversationId, t.status),
    // UNA consulta abierta por conversación, garantizada por la base (dos turnos simultáneos no duplican).
    uniqueIndex("agent_consultation_open_uq").on(t.conversationId).where(sql`${t.status} = 'open'`),
  ]
);

/**
 * 023 — Registro de la tarjeta del profesional que ya se mandó en una
 * conversación. La llave única (conversación, profesional) hace de candado:
 * la misma tarjeta NUNCA sale dos veces al mismo cliente, aunque dos disparos
 * (agenda, pregunta, toma del chat) coincidan en el tiempo.
 */
export const professionalCardSent = pgTable(
  "professional_card_sent",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    professionalId: text("professional_id")
      .notNull()
      .references(() => agendaProfessional.id, { onDelete: "cascade" }),
    /** Qué lo disparó: booking | question | handoff. */
    trigger: text("trigger").notNull(),
    sentAt: timestamp("sent_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("professional_card_sent_conv_pro_uq").on(t.conversationId, t.professionalId)]
);

/**
 * 024 — Rol configurable de una organización: qué puede HACER (capacidades) y
 * qué páginas VE. Los roles base se siembran por organización (`builtin`) con
 * valores iniciales editables; los personalizados los crea el negocio. Un
 * miembro tiene un solo rol (`member.role_id`).
 */
export const roleDefinition = pgTable(
  "role_definition",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** owner | admin | manager | support | sales | user | member (base) o custom_<id>. */
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    builtin: boolean("builtin").notNull().default(false),
    capabilities: jsonb("capabilities").notNull(),
    pages: jsonb("pages").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("role_definition_org_key_uq").on(t.organizationId, t.key)]
);

/**
 * 025 — Tickets de soporte: los registra el equipo o el agente de IA. `number`
 * es el consecutivo legible por organización (#1, #2…).
 */
export const ticket = pgTable(
  "ticket",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
    conversationId: text("conversation_id").references(() => conversation.id, { onDelete: "set null" }),
    status: text("status", { enum: ["abierto", "en_proceso", "resuelto", "cerrado"] })
      .notNull()
      .default("abierto"),
    priority: text("priority", { enum: ["baja", "media", "alta", "urgente"] })
      .notNull()
      .default("media"),
    assignedToUserId: text("assigned_to_user_id").references(() => user.id, { onDelete: "set null" }),
    /** NULL cuando lo registró el agente de IA. */
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    source: text("source", { enum: ["manual", "ai"] }).notNull().default("manual"),
    dueDate: timestamp("due_date"),
    resolvedAt: timestamp("resolved_at"),
    closedAt: timestamp("closed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ticket_org_number_uq").on(t.organizationId, t.number),
    index("ticket_org_status_idx").on(t.organizationId, t.status),
    index("ticket_org_conversation_idx").on(t.organizationId, t.conversationId),
  ]
);

/**
 * Informes (expedientes). `report_template` es el FORMATO (campos que se llenan);
 * `report_entry` es un informe ya llenado y guarda una COPIA de los campos con
 * que nació (`fields`), así que editar o borrar el formato no reescribe lo ya
 * entregado.
 */
export const reportTemplate = pgTable(
  "report_template",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    fields: jsonb("fields").$type<unknown[]>().notNull(),
    active: boolean("active").notNull().default(true),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("report_template_org_idx").on(t.organizationId)]
);

export const reportEntry = pgTable(
  "report_entry",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Consecutivo legible por organización (INF-0001). */
    number: integer("number").notNull(),
    templateId: text("template_id").references(() => reportTemplate.id, { onDelete: "set null" }),
    templateName: text("template_name").notNull(),
    fields: jsonb("fields").$type<unknown[]>().notNull(),
    values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
    title: text("title"),
    contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
    status: text("status", { enum: ["borrador", "final"] }).notNull().default("borrador"),
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    /** Copia del nombre: el informe sigue diciendo quién lo elaboró aunque la cuenta cambie. */
    authorName: text("author_name").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("report_entry_org_number_uq").on(t.organizationId, t.number),
    index("report_entry_org_contact_idx").on(t.organizationId, t.contactId),
    index("report_entry_org_created_idx").on(t.organizationId, t.createdAt),
  ]
);

/** Comentarios internos de un ticket (jamás se muestran al cliente). */
export const ticketComment = pgTable(
  "ticket_comment",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => ticket.id, { onDelete: "cascade" }),
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("ticket_comment_ticket_idx").on(t.ticketId, t.createdAt)]
);

/** Registro de cambios de un ticket (estado, prioridad, responsable…). */
export const ticketEvent = pgTable(
  "ticket_event",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => ticket.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    /** created | status | priority | assignee | title | due | linked */
    kind: text("kind").notNull(),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("ticket_event_ticket_idx").on(t.ticketId, t.createdAt)]
);

/**
 * Chat «Soporte el operador»: mensajes entre la gente de un negocio (`sender = client`) y el equipo del operador
 * (`sender = staff`, escrito desde el administrador por la API de súper-admin). Un hilo por organización.
 */
export const supportMessage = pgTable(
  "support_message",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    sender: text("sender", { enum: ["client", "staff"] }).notNull(),
    senderUserId: text("sender_user_id"),
    senderName: text("sender_name").notNull(),
    text: text("text").notNull(),
    /** Archivos adjuntos (imágenes, videos, documentos); viven en `MEDIA_DIR/<org>/support/<mensaje>/`. */
    attachments: jsonb("attachments").$type<Array<{ id: string; name: string; mime: string; size: number; kind: "image" | "video" | "file" }>>(),
    /** Sticker: un emoji grande como único contenido del mensaje (lista en `lib/support-chat.ts`). */
    sticker: text("sticker"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    /** Cuándo lo vio el negocio (solo importa en mensajes del operador). */
    clientReadAt: timestamp("client_read_at"),
    /** Cuándo lo vio el operador (solo importa en mensajes del negocio). */
    staffReadAt: timestamp("staff_read_at"),
  },
  (t) => [index("support_message_org_created_idx").on(t.organizationId, t.createdAt)]
);

/* ============================================================
 * Tarjetas de cliente frecuente (lealtad)
 * ============================================================ */

/** Programa de lealtad de un negocio: nombre, si está activo y su diseño/reglas (ver `src/lib/loyalty.ts`). */
export const loyaltyProgram = pgTable(
  "loyalty_program",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    design: jsonb("design").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("loyalty_program_org_idx").on(t.organizationId)]
);

/** La tarjeta de UN contacto en UN programa. `token` es el secreto de su link público (/t/<token>). */
export const loyaltyCard = pgTable(
  "loyalty_card",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    programId: text("program_id")
      .notNull()
      .references(() => loyaltyProgram.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    stamps: integer("stamps").notNull().default(0),
    redeemed: jsonb("redeemed").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
    cycles: integer("cycles").notNull().default(0),
    lastStampAt: timestamp("last_stamp_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("loyalty_card_token_uidx").on(t.token),
    uniqueIndex("loyalty_card_program_contact_uidx").on(t.programId, t.contactId),
    index("loyalty_card_org_idx").on(t.organizationId),
  ]
);

/** Historial de una tarjeta: sellos puestos o quitados y premios entregados, con quién lo hizo. */
export const loyaltyEvent = pgTable(
  "loyalty_event",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    cardId: text("card_id")
      .notNull()
      .references(() => loyaltyCard.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["stamp", "unstamp", "redeem"] }).notNull(),
    amount: integer("amount").notNull().default(0),
    slot: integer("slot"),
    note: text("note"),
    actorUserId: text("actor_user_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("loyalty_event_card_idx").on(t.cardId, t.createdAt)]
);

/* ============================================================
 * Solicitudes de cuenta (alta con aprobación del súper-admin)
 * ============================================================ */

/**
 * Solicitud de cuenta de un negocio nuevo. Global (no pertenece a ninguna organización): la cuenta y la organización
 * NO existen hasta que la persona activa el enlace que el súper-admin le da al aprobar. El código de verificación del
 * correo y el token de activación se guardan solo como hash.
 */
export const signupRequest = pgTable(
  "signup_request",
  {
    id: text("id").primaryKey(),
    businessName: text("business_name").notNull(),
    ownerName: text("owner_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    /** Tipo de negocio en texto libre (el núcleo no conoce los giros). */
    businessKind: text("business_kind").notNull(),
    website: text("website"),
    description: text("description").notNull(),
    status: text("status", {
      enum: ["pending_verification", "pending", "approved", "rejected", "activated"],
    })
      .notNull()
      .default("pending_verification"),
    emailVerifiedAt: timestamp("email_verified_at"),
    verifyCodeHash: text("verify_code_hash"),
    verifyCodeExpiresAt: timestamp("verify_code_expires_at"),
    verifyAttempts: integer("verify_attempts").notNull().default(0),
    riskFlags: jsonb("risk_flags").$type<string[]>().notNull().default([]),
    riskLevel: text("risk_level", { enum: ["low", "medium", "high"] }).notNull().default("low"),
    termsAcceptedAt: timestamp("terms_accepted_at").notNull(),
    ipHash: text("ip_hash"),
    rejectionReason: text("rejection_reason"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at"),
    activationTokenHash: text("activation_token_hash"),
    activationExpiresAt: timestamp("activation_expires_at"),
    organizationId: text("organization_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("signup_request_status_idx").on(t.status, t.createdAt),
    index("signup_request_email_idx").on(t.email),
  ]
);

/**
 * Reserva pública en línea: el enlace secreto (`/reservar/<link_key>`) con el que un cliente agenda solo, sin sesión.
 * Una fila por negocio, APAGADA de fábrica: sin fila o con `enabled = false` la página y su API responden 404.
 */
export const publicBookingLink = pgTable(
  "public_booking_link",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Secreto del enlace (no adivinable). Rotarlo invalida el enlace anterior. */
    linkKey: text("link_key").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    title: text("title").notNull().default("Agenda tu cita"),
    intro: text("intro").notNull().default(""),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("public_booking_link_org_uq").on(t.organizationId),
    uniqueIndex("public_booking_link_key_uq").on(t.linkKey),
  ]
);


/* ============================================================
 * Panel de administración integrado (súper-admin de INSTANCIA)
 *
 * Estas tablas son de PLATAFORMA, no de un negocio (igual que `platform_setting`
 * y `signup_request`): llevan `organization_id` solo como referencia al cliente
 * al que se cobró, SIN llave foránea, para que la contabilidad sobreviva si el
 * cliente se elimina. Solo las lee y escribe el súper-admin o el webhook de Stripe.
 * ============================================================ */

/** Cobros confirmados por Stripe (Contabilidad). `hidden` = «eliminado» de la vista, pero la fila se conserva para que Stripe no lo registre otra vez. */
export const stripePayment = pgTable(
  "stripe_payment",
  {
    ref: text("ref").primaryKey(),
    organizationId: text("organization_id").notNull(),
    orgName: text("org_name").notNull(),
    planId: text("plan_id"),
    planName: text("plan_name"),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull(),
    hidden: boolean("hidden").notNull().default(false),
    paidAt: timestamp("paid_at").notNull().defaultNow(),
  },
  (t) => [index("stripe_payment_paid_idx").on(t.paidAt), index("stripe_payment_org_idx").on(t.organizationId)]
);

/** Eventos de Stripe ya atendidos (idempotencia del webhook). */
export const stripeEvent = pgTable("stripe_event", {
  id: text("id").primaryKey(),
  at: timestamp("at").notNull().defaultNow(),
});

/** Avance de un cobro en curso: cada paso terminado se guarda para no repetirlo si Stripe reintenta. */
export const paymentStep = pgTable(
  "payment_step",
  {
    ref: text("ref").notNull(),
    step: text("step").notNull(),
    result: text("result").notNull(),
    at: timestamp("at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ref, t.step] })]
);

/** Meses de consumo de IA y voz que un cliente ya pagó (marca manual del súper-admin). */
export const aiPaid = pgTable(
  "ai_paid",
  {
    organizationId: text("organization_id").notNull(),
    month: text("month").notNull(),
    paidAt: timestamp("paid_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.month] })]
);

/** Licencias de instancias entregadas (`lic_…`). La clave solo se guarda como hash SHA-256; se ve completa una vez, al crearla. */
export const resellerLicense = pgTable(
  "reseller_license",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    ownerName: text("owner_name").notNull(),
    email: text("email").notNull(),
    domain: text("domain").notNull().default(""),
    plan: text("plan").notNull().default(""),
    paused: boolean("paused").notNull().default(false),
    licenseHash: text("license_hash").notNull(),
    licenseHint: text("license_hint").notNull().default(""),
    /** Vencimiento (YYYY-MM-DD). */
    dueDate: text("due_date").notNull(),
    graceDays: integer("grace_days").notNull().default(5),
    brandColor: text("brand_color").notNull().default("#0d5bff"),
    notes: text("notes").notNull().default(""),
    lastSeenAt: timestamp("last_seen_at"),
    lastVersion: text("last_version"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reseller_license_hash_uq").on(t.licenseHash)]
);

/** Pagos de una licencia; registrar uno extiende 30 días el vencimiento. */
export const resellerLicensePayment = pgTable(
  "reseller_license_payment",
  {
    id: text("id").primaryKey(),
    licenseId: text("license_id")
      .notNull()
      .references(() => resellerLicense.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
    method: text("method").notNull(),
    note: text("note").notNull().default(""),
    paidAt: timestamp("paid_at").notNull().defaultNow(),
  },
  (t) => [index("reseller_license_payment_idx").on(t.licenseId, t.paidAt)]
);
