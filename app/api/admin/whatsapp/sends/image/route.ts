import { NextResponse } from "next/server";

import { apiError, withStaff } from "@/lib/api/handler";
import { MetaApiError } from "@/lib/meta/client";
import { uploadWhatsAppMedia } from "@/lib/meta/send";
import { resolveWhatsAppCredentials } from "@/lib/meta/whatsapp-provider";
import { resolveDryRun } from "@/lib/notifications/platform/resolve";
import { isBlobConfigured } from "@/lib/storage/blob";
import { putOutboundMedia } from "@/lib/storage/outbound-media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * WhatsApp: imágenes JPG o PNG de hasta 5 MB, videos MP4 y documentos PDF. Un archivo pasa por
 * esta función (Vercel no deja subir más de 4,5 MB por petición): video y PDF hasta 4 MB.
 */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_OTHER_BYTES = 4 * 1024 * 1024;

type MediaType = "image/png" | "image/jpeg" | "video/mp4" | "application/pdf";

/** El tipo real por los primeros bytes: la extensión o el `type` del navegador pueden mentir. */
const sniffMediaType = (bytes: Uint8Array): MediaType | null => {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  // MP4: «ftyp» en los bytes 4-7.
  if (bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return "video/mp4";
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "application/pdf";
  return null;
};

const EXTENSION: Record<MediaType, string> = { "image/png": "png", "image/jpeg": "jpg", "video/mp4": "mp4", "application/pdf": "pdf" };

/**
 * La copia para el chat del CRM, guardada como los adjuntos de la bandeja:
 * sin ella cada mensaje del envío se ve solo con el texto. Si falla, el envío
 * sigue igual (la imagen les llega por el id de WhatsApp) y el chat muestra
 * el aviso de «📷 Foto».
 */
const storeChatCopy = async (
  buffer: ArrayBuffer,
  mimeType: MediaType
): Promise<{ url: string; mimeType: string } | null> => {
  if (!isBlobConfigured()) return null;
  try {
    const url = await putOutboundMedia(buffer, mimeType, EXTENSION[mimeType]);
    return { url, mimeType };
  } catch (e) {
    console.warn("[whatsapp-sends/image] no se pudo guardar la copia para el chat", e);
    return null;
  }
};

/**
 * Sube UNA vez la imagen de un envío masivo a los medios de WhatsApp y
 * devuelve su id. El envío lo guarda en `vars` y cada persona lo reutiliza
 * (cabecera de la plantilla o imagen con pie): 159 personas no son 159 subidas.
 * En modo prueba no sale nada: devuelve un id de mentira.
 * `copy`: la misma imagen en Blob, para que el chat la muestre.
 */
export const POST = withStaff("write", async ({ req }) => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return apiError("missing_file", 400, { message: "No llegó la imagen." });
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return apiError("file_too_large", 413, { message: "El archivo pesa más de 5 MB." });
  }
  const buffer = await file.arrayBuffer();
  const mimeType = sniffMediaType(new Uint8Array(buffer));
  if (!mimeType) {
    return apiError("unsupported_type", 415, { message: "El archivo debe ser una imagen JPG o PNG, un video MP4 o un PDF." });
  }
  if (!mimeType.startsWith("image/") && file.size > MAX_OTHER_BYTES) {
    return apiError("file_too_large", 413, { message: "Videos y PDF: hasta 4 MB." });
  }

  if (await resolveDryRun()) {
    return NextResponse.json({
      id: `dryrun-${crypto.randomUUID()}`,
      dryRun: true,
      copy: await storeChatCopy(buffer, mimeType),
    });
  }

  const credentials = await resolveWhatsAppCredentials();
  if (!credentials) {
    return apiError("whatsapp_not_configured", 400, {
      message: "WhatsApp no está configurado: elige el proveedor y su clave en Ajustes → Canales.",
    });
  }
  try {
    const id = await uploadWhatsAppMedia(buffer, mimeType, credentials);
    return NextResponse.json({ id, dryRun: false, copy: await storeChatCopy(buffer, mimeType) });
  } catch (e) {
    const detail =
      e instanceof MetaApiError ? `${e.message}${e.code ? ` (código ${e.code})` : ""}` : e instanceof Error ? e.message : "";
    console.error("[whatsapp-sends/image]", detail);
    return apiError("upload_failed", 502, {
      message: `WhatsApp no aceptó el archivo${detail ? `: ${detail}` : "."}`,
    });
  }
});
