import { z } from "zod";

/**
 * Video opcional de la página de confirmación de un evento gratuito
 * (`/eventos-gratuitos/<slug>/gracias`), como el «mira este mensaje» de la
 * referencia: un mensaje corto de Dayana que se reproduce en la misma página.
 * Sin video, la página muestra la foto de Dayana en ese mismo lugar.
 *
 * Vive en un `SiteSetting` por evento (`free_event.confirmation.<id>`): sin
 * migración, y lo edita la dueña o un agente por MCP
 * (`free_event_confirmation_*`). Sólo YouTube: se guarda el id del video, nunca
 * la URL, y la página lo reproduce con youtube-nocookie.
 */
export const confirmationSettingKey = (eventId: string) => `free_event.confirmation.${eventId}`;

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"]);

/**
 * El id de un enlace de YouTube (`youtube.com/watch?v=…`, `youtu.be/…`,
 * `youtube.com/shorts/…`), o null si no es un video de YouTube.
 * `vertical` = era un Short (se muestra en formato 9:16).
 */
export const parseYoutubeUrl = (raw: string): { youtubeId: string; vertical: boolean } | null => {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  let vertical = false;
  if (host === "youtu.be") {
    id = parts.length === 1 ? parts[0] : null;
  } else if (parts.length === 1 && parts[0] === "watch") {
    id = url.searchParams.get("v");
  } else if (parts.length === 2 && parts[0] === "shorts") {
    id = parts[1];
    vertical = true;
  }
  return id && YOUTUBE_ID.test(id) ? { youtubeId: id, vertical } : null;
};

/** Sin enlaces ni precios en el título (como los textos de campaña). */
const LINK = /(https?:\/\/|www\.|\.(com|co|net|org|me|ly|link)\b)/i;
const PRICE = /(\$|€|\b(usd|cop|mxn|eur|d[oó]lares?|pesos)\b)/i;

const title = z
  .string()
  .trim()
  .min(1)
  .max(70)
  .refine((s) => !LINK.test(s), "Sin enlaces en el título.")
  .refine((s) => !PRICE.test(s), "Sin precios en el título.");

/** Lo que manda un agente: el enlace tal cual y, si quiere, un título. */
export const confirmationInputSchema = z
  .object({
    videoUrl: z
      .string()
      .trim()
      .refine((s) => parseYoutubeUrl(s) !== null, "Sólo un video de YouTube: youtube.com/watch?v=…, youtu.be/… o youtube.com/shorts/…"),
    /** Línea sobre el video («Un mensaje de Dayana para ti»). */
    title: title.nullable().optional(),
  })
  .strict();
export type FreeEventConfirmationInput = z.infer<typeof confirmationInputSchema>;

/** Lo guardado: el id, el formato y el título. */
export const confirmationSchema = z
  .object({
    youtubeId: z.string().regex(YOUTUBE_ID),
    vertical: z.boolean(),
    title: title.nullable(),
  })
  .strict();
export type FreeEventConfirmation = z.infer<typeof confirmationSchema>;

/** Del enlace del agente a lo que se guarda (el input ya validado). */
export const toConfirmation = (input: FreeEventConfirmationInput): FreeEventConfirmation => {
  const yt = parseYoutubeUrl(input.videoUrl);
  if (!yt) throw new Error("videoUrl no es un video de YouTube");
  return { youtubeId: yt.youtubeId, vertical: yt.vertical, title: input.title ?? null };
};

/** Título por defecto sobre el video. */
export const DEFAULT_VIDEO_TITLE = "Un mensaje de Dayana para ti";

export const parseConfirmation = (raw: string | null): FreeEventConfirmation | null => {
  if (!raw) return null;
  try {
    const r = confirmationSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
};

/** Para reproducir el video en la misma página (sin salir a YouTube). Se carga al tocar «play». */
export const confirmationEmbedUrl = (youtubeId: string): string =>
  `https://www.youtube-nocookie.com/embed/${youtubeId}?${new URLSearchParams({
    autoplay: "1",
    playsinline: "1",
    rel: "0",
    modestbranding: "1",
  }).toString()}`;
