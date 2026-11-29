import { get } from "@vercel/blob";
import { NextResponse } from "next/server";

import { loadGiftAccess } from "@/lib/crm/gifts/access";
import { GIFT_ALLOWED_MIME } from "@/lib/crm/gifts/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const notFound = () => new NextResponse("No encontrado", { status: 404, headers: { "Cache-Control": "no-store" } });

const INLINE_KINDS = new Set(["image", "video", "audio"]);

/** `filename*=UTF-8''…` (RFC 5987) con respaldo ASCII. */
const contentDisposition = (disposition: "inline" | "attachment", filename: string): string => {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
};

/**
 * Sirve un archivo del regalo desde el Blob privado. Los archivos pesan como
 * máximo 4 MB (`GIFT_FILE_MAX_BYTES`), así que se leen enteros y se parte el
 * rango en memoria: Safari exige `206` para reproducir video y audio.
 */
export async function GET(req: Request, ctx: { params: Promise<{ token: string; fileId: string }> }) {
  const { token, fileId } = await ctx.params;
  const access = await loadGiftAccess(token);
  if (!access) return notFound();
  const file = access.files.find((f) => f.id === fileId);
  if (!file) return notFound();

  let bytes: ArrayBuffer;
  try {
    const result = await get(file.blobUrl, { access: "private" });
    if (!result || result.stream === null) return notFound();
    bytes = await new Response(result.stream).arrayBuffer();
  } catch (e) {
    console.error("[regalo] no se pudo leer el archivo", e instanceof Error ? e.message : e);
    return notFound();
  }

  // Solo los tipos de la ruta de subida; cualquier otro se descarga como binario.
  const allowed = GIFT_ALLOWED_MIME.has(file.mimeType);
  const contentType = allowed ? file.mimeType : "application/octet-stream";
  const inline = allowed && (INLINE_KINDS.has(file.kind) || file.mimeType === "application/pdf") && file.mimeType.split("/")[0] === (file.kind === "document" ? "application" : file.kind);
  const disposition = inline ? "inline" : "attachment";
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Content-Disposition": contentDisposition(disposition, file.filename),
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  };

  const total = bytes.byteLength;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    let start: number;
    let end: number;
    if (range[1] === "") {
      start = Math.max(0, total - Number(range[2]));
      end = total - 1;
    } else {
      start = Number(range[1]);
      end = range[2] === "" ? total - 1 : Math.min(Number(range[2]), total - 1);
    }
    if (start >= total || start > end) {
      return new NextResponse(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${total}` } });
    }
    return new NextResponse(bytes.slice(start, end + 1), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new NextResponse(bytes, { status: 200, headers: { ...headers, "Content-Length": String(total) } });
}
