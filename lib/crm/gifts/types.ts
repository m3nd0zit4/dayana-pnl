/**
 * Tipos compartidos de «Regalos» (ver `docs/regalos.md`). Puro: sin Prisma,
 * sin Next. Lo importan la audiencia, el envío, la API y la pantalla.
 */

export const GIFT_SOURCES = [
  "workshop",
  "workshop_interest",
  "free_event",
  "diagnostic",
  "magnet",
  "payment",
] as const;
export type GiftSource = (typeof GIFT_SOURCES)[number];

export const GIFT_SOURCE_LABEL: Record<GiftSource, string> = {
  workshop: "Inscrita a un taller",
  workshop_interest: "Preguntó por un taller",
  free_event: "Inscrita a un evento gratuito",
  diagnostic: "Hizo el diagnóstico",
  magnet: "Pidió material gratis",
  payment: "Pagó",
};

export const GIFT_CHANNELS = ["whatsapp", "email", "sms"] as const;
export type GiftChannel = (typeof GIFT_CHANNELS)[number];

export const GIFT_CHANNEL_LABEL: Record<GiftChannel, string> = {
  whatsapp: "WhatsApp",
  email: "Correo",
  sms: "SMS",
};

/** Orden en que `channelMode: "first"` elige el canal de cada persona. */
export const GIFT_CHANNEL_PRIORITY: readonly GiftChannel[] = ["whatsapp", "email", "sms"];

export type GiftChannelMode = "first" | "all";

/** Por qué una persona está en la audiencia. */
export type GiftTag = {
  source: GiftSource;
  /** Edición, evento, producto o imán; ausente para el diagnóstico. */
  id?: string;
  /** «Taller Tu sanación con el dinero (15 nov)», «Paquete de 3 sesiones»… */
  label: string;
  /** ISO: cuándo se registró / pagó. */
  at: string;
};

/**
 * Filtro de audiencia. Unión: basta con cumplir un origen. Dentro de un origen,
 * `ids` vacío o ausente = todos los de ese origen.
 */
export type GiftAudienceFilter = {
  sources: { source: GiftSource; ids?: string[] }[];
  /** ISO date (yyyy-mm-dd), inclusive, sobre la fecha del registro/pago. */
  from?: string;
  to?: string;
  /** Excluir a quien ya recibió (SENT) un regalo con este originId. */
  excludeOriginId?: string;
};

/** Motivo por el que una persona no se puede alcanzar por un canal. */
export type GiftChannelSkip =
  | "no_phone"
  | "no_email"
  | "opted_out"
  | "ignored_number"
  | "blocked_number"
  | "personal_chat"
  | "sms_not_ready"
  | "needs_template"
  /** El canal no tiene credenciales en el servidor (p. ej. sin clave de Resend). */
  | "channel_off"
  | "already_received"
  /** Campaña: pidió no recibir más promociones («No me interesa»). */
  | "marketing_opt_out";

export type GiftReachability = Record<GiftChannel, { ok: true } | { ok: false; reason: GiftChannelSkip }>;

/** Una persona de la audiencia, ya resuelta. */
export type GiftAudiencePerson = {
  contactId: string;
  /** Nombre seguro o null (nunca «Pendiente»). */
  name: string | null;
  email: string | null;
  phoneE164: string | null;
  tags: GiftTag[];
  reach: GiftReachability;
  /** WhatsApp: ventana de 24 h abierta (texto + media) o no (plantilla). */
  whatsappWindowOpen: boolean;
  /** Pidió no recibir más promociones (`Contact.marketingOptOutAt`): fuera de las campañas. */
  marketingOptOut?: boolean;
};

export type GiftLink = { label: string; url: string };

export type GiftFileKind = "image" | "video" | "audio" | "document";

export type GiftFile = {
  id: string;
  kind: GiftFileKind;
  filename: string;
  mimeType: string;
  size: number;
  /** URL privada de Blob (`gifts/<uuid>.<ext>`). Nunca se manda a la persona. */
  blobUrl: string;
  /** Id de media de WhatsApp subido para este envío (válido ~30 días). */
  waMediaId?: string;
  waMediaAt?: string;
};

/**
 * regalo: se entrega algo a quien se registró (todos los canales, página del regalo).
 * campana (30-nov, «los regalos van a ser campañas»): de venta, solo WhatsApp, imagen +
 * texto, y la IA atiende las respuestas (`whatsapp-agent/campaign-reply.ts`).
 */
export type GiftKind = "regalo" | "campana";

/** La imagen de una campaña, subida una vez a WhatsApp (`/api/admin/whatsapp/sends/image`). */
export type CampaignImage = { id: string; url: string | null; mimeType: string | null; at: string };

export type GiftContent = {
  title: string;
  message: string;
  links: GiftLink[];
  files: GiftFile[];
  kind?: GiftKind;
  /** Campaña: qué se ofrece y lo único que la IA puede decir de la oferta (sin valores). */
  offer?: string | null;
  /** Campaña: ISO, hasta cuándo vale la oferta. */
  endsAt?: string | null;
  image?: CampaignImage | null;
  /**
   * Campaña: la plantilla aprobada que eligió la dueña (30-nov: «cada plantilla es volátil,
   * la idea es que yo la pueda poner como yo quiera»). Sale siempre como plantilla: imagen
   * de cabecera, su texto ({{1}} = el nombre) y sus botones. Null: `campana_imagen`.
   */
  templateKey?: string | null;
};

/** Una plantilla aprobada que se puede elegir para una campaña. */
export type CampaignTemplateOption = {
  key: string;
  title: string;
  /** Texto con {{nombre}}, {{mensaje}}… (o {{1}} en las creadas en el Hub: {{1}} = el nombre). */
  body: string;
  category: string | null;
  /** Qué lleva arriba: imagen, video, PDF o nada (Meta lo fija al aprobarla). */
  header: "IMAGE" | "VIDEO" | "DOCUMENT" | null;
  /** Los botones, en orden: respuesta rápida o enlace. */
  buttons: { text: string; kind: "reply" | "link" }[];
};

/** Plantilla de las campañas fuera de la ventana: imagen + {{nombre}} + {{mensaje}} + 3 botones (se crea en 360dialog). */
export const CAMPAIGN_TEMPLATE_KEY = "campana_imagen";
/** Los id de media de WhatsApp vencen a los 30 días: un día de margen. */
export const CAMPAIGN_IMAGE_MAX_AGE_MS = 29 * 24 * 3600_000;

/** Lo que la confirmación mostró; `create` lo compara (409 si cambió). */
export type GiftExpect = {
  people: number;
  byChannel: Record<GiftChannel, number>;
};

export type GiftPreview = {
  people: number;
  /** Entregas que saldrían por canal (con `channelMode` aplicado). */
  byChannel: Record<GiftChannel, number>;
  /** WhatsApp: cuántas irían por plantilla (fuera de 24 h). */
  whatsappTemplate: number;
  /** ¿La plantilla `regalo_registro` está aprobada? */
  templateApproved: boolean;
  /** Personas que no se alcanzan por ningún canal elegido, por motivo. */
  unreachable: { reason: GiftChannelSkip; label: string; count: number }[];
  /** Hasta 20 personas para mostrar con sus etiquetas. */
  sample: GiftAudiencePerson[];
  /** El mensaje renderizado para la primera persona de la muestra. */
  messageExample: string;
  emailQuotaBlockedUntil: string | null;
  smsReady: boolean;
};

export type GiftSendStatus = "PREPARED" | "SENDING" | "DONE" | "CANCELLED";
export type GiftDeliveryStatus = "PENDING" | "SENDING" | "SENT" | "SKIPPED" | "FAILED" | "CANCELLED";

export type GiftProgress = {
  status: GiftSendStatus;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  pending: number;
  /** El lote no pudo reclamar nada pero quedan filas (otra pestaña, o atascadas). */
  stalled: boolean;
  /** Correo detenido por la cuota de Resend hasta esta hora (ISO). */
  emailBlockedUntil: string | null;
};

/** Plantilla de WhatsApp para fuera de la ventana. */
export const GIFT_TEMPLATE_KEY = "regalo_registro";

/** Límite por archivo subido (cabe en una función de Vercel). */
export const GIFT_FILE_MAX_BYTES = 4 * 1024 * 1024;
/** Adjuntos de correo: si suman más, el correo solo lleva enlaces. */
export const GIFT_EMAIL_ATTACH_MAX_BYTES = 8 * 1024 * 1024;

/** Lo que el selector de la pantalla ofrece para armar la audiencia (`listGiftAudienceOptions`). Conteos por contacto distinto. */
export type GiftAudienceOptions = {
  workshops: { id: string; title: string; dateLabel: string | null; registered: number; interested: number }[];
  freeEvents: { id: string; title: string; dateLabel: string | null; registered: number }[];
  products: { id: string; title: string; kind: string; paid: number }[];
  magnets: { id: string; title: string; claims: number }[];
  diagnostics: number;
};

/**
 * Los únicos tipos que se guardan y se sirven (los de la ruta de subida). La
 * página pública nunca sirve otro: un `text/html` en línea sería código en
 * nuestro dominio.
 */
export const GIFT_ALLOWED_MIME: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/ogg",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
]);
