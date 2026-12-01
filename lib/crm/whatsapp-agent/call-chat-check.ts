import { generateText } from "ai";

import { geminiProvider, hasGeminiKey } from "@/lib/ai/gemini";
import { prisma } from "@/lib/db";
import { isAutoSend } from "../whatsapp-attention-rules";
import { chatCheckKey, chatCheckVerdict, type CheckLine } from "./call-chat-check-rules";

/**
 * ¿Sigue en pie la llamada? (dueña, 30-nov; reglas en `call-chat-check-rules.ts`). Lo llama la
 * puerta única (`proactiveGate`, con `appointment`) y la sala de espera cuando la persona escribe.
 *
 * El chat sin cambios desde que se agendó → se envía sin revisar. Con cambios: las reglas; si no
 * alcanzan, el modelo lee lo que pasó desde que se agendó. Lo revisado se guarda en la cita
 * (`chat_check_key` = el último mensaje leído, `chat_check_verdict`): mientras nadie escriba
 * nada nuevo, no se revisa otra vez.
 */

export type StillOn = { on: boolean; why: string };

const REVIEW_TIMEOUT_MS = 15_000;

const reviewModel = () => geminiProvider()(process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite");

const linesSince = async (conversationId: string, since: Date) => {
  const rows = await prisma.conversationMessage.findMany({
    where: { conversationId, kind: "message", status: { not: "FAILED" }, sentAt: { gt: since } },
    orderBy: { sentAt: "asc" },
    take: 80,
    select: { id: true, direction: true, body: true, isAutoReply: true, source: true, clientKey: true, sentAt: true },
  });
  return rows.map((r) => {
    const auto =
      r.direction === "OUTBOUND" &&
      (r.isAutoReply || isAutoSend(r) || r.source === "approval" || Boolean(r.source?.startsWith("asistente:")) || Boolean(r.clientKey?.startsWith("callcheck:")));
    return { id: r.id, direction: r.direction, body: r.body, auto, human: r.direction === "OUTBOUND" && !auto, sentAt: r.sentAt } satisfies CheckLine & { id: string };
  });
};

const REVIEW_PROMPT = (whenLabel: string, transcript: string) => `Eres la asistente de agenda de Dayana (terapeuta). Hay una llamada agendada con esta persona: ${whenLabel}.
Estos son los mensajes del chat DESDE que se agendó (PERSONA = la persona; DAYANA = Dayana o su equipo; ASISTENTE = mensajes automáticos):
${transcript}

¿La llamada sigue en pie a esa misma hora?
- "en_pie": nada la cambió (confirmó, agradeció, contó algo, dijo que va a llegar un poco tarde pero la toma).
- "cancelada": la persona dijo que no puede, que mejor otro día, que la reagenden, o Dayana y ella quedaron en reagendarla o en no hacerla.
- "otra_hora": Dayana y la persona quedaron en otra hora distinta.
- "no_claro": no se puede saber.
Responde SOLO con JSON: {"estado": "en_pie" | "cancelada" | "otra_hora" | "no_claro", "motivo": "una frase corta"}`;

const reviewWithModel = async (
  lines: (CheckLine & { id: string })[],
  whenLabel: string,
  run?: (prompt: string) => Promise<string>
): Promise<{ estado: string; motivo: string } | null> => {
  if (!run && !hasGeminiKey()) return null;
  const transcript = lines
    .map((l) => `${l.direction === "INBOUND" ? "PERSONA" : l.human ? "DAYANA" : "ASISTENTE"}: ${(l.body ?? "(archivo)").slice(0, 400)}`)
    .join("\n")
    .slice(-6000);
  try {
    const text = run
      ? await run(REVIEW_PROMPT(whenLabel, transcript))
      : (await generateText({ model: reviewModel(), abortSignal: AbortSignal.timeout(REVIEW_TIMEOUT_MS), maxRetries: 1, prompt: REVIEW_PROMPT(whenLabel, transcript) })).text;
    const m = /\{[\s\S]*\}/.exec(text);
    const v = m ? (JSON.parse(m[0]) as { estado?: string; motivo?: string }) : null;
    return v?.estado ? { estado: String(v.estado), motivo: String(v.motivo ?? "") } : null;
  } catch (e) {
    console.warn("[cita] no se pudo revisar el chat", e instanceof Error ? e.message.slice(0, 200) : e);
    return null;
  }
};

/**
 * ¿Se puede mandar un aviso de esta cita? `since`: cuándo se agendó. `whenLabel`: la hora de la
 * cita en palabras (para el modelo). Si algo falla al leer, `on: true` (el resto de la puerta sigue).
 */
export const callStillOn = async (
  input: { appointmentId: string; conversationId: string; since: Date; whenLabel: string },
  deps: { run?: (prompt: string) => Promise<string> } = {}
): Promise<StillOn> => {
  try {
    const lines = await linesSince(input.conversationId, input.since);
    const verdict = chatCheckVerdict(lines, input.since);
    if (verdict === "unchanged") return { on: true, why: "el chat no cambió desde que se agendó" };
    if (verdict === "off") return { on: false, why: "la persona dijo en el chat que no puede o que la cambien" };

    const key = chatCheckKey(lines, input.since);
    const appt = await prisma.calendarAppointment.findUnique({
      where: { id: input.appointmentId },
      select: { chatCheckKey: true, chatCheckVerdict: true },
    });
    if (key && appt?.chatCheckKey === key && appt.chatCheckVerdict) {
      const on = appt.chatCheckVerdict === "en_pie" || appt.chatCheckVerdict === "no_claro";
      return { on, why: `ya revisado: ${appt.chatCheckVerdict}` };
    }
    const reviewed = await reviewWithModel(lines, input.whenLabel, deps.run);
    if (!reviewed) return { on: true, why: "no se pudo revisar con el modelo" };
    await prisma.calendarAppointment
      .update({ where: { id: input.appointmentId }, data: { chatCheckKey: key, chatCheckVerdict: reviewed.estado } })
      .catch(() => undefined);
    const on = reviewed.estado === "en_pie" || reviewed.estado === "no_claro";
    if (!on) console.info(`[cita] ${input.appointmentId} no se avisa: ${reviewed.estado} (${reviewed.motivo})`);
    return { on, why: `revisado: ${reviewed.estado}${reviewed.motivo ? ` — ${reviewed.motivo}` : ""}` };
  } catch (e) {
    console.warn("[cita] no se pudo leer el chat", e instanceof Error ? e.message : e);
    return { on: true, why: "no se pudo leer el chat" };
  }
};
