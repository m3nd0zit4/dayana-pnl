import { describe, expect, test } from "bun:test";

import { GIFT_SKIP_LABEL, isRealPhone, mergeTags, planDeliveries, reachability, summarizeUnreachable, type ReachFacts } from "./audience-rules";
import type { GiftAudiencePerson, GiftTag } from "./types";

const facts = (over: Partial<ReachFacts> = {}): ReachFacts => ({
  phoneE164: "+573001112233",
  email: "a@b.co",
  notifyWhatsapp: true,
  notifyEmail: true,
  notifySms: true,
  ignoredNumber: false,
  blockedNumber: false,
  personalChat: false,
  smsReady: true,
  ...over,
});

const person = (id: string, over: Partial<ReachFacts> = {}, tags: GiftTag[] = []): GiftAudiencePerson => ({
  contactId: id,
  name: id,
  email: null,
  phoneE164: null,
  tags,
  reach: reachability(facts(over)),
  whatsappWindowOpen: false,
});

describe("reachability", () => {
  test("todo bien: los tres canales", () => {
    expect(reachability(facts())).toEqual({ whatsapp: { ok: true }, email: { ok: true }, sms: { ok: true } });
  });

  test("los marcadores de teléfono no son reales", () => {
    for (const p of ["+pending:abc", "+nophone123", "+google-1", "+signup9", "", null, "+57300"]) {
      expect(isRealPhone(p)).toBe(false);
      const r = reachability(facts({ phoneE164: p }));
      expect(r.whatsapp).toEqual({ ok: false, reason: "no_phone" });
      expect(r.sms).toEqual({ ok: false, reason: "no_phone" });
      expect(r.email.ok).toBe(true);
    }
    expect(isRealPhone("+573001112233")).toBe(true);
  });

  test("sin correo y correo apagado", () => {
    expect(reachability(facts({ email: null })).email).toEqual({ ok: false, reason: "no_email" });
    expect(reachability(facts({ email: "  " })).email).toEqual({ ok: false, reason: "no_email" });
    expect(reachability(facts({ notifyEmail: false })).email).toEqual({ ok: false, reason: "opted_out" });
  });

  test("orden de motivos de WhatsApp", () => {
    const all = { notifyWhatsapp: false, blockedNumber: true, ignoredNumber: true, personalChat: true };
    expect(reachability(facts({ ...all, phoneE164: null })).whatsapp).toEqual({ ok: false, reason: "no_phone" });
    expect(reachability(facts(all)).whatsapp).toEqual({ ok: false, reason: "opted_out" });
    expect(reachability(facts({ ...all, notifyWhatsapp: true })).whatsapp).toEqual({ ok: false, reason: "blocked_number" });
    expect(reachability(facts({ ...all, notifyWhatsapp: true, blockedNumber: false })).whatsapp).toEqual({ ok: false, reason: "ignored_number" });
    expect(reachability(facts({ personalChat: true })).whatsapp).toEqual({ ok: false, reason: "personal_chat" });
  });

  test("SMS: apagado y sin configurar", () => {
    expect(reachability(facts({ notifySms: false })).sms).toEqual({ ok: false, reason: "opted_out" });
    expect(reachability(facts({ smsReady: false })).sms).toEqual({ ok: false, reason: "sms_not_ready" });
  });
});

describe("planDeliveries", () => {
  const ana = person("ana");
  const solo = person("solo", { phoneE164: null, notifySms: true });
  const bloq = person("bloq", { blockedNumber: true });
  const nada = person("nada", { phoneE164: null, email: null });

  test("first: el primer canal alcanzable en orden de prioridad, sin importar el orden pedido", () => {
    const plan = planDeliveries([ana, solo, bloq, nada], ["sms", "email", "whatsapp"], "first");
    expect(plan.map((d) => [d.contactId, d.channel])).toEqual([
      ["ana", "whatsapp"],
      ["solo", "email"],
      ["bloq", "email"],
    ]);
  });

  test("first con solo SMS elegido", () => {
    expect(planDeliveries([ana, nada], ["sms"], "first").map((d) => [d.contactId, d.channel])).toEqual([["ana", "sms"]]);
  });

  test("all: cada canal elegido que alcance", () => {
    const plan = planDeliveries([ana, bloq], ["whatsapp", "email"], "all");
    expect(plan.map((d) => `${d.contactId}:${d.channel}`)).toEqual(["ana:whatsapp", "ana:email", "bloq:email"]);
  });

  test("las entregas llevan las etiquetas", () => {
    const tag: GiftTag = { source: "magnet", id: "m1", label: "Guía", at: "2026-11-01T00:00:00.000Z" };
    expect(planDeliveries([person("t", {}, [tag])], ["email"], "first")[0]!.tags).toEqual([tag]);
  });
});

describe("mergeTags", () => {
  const t = (source: GiftTag["source"], id: string | undefined, at: string, label = "x"): GiftTag => ({ source, id, label, at });

  test("dedupe mismo origen e id (gana el más nuevo) y ordena de más nuevo a más viejo", () => {
    const m = mergeTags([
      { contactId: "a", tag: t("workshop", "w1", "2026-11-01T00:00:00.000Z", "viejo") },
      { contactId: "a", tag: t("workshop", "w1", "2026-11-10T00:00:00.000Z", "nuevo") },
      { contactId: "a", tag: t("diagnostic", undefined, "2026-11-05T00:00:00.000Z") },
      { contactId: "a", tag: t("workshop", "w2", "2026-10-01T00:00:00.000Z") },
      { contactId: "b", tag: t("magnet", "m", "2026-11-02T00:00:00.000Z") },
    ]);
    const a = m.get("a")!;
    expect(a.map((x) => `${x.source}:${x.id ?? ""}`)).toEqual(["workshop:w1", "diagnostic:", "workshop:w2"]);
    expect(a[0]!.label).toBe("nuevo");
    expect(m.get("b")!.length).toBe(1);
  });
});

describe("summarizeUnreachable", () => {
  const people = [
    person("ok"),
    person("sin1", { phoneE164: null, email: null }),
    person("sin2", { phoneE164: null, email: null }),
    person("bloq", { blockedNumber: true, email: null, notifySms: false }),
    person("bye", { notifyWhatsapp: false, notifyEmail: false, notifySms: false }),
  ];

  test("cuenta por el motivo del primer canal elegido, de mayor a menor", () => {
    expect(summarizeUnreachable(people, ["whatsapp", "email"])).toEqual([
      { reason: "no_phone", label: "Sin teléfono", count: 2 },
      { reason: "opted_out", label: "No quiere recibir mensajes", count: 1 },
      { reason: "blocked_number", label: "Número bloqueado", count: 1 },
    ]);
  });

  test("solo correo: el motivo es del correo", () => {
    const r = summarizeUnreachable(people, ["email"]);
    expect(r.find((x) => x.reason === "no_email")?.count).toBe(3);
    expect(r.find((x) => x.reason === "opted_out")?.count).toBe(1);
  });

  test("quien alcanza por otro canal elegido no cuenta; sin canales, nada", () => {
    expect(summarizeUnreachable([person("ok")], ["sms"])).toEqual([]);
    expect(summarizeUnreachable(people, [])).toEqual([]);
  });

  test("etiquetas en español", () => {
    expect(GIFT_SKIP_LABEL.already_received).toBe("Ya lo recibió");
    expect(GIFT_SKIP_LABEL.personal_chat).toBe("Chat personal o del equipo");
  });
});
