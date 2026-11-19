import { customAlphabet } from "nanoid";

const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
const nano = customAlphabet(alphabet, 20);

const prefixes = {
  organization: "org",
  signupRequest: "sgr",
  member: "mem",
  team: "team",
  contact: "ct",
  conversation: "cv",
  message: "msg",
  lead: "ld",
  leadItem: "li",
  manualPayment: "mpay",
  kbChunk: "kbc",
  stage: "stg",
  leadStageEvent: "lse",
  credentials: "cred",
  aiUsage: "aiu",
  automationWebhook: "awh",
  automationMacro: "amc",
  automationFlow: "afl",
  automationRun: "arn",
  mcpServer: "mcp",
  agentProfile: "agp",
  agentChannel: "agch",
  agentClient: "acl",
  kbEntry: "kb",
  template: "tpl",
  testRun: "run",
  testCase: "case",
  mediaAsset: "ma",
  // 015 — motor de agenda
  calendarSettings: "cal",
  reminder: "rem",
  booking: "bk",
  offeredSlot: "ofs",
  agendaProfessional: "apro",
  agendaService: "asvc",
  agendaLocation: "aloc",
  agendaLocationMedia: "alm",
  agendaExtraHours: "axh",
  agendaGoogleLink: "aglk",
  // Soporte (chat con el equipo del operador)
  supportMessage: "spm",
  // 018 — catálogo
  catalogItem: "cat",
  catalogItemSale: "catsale",
  catalogMedia: "cmed",
  // Pagos (Stripe)
  paymentLink: "pay",
  // Cobros del operador a sus clientes (estado de cuenta)
  clientPayment: "cpay",
  billingPlan: "plan",
  // Comentarios de Facebook e Instagram
  comment: "cmt",
  publication: "pub",
  adsCredentials: "adc",
  adCampaign: "adm",
  publicationTarget: "pubt",
  commentSettings: "cmts",
  commentPostRule: "cmpr",
  // 019 — documentos del knowledge base
  kbNocodbSource: "kbnc",
  // Mensajería masiva
  bulkMessageCampaign: "bcamp",
  bulkMessageRecipient: "brcp",
  auditLog: "audit",
  contactBlockEvent: "cbe",
  task: "tsk",
  tag: "tag",
  // Facturador
  invoiceProfile: "invp",
  invoice: "inv",
  // Chat interno de los equipos
  teamMessage: "tmsg",
  teamChatRead: "tcr",
  // Bandeja «Ayúdame»
  agentConsultation: "csl",
  // 023 — tarjeta del profesional mandada al cliente
  professionalCardSent: "pcs",
  // 024 — roles y permisos
  roleDefinition: "role",
  // 025 — tickets
  ticket: "tkt",
  reportTemplate: "rtpl",
  reportEntry: "rent",
  ticketComment: "tkc",
  ticketEvent: "tke",
  // Tarjetas de cliente frecuente
  loyaltyProgram: "lyp",
  loyaltyCard: "lyc",
  loyaltyEvent: "lye",
  // Chat web (widget para la página del negocio)
  webchatSettings: "wcs",
  // Reserva pública en línea
  publicBookingLink: "pbl",
} as const;

type IdKind = keyof typeof prefixes;

export function newId(kind: IdKind): string {
  return `${prefixes[kind]}_${nano()}`;
}
