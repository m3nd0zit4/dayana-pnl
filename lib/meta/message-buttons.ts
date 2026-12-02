import { SUCCESSOR_OF, v2TemplateByKey, v2TemplateByMetaName } from "@/lib/crm/whatsapp-templates-v2";

/**
 * Los botones de un mensaje de WhatsApp (dueña, 2-dic: «si no han vencido 24 horas no hay
 * necesidad de plantilla… agrégale los botones»; «si se envía una plantilla con botones, yo
 * en el panel pueda ver cómo se envió»).
 *
 * - Fuera de las 24 h sale la plantilla con sus botones; se guardan en la fila para pintarlos.
 * - Dentro, el texto libre sale como mensaje interactivo con los mismos botones de respuesta
 *   de su plantilla (WhatsApp: hasta 3, de hasta 20 caracteres). Los de enlace no: ese texto
 *   ya lleva sus enlaces. Tocar uno llega como texto («Sí, hablamos»), igual que en la plantilla.
 *
 * Puro.
 */

export type MessageButton = { text: string; kind: "reply" | "link" };

/** Máximo de WhatsApp para los botones de un mensaje interactivo. */
export const MAX_REPLY_BUTTONS = 3;
export const MAX_REPLY_TITLE = 20;
/** El cuerpo de un mensaje interactivo admite hasta 1024 caracteres (el texto, 4096). */
export const MAX_INTERACTIVE_BODY = 1024;

/** Los de plantilla (≤ 25) que no caben en 20, con una versión corta escrita a mano. */
const SHORT_TITLE: Record<string, string> = {
  "Sí, quiero mi llamada": "Sí, quiero llamada",
  "Unirme a la comunidad": "Unirme",
};

const toButtons = (buttons: { type: string; text: string }[]): MessageButton[] =>
  buttons.map((b) => ({ text: b.text, kind: b.type === "QUICK_REPLY" ? "reply" : "link" }));

/** Los botones de una plantilla por su nombre en Meta (las v2 del código). */
export const templateButtons = (metaTemplateName: string | null | undefined): MessageButton[] | null => {
  const t = v2TemplateByMetaName(metaTemplateName);
  return t?.buttons.length ? toButtons(t.buttons) : null;
};

/** Los botones de una plantilla por su clave (vieja o v2: la vieja toma los de su v2). */
export const templateButtonsByKey = (key: string | null | undefined): MessageButton[] | null => {
  if (!key) return null;
  const own = v2TemplateByKey(key) ?? v2TemplateByKey(SUCCESSOR_OF[key]);
  return own?.buttons.length ? toButtons(own.buttons) : null;
};

/** Título de un botón de respuesta para el mensaje interactivo (≤ 20), o null si no cabe. */
export const replyTitle = (text: string): string | null => {
  const t = text.trim();
  if (t.length <= MAX_REPLY_TITLE) return t || null;
  const short = SHORT_TITLE[t];
  return short && short.length <= MAX_REPLY_TITLE ? short : null;
};

/** Los botones de respuesta que caben en un mensaje interactivo (sin repetidos, máx. 3). */
export const replyTitles = (buttons: MessageButton[] | null | undefined): string[] => {
  const out: string[] = [];
  for (const b of buttons ?? []) {
    if (b.kind !== "reply") continue;
    const title = replyTitle(b.text);
    if (title && !out.includes(title)) out.push(title);
    if (out.length === MAX_REPLY_BUTTONS) break;
  }
  return out;
};

/** ¿El texto puede ir como mensaje interactivo con botones? */
export const fitsInteractive = (body: string): boolean => body.trim().length > 0 && body.length <= MAX_INTERACTIVE_BODY;
