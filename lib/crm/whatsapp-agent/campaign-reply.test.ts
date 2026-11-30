import { describe, expect, test } from "bun:test";

import {
  campaignAnswer,
  campaignHandoffReply,
  campaignPromptLine,
  campaignReplyTo,
  CAMPAIGN_OPT_OUT_REPLY,
  CAMPAIGN_PRICE_REPLY,
  mentionsPrice,
} from "./campaign-reply";

const now = new Date("2026-12-01T15:00:00Z");
const h = (hours: number) => new Date(now.getTime() - hours * 3600_000);

describe("¿responde a una campaña?", () => {
  test("el último mensaje `campana:` con una respuesta después", () => {
    const lines = [
      { direction: "OUTBOUND", source: "campana:abc", sentAt: h(20) },
      { direction: "INBOUND", source: null, sentAt: h(1) },
    ];
    expect(campaignReplyTo(lines, now)).toEqual({ sendId: "abc", sentAt: h(20) });
  });
  test("sin respuesta todavía, de hace más de 7 días, o sin campaña: no", () => {
    expect(campaignReplyTo([{ direction: "OUTBOUND", source: "campana:abc", sentAt: h(2) }], now)).toBeNull();
    expect(
      campaignReplyTo(
        [
          { direction: "OUTBOUND", source: "campana:abc", sentAt: h(8 * 24) },
          { direction: "INBOUND", source: null, sentAt: h(1) },
        ],
        now
      )
    ).toBeNull();
    expect(campaignReplyTo([{ direction: "OUTBOUND", source: "bulk:x", sentAt: h(2) }, { direction: "INBOUND", sentAt: h(1) }], now)).toBeNull();
  });
  test("la respuesta de la asistente después no la corta (sigue siendo la campaña)", () => {
    const lines = [
      { direction: "OUTBOUND", source: "campana:abc", sentAt: h(20) },
      { direction: "INBOUND", source: null, sentAt: h(3) },
      { direction: "OUTBOUND", source: null, sentAt: h(2) },
      { direction: "INBOUND", source: null, sentAt: h(1) },
    ];
    expect(campaignReplyTo(lines, now)?.sendId).toBe("abc");
  });
});

describe("¿qué contestó?", () => {
  test("los botones", () => {
    expect(campaignAnswer(["Agendar llamada"])).toBe("agendar");
    expect(campaignAnswer(["Tengo una duda"])).toBe("duda");
    expect(campaignAnswer(["No me interesa"])).toBe("baja");
  });
  test("lo que escriben", () => {
    expect(campaignAnswer(["Sí"])).toBe("agendar");
    expect(campaignAnswer(["me interesa!"])).toBe("agendar");
    expect(campaignAnswer(["cuánto cuesta con el descuento?"])).toBe("precio");
    expect(campaignAnswer(["quiero pagar ya, mándame el link de pago"])).toBe("pagar");
    expect(campaignAnswer(["¿Las sesiones son virtuales?"])).toBe("duda");
    expect(campaignAnswer(["no me interesa el precio, gracias"])).toBe("baja");
    expect(campaignAnswer(["no quiero recibir más mensajes"])).toBe("baja");
    expect(campaignAnswer(["Hola"])).toBe("otro");
  });
});

describe("los textos", () => {
  test("nunca un valor; siempre la llamada o Dayana", () => {
    for (const t of [CAMPAIGN_OPT_OUT_REPLY, CAMPAIGN_PRICE_REPLY, campaignHandoffReply("agendar"), campaignHandoffReply("duda")]) {
      expect(mentionsPrice(t)).toBe(false);
      expect(t).not.toMatch(/escuch/i);
    }
    expect(CAMPAIGN_PRICE_REPLY).toContain("llamada gratis de 15 minutos");
    expect(campaignHandoffReply("duda")).toContain("Dayana");
  });
  test("detecta valores y porcentajes", () => {
    expect(mentionsPrice("tienes 50% de descuento")).toBe(true);
    expect(mentionsPrice("queda en 190.000")).toBe(true);
    expect(mentionsPrice("son $60")).toBe(true);
    expect(mentionsPrice("una llamada de 15 minutos")).toBe(false);
  });
  test("la línea del prompt: la oferta, el vencimiento y que pase a Dayana lo que no sepa", () => {
    const c = { sendId: "abc", title: "Black Friday", offer: "Promoción en las sesiones 1 a 1", endsAt: new Date("2026-12-02T04:59:59Z") };
    const line = campaignPromptLine(c, now);
    expect(line).toContain("Black Friday");
    expect(line).toContain("Promoción en las sesiones 1 a 1");
    expect(line).toContain("vale hasta");
    expect(line).toContain("escala");
    expect(campaignPromptLine(c, new Date("2026-12-05T12:00:00Z"))).toContain("ya venció");
  });
});
