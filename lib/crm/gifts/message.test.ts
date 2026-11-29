import { describe, expect, test } from "bun:test";

import { giftFileKind, giftPageUrl, giftSmsText, isSafeGiftUrl, renderGiftMessage } from "./message";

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
