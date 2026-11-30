import { describe, expect, test } from "bun:test";

import { COMMUNITY_REPLY } from "./community";
import { quickIntentFor, type QuickLine } from "./quick-intents";

const LINK = "https://chat.whatsapp.com/TEST";
const now = new Date("2026-11-21T20:00:00Z");
const at = (min: number) => new Date(now.getTime() - min * 60_000);
const inb = (body: string, min: number): QuickLine => ({ direction: "INBOUND", body, sentAt: at(min) });
const out = (body: string, min: number): QuickLine => ({ direction: "OUTBOUND", body, sentAt: at(min) });
const run = (recent: QuickLine[], community: string | null = LINK) => quickIntentFor({ recent, triggerMessageId: "w", community, now });

describe("quickIntentFor: entrar a la comunidad (dueña, 21-nov)", () => {
  test("Naty, después de su llamada: el enlace, sin importar el resto", () => {
    const i = run([out("Dayana te llama en 5 minutos", 600), inb("Me podrían agregar ala comunidad por favor.", 1)]);
    expect(i).toEqual({ kind: "community", reply: COMMUNITY_REPLY, link: LINK, rest: null });
  });

  test("Leidy pidió también los costos: el enlace y Dayana ve lo demás", () => {
    const i = run([inb("Buenas tardes por favor me puedes unir al grupo y enviarme todos los costos 🙏 es que no recuerdo bien", 1)]);
    expect(i?.link).toBe(LINK);
    expect(i?.rest).toContain("costos");
  });

  test("ya se lo mandaron hace poco, o alguien ya contestó: nada", () => {
    expect(run([out(`Aquí está ${LINK}`, 5), inb("Agrégame a la comunidad", 1)])).toBeNull();
    expect(run([inb("Agrégame a la comunidad", 3), out("Claro, ya te agrego", 1)])).toBeNull();
  });

  test("un enlace viejo no impide mandarlo otra vez", () => {
    expect(run([out(`Aquí está ${LINK}`, 600), inb("No me deja entrar a la comunidad", 1)])?.link).toBe(LINK);
  });

  test("sin comunidad configurada o sin pedido: nada", () => {
    expect(run([inb("Agrégame a la comunidad", 1)], null)).toBeNull();
    expect(run([inb("¿Cuánto cuesta la terapia?", 1)])).toBeNull();
    expect(run([inb("Ya pagué el curso, ¿me agregan al grupo?", 1)])).toBeNull();
  });
});

describe("quickIntentFor: el enlace del evento gratuito (dueña, 29-nov)", () => {
  // El día del webinar, 1:30 p. m. en Colombia (después de que el CRM lo cerró).
  const day = new Date("2026-11-29T18:31:00Z");
  const events = {
    timezone: "America/Bogota",
    registeredIds: [],
    events: [
      {
        id: "w29",
        eventLabel: "Webinar Gratuito",
        headline: "Webinar Gratuito",
        status: "COMPLETED",
        startsAt: new Date("2026-11-29T13:30:00Z"),
        startsAtHasTime: true,
        endedAt: new Date("2026-11-29T16:45:00Z"),
        meetUrl: "https://meet.google.com/gvg-pkpo-pnc",
        registerUrl: "https://www.dayanabeltran.com/eventos-gratuitos/webinar-gratuito-2026-11-29",
      },
    ],
  };
  const ev = (recent: QuickLine[], community: string | null = LINK) =>
    quickIntentFor({ recent, triggerMessageId: "w", community, events, now: day });
  const msg = (min: number, direction: string, body: string): QuickLine => ({ direction, body, sentAt: new Date(day.getTime() - min * 60_000) });

  test("«Mándame el link» el día del evento: el Meet", () => {
    const r = ev([msg(1, "INBOUND", "Hola, por favor me envía el link")]);
    expect(r?.kind).toBe("event_link");
    expect(r?.link).toBe("https://meet.google.com/gvg-pkpo-pnc");
  });

  test("la comunidad sigue primero", () => {
    expect(ev([msg(1, "INBOUND", "me pasas el link de la comunidad")])?.kind).toBe("community");
  });

  test("ya se lo mandaron hace 2 minutos: no otra vez; hace 20, sí («no me deja entrar»)", () => {
    expect(ev([msg(2, "OUTBOUND", "aquí: https://meet.google.com/gvg-pkpo-pnc"), msg(1, "INBOUND", "El link por favor")])).toBeNull();
    expect(ev([msg(20, "OUTBOUND", "aquí: https://meet.google.com/gvg-pkpo-pnc"), msg(1, "INBOUND", "No me deja entrar")])?.kind).toBe("event_link");
  });

  test("un mensaje largo con otra pregunta lo contesta la IA", () => {
    expect(
      ev([msg(1, "INBOUND", "Ola doctora, me llamo Francisco Sánchez, y quiero registrarme para la clase de mañana Domingo y también quiero información sobre sesiones privadas, cuánto cuestan y cómo son")])
    ).toBeNull();
  });

  test("sin eventos (o sin pasarlos), nada", () => {
    expect(quickIntentFor({ recent: [msg(1, "INBOUND", "Mándame el link")], triggerMessageId: "w", community: LINK, now: day })).toBeNull();
  });
});

test("quick: el enlace del evento + otra pregunta corta («y también información sobre sesiones privadas»): la IA", () => {
  const day = new Date("2026-10-14T19:00:00Z");
  const events = {
    timezone: "America/Bogota",
    registeredIds: [],
    events: [
      {
        id: "d",
        eventLabel: "Webinar Gratuito",
        headline: "Sana tu historia",
        status: "OPEN",
        startsAt: new Date("2026-10-18T14:30:00Z"),
        startsAtHasTime: true,
        endedAt: null,
        meetUrl: null,
        registerUrl: "https://x/eventos-gratuitos/d",
      },
    ],
  };
  const recent = [{ direction: "INBOUND", body: "quiero registrarme para la clase del domingo\nY también quiero información sobre sesiones privadas", sentAt: day }];
  expect(quickIntentFor({ recent, triggerMessageId: "w", community: null, events, now: day })).toBeNull();
  const only = [{ direction: "INBOUND", body: "quiero registrarme para la clase del domingo", sentAt: day }];
  expect(quickIntentFor({ recent: only, triggerMessageId: "w", community: null, events, now: day })?.link).toBe("https://x/eventos-gratuitos/d");
});
