"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, ImagePlus, Mail, MessageCircle, Plus, RefreshCw, Smartphone, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/app/components/ui/alert";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/app/components/ui/card";
import { Checkbox } from "@/app/components/ui/checkbox";
import { Input } from "@/app/components/ui/input";
import { Progress } from "@/app/components/ui/progress";
import { Textarea } from "@/app/components/ui/textarea";
import type { GiftDetail } from "@/lib/crm/gifts/send";
import {
  GIFT_CHANNELS,
  GIFT_CHANNEL_LABEL,
  GIFT_FILE_MAX_BYTES,
  GIFT_SOURCE_LABEL,
  type GiftAudienceFilter,
  type GiftAudienceOptions,
  type GiftChannel,
  type GiftChannelMode,
  type CampaignImage,
  type CampaignTemplateOption,
  type GiftFile,
  type GiftKind,
  type GiftLink,
  type GiftPreview,
  type GiftSource,
} from "@/lib/crm/gifts/types";
import { useCrm } from "../CrmProvider";
import CrmPageHeader from "../CrmPageHeader";
import CrmPageShell from "../CrmPageShell";
import { DictationButton, appendDictation } from "./DictationButton";
import { WhatsAppPreview, fillPreview } from "./WhatsAppPreview";
import { withoutGreeting } from "@/lib/crm/gifts/message";
import { CrmErrorState, CrmField, CrmFormActions, CrmLoadingState } from "../ui";
import { fmtSize, n, readMessage } from "./gift-ui";

type OptionsResponse = {
  options: GiftAudienceOptions;
  templateStatus: string | null;
  campaignTemplateStatus?: string | null;
  /** Plantillas aprobadas de Marketing que se pueden elegir para una campaña. */
  campaignTemplates?: CampaignTemplateOption[];
  canSend: boolean;
};


const HEADER_BADGE: Record<string, string> = { IMAGE: "Con imagen", VIDEO: "Con video", DOCUMENT: "Con PDF", NONE: "Solo texto" };
const HEADER_WORD: Record<string, string> = { IMAGE: "una imagen", VIDEO: "un video", DOCUMENT: "un PDF" };

/** «Campaña con imagen (v2)» → «Campaña con imagen»; «black_friday_2» → «Black friday 2». */
const friendlyTitle = (title: string): string => {
  const t = title.replace(/\s*\(v2\)\s*$/i, "").replace(/^wa_/, "").replace(/_/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

type HeaderKind = "IMAGE" | "VIDEO" | "DOCUMENT" | null;

/** ¿Sirve con el archivo subido? ok: lleva lo mismo arriba (o ni uno ni otro); partial: no lleva nada arriba; no: lleva otro tipo. */
const templateFit = (t: { header: HeaderKind }, file: HeaderKind): "ok" | "partial" | "no" => {
  if (!t.header) return file ? "partial" : "ok";
  if (!file) return "no";
  return t.header === file ? "ok" : "no";
};

const fitNote = (header: HeaderKind, file: HeaderKind): string =>
  header ? (file ? `Lleva ${HEADER_WORD[header]} arriba y tu archivo es ${HEADER_WORD[file]}.` : `Lleva ${HEADER_WORD[header]} arriba: súbelo para usarla.`) : "";
type PreviewResponse = GiftPreview & { canSend: boolean };
type Sel = { all: boolean; ids: string[] };
type SelMap = Record<GiftSource, Sel>;

const DEFAULT_MESSAGE = "Hola {nombre}, gracias por inscribirte. Dayana te comparte este regalo con mucho cariño.";
/** Campaña (30-nov): corto, con la oferta, el vencimiento y una sola pregunta. */
const DEFAULT_CAMPAIGN_MESSAGE =
  "Hola {nombre}, mientras sigues pensando, otras personas ya están transformando su vida. Tenemos una promoción especial que vence pronto. ¿Te gustaría agendar una llamada gratis con Dayana para conocer las opciones?";

/** Fin del día elegido en Colombia (la promoción vale todo ese día). */
const endOfDayBogota = (ymd: string): string | null => (/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? `${ymd}T23:59:59-05:00` : null);

/** Imagen, video o PDF: el tipo de la cabecera de la plantilla (Meta la fija al aprobar). */
const CAMPAIGN_MEDIA_TYPES = ["image/jpeg", "image/png", "video/mp4", "application/pdf"];

/** Sube la imagen una sola vez a WhatsApp (la misma ruta de los envíos masivos). */
const uploadCampaignImage = async (file: File): Promise<CampaignImage> => {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/admin/whatsapp/sends/image", { method: "POST", body: form });
  if (!res.ok) throw new Error(await readMessage(res, "No se pudo subir la imagen."));
  const data = (await res.json()) as { id: string; copy: { url: string; mimeType: string } | null };
  return {
    id: data.id,
    url: data.copy?.url ?? null,
    mimeType: CAMPAIGN_MEDIA_TYPES.includes(data.copy?.mimeType ?? "") ? data.copy!.mimeType : null,
    at: new Date().toISOString(),
  };
};
const ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,.mp4,.mp3,.m4a,.aac,.ogg,.pdf,.docx,.xlsx,.pptx,.txt";
const emptySel = (): SelMap => ({
  workshop: { all: false, ids: [] },
  workshop_interest: { all: false, ids: [] },
  free_event: { all: false, ids: [] },
  diagnostic: { all: false, ids: [] },
  magnet: { all: false, ids: [] },
  payment: { all: false, ids: [] },
});

const CHANNEL_ICON = { whatsapp: MessageCircle, email: Mail, sms: Smartphone } as const;

const filterFrom = (sel: SelMap, from: string, to: string, excludeOriginId: string | null): GiftAudienceFilter | null => {
  const sources: GiftAudienceFilter["sources"] = [];
  (Object.keys(sel) as GiftSource[]).forEach((source) => {
    const s = sel[source];
    if (s.all) sources.push({ source });
    else if (s.ids.length > 0) sources.push({ source, ids: s.ids });
  });
  if (sources.length === 0) return null;
  return {
    sources,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(excludeOriginId ? { excludeOriginId } : {}),
  };
};

const uploadFile = (file: File, onProgress: (pct: number) => void): Promise<GiftFile> =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/admin/gifts/files");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let data: (GiftFile & { message?: string }) | null = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data) resolve(data);
      else reject(new Error(data?.message || "No se pudo subir el archivo."));
    };
    xhr.onerror = () => reject(new Error("No se pudo subir el archivo."));
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });

const CheckRow = ({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) => (
  <label className="flex items-start gap-2.5 py-1 text-sm">
    <Checkbox checked={checked} onCheckedChange={(v) => onChange(Boolean(v))} disabled={disabled} className="mt-0.5" />
    <span className="min-w-0">
      {label}
      {hint ? <span className="ml-1.5 text-xs text-muted-foreground">{hint}</span> : null}
    </span>
  </label>
);

type SourceItem = { id: string; label: string; hint: string };

const SourceGroup = ({
  source,
  items,
  sel,
  onChange,
}: {
  source: GiftSource;
  items: SourceItem[];
  sel: Sel;
  onChange: (s: Sel) => void;
}) => {
  if (items.length === 0) return null;
  const toggle = (id: string, on: boolean) => {
    const base = sel.all ? [] : sel.ids;
    onChange({ all: false, ids: on ? [...base, id] : base.filter((x) => x !== id) });
  };
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{GIFT_SOURCE_LABEL[source]}</p>
      <CheckRow
        checked={sel.all}
        onChange={(v) => onChange({ all: v, ids: [] })}
        label="Todas"
        hint={items.length > 1 ? `(${items.length})` : undefined}
      />
      <div className="ml-1 border-l border-border pl-3">
        {items.map((it) => (
          <CheckRow
            key={it.id}
            checked={sel.all || sel.ids.includes(it.id)}
            onChange={(v) => toggle(it.id, v)}
            label={it.label}
            hint={it.hint}
          />
        ))}
      </div>
    </div>
  );
};

const GiftNewClient = ({ fromId, initialKind = "regalo" }: { fromId: string | null; initialKind?: GiftKind }) => {
  const router = useRouter();
  const { toast, confirm } = useCrm();
  const [kind, setKind] = useState<GiftKind>(initialKind);
  const isCampaign = kind === "campana";
  const [offer, setOffer] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [image, setImage] = useState<CampaignImage | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  /** La plantilla que eligió la dueña (null: la de siempre). */
  const [templateKey, setTemplateKey] = useState<string | null>(null);
  const [syncingTemplates, setSyncingTemplates] = useState(false);
  /** Prueba a un número (la dueña ve exactamente lo que llega antes de enviarla a todos). */
  const [testPhone, setTestPhone] = useState("");
  const [testing, setTesting] = useState(false);

  const [opts, setOpts] = useState<OptionsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [originId, setOriginId] = useState<string | null>(null);

  const [sel, setSel] = useState<SelMap>(emptySel);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState(initialKind === "campana" ? DEFAULT_CAMPAIGN_MESSAGE : DEFAULT_MESSAGE);
  const [links, setLinks] = useState<GiftLink[]>([]);
  const [files, setFiles] = useState<GiftFile[]>([]);
  const [channels, setChannels] = useState<GiftChannel[]>(["whatsapp", "email"]);
  const [mode, setMode] = useState<GiftChannelMode>("first");

  const [uploading, setUploading] = useState<{ name: string; size: number; pct: number } | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewTick, setPreviewTick] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [creating, setCreating] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // Opciones de audiencia (+ el regalo del que se copia).
  useEffect(() => {
    let live = true;
    setLoadError(null);
    (async () => {
      try {
        const [o, origin] = await Promise.all([
          fetch("/api/admin/gifts?options=1"),
          fromId ? fetch(`/api/admin/gifts/${encodeURIComponent(fromId)}`) : Promise.resolve(null),
        ]);
        if (!o.ok) throw new Error("options");
        const data = (await o.json()) as OptionsResponse;
        if (!live) return;
        if (fromId && !origin?.ok) throw new Error("origin");
        if (origin) {
          const g = (await origin.json()) as GiftDetail;
          if (!live) return;
          const next = emptySel();
          for (const s of g.audience.sources) next[s.source] = s.ids && s.ids.length > 0 ? { all: false, ids: s.ids } : { all: true, ids: [] };
          setSel(next);
          setFrom(g.audience.from ?? "");
          setTo(g.audience.to ?? "");
          setTitle(g.title);
          setMessage(g.message);
          setLinks(g.links);
          setFiles(g.files);
          setChannels(g.channels);
          setMode(g.channelMode);
          setOriginId(g.originId ?? g.id);
          if (g.kind === "campana") {
            setKind("campana");
            setOffer(g.offer ?? "");
            setEndsOn(g.endsAt ? g.endsAt.slice(0, 10) : "");
            setTemplateKey(g.templateKey ?? null);
          }
        }
        setOpts(data);
      } catch {
        if (live) setLoadError("No se pudo cargar la información para armarlo.");
      }
    })();
    return () => {
      live = false;
    };
  }, [fromId, tick]);

  const canSend = opts?.canSend ?? false;
  const filter = useMemo(() => filterFrom(sel, from, to, originId), [sel, from, to, originId]);
  const filterKey = JSON.stringify(filter);
  const smsReady = preview ? preview.smsReady : true;

  // Si SMS deja de estar listo, se quita de la selección.
  useEffect(() => {
    if (preview && !preview.smsReady) setChannels((c) => (c.includes("sms") ? c.filter((x) => x !== "sms") : c));
  }, [preview]);

  // Vista previa con pausa: cada cambio de audiencia, canales, modo o mensaje.
  useEffect(() => {
    if (!opts) return;
    if (!filter || channels.length === 0) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    let live = true;
    setPreviewing(true);
    const id = setTimeout(async () => {
      try {
        const res = await fetch("/api/admin/gifts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "preview",
            filter,
            channels: isCampaign ? ["whatsapp"] : channels,
            mode,
            message,
            kind,
            templateKey: isCampaign ? templateKey : null,
          }),
        });
        if (!res.ok) throw new Error(await readMessage(res, "No se pudo calcular a quién le llega."));
        const data = (await res.json()) as PreviewResponse;
        if (!live) return;
        setPreview(data);
        setPreviewError(null);
      } catch (e) {
        if (live) setPreviewError(e instanceof Error ? e.message : "No se pudo calcular a quién le llega.");
      } finally {
        if (live) setPreviewing(false);
      }
    }, 500);
    return () => {
      live = false;
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts, filterKey, channels, mode, message, previewTick, kind, templateKey]);

  const campaignTemplates = opts?.campaignTemplates ?? [];
  const chosenTemplate = templateKey ? (campaignTemplates.find((t) => t.key === templateKey) ?? null) : null;

  /** El formato lleva {{mensaje}}: el texto lo escribe ella. Si no, el texto es el de la plantilla. */
  const templateUsesMessage = !chosenTemplate || /\{\{\s*mensaje\s*\}\}/.test(chosenTemplate.body);
  const fileHeader: "IMAGE" | "VIDEO" | "DOCUMENT" | null = image
    ? image.mimeType === "video/mp4"
      ? "VIDEO"
      : image.mimeType === "application/pdf"
        ? "DOCUMENT"
        : "IMAGE"
    : null;
  const previewMedia = image ? { url: image.url, mimeType: image.mimeType } : null;
  /** El mensaje como va en {{mensaje}}: sin su propio saludo (el formato ya dice «Hola Ana,»). */
  // Lo mismo que hace el envío (`withoutGreeting` sobre el texto ya con el nombre).
  const previewMessage = withoutGreeting(message.replace(/\{nombre\}/g, "Ana"));
  /** Su propio mensaje mientras prueba un formato de texto fijo: vuelve al elegir uno con {{mensaje}}. */
  const ownMessage = useRef<string | null>(null);

  const chooseTemplate = (key: string | null) => {
    setTemplateKey(key);
    const t = key ? campaignTemplates.find((x) => x.key === key) : null;
    const fixed = Boolean(t && !/\{\{\s*mensaje\s*\}\}/.test(t.body));
    if (fixed && t) {
      // Con texto fijo, el mensaje de la campaña es el de la plantilla ({{1}} = el nombre): es lo que lee la asistente.
      if (templateUsesMessage) ownMessage.current = message;
      setMessage(t.body.replace(/\{\{\s*1\s*\}\}/g, "{nombre}"));
    } else if (!templateUsesMessage && ownMessage.current !== null) {
      setMessage(ownMessage.current);
      ownMessage.current = null;
    }
  };

  // Al subir un archivo, si el formato elegido no lleva ese tipo arriba, se elige el de campaña que sí.
  useEffect(() => {
    if (!fileHeader || !campaignTemplates.length) return;
    if (chosenTemplate && chosenTemplate.header === fileHeader) return;
    const match = campaignTemplates.find((t) => t.key.startsWith("campana_") && t.header === fileHeader);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sigue al archivo recién subido
    if (match) chooseTemplate(match.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileHeader, campaignTemplates.length]);

  /** Trae de 360dialog las plantillas (las creadas en el Hub aparecen aquí al aprobarse). */
  const syncTemplates = async () => {
    setSyncingTemplates(true);
    try {
      const res = await fetch("/api/admin/whatsapp/templates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "sync" }),
      });
      if (!res.ok) throw new Error(await readMessage(res, "No se pudieron traer las plantillas de WhatsApp."));
      toast("Plantillas actualizadas.");
      setTick((t) => t + 1);
    } catch (e) {
      toast(e instanceof Error ? e.message : "No se pudieron traer las plantillas de WhatsApp.", "error");
    } finally {
      setSyncingTemplates(false);
    }
  };

  const toggleChannel = (c: GiftChannel, on: boolean) =>
    setChannels((cur) => (on ? [...cur.filter((x) => x !== c), c] : cur.filter((x) => x !== c)));

  const onPickFiles = async (list: FileList | null) => {
    const picked = list ? Array.from(list) : [];
    if (fileInput.current) fileInput.current.value = "";
    for (const file of picked) {
      if (files.length >= 10) {
        toast("Un regalo lleva hasta 10 archivos.", "error");
        break;
      }
      if (file.size > GIFT_FILE_MAX_BYTES) {
        toast(`«${file.name}» pesa más de 4 MB. Para grabaciones largas, súbelas a Drive o YouTube y pega el enlace.`, "error");
        continue;
      }
      setUploading({ name: file.name, size: file.size, pct: 0 });
      try {
        const up = await uploadFile(file, (pct) => setUploading({ name: file.name, size: file.size, pct }));
        setFiles((cur) => [...cur, up]);
      } catch (e) {
        toast(e instanceof Error ? e.message : "No se pudo subir el archivo.", "error");
      }
    }
    setUploading(null);
  };

  const submitTemplate = async () => {
    setSubmitting(true);
    const res = await fetch("/api/admin/gifts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "submit_template" }),
    }).catch(() => null);
    setSubmitting(false);
    if (!res?.ok) {
      toast(await readMessage(res, "No se pudo mandar la plantilla a aprobar."), "error");
      return;
    }
    toast("Plantilla enviada a Meta: el CRM te avisa cuando la aprueben.");
    setTick((t) => t + 1);
    setPreviewTick((t) => t + 1);
  };

  const onPickImage = async (list: FileList | null) => {
    const file = list?.[0];
    if (imageInput.current) imageInput.current.value = "";
    if (!file) return;
    const max = file.type.startsWith("image/") ? 5 * 1024 * 1024 : 4 * 1024 * 1024;
    if (file.size > max) {
      toast(file.type.startsWith("image/") ? "La imagen pesa más de 5 MB (el tope de WhatsApp)." : "Videos y PDF: hasta 4 MB.", "error");
      return;
    }
    setImageUploading(true);
    try {
      setImage(await uploadCampaignImage(file));
    } catch (e) {
      toast(e instanceof Error ? e.message : "No se pudo subir la imagen.", "error");
    } finally {
      setImageUploading(false);
    }
  };

  const validate = (): string | null => {
    if (!filter) return isCampaign ? "Elige para quién es la campaña." : "Elige para quién es el regalo.";
    if (isCampaign) {
      if (!title.trim()) return "Ponle un nombre a la campaña.";
      if (!image) return "Sube la imagen de la campaña.";
      if (!offer.trim()) return "Escribe qué ofrece la campaña: es lo único que la asistente puede decir de ella.";
      if (!message.trim()) return "Escribe el mensaje.";
      if (!preview || preview.people === 0) return "No hay a quién enviarle la campaña.";
      return null;
    }
    if (!title.trim()) return "Escribe qué regalas.";
    if (!message.trim()) return "Escribe el mensaje.";
    if (channels.length === 0) return "Elige por dónde enviarlo.";
    if (links.some((l) => !l.label.trim() || !/^https:\/\//i.test(l.url.trim()))) return "Cada enlace necesita nombre y una dirección que empiece por https://";
    if (!preview || preview.people === 0) return "No hay a quién enviarle el regalo.";
    return null;
  };

  const sendTest = async () => {
    if (!image) return toast("Sube la imagen de la campaña primero.", "error");
    if (!testPhone.trim()) return toast("Escribe el número para la prueba, con su indicativo.", "error");
    setTesting(true);
    try {
      const res = await fetch("/api/admin/gifts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "test",
          phone: testPhone.trim(),
          content: {
            title: title.trim() || "Prueba",
            message: message.trim() || "Prueba",
            links: [],
            files: [],
            kind: "campana",
            offer: offer.trim() || null,
            endsAt: endOfDayBogota(endsOn),
            image,
            templateKey,
          },
        }),
      });
      if (!res.ok) throw new Error(await readMessage(res, "No se pudo enviar la prueba."));
      toast("Prueba enviada: revisa ese WhatsApp.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "No se pudo enviar la prueba.", "error");
    } finally {
      setTesting(false);
    }
  };

  const create = async (p: PreviewResponse) => {
    if (!filter) return;
    setCreating(true);
    try {
      const res = await fetch("/api/admin/gifts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "create",
          content: isCampaign
            ? {
                title: title.trim(),
                message: message.trim(),
                links: [],
                files: [],
                kind,
                offer: offer.trim(),
                endsAt: endOfDayBogota(endsOn),
                image,
                templateKey,
              }
            : {
                title: title.trim(),
                message: message.trim(),
                links: links.map((l) => ({ label: l.label.trim(), url: l.url.trim() })),
                files,
              },
          filter,
          channels: isCampaign ? ["whatsapp"] : channels,
          mode,
          originId,
          expect: { people: p.people, byChannel: p.byChannel },
        }),
      }).catch(() => null);
      if (!res?.ok) {
        toast(await readMessage(res, "No se pudo crear el regalo."), "error");
        if (res?.status === 409) setPreviewTick((t) => t + 1);
        return;
      }
      const data = (await res.json()) as { id?: string; sendId?: string };
      const id = data.id ?? data.sendId;
      if (!id) {
        toast("El regalo se creó, pero no se pudo abrir. Búscalo en la lista de Regalos.", "error");
        router.push("/admin/regalos");
        return;
      }
      router.push(`/admin/regalos/${id}?enviar=1`);
    } finally {
      setCreating(false);
    }
  };

  const askSend = () => {
    const problem = validate();
    if (problem || !preview) {
      toast(problem ?? "Espera a que se calcule la vista previa.", "error");
      return;
    }
    const p = preview;
    const parts = GIFT_CHANNELS.filter((c) => p.byChannel[c] > 0).map((c) => `${n(p.byChannel[c])} por ${GIFT_CHANNEL_LABEL[c]}`);
    confirm({
      title: `¿Enviar ${isCampaign ? "la campaña" : "el regalo"} a ${n(p.people)} ${p.people === 1 ? "persona" : "personas"}?`,
      message: `«${title.trim()}»: ${parts.join(" · ") || "sin canales"}. Antes de cada envío se vuelve a comprobar que la persona pueda recibirlo. Una vez enviado no se puede deshacer.`,
      confirmLabel: isCampaign ? "Enviar campaña" : "Enviar regalo",
      onConfirm: () => create(p),
    });
  };

  if (loadError) {
    return (
      <CrmPageShell width="narrow">
        <CrmPageHeader title={isCampaign ? "Nueva campaña" : "Nuevo regalo"} backHref="/admin/regalos" backLabel="Campañas" />
        <CrmErrorState message={loadError} onRetry={() => setTick((t) => t + 1)} />
      </CrmPageShell>
    );
  }
  if (!opts) {
    return (
      <CrmPageShell width="narrow">
        <CrmPageHeader title={isCampaign ? "Nueva campaña" : "Nuevo regalo"} backHref="/admin/regalos" backLabel="Campañas" />
        <CrmLoadingState rows={4} variant="card" />
      </CrmPageShell>
    );
  }

  const o = opts.options;
  const setSource = (source: GiftSource) => (s: Sel) => setSel((cur) => ({ ...cur, [source]: s }));
  const noOptions =
    o.workshops.length === 0 && o.freeEvents.length === 0 && o.products.length === 0 && o.magnets.length === 0 && o.diagnostics === 0;
  const tpl = (opts.templateStatus ?? "").toUpperCase();
  const tplInReview = tpl.startsWith("PENDING") || tpl.startsWith("IN_REVIEW");

  return (
    <CrmPageShell width="narrow">
      <CrmPageHeader
        title={isCampaign ? "Nueva campaña" : "Nuevo regalo"}
        description={
          isCampaign
            ? "Una imagen y un mensaje por WhatsApp. Quien responde lo atiende la asistente: agenda la llamada con Dayana y le pasa a Dayana lo que no sepa."
            : "Elige a quién, qué regalas y por dónde. Antes de enviar ves exactamente a cuántas personas les llega."
        }
        backHref="/admin/regalos"
        backLabel="Campañas"
      />

      <Card>
        <CardHeader>
          <CardTitle>¿Qué vas a enviar?</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1">
          <CheckRow
            checked={isCampaign}
            onChange={(v) => {
              setKind(v ? "campana" : "regalo");
              if (message === DEFAULT_MESSAGE || message === DEFAULT_CAMPAIGN_MESSAGE) setMessage(v ? DEFAULT_CAMPAIGN_MESSAGE : DEFAULT_MESSAGE);
            }}
            label="Campaña de venta (imagen + mensaje por WhatsApp)"
            hint="Black Friday, un bono para quien estuvo en el webinar… La asistente atiende las respuestas."
          />
          <CheckRow
            checked={!isCampaign}
            onChange={(v) => {
              setKind(v ? "regalo" : "campana");
              if (message === DEFAULT_MESSAGE || message === DEFAULT_CAMPAIGN_MESSAGE) setMessage(v ? DEFAULT_MESSAGE : DEFAULT_CAMPAIGN_MESSAGE);
            }}
            label="Regalo (grabación, material) para quien se registró"
          />
        </CardContent>
      </Card>

      {fromId && originId ? (
        <Alert>
          <AlertDescription>Copiado de un regalo anterior. No se le envía a quien ya lo recibió.</AlertDescription>
        </Alert>
      ) : null}

      {!canSend ? (
        <Alert variant="warning">
          <AlertDescription>Puedes armar el regalo y ver la vista previa; solo la dueña puede enviarlo.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>¿Para quién?</CardTitle>
          <CardDescription>Basta con cumplir una de las opciones marcadas. «Todas» incluye cada edición, presente y futura.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {noOptions ? <p className="text-sm text-muted-foreground">Todavía no hay registros de donde tomar personas.</p> : null}
          <SourceGroup
            source="workshop"
            sel={sel.workshop}
            onChange={setSource("workshop")}
            items={o.workshops.map((w) => ({ id: w.id, label: `${w.title}${w.dateLabel ? ` · ${w.dateLabel}` : ""}`, hint: `${n(w.registered)} inscritas` }))}
          />
          <SourceGroup
            source="workshop_interest"
            sel={sel.workshop_interest}
            onChange={setSource("workshop_interest")}
            items={o.workshops
              .filter((w) => w.interested > 0)
              .map((w) => ({ id: w.id, label: `${w.title}${w.dateLabel ? ` · ${w.dateLabel}` : ""}`, hint: `${n(w.interested)} preguntaron` }))}
          />
          <SourceGroup
            source="free_event"
            sel={sel.free_event}
            onChange={setSource("free_event")}
            items={o.freeEvents.map((e) => ({ id: e.id, label: `${e.title}${e.dateLabel ? ` · ${e.dateLabel}` : ""}`, hint: `${n(e.registered)} inscritas` }))}
          />
          {o.diagnostics > 0 ? (
            <div>
              <p className="text-xs font-medium text-muted-foreground">{GIFT_SOURCE_LABEL.diagnostic}</p>
              <CheckRow
                checked={sel.diagnostic.all}
                onChange={(v) => setSource("diagnostic")({ all: v, ids: [] })}
                label="Diagnóstico completado"
                hint={`${n(o.diagnostics)} personas`}
              />
            </div>
          ) : null}
          <SourceGroup
            source="magnet"
            sel={sel.magnet}
            onChange={setSource("magnet")}
            items={o.magnets.map((m) => ({ id: m.id, label: m.title, hint: `${n(m.claims)} lo pidieron` }))}
          />
          <SourceGroup
            source="payment"
            sel={sel.payment}
            onChange={setSource("payment")}
            items={o.products.map((p) => ({ id: p.id, label: p.title, hint: `${n(p.paid)} pagaron` }))}
          />

          <div className="grid grid-cols-2 gap-3 border-t pt-4">
            <CrmField label="Desde" description="Fecha del registro o pago (opcional).">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </CrmField>
            <CrmField label="Hasta">
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </CrmField>
          </div>
        </CardContent>
      </Card>

      {isCampaign ? (
        <Card>
          <CardHeader>
            <CardTitle>La campaña</CardTitle>
            <CardDescription>Corto: el archivo llama la atención y el mensaje termina con una pregunta. A la derecha ves cómo le llega.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <div className="min-w-0 space-y-5">
                <CrmField label="Nombre de la campaña" description="Solo para ti y para la asistente (ej. «Black Friday 2026»).">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Black Friday 2026" />
                    <DictationButton onText={(t) => setTitle((cur) => appendDictation(cur, t).slice(0, 120))} />
                  </div>
                </CrmField>

                <div className="space-y-2">
                  <p className="text-sm font-medium">1. Tu imagen, video o PDF</p>
                  {image ? (
                    <div className="flex items-center gap-3 rounded-lg border border-border p-2">
                      {image.url && (!image.mimeType || image.mimeType.startsWith("image/")) ? (
                        <img src={image.url} alt="Imagen de la campaña" className="size-16 rounded object-cover" />
                      ) : null}
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {image.mimeType === "video/mp4" ? "Video listo" : image.mimeType === "application/pdf" ? "PDF listo" : "Imagen lista"}
                      </span>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Quitar archivo" title="Quitar archivo" onClick={() => setImage(null)}>
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  ) : null}
                  <input
                    ref={imageInput}
                    type="file"
                    accept="image/jpeg,image/png,video/mp4,application/pdf"
                    className="sr-only"
                    aria-label="Elegir imagen, video o PDF"
                    tabIndex={-1}
                    onChange={(e) => void onPickImage(e.target.files)}
                  />
                  {canSend ? (
                    <Button type="button" variant="outline" size="sm" disabled={imageUploading} onClick={() => imageInput.current?.click()}>
                      <ImagePlus aria-hidden />
                      {imageUploading ? "Subiendo…" : image ? "Cambiar archivo" : "Subir imagen, video o PDF"}
                    </Button>
                  ) : (
                    <p className="text-xs text-muted-foreground">Solo la dueña puede subir el archivo.</p>
                  )}
                  <p className="text-xs text-muted-foreground">Imagen JPG o PNG hasta 5 MB; video MP4 o PDF hasta 4 MB.</p>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="flex-1 text-sm font-medium">2. Elige cómo se ve el mensaje</p>
                    {canSend ? (
                      <Button type="button" variant="ghost" size="sm" disabled={syncingTemplates} onClick={() => void syncTemplates()}>
                        <RefreshCw aria-hidden />
                        {syncingTemplates ? "Actualizando…" : "Actualizar lista"}
                      </Button>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Son los formatos que WhatsApp ya aprobó. Toca uno: sirve el que lleva arriba lo mismo que tu archivo.
                  </p>
                  {campaignTemplates.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                      Todavía no hay formatos aprobados. Toca «Actualizar lista».
                    </p>
                  ) : (
                    <div role="radiogroup" aria-label="Formato del mensaje" className="grid grid-cols-2 gap-2 sm:gap-3">
                      {campaignTemplates.map((t) => {
                        const fit = templateFit(t, fileHeader);
                        const selected = templateKey === t.key;
                        return (
                          <button
                            key={t.key}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => chooseTemplate(t.key)}
                            className={`flex flex-col gap-2 rounded-xl border p-2 text-left transition ${
                              selected ? "border-primary ring-2 ring-primary" : "border-border hover:border-primary/60"
                            } ${fit === "no" ? "opacity-60" : ""}`}
                          >
                            <div className="flex flex-col items-start gap-1 px-1">
                              <Badge variant={fit === "ok" ? "default" : "secondary"}>{HEADER_BADGE[t.header ?? "NONE"]}</Badge>
                              <span className="line-clamp-2 text-sm font-medium">{friendlyTitle(t.title)}</span>
                            </div>
                            <WhatsAppPreview
                              compact
                              header={t.header}
                              media={t.header && fit === "ok" ? previewMedia : null}
                              text={fillPreview(t.body, previewMessage)}
                              buttons={t.buttons}
                            />
                            {fit === "no" ? <span className="px-1 text-xs text-muted-foreground">{fitNote(t.header, fileHeader)}</span> : null}
                            {fit === "partial" ? (
                              <span className="px-1 text-xs text-muted-foreground">
                                Sin archivo arriba: tu archivo solo les llega a quienes te escribieron en las últimas 24 h.
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {templateUsesMessage ? (
                  <CrmField
                    label="3. Tu mensaje"
                    description="Escribe {nombre} donde quieras su nombre; si no lo sabemos con seguridad, se omite. El saludo ya lo pone el formato."
                  >
                    <div className="space-y-2">
                      <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={900} />
                      <DictationButton onText={(t) => setMessage((cur) => appendDictation(cur, t).slice(0, 900))} />
                    </div>
                  </CrmField>
                ) : (
                  <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
                    Este formato tiene su texto fijo (WhatsApp lo aprobó así). Para escribir tu propio mensaje, elige uno de «Campaña».
                  </p>
                )}

                <CrmField
                  label="Qué ofrece (para la asistente)"
                  description="Lo único que la asistente puede decir de la oferta. Sin valores ni porcentajes: esos los da Dayana en la llamada."
                >
                  <div className="space-y-2">
                    <Textarea
                      value={offer}
                      onChange={(e) => setOffer(e.target.value)}
                      rows={3}
                      maxLength={600}
                      placeholder="Promoción de Black Friday en las sesiones personalizadas 1 a 1. El valor con el descuento lo da Dayana en la llamada gratis."
                    />
                    <DictationButton onText={(t) => setOffer((cur) => appendDictation(cur, t).slice(0, 600))} />
                  </div>
                </CrmField>
                <CrmField label="Vence" description="Hasta ese día la asistente la menciona; después dice que ya venció.">
                  <Input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} className="w-48" />
                </CrmField>
              </div>

              <div className="lg:sticky lg:top-4 lg:self-start">
                <p className="mb-2 text-sm font-medium">Así le llega a la persona</p>
                <WhatsAppPreview
                  header={chosenTemplate?.header ?? fileHeader}
                  media={previewMedia}
                  text={chosenTemplate ? fillPreview(chosenTemplate.body, previewMessage) : fillPreview(message, "")}
                  buttons={chosenTemplate?.buttons ?? []}
                />
                <p className="mt-2 text-xs text-muted-foreground">«Ana» es un nombre de ejemplo: a cada persona le llega con el suyo.</p>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card className={isCampaign ? "hidden" : undefined}>
        <CardHeader>
          <CardTitle>¿Qué regalas?</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <CrmField label="Qué regalas" description="Sale en el mensaje y en la página: “la grabación del taller”.">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="la grabación del taller" />
          </CrmField>
          <CrmField
            label="Mensaje"
            description="Escribe {nombre} donde quieras su nombre; si no lo sabemos con seguridad, se omite."
          >
            <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={3000} />
          </CrmField>

          <div className="space-y-2">
            <p className="text-sm font-medium">Enlaces</p>
            {links.map((l, i) => (
              <div key={i} className="flex flex-col gap-2 sm:flex-row">
                <Input
                  aria-label="Nombre del enlace"
                  placeholder="Nombre (ej. Grabación)"
                  value={l.label}
                  maxLength={60}
                  onChange={(e) => setLinks((cur) => cur.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                  className="sm:w-48"
                />
                <Input
                  aria-label="Dirección del enlace"
                  placeholder="https://…"
                  inputMode="url"
                  value={l.url}
                  onChange={(e) => setLinks((cur) => cur.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Quitar enlace"
                  title="Quitar enlace"
                  onClick={() => setLinks((cur) => cur.filter((_, j) => j !== i))}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
            {links.length < 10 ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setLinks((cur) => [...cur, { label: "", url: "" }])}>
                <Plus aria-hidden />
                Agregar enlace
              </Button>
            ) : null}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Archivos</p>
            <p className="text-xs text-muted-foreground">
              Imágenes, MP4, audio, PDF, Word, Excel, PowerPoint o texto; hasta 4 MB cada uno. Para grabaciones largas, súbelas a Drive o
              YouTube y pega el enlace.
            </p>
            {files.map((f) => (
              <div key={f.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{f.filename}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{fmtSize(f.size)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Quitar ${f.filename}`}
                  title="Quitar archivo"
                  onClick={() => setFiles((cur) => cur.filter((x) => x.id !== f.id))}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
            {uploading ? (
              <div className="space-y-1.5 rounded-lg border border-border px-3 py-2">
                <p className="truncate text-sm">
                  Subiendo {uploading.name} <span className="text-xs text-muted-foreground">({fmtSize(uploading.size)})</span>
                </p>
                <Progress value={uploading.pct} />
              </div>
            ) : null}
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPT}
              multiple
              className="sr-only"
              aria-label="Elegir archivos"
              tabIndex={-1}
              onChange={(e) => void onPickFiles(e.target.files)}
            />
            {canSend && files.length < 10 ? (
              <Button type="button" variant="outline" size="sm" disabled={Boolean(uploading)} onClick={() => fileInput.current?.click()}>
                <Plus aria-hidden />
                Subir archivo
              </Button>
            ) : !canSend ? (
              <p className="text-xs text-muted-foreground">Solo la dueña puede subir archivos.</p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {isCampaign ? (
        <Alert>
          <AlertDescription>
            {(() => {
              if (chosenTemplate) {
                return `Sale por WhatsApp a todos con la plantilla «${chosenTemplate.title}»: tu imagen, su texto y sus botones. Cada mensaje es una plantilla de Marketing (WhatsApp la cobra).`;
              }
              const ct = (opts.campaignTemplateStatus ?? "").toUpperCase();
              return ct === "APPROVED"
                ? "Sale por WhatsApp. A quien no te escribió en las últimas 24 h le llega con la plantilla «Campaña: imagen con botones»."
                : "Sale por WhatsApp. La plantilla «Campaña: imagen con botones» todavía no está aprobada: por ahora solo le llega a quien te escribió en las últimas 24 h.";
            })()}
          </AlertDescription>
        </Alert>
      ) : null}

      {isCampaign && canSend ? (
        <Card>
          <CardHeader>
            <CardTitle>Enviarme una prueba</CardTitle>
            <CardDescription>Te llega exactamente como a las demás: la imagen, el texto y los botones. No cuenta en la campaña.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              aria-label="Número para la prueba"
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              placeholder="+57 312 301 9711"
              inputMode="tel"
              className="sm:w-56"
            />
            <Button type="button" variant="outline" disabled={testing || !image} onClick={() => void sendTest()}>
              <MessageCircle aria-hidden />
              {testing ? "Enviando…" : "Enviar prueba"}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card className={isCampaign ? "hidden" : undefined}>
        <CardHeader>
          <CardTitle>¿Por dónde?</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            {GIFT_CHANNELS.map((c) => (
              <CheckRow
                key={c}
                checked={channels.includes(c)}
                onChange={(v) => toggleChannel(c, v)}
                label={GIFT_CHANNEL_LABEL[c]}
                hint={c === "sms" && !smsReady ? "No disponible: el servicio de SMS no está configurado" : undefined}
                disabled={c === "sms" && !smsReady}
              />
            ))}
          </div>
          <div className="space-y-1 border-t pt-4">
            <CheckRow
              checked={mode === "first"}
              onChange={(v) => setMode(v ? "first" : "all")}
              label="Un solo canal por persona (WhatsApp, si no correo, si no SMS)"
            />
            <CheckRow checked={mode === "all"} onChange={(v) => setMode(v ? "all" : "first")} label="Por todos los canales elegidos" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Vista previa</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!filter ? (
            <p className="text-sm text-muted-foreground">Elige para quién es el regalo y aquí verás a cuántas personas les llega.</p>
          ) : previewError ? (
            <CrmErrorState title="No se pudo calcular" message={previewError} onRetry={() => setPreviewTick((t) => t + 1)} />
          ) : !preview ? (
            <CrmLoadingState rows={2} variant="card" />
          ) : (
            <div className={previewing ? "space-y-4 opacity-60 transition-opacity" : "space-y-4 transition-opacity"} aria-busy={previewing}>
              <p className="text-base">
                <span className="font-semibold">{n(preview.people)}</span> {preview.people === 1 ? "persona recibirá" : "personas recibirán"} el regalo
              </p>
              <ul className="space-y-0.5 text-sm text-muted-foreground">
                {GIFT_CHANNELS.filter((c) => channels.includes(c)).map((c) => (
                  <li key={c}>
                    {GIFT_CHANNEL_LABEL[c]}: {n(preview.byChannel[c])}
                  </li>
                ))}
                {preview.whatsappTemplate > 0 ? (
                  <li>{n(preview.whatsappTemplate)} por plantilla de WhatsApp (fuera de 24 h)</li>
                ) : null}
              </ul>

              {preview.whatsappTemplate > 0 && !preview.templateApproved ? (
                <Alert variant="warning">
                  <AlertDescription>
                    <span>
                      La plantilla de WhatsApp aún no está aprobada: quien no escribió en las últimas 24 h lo recibe por correo o SMS.
                      {tplInReview ? " Meta la está revisando." : ""}
                    </span>
                    {canSend && !tplInReview ? (
                      <Button type="button" variant="outline" size="sm" className="mt-2" disabled={submitting} onClick={() => void submitTemplate()}>
                        {submitting ? "Mandando…" : "Mandar la plantilla a aprobar"}
                      </Button>
                    ) : null}
                  </AlertDescription>
                </Alert>
              ) : null}

              {preview.emailQuotaBlockedUntil ? (
                <Alert variant="warning">
                  <AlertDescription>
                    El correo está detenido por la cuota de Resend hasta las{" "}
                    {new Date(preview.emailQuotaBlockedUntil).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })}. Los correos
                    quedan pendientes; lo demás sale normal.
                  </AlertDescription>
                </Alert>
              ) : null}

              {preview.unreachable.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-sm font-medium">No les llega</p>
                  <ul className="space-y-0.5 text-xs text-muted-foreground">
                    {preview.unreachable.map((u) => (
                      <li key={u.reason}>
                        {n(u.count)} · {u.label}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Así lo recibe la primera persona de la lista:</p>
                <p className="whitespace-pre-wrap rounded-lg bg-muted/60 p-3 text-sm">{preview.messageExample}</p>
              </div>

              {preview.sample.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-sm font-medium">Algunas de las personas</p>
                  <div className="divide-y divide-border rounded-lg border border-border">
                    {preview.sample.map((p) => (
                      <div key={p.contactId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                        <span className="min-w-0 flex-1 basis-40 truncate text-sm">{p.name ?? p.email ?? p.phoneE164 ?? "Sin nombre"}</span>
                        <span className="flex gap-1.5 text-muted-foreground">
                          {GIFT_CHANNELS.filter((c) => channels.includes(c) && p.reach[c].ok).map((c) => {
                            const Icon = CHANNEL_ICON[c];
                            return <Icon key={c} className="size-3.5" aria-label={GIFT_CHANNEL_LABEL[c]} />;
                          })}
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {p.tags.map((t, i) => (
                            <Badge key={`${t.source}-${t.id ?? i}`} variant="outline" className="max-w-full truncate">
                              {t.label}
                            </Badge>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      <CrmFormActions>
        <Button type="button" variant="outline" onClick={() => router.push("/admin/regalos")} disabled={creating}>
          Cancelar
        </Button>
        {canSend ? (
          <Button type="button" onClick={askSend} disabled={creating || previewing || !preview || preview.people === 0 || Boolean(uploading)}>
            {creating ? "Creando…" : "Enviar regalo"}
          </Button>
        ) : null}
      </CrmFormActions>
    </CrmPageShell>
  );
};

export default GiftNewClient;
