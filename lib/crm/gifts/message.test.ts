import { describe, expect, test } from "bun:test";

import { giftFileKind, giftPageUrl, giftSmsText, isSafeGiftUrl, renderGiftMessage, withoutGreeting } from "./message";

describe("renderGiftMessage", () => {
  test("con nombre", () => {
    expect(renderGiftMessage("Hola {nombre}, esto es para ti.", "Ana")).toBe("Hola Ana, esto es para ti.");
  });
  test("sin nombre", () => {
    expect(renderGiftMessage("Hola {nombre}, esto es para ti.", null)).toBe("Hola, esto es para ti.");
    expect(renderGiftMessage("¡Hola {nombre}! Un regalo.", null)).toBe("¡Hola! Un regalo.");
    expect(renderGiftMessage("Un regalo para ti, {nombre}.", null)).toBe("Un regalo para ti.");
    expect(renderGiftMessage("Gracias {nombre} por venir", null)).toBe("Gracias por venir");
  });
});

describe("giftPageUrl", () => {
  test("usa el sitio sin barra final", () => {
    const prev = process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = "https://ejemplo.com/";
    expect(giftPageUrl("tok")).toBe("https://ejemplo.com/regalo/tok");
    delete process.env.NEXT_PUBLIC_SITE_URL;
    expect(giftPageUrl("tok")).toBe("https://www.dayanabeltran.com/regalo/tok");
    if (prev !== undefined) process.env.NEXT_PUBLIC_SITE_URL = prev;
  });
});

describe("giftSmsText", () => {
  const url = "https://www.dayanabeltran.com/regalo/1.cmabcdefghijklmnopqrstuvw.cmabcdefghijklmnopqrstuvw.abcdefghijklmnop";
  test("caso normal, sin tildes", () => {
    const short = "https://dayanabeltran.com/regalo/1.a.b.c";
    const t = giftSmsText({ name: "María", title: "Grabación del taller", url: short });
    expect(t).toBe(`Hola Maria, Dayana te envio un regalo: Grabacion del taller. Miralo aqui: ${short}`);
    expect(t.length).toBeLessThanOrEqual(160);
    expect(/^[\x20-\x7e]*$/.test(t)).toBe(true);
  });
  test("título largo se acorta y nunca pasa de 160", () => {
    const t = giftSmsText({ name: "Ana", title: "x".repeat(300), url });
    expect(t.length).toBeLessThanOrEqual(160);
    expect(t.endsWith(url)).toBe(true);
  });
  test("sin nombre", () => {
    expect(giftSmsText({ name: null, title: "Audio", url }).startsWith("Dayana te envio un regalo: Audio.")).toBe(true);
  });
  test("nombre largo se descarta", () => {
    const t = giftSmsText({ name: "N".repeat(120), title: "Audio de bienvenida", url });
    expect(t.length).toBeLessThanOrEqual(160);
    expect(t.endsWith(url)).toBe(true);
  });
});

describe("isSafeGiftUrl", () => {
  test("solo https con host", () => {
    expect(isSafeGiftUrl("https://drive.google.com/x")).toBe(true);
    expect(isSafeGiftUrl("http://drive.google.com/x")).toBe(false);
    expect(isSafeGiftUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeGiftUrl("https://localhost/x")).toBe(false);
    expect(isSafeGiftUrl("https://u:p@a.com/")).toBe(false);
    expect(isSafeGiftUrl("nada")).toBe(false);
  });
});

describe("giftFileKind", () => {
  test("clasifica", () => {
    expect(giftFileKind("image/png")).toBe("image");
    expect(giftFileKind("video/mp4")).toBe("video");
    expect(giftFileKind("audio/mpeg")).toBe("audio");
    expect(giftFileKind("application/pdf")).toBe("document");
    expect(giftFileKind("application/zip")).toBeNull();
    expect(giftFileKind("text/html")).toBeNull();
  });
});

describe("campañas (30-nov)", () => {
  test("solo WhatsApp y sin quien se dio de baja", async () => {
    const { channelsFor, withCampaignRule } = await import("./send");
    expect(channelsFor("campana", ["whatsapp", "email", "sms"])).toEqual(["whatsapp"]);
    expect(channelsFor("regalo", ["email", "whatsapp"])).toEqual(["whatsapp", "email"]);
    const person = {
      contactId: "c1",
      name: "Ana",
      email: null,
      phoneE164: "+573001112233",
      tags: [],
      reach: { whatsapp: { ok: true as const }, email: { ok: false as const, reason: "no_email" as const }, sms: { ok: false as const, reason: "sms_not_ready" as const } },
      whatsappWindowOpen: false,
      marketingOptOut: true,
    };
    expect(withCampaignRule([person], "campana")[0].reach.whatsapp).toEqual({ ok: false, reason: "marketing_opt_out" });
    expect(withCampaignRule([person], "regalo")[0].reach.whatsapp.ok).toBe(true);
  });
  test("la variable de la plantilla va en una línea", async () => {
    const { templateLine } = await import("./channels");
    expect(templateLine("Hola Ana,\n\nla promoción vence pronto.\t¿Agendamos?")).toBe("Hola Ana, la promoción vence pronto. ¿Agendamos?");
  });
});

describe("withoutGreeting", () => {
  test("quita el saludo con nombre y coma", () => {
    expect(withoutGreeting("Hola Ana, tenemos una promoción.")).toBe("tenemos una promoción.");
    expect(withoutGreeting("Hola Ana María, ¿cómo estás?")).toBe("¿cómo estás?");
    expect(withoutGreeting("Buenos días, hoy es el día.")).toBe("hoy es el día.");
    expect(withoutGreeting("¡Hola Ana! Te cuento algo.")).toBe("Te cuento algo.");
  });
  test("saludo seguido de un emoji", () => {
    expect(withoutGreeting("Hola Ana 🙏 Hoy es el último día de Black Friday: tu proceso.")).toBe(
      "Hoy es el último día de Black Friday: tu proceso."
    );
  });
  test("sin saludo claro, igual", () => {
    expect(withoutGreeting("Tenemos una promoción especial.")).toBe("Tenemos una promoción especial.");
    expect(withoutGreeting("Hola hoy es el último día de la promoción especial")).toBe(
      "Hola hoy es el último día de la promoción especial"
    );
    expect(withoutGreeting("Hola")).toBe("Hola");
  });
});
