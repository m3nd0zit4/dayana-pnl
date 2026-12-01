/**
 * Cuerpos de los mensajes de WhatsApp que arma `send.ts`, sin red ni base de
 * datos (para probarlos). Solo lo que cambia según el mensaje: el destinatario,
 * la cita y la autenticación los pone quien llama.
 */

/**
 * Una imagen para WhatsApp: el `id` de un medio ya subido a `/media` (vale
 * 30 días y se reutiliza en todos los envíos) o un enlace público.
 */
export type WhatsAppImageRef = { id: string } | { link: string };

export type WhatsAppTemplateInput = {
  name: string;
  language: string;
  /** Parámetros posicionales del cuerpo de la plantilla. */
  variables?: string[];
  /** Imagen de la cabecera, solo para plantillas aprobadas con cabecera IMAGE. */
  headerImage?: WhatsAppImageRef | null;
  /**
   * Tipo del archivo de `headerImage` (por defecto imagen): una plantilla con cabecera VIDEO o
   * DOCUMENT lleva ese archivo. `filename`: el nombre que ve la persona en un documento.
   */
  headerKind?: "image" | "video" | "document";
  headerFilename?: string | null;
  /** Botones de enlace dinámico: su posición y el final del enlace ({{1}} del botón). */
  urlButtons?: { index: number; suffix: string }[];
};

/** Solo `id` o solo `link`: un objeto con más claves Meta lo rechaza. */
export const imageRefPayload = (ref: WhatsAppImageRef): { id: string } | { link: string } =>
  "id" in ref ? { id: ref.id } : { link: ref.link };

/**
 * El objeto `template` del mensaje. Sin variables ni imagen no lleva
 * `components` (igual que antes); con imagen, la cabecera va primero.
 */
export const buildTemplatePayload = (template: WhatsAppTemplateInput) => {
  const components: Record<string, unknown>[] = [];
  if (template.headerImage) {
    const kind = template.headerKind ?? "image";
    const media = {
      ...imageRefPayload(template.headerImage),
      ...(kind === "document" && template.headerFilename ? { filename: template.headerFilename } : {}),
    };
    components.push({ type: "header", parameters: [{ type: kind, [kind]: media }] });
  }
  if (template.variables?.length) {
    components.push({
      type: "body",
      parameters: template.variables.map((text) => ({ type: "text", text })),
    });
  }
  for (const b of template.urlButtons ?? []) {
    components.push({ type: "button", sub_type: "url", index: String(b.index), parameters: [{ type: "text", text: b.suffix }] });
  }
  return {
    name: template.name,
    language: { code: template.language },
    ...(components.length ? { components } : {}),
  };
};

export type WhatsAppMediaKind = "image" | "video" | "audio" | "document" | "sticker";

/**
 * El objeto del medio (`image`, `document`…): el medio, su pie si lo admite y
 * el nombre del archivo si es documento.
 */
export const buildMediaPayload = (input: {
  kind: WhatsAppMediaKind;
  media: WhatsAppImageRef;
  caption?: string | null;
  filename?: string | null;
}) => ({
  ...imageRefPayload(input.media),
  ...(input.caption ? { caption: input.caption } : {}),
  ...(input.kind === "document" && input.filename ? { filename: input.filename } : {}),
});
