import type { GiftChannel, GiftSendStatus } from "@/lib/crm/gifts/types";
import { GIFT_CHANNEL_LABEL } from "@/lib/crm/gifts/types";

/** Piezas pequeñas que comparten las tres pantallas de Regalos. */

export const n = (x: number) => x.toLocaleString("es-CO");

export const giftDate = (iso: string) =>
  new Date(iso).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export const SEND_STATUS: Record<GiftSendStatus, { label: string; className: string }> = {
  PREPARED: { label: "Preparado", className: "" },
  SENDING: { label: "Enviando", className: "border-warning/40 bg-warning/10 text-warning" },
  DONE: { label: "Enviado", className: "border-success/40 bg-success/10 text-success" },
  CANCELLED: { label: "Cancelado", className: "" },
};

export const DELIVERY_STATUS: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Pendiente", className: "" },
  SENDING: { label: "Enviando", className: "border-warning/40 bg-warning/10 text-warning" },
  SENT: { label: "Enviado", className: "border-success/40 bg-success/10 text-success" },
  SKIPPED: { label: "Sin canal", className: "" },
  FAILED: { label: "Falló", className: "border-destructive/40 bg-destructive/10 text-destructive" },
  CANCELLED: { label: "Cancelado", className: "" },
};

export const REASON_LABEL: Record<string, string> = {
  no_phone: "Sin teléfono",
  opted_out: "No quiere mensajes",
  needs_template: "Fuera de 24 h y sin plantilla aprobada",
  no_email: "Sin correo",
  quota: "Cuota de correo agotada",
  channel_off: "Ese canal no está configurado en el servidor",
  notifications_off: "Los envíos están apagados (NOTIFICATIONS_ENABLED)",
  send_failed: "Falló el envío",
};

export const reasonLabel = (reason: string | null) => (reason ? (REASON_LABEL[reason] ?? reason) : null);

export const channelsLabel = (channels: GiftChannel[]) => channels.map((c) => GIFT_CHANNEL_LABEL[c]).join(", ");

export const readMessage = async (res: Response | null, fallback: string) => {
  const data = (await res?.json().catch(() => null)) as { message?: string } | null;
  return data?.message || fallback;
};

export const fmtSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
