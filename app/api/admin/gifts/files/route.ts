import { put } from "@vercel/blob";
import { NextResponse } from "next/server";

import { apiError, withStaff } from "@/lib/api/handler";
import { giftFileKind } from "@/lib/crm/gifts/message";
import { GIFT_FILE_MAX_BYTES, type GiftFile } from "@/lib/crm/gifts/types";
import { blobNotConfiguredResponse, isBlobConfigured } from "@/lib/storage/blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ascii = (b: Uint8Array, at: number, text: string): boolean =>
  b.length >= at + text.length && [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

const isZip = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

type Spec = { mime: string; check: (b: Uint8Array) => boolean };

/**
 * Tipos permitidos por extensión (lo que WhatsApp acepta como imagen, video,
 * audio o documento). El tipo real se comprueba por los primeros bytes: ni la
 * extensión ni el `type` del navegador son de fiar.
 */
const SPECS: Record<string, Spec> = {
  jpg: { mime: "image/jpeg", check: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: "image/jpeg", check: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  png: { mime: "image/png", check: (b) => b.length >= 4 && b[0] === 0x89 && ascii(b, 1, "PNG") },
  webp: { mime: "image/webp", check: (b) => ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP") },
  gif: { mime: "image/gif", check: (b) => ascii(b, 0, "GIF8") },
  mp4: { mime: "video/mp4", check: (b) => ascii(b, 4, "ftyp") },
  mp3: {
    mime: "audio/mpeg",
    check: (b) => ascii(b, 0, "ID3") || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  },
  m4a: { mime: "audio/mp4", check: (b) => ascii(b, 4, "ftyp") },
  aac: { mime: "audio/aac", check: (b) => b.length >= 2 && b[0] === 0xff && (b[1] & 0xf0) === 0xf0 },
  ogg: { mime: "audio/ogg", check: (b) => ascii(b, 0, "OggS") },
  pdf: { mime: "application/pdf", check: (b) => ascii(b, 0, "%PDF") },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", check: isZip },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", check: isZip },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", check: isZip },
  txt: { mime: "text/plain", check: (b) => !b.subarray(0, 2048).includes(0) },
};

/**
 * `POST /api/admin/gifts/files` (OWNER): sube un archivo de un regalo al Blob
 * privado `gifts/<uuid>.<ext>` y devuelve el `GiftFile` (sin `waMediaId`: el
 * envío lo sube a Meta una vez por regalo). Límite `GIFT_FILE_MAX_BYTES`.
 */
export const POST = withStaff("broadcast", async ({ req }) => {
  if (!isBlobConfigured()) return blobNotConfiguredResponse();

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return apiError("missing_file", 400, { message: "No llegó el archivo." });
  }
  if (file.size === 0) {
    return apiError("empty_file", 400, { message: "El archivo está vacío." });
  }
  if (file.size > GIFT_FILE_MAX_BYTES) {
    return apiError("file_too_large", 413, {
      message: `El archivo pesa más de ${GIFT_FILE_MAX_BYTES / 1024 / 1024} MB. Para grabaciones largas pega un enlace (Drive, YouTube).`,
    });
  }

  const original = file.name.replace(/[\r\n"\\/]/g, "_").trim() || "archivo";
  const ext = original.includes(".") ? original.split(".").pop()!.toLowerCase() : "";
  const spec = SPECS[ext];
  if (!spec) {
    return apiError("unsupported_type", 415, {
      message: "Tipo no admitido. Sube JPG, PNG, WEBP, GIF, MP4, MP3, M4A, AAC, OGG, PDF, DOCX, XLSX, PPTX o TXT.",
    });
  }
  const buffer = await file.arrayBuffer();
  if (!spec.check(new Uint8Array(buffer))) {
    return apiError("unsupported_type", 415, {
      message: "El contenido del archivo no corresponde a su extensión.",
    });
  }
  const kind = giftFileKind(spec.mime);
  if (!kind) return apiError("unsupported_type", 415, { message: "Tipo no admitido." });

  const id = crypto.randomUUID();
  try {
    const blob = await put(`gifts/${id}.${ext}`, buffer, {
      access: "private",
      contentType: spec.mime,
      addRandomSuffix: false,
    });
    const gift: GiftFile = {
      id,
      kind,
      filename: original.slice(0, 120),
      mimeType: spec.mime,
      size: file.size,
      blobUrl: blob.url,
    };
    return NextResponse.json(gift);
  } catch (e) {
    console.error("[gifts/files]", e instanceof Error ? e.message : e);
    return apiError("upload_failed", 502, { message: "No se pudo guardar el archivo. Intenta de nuevo." });
  }
});
