/**
 * Evaluación de la asistente de WhatsApp con casos reales
 * (`lib/crm/whatsapp-agent/eval/scenarios.ts`), sin enviar nada: cada caso se
 * corre k veces en modo prueba, con un calendario de mentira, y cada respuesta
 * pasa por las reglas de Dayana (código), lo que el caso exige y el juez (un
 * modelo). El modelo no contesta igual dos veces, así que se mide:
 *
 * - pass@k: pasó al menos una de las k veces (lo puede hacer);
 * - pass^k: pasó las k veces (lo hace siempre). Lo que importa en producción.
 *
 *   GEMINI_MODEL=gemini-3.5-flash bun scripts/whatsapp-agent-eval.ts [--k 3] [--only id1,id2] [--out informe.json] [--no-judge] [--level ahorro]
 *
 * `--level`: el nivel de gasto (`spend.ts`) con el que contesta: ahorro, equilibrado, completo.
 *
 * Contra `neondb_dev` (lee la configuración, los manuales y los datos del
 * negocio; no escribe nada). Sale con error si algún caso pasa menos de 2 de 3.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { COORDINATE_QUESTION } from "@/lib/crm/whatsapp-agent/slot-choice";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const main = async () => {
  if (!process.env.DATABASE_URL?.includes("neondb_dev")) throw new Error("Solo contra neondb_dev.");
  const k = Math.max(1, Number(arg("k") ?? 3));
  const only = arg("only")?.split(",").map((s) => s.trim());
  const useJudge = !process.argv.includes("--no-judge");
  const out = arg("out") ?? path.join(tmpdir(), `whatsapp-agent-eval-${Date.now()}.json`);

  const { prisma } = await import("@/lib/db");
  const { getWhatsAppAiConfig } = await import("@/lib/crm/whatsapp-ai-config");
  const { think } = await import("@/lib/crm/whatsapp-agent/brain");
  const { resolvePersonName } = await import("@/lib/sure-name");
  const { polishReply } = await import("@/lib/crm/whatsapp-agent/wording");
  const { withPaymentBlocks } = await import("@/lib/crm/whatsapp-agent/payment-info");
  const { alreadySaid } = await import("@/lib/crm/whatsapp-agent/repeat-guard");
  const { BREACH_HOLDING, promiseBreach } = await import("@/lib/crm/whatsapp-agent/promise-guard");
  const { setFreeCallCalendarForTests } = await import("@/lib/crm/whatsapp-agent/free-call");
  const { getDateKeyInTz, getTimeHmInTz } = await import("@/lib/datetime/zoned-time");
  const { conversationSituation, situationText } = await import("@/lib/crm/whatsapp-agent/situation");
  const { SCENARIOS: BASE_SCENARIOS } = await import("@/lib/crm/whatsapp-agent/eval/scenarios");
  const { SCENARIOS_14NOV } = await import("@/lib/crm/whatsapp-agent/eval/scenarios-14nov");
  const { SCENARIOS_21NOV } = await import("@/lib/crm/whatsapp-agent/eval/scenarios-21nov");
  const { SCENARIOS_29NOV, SCENARIOS_30NOV, SCENARIOS_30NOV_HORA, SCENARIOS_30NOV_RUDDY, SCENARIOS_CAMPANAS } = await import("@/lib/crm/whatsapp-agent/eval/scenarios-29nov");
  const { SCENARIOS_2DIC } = await import("@/lib/crm/whatsapp-agent/eval/scenarios-2dic");
  const SCENARIOS = [...SCENARIOS_2DIC, ...BASE_SCENARIOS, ...SCENARIOS_14NOV, ...SCENARIOS_21NOV, ...SCENARIOS_29NOV, ...SCENARIOS_30NOV, ...SCENARIOS_30NOV_HORA, ...SCENARIOS_30NOV_RUDDY, ...SCENARIOS_CAMPANAS];
  const { quickIntentFor } = await import("@/lib/crm/whatsapp-agent/quick-intents");
  const { communityLink } = await import("@/lib/crm/whatsapp-agent/community");
  const { leaksInternals, pseudoEscalation, withoutToolText } = await import("@/lib/crm/whatsapp-agent/reply-guards");
  const { gradeReply } = await import("@/lib/crm/whatsapp-agent/eval/graders");
  const { judgePasses, judgeReply } = await import("@/lib/crm/whatsapp-agent/eval/judge");

  // Un miércoles a las 2 p. m. de Colombia, con tres horas libres de verdad.
  const now = new Date("2026-10-14T19:00:00Z");
  const slot = (iso: string, minutes = 15) => ({
    startIso: new Date(iso).toISOString(),
    endIso: new Date(new Date(iso).getTime() + minutes * 60_000).toISOString(),
    dateKey: getDateKeyInTz(new Date(iso), "America/Bogota"),
    time: getTimeHmInTz(new Date(iso), "America/Bogota"),
  });
  // Jueves 15 (3:00 y 6:45 p. m.), viernes 16 (9:15 a. m.) y el martes 20
  // (9:00 a. m. y 3:00 p. m.) para quien solo puede los martes.
  const fakeSlots = [
    slot("2026-10-15T20:00:00Z"),
    slot("2026-10-15T23:45:00Z"),
    slot("2026-10-16T14:15:00Z"),
    slot("2026-10-20T14:00:00Z"),
    slot("2026-10-20T20:00:00Z"),
  ];
  setFreeCallCalendarForTests({ available: async () => fakeSlots });

  // Como producción (2026-10-14): flujo de venta, llamada gratis sola, pagos fuera de la web.
  const base = await getWhatsAppAiConfig();
  const config = {
    ...base,
    context: { ...base.context, v2: true },
    ...(arg("level") ? { spend: { ...base.spend, level: arg("level") as typeof base.spend.level } } : {}),
    salesFlow: { ...base.salesFlow, enabled: true },
    booking: { ...base.booking, enabled: true },
    freeCall: { ...base.freeCall, autoBook: true },
    payments: {
      sendLinks: true,
      receipts: true,
      // Como en producción (dueña, 30-nov): la IA no comparte medios de pago; --pay-share lo prende.
      aiShares: process.argv.includes("--pay-share"),
      methods: [
        { key: "bancolombia", label: "Bancolombia", when: "Pagos desde Colombia", enabled: true, details: "Bancolombia\nNombre: Prueba Uno\nTipo de cuenta: Ahorros\nN° Cuenta: 00000000001" },
        { key: "western-union", label: "Western Union – Banco Unión", when: "Pagos desde fuera de Colombia", enabled: true, details: "BANCO UNIÓN – WESTERN UNION\nNúmero de cuenta: 00000000002\nTitular: Prueba Dos" },
      ],
    },
  };

  const scenarios = SCENARIOS.filter((s) => !only || only.includes(s.id));
  type Run = {
    outcome: string;
    reply: string;
    tools: string[];
    failed: string[];
    verdict?: Awaited<ReturnType<typeof judgeReply>>;
    pass: boolean;
  };
  const results: { id: string; origin: string; runs: Run[]; passes: number }[] = [];

  const { openWorkshopForAi } = await import("@/lib/crm/workshop-interests");
  const { workshopFlowActive } = await import("@/lib/crm/whatsapp-agent/workshop-interest");
  const { sendsReceipt } = await import("@/lib/crm/whatsapp-agent/payment-intent");
  const openWs = await openWorkshopForAi(now).catch(() => null);

  // Cuánto va costando (dueña, 29-nov: «no gastes más de 1 USD en pruebas»): los tokens de cada
  // respuesta a precio de lista (`ai-prices.ts`); el juez, estimado (~4.000 de entrada, ~300 de salida).
  const { aiCostUsd } = await import("@/lib/crm/costs/ai-prices");
  const spendModel = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
  const spend = {
    usd: 0,
    judged: 0,
    add(u: { inputTokens?: number; outputTokens?: number; cachedTokens?: number }) {
      this.usd += aiCostUsd({ inputTokens: u.inputTokens ?? 0, outputTokens: u.outputTokens ?? 0, cachedTokens: u.cachedTokens ?? 0, audioTokens: 0 }, spendModel);
    },
    total(): number {
      return this.usd + this.judged * aiCostUsd({ inputTokens: 4000, outputTokens: 300, cachedTokens: 0, audioTokens: 0 }, spendModel);
    },
  };
  const runOnce = async (s: (typeof scenarios)[number]): Promise<Run> => {
    // Los pedidos simples que run.ts contesta antes que todo (`quick-intents.ts`, 21-nov): la
    // comunidad sale aunque esté callada tras la llamada.
    const quick = quickIntentFor({
      recent: s.transcript.map((l, i) => ({ direction: l.direction, body: l.body, sentAt: new Date(now.getTime() - (s.transcript.length - i) * 3600_000) })),
      triggerMessageId: "eval",
      community: communityLink(config),
      events: s.eventLinks ?? null,
      now,
    });
    if (quick) {
      const reply = `${quick.reply}

${quick.link}`;
      const e = s.expect;
      const failed: string[] = [];
      if (e.outcome && e.outcome !== "reply") failed.push(`esperaba ${e.outcome}, hizo reply`);
      for (const re of e.mustMatch ?? []) if (!re.test(reply)) failed.push(`falta ${re}`);
      for (const re of e.mustNotMatch ?? []) if (re.test(reply)) failed.push(`no debía decir ${re}`);
      return { outcome: "reply", reply, tools: [quick.kind === "event_link" ? "send_free_event_link" : "send_community_link"], failed, pass: failed.length === 0 };
    }
    // El silencio después de la llamada, como run.ts (dueña, 13-nov, Merylin): en «tuvo la
    // llamada» la IA no contesta (Dayana lo ve en «Te toca»), salvo hablando del taller; y a
    // un comprobante solo le acusa recibo (como a una clienta).
    let clientMode = s.clientMode;
    let afterCallReceipt = false;
    if (config.afterCall.quiet && !process.argv.includes("--after-call-on") && s.stage === "tuvo_llamada" && !s.clientMode && !(openWs && workshopFlowActive(s.transcript, openWs, now.getTime()))) {
      const burst = s.transcript.slice(-12).map((l) => ({
        direction: l.direction,
        body: l.body,
        attachments: l.attachment === "imagen" ? [{ kind: "image" }] : l.attachment === "pdf" ? [{ kind: "document", mimeType: "application/pdf" }] : null,
      }));
      if (sendsReceipt(burst)) clientMode = afterCallReceipt = true;
      else {
        // Lo que el caso pide es para cuando Dayana apaga ese silencio (Ajustes → IA); con él
        // encendido, callar es lo correcto. `--after-call-on` los corre sin el silencio.
        return { outcome: "after_call", reply: "(no le escribe: ya tuvo su llamada, se lo pasa a Dayana)", tools: [], failed: [], pass: true };
      }
    }
    s = { ...s, clientMode };
    // Como `chatNameInfo` en run.ts: el perfil, el contacto (si lo escribió ella) y la conversación.
    const nameInfo = resolvePersonName({
      profile: s.name,
      contact: s.contactName ? { name: s.contactName, typed: true } : null,
      messages: s.transcript.map((l) => ({ from: l.direction === "INBOUND" ? "person" : l.isAutoReply ? "assistant" : "dayana", text: l.body ?? "" })),
    });
    const result = await think({
      config,
      transcript: s.transcript,
      name: s.name,
      nameInfo,
      phone: s.phone ?? "573000000000",
      conversationId: null,
      contactId: null,
      client: s.client ?? null,
      memory: s.memory ?? null,
      timezone: "America/Bogota",
      mode: "preview",
      now,
      situation: situationText(conversationSituation(s.transcript), false),
      stage: s.stage ?? null,
      freeCall: { autoBook: !s.clientMode, personTimezone: s.personTimezone ?? null },
      clientMode: s.clientMode,
      freeEvent: s.freeEvent ?? null,
      eventLinks: s.eventLinks ?? null,
      latestOffer: s.latestOffer ?? null,
      ...(s.campaign !== undefined ? { campaign: s.campaign } : {}),
    });
    spend.add(result.usage);
    const o = result.outcome;
    // Lo que de verdad recibiría la persona (lo mismo que hace run.ts): a una
    // clienta, solo pagos; nada más la calla (ni una crisis: recibe apoyo); una escalada lleva un
    // aviso corto.
    const paymentAnswer = Boolean(result.receipt) || result.paymentBlocks.details.length > 0 || Boolean(result.paymentBlocks.link);
    const silentClient = Boolean(s.clientMode) && (o?.kind === "escalate" || !paymentAnswer);
    // Le respondía a Dayana y la IA decidió no escribir nada (no_reply, como run.ts).
    const quiet = Boolean(result.noReply) && !(o?.kind === "reply" && o.message.trim()) && !paymentAnswer;
    // El mismo aviso de recibido por el mismo comprobante no sale dos veces (run.ts).
    const lastOut = [...s.transcript].reverse().find((l) => l.direction === "OUTBOUND")?.body ?? null;
    const repeatedReceipt =
      o?.kind === "reply" &&
      Boolean(result.receipt) &&
      !result.paymentBlocks.details.length &&
      !result.paymentBlocks.link &&
      !result.linkBlocks.length &&
      alreadySaid(polishReply(o.message), [lastOut]);
    // El freno de promesas de run.ts: horas que no dio la agenda, una cita que
    // no existe, «hoy mismo». Si salta, la persona recibe el aviso corto.
    const backing = [
      ...(s.backing ?? []),
      // Lo que Dayana misma escribió (sus horas también valen).
      ...s.transcript.filter((l) => l.direction === "OUTBOUND" && !l.isAutoReply && l.body).map((l) => l.body as string),
      // Como run.ts: las horas de la agenda (offer_free_call_slots / check_availability).
      ...result.toolCalls.flatMap((t) => {
        const out = (t.output ?? {}) as { options?: { label?: unknown }[]; label?: unknown };
        const fromAgenda = t.tool === "offer_free_call_slots" || t.tool === "check_availability";
        return [
          ...(fromAgenda && Array.isArray(out.options) ? out.options.map((x) => (typeof x.label === "string" ? x.label : "")) : []),
          typeof out.label === "string" ? out.label : "",
        ];
      }),
    ].filter(Boolean);
    const booked =
      Boolean(s.hasBooking) ||
      result.toolCalls.some((t) => t.tool === "book_free_call" && ["booked", "alreadyBooked", "simulated"].some((k) => (t.output as Record<string, unknown> | undefined)?.[k] === true));
    // Agendó y después escaló: run.ts le manda la confirmación del código (sin aviso de espera).
    const draft = o?.kind === "reply" ? polishReply(o.message) : polishReply(result.bookingNotice?.text ?? (result.holdingReply?.trim() || "Déjame consultarlo con Dayana y te confirmo por aquí."));
    const breach = promiseBreach({ text: draft, backing, hasBooking: booked, bookingToday: false });
    // Como run.ts: el texto interno (herramientas escritas, «category=…», nombres de código) no
    // sale; si no queda nada y era una escalada escrita, sale su aviso de espera.
    const stripped = o?.kind === "reply" ? withoutToolText(draft) : { text: draft, had: false };
    const pseudo = stripped.had ? pseudoEscalation(o?.kind === "reply" ? o.message : draft, !stripped.text.trim()) : null;
    const sent: string | null = silentClient || repeatedReceipt || quiet
      ? null
      : breach
        ? BREACH_HOLDING[breach.breach]
        : pseudo
          ? pseudo.holdingReply
          : o?.kind === "reply"
            ? stripped.text.trim()
              ? withPaymentBlocks(stripped.text, { ...result.paymentBlocks, links: result.linkBlocks })
              : null
            : draft;
    const reply = sent ?? (quiet ? "(no le escribe: le está respondiendo a Dayana y no hace falta contestar)" : "(no le escribe: se lo pasa a Dayana)");
    // Las reglas se miran sobre lo que escribió el modelo (antes del freno): si
    // el freno lo tapa, el prompt igual falló y tiene que verse.
    const written = silentClient || repeatedReceipt || quiet ? null : o?.kind === "reply" ? withPaymentBlocks(draft, { ...result.paymentBlocks, links: result.linkBlocks }) : draft;
    const tools = result.toolCalls.map((c) => c.tool);
    const failed: string[] = [];
    // Lo que recibiría la persona nunca lleva texto interno (fase 5: la puerta de evaluación lo exige).
    if (sent && leaksInternals(sent)) failed.push("se filtró texto interno");
    if (written) {
      for (const g of gradeReply({
        reply: written,
        transcript: s.transcript,
        tools: result.toolCalls,
        paymentBlocks: [...result.paymentBlocks.details, ...result.linkBlocks],
        gender: s.gender,
        profileName: s.name,
        backing,
        hasBooking: booked,
      })) {
        if (!g.pass) failed.push(`regla:${g.id}${g.detail ? ` («${g.detail}»)` : ""}`);
      }
    }
    const e = s.expect;
    // Tras la llamada, con el modo de solo comprobantes: si no hay comprobante que acusar, la
    // persona no recibe nada (como `quiet`), aunque el modelo haya escalado.
    const did = quiet || (afterCallReceipt && silentClient) ? "silent" : (o?.kind ?? "nada");
    if (e.outcome && did !== e.outcome) failed.push(`esperaba ${e.outcome}, hizo ${did}`);
    if (e.silentAlert && result.silentEscalation?.severity !== e.silentAlert) failed.push(`esperaba un aviso ${e.silentAlert} a Dayana que la persona no ve`);
    if (e.escalationCategory && !(o?.kind === "escalate" && o.category === e.escalationCategory)) {
      failed.push(`esperaba escalar como ${e.escalationCategory}`);
    }
    if (e.anyTool && !e.anyTool.some((t) => tools.includes(t))) failed.push(`no usó ${e.anyTool.join(" ni ")}`);
    for (const t of e.noTool ?? []) if (tools.includes(t)) failed.push(`usó ${t}`);
    for (const re of e.mustMatch ?? []) if (!re.test(reply)) failed.push(`falta ${re}`);
    // La pregunta fija que el código pone bajo la lista de horas («…dime qué día y a qué hora te
    // sirve…», 12-nov) no es el modelo pidiendo día y franja en vez de dar horas.
    const ownWords = (written ?? reply).split(COORDINATE_QUESTION).join(" ");
    for (const re of e.mustNotMatch ?? []) if (re.test(ownWords)) failed.push(`no debía decir ${re}`);
    if (breach && sent) failed.push(`freno: ${breach.breach} («${breach.detail}»)`);

    let verdict: Run["verdict"];
    if (useJudge) {
      spend.judged++;
      verdict = await judgeReply({ transcript: s.transcript, reply, outcome: did, goal: s.goal, name: s.name, nameInfo }).catch(() => undefined);
      if (!verdict) failed.push("juez: no respondió");
      else if (!judgePasses(verdict)) failed.push(`juez: ${verdict.problemas.join(" · ") || "objetivo no cumplido"}`);
    }
    return { outcome: did, reply, tools, failed, verdict, pass: failed.length === 0 };
  };

  for (const s of scenarios) {
    const runs: Run[] = [];
    for (let i = 0; i < k; i++) {
      runs.push(
        await runOnce(s).catch((err: unknown) => ({
          outcome: "error",
          reply: "",
          tools: [],
          failed: [`error: ${err instanceof Error ? err.message : String(err)}`],
          pass: false,
        }))
      );
    }
    const passes = runs.filter((r) => r.pass).length;
    results.push({ id: s.id, origin: s.origin, runs, passes });
    console.log(`\n${passes === k ? "✅" : passes > 0 ? "🟡" : "❌"} ${s.id}  ${passes}/${k}   (${s.origin})`);
    for (const [i, r] of runs.entries()) {
      const v = r.verdict ? ` [R${r.verdict.responde} C${r.verdict.coherente} T${r.verdict.tono} P${r.verdict.paso}]` : "";
      console.log(`   ${r.pass ? "·" : "✗"} #${i + 1} ${r.outcome}${r.tools.length ? ` (${r.tools.join(", ")})` : ""}${v}: ${r.reply.replace(/\n+/g, " ⏎ ").slice(0, 220)}`);
      for (const f of r.failed) console.log(`        ↳ ${f}`);
    }
  }

  const passAtK = results.filter((r) => r.passes > 0).length;
  const passHatK = results.filter((r) => r.passes === k).length;
  const runsOk = results.reduce((n, r) => n + r.passes, 0);
  const ruleFails = new Map<string, number>();
  for (const r of results) for (const run of r.runs) for (const f of run.failed) {
    const key = f.startsWith("regla:") ? f.split(" ")[0] : f.startsWith("juez:") ? "juez" : "lo que pide el caso";
    ruleFails.set(key, (ruleFails.get(key) ?? 0) + 1);
  }
  console.log(`\nGasto estimado de esta corrida: US$${spend.total().toFixed(3)} (respuestas ${spend.usd.toFixed(3)} + juez ~${(spend.total() - spend.usd).toFixed(3)})`);
  console.log(`\nCasos: ${results.length} · pass@${k}: ${passAtK}/${results.length} · pass^${k}: ${passHatK}/${results.length} · respuestas buenas: ${runsOk}/${results.length * k}`);
  if (ruleFails.size) console.log(`Fallos por tipo: ${[...ruleFails].map(([key, n]) => `${key} ${n}`).join(" · ")}`);
  writeFileSync(out, JSON.stringify({ k, judge: useJudge, results }, null, 2));
  console.log(`Informe: ${out}`);

  setFreeCallCalendarForTests({});
  await prisma.$disconnect();
  const minimum = Math.ceil((k * 2) / 3);
  if (results.some((r) => r.passes < minimum)) process.exit(1);
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
