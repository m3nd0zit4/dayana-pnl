"use client";

import { ExternalLink, FileText, ImageIcon, Reply, Video } from "lucide-react";

/**
 * Cómo verá la persona el mensaje en WhatsApp: el archivo arriba (o el lugar donde va), el
 * texto ya con el nombre de ejemplo y los botones. Para la campaña (dueña, 2-dic: «no puedo ver
 * cómo va a quedar… tengo que enviarme una prueba y eso no puede ser así»).
 */

export type PreviewMedia = { url: string | null; mimeType: string | null } | null;
export type PreviewHeader = "IMAGE" | "VIDEO" | "DOCUMENT" | null;
export type PreviewButton = { text: string; kind: "reply" | "link" };

const SAMPLE_NAME = "Ana";

/** {{nombre}}, {nombre} y {{1}} → el nombre de ejemplo; {{mensaje}} → el mensaje; el resto → «…». */
export const fillPreview = (body: string, message: string): string =>
  body
    .replace(/\{\{\s*(nombre|1)\s*\}\}|\{nombre\}/g, SAMPLE_NAME)
    .replace(/\{\{\s*mensaje\s*\}\}/g, message.trim() || "…")
    .replace(/\{\{\s*\w+\s*\}\}/g, "…");

const MEDIA_LABEL: Record<"IMAGE" | "VIDEO" | "DOCUMENT", string> = {
  IMAGE: "Aquí va tu imagen",
  VIDEO: "Aquí va tu video",
  DOCUMENT: "Aquí va tu PDF",
};

const MediaSlot = ({ header, media }: { header: PreviewHeader; media: PreviewMedia }) => {
  const kind = media?.mimeType?.startsWith("video/")
    ? "VIDEO"
    : media?.mimeType === "application/pdf"
      ? "DOCUMENT"
      : media
        ? "IMAGE"
        : header;
  if (!kind) return null;
  if (media?.url && kind === "IMAGE") {
    // eslint-disable-next-line @next/next/no-img-element -- vista previa del archivo subido
    return <img src={media.url} alt="Tu imagen" className="aspect-[4/3] w-full rounded-md object-cover" />;
  }
  if (media?.url && kind === "VIDEO") {
    return <video src={media.url} className="aspect-video w-full rounded-md bg-muted object-cover" muted loop autoPlay playsInline />;
  }
  if (media && kind === "DOCUMENT") {
    return (
      <div className="flex items-center gap-2 rounded-md bg-muted p-3 text-sm">
        <FileText className="size-6 shrink-0 text-primary" aria-hidden />
        <span className="truncate">Tu PDF</span>
      </div>
    );
  }
  const Icon = kind === "VIDEO" ? Video : kind === "DOCUMENT" ? FileText : ImageIcon;
  return (
    <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border bg-muted text-xs text-muted-foreground">
      <Icon className="size-6" aria-hidden />
      {MEDIA_LABEL[kind]}
    </div>
  );
};

export const WhatsAppPreview = ({
  header,
  media,
  text,
  buttons,
  compact = false,
}: {
  header: PreviewHeader;
  media: PreviewMedia;
  text: string;
  buttons: PreviewButton[];
  compact?: boolean;
}) => (
  <div className={`rounded-xl bg-muted/60 ${compact ? "p-2" : "p-4"}`}>
    <div className={`overflow-hidden rounded-lg bg-card shadow-sm ${compact ? "max-w-full" : "max-w-sm"}`}>
      <div className="space-y-2 p-1.5">
        <MediaSlot header={header} media={media} />
        <p className={`whitespace-pre-wrap px-1.5 pb-1 ${compact ? "line-clamp-5 text-xs" : "text-sm"}`}>{text}</p>
      </div>
      {buttons.length ? (
        <div className="divide-y divide-border border-t border-border">
          {buttons.map((b, i) => (
            <div key={i} className={`flex items-center justify-center gap-1.5 font-medium text-primary ${compact ? "py-1 text-xs" : "py-2 text-sm"}`}>
              {b.kind === "link" ? <ExternalLink className="size-3.5" aria-hidden /> : <Reply className="size-3.5" aria-hidden />}
              {b.text}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  </div>
);
