import { z } from "zod";
import { BOOK_PATH } from "./announcement-path";

/**
 * Páginas de campaña: el inicio (`/`) y la página de enlaces (`/enlaces`)
 * cambian de diseño según la temporada y tienen UNA sola acción.
 *
 * Todo vive en un `SiteSetting` (`site.campaign`) que editan Dayana o un
 * agente externo por MCP (`site_campaign_get` / `site_campaign_update`). Este
 * archivo es puro (sin DB ni Next): el esquema, las normas que un agente no
 * puede saltarse y la resolución «qué se ve ahora».
 *
 * Normas que el esquema hace cumplir (no son consejos):
 * - Una sola acción por diseño: la llamada gratis 1:1 o el evento gratuito.
 *   La llamada se agenda en la página `/llamada` (la agenda de Dayana);
 *   WhatsApp queda como alternativa, en su propio botón verde.
 * - La cuenta regresiva sólo existe para un evento REAL publicado con hora:
 *   nunca hay una fecha inventada por el texto.
 * - Las imágenes son rutas del propio sitio (`/campanas/…`), nunca una URL
 *   externa: nada de hotlinks que se caen ni de imágenes de otra marca.
 * - Los colores no se escriben: se elige un diseño (`normal` | `navidad`) y
 *   cada uno trae su paleta de tokens (DESIGN.md prohíbe hex sueltos).
 * - Sin precios en estas páginas: el precio se ve en la página de pago.
 */

export const CAMPAIGN_SETTING_KEY = "site.campaign";

/** Zona en la que se cuentan las fechas de temporada (la operativa del CRM). */
export const CAMPAIGN_TIMEZONE = "America/Bogota";

export const DESIGNS = ["normal", "navidad"] as const;
export type CampaignDesign = (typeof DESIGNS)[number];

export const ACTIONS = ["llamada", "evento"] as const;
export type CampaignAction = (typeof ACTIONS)[number];

export const MODES = ["auto", "normal", "navidad", "apagado"] as const;
export type CampaignMode = (typeof MODES)[number];

// Donde se agenda la sesión gratis (`/llamada`). Vive en `announcement-path`
// (sin zod) porque también la usa el botón en el navegador.
export { BOOK_PATH };

const PRICE = /(\$|usd|cop|€|\bpesos?\b|\bd[oó]lares?\b|\bprecio\b|\bvalor\b|\bcuesta\b|\b\d{2,3}[.,]\d{3}\b)/i;

const copy = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !PRICE.test(s), "Sin precios en las páginas de campaña: el precio se ve en la página de pago.")
    .refine((s) => !/https?:\/\//i.test(s), "Sin enlaces dentro del texto: el enlace lo pone la acción.");

/** Imagen del propio sitio. Sólo `/campanas/`, `/dayana-photos/` u `/hero/`. */
export const imagePathSchema = z
  .string()
  .trim()
  .regex(
    /^\/(campanas|dayana-photos|hero)\/[A-Za-z0-9_\-/]+\.(webp|avif|jpe?g|png)$/,
    "La imagen tiene que ser un archivo del sitio en /campanas/ (p. ej. /campanas/navidad-hero.webp)."
  )
  .refine((p) => !p.includes(".."), "Ruta de imagen no válida.");

const monthDay = z
  .string()
  .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Formato MM-DD, p. ej. 12-01.");

export const designContentSchema = z.object({
  /** Qué hace el botón. `evento` sin evento abierto cae a `llamada`. */
  action: z.enum(ACTIONS),
  /** Etiqueta pequeña sobre el título («Especial de Navidad»). */
  eyebrow: copy(60),
  headline: copy(110),
  subheadline: copy(260),
  ctaLabel: copy(40),
  /**
   * «¿Te identificas?»: hasta 3 frases cortas, en segunda persona, de lo que
   * siente quien llega (ansiedad, heridas de abandono o de rechazo). Los pasos
   * de la sesión gratis los pone el código según la acción.
   */
  points: z.array(copy(120)).min(1).max(3),
  image: imagePathSchema,
  imageWide: imagePathSchema,
  imageAlt: copy(140),
});
export type DesignContent = z.infer<typeof designContentSchema>;

export const announcementSchema = z.object({
  enabled: z.boolean(),
  /** Porcentaje de la página bajado (hacia abajo) en que aparece. */
  scrollPercent: z.number().int().min(5).max(90),
  /** Cada cuántas horas puede volver a salirle a la misma persona tras cerrarlo. */
  everyHours: z.number().int().min(1).max(720),
  /** `inicio` = sólo `/`; `sitio` = todas las páginas públicas salvo las de pago, el destino y enlaces. */
  where: z.enum(["inicio", "sitio"]),
  eyebrow: copy(60),
  title: copy(90),
  body: copy(220),
  ctaLabel: copy(40),
  image: imagePathSchema,
});
export type Announcement = z.infer<typeof announcementSchema>;

export const seasonSchema = z.object({
  enabled: z.boolean(),
  from: monthDay,
  to: monthDay,
});

// ── estilo (lo estético que un agente puede cambiar al instante) ─────────────

/**
 * Paletas: cada una es una clase `.cmp-pal--<nombre>` en `campana.css` hecha
 * sólo con tokens. Un agente elige el nombre; nunca escribe un color.
 */
export const PALETTES = ["lino-terracota", "arena-tinta", "pino-oro", "granate-oro", "noche-oro"] as const;
export const HEADING_FONTS = ["marca", "grotesk"] as const;
/** Portada: foto a la derecha (texto a la izquierda), al revés, o texto centrado sobre la foto. */
export const HERO_LAYOUTS = ["foto-derecha", "foto-izquierda", "centrado"] as const;
export const BUTTON_SHAPES = ["pildora", "redondeado", "recto"] as const;
export const MOTIONS = ["ninguna", "suave", "viva"] as const;
export const SNOW_LEVELS = ["no", "poca", "mucha"] as const;
/**
 * Secciones bajo la portada, en el orden en que salen. `preguntas` = preguntas
 * frecuentes de la sesión gratis (o del evento); reemplazó a «Quién es Dayana»
 * (`quien`) el 4-dic: Dayana prepara su propia presentación.
 */
export const SECTIONS = ["puntos", "historias", "preguntas", "cierre"] as const;

export const styleSchema = z.object({
  palette: z.enum(PALETTES),
  headingFont: z.enum(HEADING_FONTS),
  heroLayout: z.enum(HERO_LAYOUTS),
  buttonShape: z.enum(BUTTON_SHAPES),
  /** `ninguna` también se respeta sola si la persona pidió menos movimiento. */
  motion: z.enum(MOTIONS),
  /** Nieve en toda la página; los copos se apartan del cursor y del dedo. */
  snow: z.enum(SNOW_LEVELS),
  /** Guirnalda de luces arriba de la portada y de cada sección. */
  garland: z.boolean(),
  sections: z
    .array(z.enum(SECTIONS))
    .min(1)
    .max(SECTIONS.length)
    .refine((a) => new Set(a).size === a.length, "Cada sección una sola vez."),
});
export type CampaignStyle = z.infer<typeof styleSchema>;

export const callSchema = z.object({
  minutes: z.number().int().min(10).max(60),
  /**
   * Mensaje con el que se abre WhatsApp desde el botón verde «Escríbeme por
   * WhatsApp» (la alternativa a agendar en la página; la asistente responde ahí).
   */
  whatsappMessage: z.string().trim().min(10).max(200),
});

export const campaignConfigSchema = z.object({
  /** `auto` = Navidad dentro de la temporada, normal fuera. `apagado` = el inicio de siempre. */
  mode: z.enum(MODES),
  navidadSeason: seasonSchema,
  call: callSchema,
  normal: designContentSchema,
  navidad: designContentSchema,
  /** Lo estético de cada diseño (paleta, letra, portada, botón, movimiento, nieve, secciones). */
  style: z.object({
    normal: styleSchema,
    navidad: styleSchema,
  }),
  announcement: z.object({
    normal: announcementSchema,
    navidad: announcementSchema,
  }),
});
export type CampaignConfig = z.infer<typeof campaignConfigSchema>;

export const defaultCampaignConfig = (): CampaignConfig => ({
  mode: "auto",
  navidadSeason: { enabled: true, from: "12-01", to: "01-06" },
  call: {
    minutes: 15,
    whatsappMessage: "Hola Dayana, quiero agendar mi sesión gratis de 15 minutos contigo.",
  },
  normal: {
    action: "llamada",
    eyebrow: "Sesión 1 a 1 gratuita",
    headline: "Primero sanas. Después creces.",
    subheadline:
      "Agenda una sesión gratis de 15 minutos con Dayana: le cuentas qué te tiene detenida y sales con claridad sobre tu siguiente paso.",
    ctaLabel: "Agendar mi sesión gratis",
    points: [
      "Vives en alerta: la ansiedad no te suelta aunque no esté pasando nada.",
      "Cambian las personas, pero la historia de abandono o de rechazo se repite.",
      "Complaces, cargas con todo y aun así sientes que no eres suficiente.",
    ],
    image: "/campanas/normal-hero.webp",
    imageWide: "/campanas/normal-wide.webp",
    imageAlt: "Dayana Beltrán sonriendo en su estudio",
  },
  // El inicio, también en Navidad, es para agendar la sesión gratis (dueña,
  // 4-dic: «la página normal navideña… debería decir lo del agendamiento»).
  // El evento gratuito tiene su propia página; el anuncio al bajar lleva a él.
  navidad: {
    action: "llamada",
    eyebrow: "Especial de Navidad",
    headline: "Cierra tu año en paz y empieza el próximo con claridad",
    subheadline:
      "Agenda una sesión gratis de 15 minutos con Dayana: le cuentas qué te pesa de este año y sales con claridad sobre tu siguiente paso.",
    ctaLabel: "Agendar mi sesión gratis",
    points: [
      "Llega diciembre y sigues cargando lo que este año no soltaste.",
      "Cambian las personas, pero la historia de abandono o de rechazo se repite.",
      "Vives en alerta: la ansiedad no te suelta aunque no esté pasando nada.",
    ],
    image: "/campanas/navidad-hero.webp",
    imageWide: "/campanas/navidad-wide.webp",
    imageAlt: "Dayana Beltrán en un espacio navideño cálido",
  },
  style: {
    normal: {
      palette: "lino-terracota",
      headingFont: "marca",
      heroLayout: "foto-derecha",
      buttonShape: "pildora",
      motion: "suave",
      snow: "no",
      garland: false,
      sections: ["puntos", "historias", "preguntas", "cierre"],
    },
    navidad: {
      palette: "pino-oro",
      headingFont: "marca",
      heroLayout: "foto-derecha",
      buttonShape: "pildora",
      motion: "viva",
      snow: "mucha",
      garland: true,
      sections: ["puntos", "historias", "preguntas", "cierre"],
    },
  },
  announcement: {
    normal: {
      enabled: true,
      scrollPercent: 25,
      everyHours: 24,
      where: "inicio",
      eyebrow: "Cupos esta semana",
      title: "Tu sesión gratis de 15 minutos con Dayana",
      body: "Cuéntale qué te tiene detenida y sal con tu siguiente paso claro.",
      ctaLabel: "Agendar mi sesión",
      image: "/campanas/normal-hero.webp",
    },
    navidad: {
      enabled: true,
      scrollPercent: 25,
      everyHours: 24,
      where: "sitio",
      eyebrow: "Especial de Navidad",
      title: "Encuentro en vivo y gratuito con Dayana",
      body: "Suelta lo que pesa de este año y entra al nuevo con claridad.",
      ctaLabel: "Reservar mi lugar",
      image: "/campanas/navidad-popup.webp",
    },
  },
});

/** Una config guardada antes del 4-dic dice `quien`: ahora es `preguntas`. */
const renameLegacySection = (data: Record<string, unknown>) => {
  const style = data.style;
  if (!style || typeof style !== "object") return;
  for (const look of Object.values(style as Record<string, unknown>)) {
    if (!look || typeof look !== "object") continue;
    const l = look as { sections?: unknown };
    if (Array.isArray(l.sections)) l.sections = l.sections.map((x) => (x === "quien" ? "preguntas" : x));
  }
};

/**
 * Lee la configuración guardada. Lo que falte o no valide cae al valor por
 * defecto campo a campo (como `whatsapp.ai`): un dato roto nunca tumba el
 * inicio, sólo vuelve a su valor de fábrica.
 */
export const parseCampaignConfig = (raw: string | null): CampaignConfig => {
  const base = defaultCampaignConfig();
  if (!raw) return base;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return base;
  }
  if (!data || typeof data !== "object") return base;
  renameLegacySection(data as Record<string, unknown>);
  const config = mergeValid(base, data as Record<string, unknown>, campaignConfigSchema);
  // `points` era «Lo que te llevas» hasta el 4-dic; ahora es «¿Te identificas?».
  // Una config guardada con los textos de fábrica viejos toma los nuevos (un
  // texto escrito por la dueña o por un agente se respeta tal cual).
  for (const design of ["normal", "navidad"] as const) {
    if (LEGACY_POINTS.has(config[design].points.join("|"))) {
      config[design] = { ...config[design], points: base[design].points };
    }
  }
  return config;
};

/** Textos de fábrica de `points` antes del 4-dic («Lo que te llevas»). */
const LEGACY_POINTS: ReadonlySet<string> = new Set([
  ["15 minutos, en vivo y solo para ti", "Claridad sobre lo que te está frenando", "Tu siguiente paso, sin compromiso"].join("|"),
  ["15 minutos, en vivo y solo para ti", "Suelta lo que te pesa de este año", "Tu siguiente paso claro para el nuevo año"].join("|"),
]);

type AnyObjectSchema = z.ZodObject<z.ZodRawShape>;

/** Mezcla `patch` sobre `base` validando hoja a hoja; lo inválido se descarta. */
const mergeValid = <T extends Record<string, unknown>>(
  base: T,
  data: Record<string, unknown>,
  schema: AnyObjectSchema
): T => {
  const out: Record<string, unknown> = { ...base };
  for (const key of Object.keys(base)) {
    const candidate = data[key];
    if (candidate === undefined) continue;
    const field = schema.shape[key] as z.ZodType;
    if (field instanceof z.ZodObject && candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      out[key] = mergeValid(
        base[key] as Record<string, unknown>,
        candidate as Record<string, unknown>,
        field as AnyObjectSchema
      );
      continue;
    }
    const parsed = field.safeParse(candidate);
    if (parsed.success) out[key] = parsed.data;
  }
  return out as T;
};

export type PatchError = { path: string; message: string };

/**
 * Aplica un cambio parcial (lo que manda un agente) y devuelve la config
 * completa o la lista de errores. A diferencia de `parseCampaignConfig`, aquí
 * un campo inválido NO se descarta en silencio: se rechaza todo el cambio y se
 * dice por qué, para que el agente lo corrija.
 */
export const applyCampaignPatch = (
  current: CampaignConfig,
  patch: unknown
): { ok: true; config: CampaignConfig } | { ok: false; errors: PatchError[] } => {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return { ok: false, errors: [{ path: "", message: "El cambio tiene que ser un objeto." }] };
  }
  const merged = deepMerge(current, patch as Record<string, unknown>);
  const result = campaignConfigSchema.strict().safeParse(merged);
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
  }
  const unknownKeys = unknownPaths(current, patch as Record<string, unknown>);
  if (unknownKeys.length) {
    return {
      ok: false,
      errors: unknownKeys.map((p) => ({ path: p, message: "Campo que no existe." })),
    };
  }
  return { ok: true, config: result.data };
};

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);

const deepMerge = (base: unknown, patch: Record<string, unknown>): unknown => {
  if (!isPlainObject(base)) return patch;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isPlainObject(v) && isPlainObject(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
};

const unknownPaths = (base: unknown, patch: Record<string, unknown>, prefix = ""): string[] => {
  if (!isPlainObject(base)) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (!(k in base)) out.push(path);
    else if (isPlainObject(v)) out.push(...unknownPaths(base[k], v, path));
  }
  return out;
};

// ── temporada ─────────────────────────────────────────────────────────────

/** «MM-DD» de `now` en la zona de campaña. */
export const monthDayIn = (now: Date, timeZone = CAMPAIGN_TIMEZONE): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${m}-${d}`;
};

/** Ventana inclusiva; si `from` > `to` cruza el año (12-01 → 01-06). */
export const inSeason = (md: string, from: string, to: string): boolean =>
  from <= to ? md >= from && md <= to : md >= from || md <= to;

// ── resolución ────────────────────────────────────────────────────────────

/** Lo que la página necesita saber del evento gratuito abierto. */
export type CampaignEvent = {
  headline: string;
  publicPath: string;
  /** null = sin fecha; con fecha sin hora no hay cuenta regresiva. */
  startsAtIso: string | null;
  startsAtHasTime: boolean;
};

export type ResolvedCampaign = {
  design: CampaignDesign;
  /** Por qué se ve este diseño (para el agente y el panel). */
  reason: string;
  /** La acción que de verdad hace el botón ahora. */
  action: CampaignAction;
  /** Se pidió `evento` pero no hay uno abierto: el botón agenda la llamada. */
  actionFellBack: boolean;
  href: string;
  external: boolean;
  content: DesignContent;
  /** Hora de inicio del evento: sólo si es real, con hora y en el futuro. */
  countdownTo: string | null;
  event: CampaignEvent | null;
  announcement: (Announcement & { href: string; external: boolean }) | null;
  callMinutes: number;
  style: CampaignStyle;
  /** El evento gratuito abierto, aunque el botón principal sea la llamada (/enlaces lo destaca). */
  openEvent: CampaignEvent | null;
  /** Cuenta regresiva del evento abierto (real, con hora, futura). */
  openEventCountdownTo: string | null;
  /** WhatsApp directo con el mensaje de la llamada: el botón verde, la alternativa a agendar en la página. */
  callHref: string;
};

export const resolveDesign = (
  config: CampaignConfig,
  now: Date
): { design: CampaignDesign | "apagado"; reason: string } => {
  if (config.mode === "apagado") return { design: "apagado", reason: "Apagado a mano: se ve el inicio de siempre." };
  if (config.mode === "normal") return { design: "normal", reason: "Fijado a mano en el diseño normal." };
  if (config.mode === "navidad") return { design: "navidad", reason: "Fijado a mano en el diseño de Navidad." };
  const s = config.navidadSeason;
  const md = monthDayIn(now);
  if (s.enabled && inSeason(md, s.from, s.to)) {
    return { design: "navidad", reason: `Automático: hoy (${md}) está dentro de la temporada de Navidad ${s.from} → ${s.to}.` };
  }
  return { design: "normal", reason: `Automático: hoy (${md}) está fuera de la temporada de Navidad ${s.from} → ${s.to}.` };
};

export const resolveCampaign = (
  config: CampaignConfig,
  now: Date,
  event: CampaignEvent | null,
  whatsappUrl: (message: string) => string
): ResolvedCampaign | null => {
  const { design, reason } = resolveDesign(config, now);
  if (design === "apagado") return null;
  const content = config[design];
  const callHref = whatsappUrl(config.call.whatsappMessage);

  const wantsEvent = content.action === "evento";
  const useEvent = wantsEvent && event !== null;
  // La llamada se agenda en la página (`/llamada`); WhatsApp es el botón verde aparte.
  const href = useEvent ? event.publicPath : BOOK_PATH;
  const external = false;

  const start = useEvent && event.startsAtIso && event.startsAtHasTime ? new Date(event.startsAtIso) : null;
  const countdownTo = start && start.getTime() > now.getTime() ? start.toISOString() : null;

  const ann = config.announcement[design];
  return {
    design,
    reason,
    action: useEvent ? "evento" : "llamada",
    actionFellBack: wantsEvent && !useEvent,
    href,
    external,
    content: useEvent
      ? content
      : wantsEvent
        ? // Sin evento abierto el texto de evento mentiría: el de la llamada.
          { ...content, ...callCopy(config) }
        : content,
    countdownTo,
    event: useEvent ? event : null,
    announcement: ann.enabled ? announcementFor(design, ann, event, useEvent, wantsEvent, href, external, config) : null,
    callMinutes: config.call.minutes,
    style: config.style[design],
    openEvent: event,
    openEventCountdownTo: futureStart(event, now),
    callHref,
  };
};

const futureStart = (event: CampaignEvent | null, now: Date): string | null => {
  if (!event?.startsAtIso || !event.startsAtHasTime) return null;
  const start = new Date(event.startsAtIso);
  return start.getTime() > now.getTime() ? start.toISOString() : null;
};

/**
 * El anuncio al bajar. En Navidad, si hay un evento gratuito abierto, lleva al
 * evento aunque el botón principal sea la llamada (como la referencia: el
 * sitio madre muestra el popup y el popup lleva a la página del evento). Sin
 * evento, el texto del evento mentiría: el de la llamada.
 */
const announcementFor = (
  design: "normal" | "navidad",
  ann: Announcement,
  event: CampaignEvent | null,
  useEvent: boolean,
  wantsEvent: boolean,
  href: string,
  external: boolean,
  config: CampaignConfig
) => {
  if (design === "navidad" && event) return { ...ann, href: event.publicPath, external: false };
  if (design === "navidad" || (wantsEvent && !useEvent)) return { ...ann, ...callAnnouncementCopy(config), href, external };
  return { ...ann, href, external };
};

/** Textos de la llamada para cuando un diseño de evento se queda sin evento. */
const callCopy = (config: CampaignConfig): Pick<DesignContent, "subheadline" | "ctaLabel" | "points" | "headline"> => ({
  headline: config.normal.headline,
  subheadline: config.normal.subheadline,
  ctaLabel: config.normal.ctaLabel,
  points: config.normal.points,
});

const callAnnouncementCopy = (config: CampaignConfig): Pick<Announcement, "title" | "body" | "ctaLabel"> => ({
  title: config.announcement.normal.title,
  body: config.announcement.normal.body,
  ctaLabel: config.announcement.normal.ctaLabel,
});

// Sin zod: lo importa también el anuncio del navegador, que no debe cargar
// el esquema entero para comprobar una ruta.
export { announcementAllowedOn } from "./announcement-path";

/**
 * Normas para un agente que edita estas páginas. `site_campaign_get` las
 * devuelve tal cual: son el contrato, no sugerencias.
 */
export const CAMPAIGN_AGENT_RULES = [
  "Una sola acción por diseño: `llamada` (sesión gratis 1:1; el botón lleva a la página /llamada, donde la persona deja sus datos, responde las preguntas y agenda en la agenda real de Dayana) o `evento` (el evento gratuito abierto). Debajo del botón de la llamada sale siempre el botón verde «Escríbeme por WhatsApp» (la alternativa, con `call.whatsappMessage`); no agregues otros botones.",
  "La cuenta regresiva sale sola cuando la acción es `evento` y el evento está publicado con fecha y hora. Nunca escribas una fecha o una urgencia falsa en el texto.",
  "Para un evento nuevo: créalo con `create_free_event`, complétalo con `update_free_webinar` y publícalo (isActive true); en Navidad aparece solo en /enlaces (tarjeta destacada + botón de WhatsApp) y en el anuncio al bajar; el botón del inicio sigue siendo agendar la sesión gratis (decisión de la dueña). Sólo si la dueña lo pide, `action: \"evento\"` pone el evento también en el inicio.",
  "Sin precios ni enlaces dentro del texto. Sin palabras de PNL: Dayana es coach.",
  "Imágenes: sólo rutas del sitio (`/campanas/…`), listadas en `site_campaign_get.images`.",
  "Lo estético se cambia al instante con `style.<diseño>` (paleta, letra de títulos, portada, forma del botón, movimiento, nieve, guirnalda y orden/visibilidad de secciones), eligiendo SOLO entre las opciones de `site_campaign_get.styleOptions`. Nunca colores sueltos.",
  "Un rediseño que esas opciones no cubren va por código: `site_design_files` → `site_design_propose` (rama `diseno/…`, nunca main) → `site_design_preview_status`; la dueña revisa la vista previa y publica.",
  "Tono de Dayana: cálido, directo, sin diminutivos cariñosos ni corazones; trato neutro (no asumas género).",
  "Antes de cambiar algo que el público ve, revisa la vista previa (`previewUrls`) y di qué cambiaste.",
];

/**
 * Imágenes de campaña que existen en `public/campanas/`. Un agente elige de
 * aquí; una imagen nueva se agrega como archivo del sitio y a esta lista.
 */
/** Opciones de estilo, para que un agente sepa qué puede elegir. */
export const CAMPAIGN_STYLE_OPTIONS = {
  palette: {
    "lino-terracota": "Claro y cálido (lino, tinta, botón terracota). La del diseño normal.",
    "arena-tinta": "Arena con portada en tinta oscura y botón terracota.",
    "pino-oro": "Navidad: verde pino profundo en toda la página, botón dorado, cierre granate.",
    "granate-oro": "Navidad: granate en toda la página, botón dorado, cierre pino.",
    "noche-oro": "Noche: tinta casi negra en toda la página, botón dorado.",
  },
  headingFont: { marca: "Lausanne (la de la marca)", grotesk: "Space Grotesk, más geométrica" },
  heroLayout: {
    "foto-derecha": "Texto a la izquierda, foto a la derecha (en el móvil la foto arriba).",
    "foto-izquierda": "Foto a la izquierda, texto a la derecha.",
    centrado: "Texto centrado sobre la foto, con un velo más fuerte.",
  },
  buttonShape: { pildora: "Totalmente redondo", redondeado: "Esquinas suaves", recto: "Esquinas casi rectas" },
  motion: { ninguna: "Sin animaciones", suave: "Entradas suaves", viva: "Entradas, brillo del botón y destellos" },
  snow: { no: "Sin nieve", poca: "Algunos copos", mucha: "Nevada, los copos se apartan del cursor" },
  garland: "true/false: guirnalda de luces arriba de cada sección",
  sections: [...SECTIONS],
} as const;

export const CAMPAIGN_IMAGES = [
  { path: "/campanas/navidad-hero.webp", ratio: "3:4", use: "Navidad, foto principal (vertical)" },
  { path: "/campanas/navidad-wide.webp", ratio: "16:9", use: "Navidad, foto principal en computador" },
  { path: "/campanas/navidad-popup.webp", ratio: "1:1", use: "Navidad, anuncio al hacer scroll" },
  { path: "/campanas/normal-hero.webp", ratio: "3:4", use: "Diseño normal, foto principal (vertical)" },
  { path: "/campanas/normal-wide.webp", ratio: "16:9", use: "Diseño normal, foto principal en computador" },
] as const;

/**
 * Ritmo de color de las secciones bajo la portada (como la referencia: no un
 * solo color). En las paletas oscuras: el cierre va en rojo y las demás
 * alternan clara / oscura empezando por clara (oscuro → claro → oscuro →
 * rojo). En las claras: dos tonos alternos y el cierre en su banda.
 * Devuelve la clase de `campana.css`.
 */
export const DARK_PALETTES: ReadonlySet<string> = new Set(["pino-oro", "granate-oro", "noche-oro"]);
export const sectionToneClass = (palette: string, kind: "seccion" | "cierre", index: number): string => {
  const dark = DARK_PALETTES.has(palette);
  if (kind === "cierre") return dark ? "cmp-sec--red" : "";
  if (dark) return index % 2 === 0 ? "cmp-sec--light" : "cmp-sec--dark";
  return index % 2 === 1 ? "cmp-sec--alt" : "";
};
