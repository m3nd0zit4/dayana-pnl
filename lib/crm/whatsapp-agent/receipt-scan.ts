import { generateText } from "ai";

import { geminiProvider, hasGeminiKey } from "@/lib/ai/gemini";
import { prisma } from "@/lib/db";
import { isIgnoredNumber } from "../whatsapp-ignored-numbers";
import { holderNames, payerOrNull } from "./receipt-payer";
import { notifyReceipt, saveReceipt } from "./payment-info";
import { NOT_WORK, opensReceiptCard, parseReceiptScan, RECEIPT_PROMPT, type ReceiptScan } from "./receipt-scan-rules";
import { loadImages } from "./vision";
import { getWhatsAppAiConfig } from "../whatsapp-ai-config";

/**
 * Mira la foto o el PDF que acaba de mandar la persona y, si es un comprobante (no de PayPal ni
 * de Mercado Pago), lo deja «por confirmar» con la tarjeta y el aviso a Dayana — corra o no la IA
 * en ese chat (dueña, 3-dic; reglas en `receipt-scan-rules.ts`). Nunca lanza.
 */

const SCAN_TIMEOUT_MS = 25_000;
const scanModel = () => geminiProvider()(process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite");

type Att = { kind?: string; url?: string | null; mimeType?: string | null; mediaId?: string | null };

export const scanFileForReceipt = async (
  file: { data: Uint8Array; mediaType: string },
  deps: { run?: (file: { data: Uint8Array; mediaType: string }) => Promise<string> } = {}
): Promise<ReceiptScan | null> => {
  if (!deps.run && !hasGeminiKey()) return null;
  try {
    const text = deps.run
      ? await deps.run(file)
      : (
          await generateText({
            model: scanModel(),
            abortSignal: AbortSignal.timeout(SCAN_TIMEOUT_MS),
            maxRetries: 1,
            messages: [{ role: "user", content: [{ type: "text", text: RECEIPT_PROMPT }, { type: "file", data: file.data, mediaType: file.mediaType }] }],
          })
        ).text;
    return parseReceiptScan(text);
  } catch (e) {
    console.warn("[comprobante] no se pudo revisar el archivo", e instanceof Error ? e.message.slice(0, 200) : e);
    return null;
  }
};

export const scanInboundReceipt = async (
  input: { conversationId: string; externalMessageId: string },
  deps: { run?: (file: { data: Uint8Array; mediaType: string }) => Promise<string> } = {}
): Promise<{ status: "saved" | "skipped"; reason: string; scan?: ReceiptScan | null }> => {
  try {
    const message = await prisma.conversationMessage.findFirst({
      where: { conversationId: input.conversationId, externalMessageId: input.externalMessageId, direction: "INBOUND" },
      select: { id: true, attachments: true, sentAt: true, conversation: { select: { contactId: true, externalThreadId: true, participantName: true, category: true, channel: true } } },
    });
    if (!message || message.conversation.channel !== "WHATSAPP") return { status: "skipped", reason: "sin mensaje" };
    const att = (Array.isArray(message.attachments) ? (message.attachments as Att[]) : []).find((a) => {
      const mime = (a.mimeType ?? "").split(";")[0].trim();
      return (a.kind === "image" && mime.startsWith("image/")) || (a.kind === "document" && mime === "application/pdf");
    });
    if (!att || (!att.url && !att.mediaId)) return { status: "skipped", reason: "sin foto ni PDF" };
    const conv = message.conversation;
    if (conv.category && NOT_WORK.has(conv.category)) return { status: "skipped", reason: `chat ${conv.category}` };
    if (await isIgnoredNumber(conv.externalThreadId)) return { status: "skipped", reason: "número personal" };
    // Ya hay uno por confirmar de este mismo mensaje (la IA lo registró).
    const already = await prisma.whatsAppPaymentReceipt.findFirst({ where: { conversationId: input.conversationId, messageId: message.id }, select: { id: true } });
    if (already) return { status: "skipped", reason: "ya registrado" };

    const mime = (att.mimeType ?? "image/jpeg").split(";")[0].trim();
    const [file] = await loadImages([{ url: att.url ?? null, mediaId: att.url ? null : (att.mediaId ?? null), mimeType: mime }]);
    if (!file) return { status: "skipped", reason: "no se pudo leer el archivo" };
    const scan = await scanFileForReceipt(file, deps);
    if (!opensReceiptCard(scan) || !scan) return { status: "skipped", reason: scan?.isReceipt ? "PayPal, Mercado Pago o poco claro" : "no es comprobante", scan };

    const config = await getWhatsAppAiConfig();
    // Un pendiente de los últimos 15 min se completa (`saveReceipt`): no se avisa dos veces.
    const recent = await prisma.whatsAppPaymentReceipt.findFirst({
      where: { conversationId: input.conversationId, status: "pending", createdAt: { gte: new Date(Date.now() - 15 * 60_000) } },
      select: { id: true },
    });
    await saveReceipt({
      conversationId: input.conversationId,
      contactId: conv.contactId,
      messageId: message.id,
      summary: scan.summary,
      method: scan.method,
      amount: scan.amount,
      currency: scan.currency,
      reference: scan.reference,
      paidOn: scan.paidOn,
      payerName: payerOrNull(scan.payerName, holderNames(config.payments.methods.map((m) => m.details))),
      problem: scan.problem,
      confirmMessage: null,
    });
    if (!recent) {
      const staff =
        config.notify === "OWNERS"
          ? (await prisma.staffUser.findMany({ where: { role: "OWNER", isActive: true }, select: { id: true } })).map((s) => s.id)
          : ("ALL" as const);
      await notifyReceipt({
        conversationId: input.conversationId,
        name: conv.participantName ?? `+${conv.externalThreadId}`,
        summary: scan.summary,
        problem: scan.problem,
        since: message.sentAt,
        staff,
      });
    }
    return { status: "saved", reason: recent ? "completó el pendiente" : "nuevo", scan };
  } catch (e) {
    console.warn("[comprobante] falló la revisión", e);
    return { status: "skipped", reason: "error" };
  }
};

/**
 * Una vez, después de publicar (3-dic): las fotos y PDF que la persona mandó desde `since` y que
 * no quedaron como comprobante. Como mucho `max`, de la más vieja a la más nueva.
 */
export const backfillReceipts = async (input: { since: Date; max?: number }) => {
  const rows = await prisma.$queryRaw<{ conversation_id: string; external_message_id: string }[]>`
    SELECT m.conversation_id, m.external_message_id
    FROM conversation_messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.channel = 'WHATSAPP' AND m.direction = 'INBOUND' AND m.sent_at >= ${input.since}
      AND m.external_message_id IS NOT NULL AND c.blocked_at IS NULL
      AND (c.category IS NULL OR c.category NOT IN ('personal', 'equipo', 'negocio'))
      AND (m.attachments->0->>'kind') IN ('image', 'document')
      AND NOT EXISTS (SELECT 1 FROM whatsapp_payment_receipts r WHERE r.message_id = m.id)
    ORDER BY m.sent_at ASC
    LIMIT ${input.max ?? 40}`;
  const out = { revisados: rows.length, guardados: 0, motivos: {} as Record<string, number> };
  for (const r of rows) {
    const res = await scanInboundReceipt({ conversationId: r.conversation_id, externalMessageId: r.external_message_id });
    if (res.status === "saved") out.guardados++;
    out.motivos[res.reason] = (out.motivos[res.reason] ?? 0) + 1;
  }
  console.log("[comprobante] revisión de atrasados", JSON.stringify(out));
  return out;
};
