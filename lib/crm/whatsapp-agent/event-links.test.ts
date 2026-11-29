import { describe, expect, test } from "bun:test";

import { asksForEventLink, eventName, pickEventLink, type EventLinkContext, type LinkEvent } from "./event-links";

const TZ = "America/Bogota";
// Domingo 29-nov-2026, 8:30 a. m. en Colombia.
const webinar: LinkEvent = {
  id: "w29",
  eventLabel: "Webinar Gratuito",
  headline: "Webinar Gratuito",
  status: "COMPLETED",
  startsAt: new Date("2026-11-29T13:30:00Z"),
  startsAtHasTime: true,
  endedAt: new Date("2026-11-29T16:45:00Z"),
  meetUrl: "https://meet.google.com/gvg-pkpo-pnc",
  registerUrl: "https://www.dayanabeltran.com/eventos-gratuitos/webinar-gratuito-2026-11-29",
};
const next: LinkEvent = {
  id: "m13",
  eventLabel: "Masterclass Gratuita",
  headline: "Reprograma tu mente con PNL",
  status: "OPEN",
  startsAt: new Date("2026-12-13T13:30:00Z"),
  startsAtHasTime: true,
  endedAt: null,
  meetUrl: null,
  registerUrl: "https://www.dayanabeltran.com/eventos-gratuitos/reprograma-2026-12-13",
};
const ctx = (events: LinkEvent[], registeredIds: string[] = []): EventLinkContext => ({ events, registeredIds, timezone: TZ });

describe("qué enlace le toca", () => {
  test("el día del evento, el Meet aunque ya se haya cerrado (la ola de las 1:30 p. m.)", () => {
    const link = pickEventLink(ctx([webinar, next]), new Date("2026-11-29T18:31:00Z"));
    expect(link?.kind).toBe("meet");
    expect(link?.url).toBe("https://meet.google.com/gvg-pkpo-pnc");
    expect(link?.reply).not.toContain("empieza");
  });

  test("antes de empezar, el mismo día, dice a qué hora empieza", () => {
    const link = pickEventLink(ctx([webinar]), new Date("2026-11-29T12:00:00Z"));
    expect(link?.reply).toContain("empieza hoy a las 8:30 a. m.");
  });

  test("al día siguiente ya no: la página del próximo abierto", () => {
    const link = pickEventLink(ctx([webinar, next]), new Date("2026-11-30T14:00:00Z"));
    expect(link?.kind).toBe("register");
    expect(link?.url).toBe(next.registerUrl);
    expect(link?.reply).toContain("Masterclass Gratuita «Reprograma tu mente con PNL»");
    expect(link?.reply).toContain("inscribirte gratis");
  });

  test("inscrita en el próximo y ya tiene sala: el Meet, no la página", () => {
    const withMeet = { ...next, meetUrl: "https://meet.google.com/abc-defg-hij" };
    const link = pickEventLink(ctx([withMeet], ["m13"]), new Date("2026-12-01T14:00:00Z"));
    expect(link?.kind).toBe("meet");
    expect(link?.reply).toContain("Guárdalo para ese día");
  });

  test("inscrita y todavía sin sala: nada (la IA le dice que le llega antes de empezar)", () => {
    expect(pickEventLink(ctx([next], ["m13"]), new Date("2026-12-01T14:00:00Z"))).toBeNull();
  });

  test("sin eventos, o solo pasados: nada", () => {
    expect(pickEventLink(ctx([]), new Date("2026-12-01T14:00:00Z"))).toBeNull();
    expect(pickEventLink(ctx([webinar]), new Date("2026-12-01T14:00:00Z"))).toBeNull();
  });

  test("un borrador nunca", () => {
    expect(pickEventLink(ctx([{ ...next, status: "DRAFT" }]), new Date("2026-12-01T14:00:00Z"))).toBeNull();
  });

  test("el nombre no repite la etiqueta", () => {
    expect(eventName(webinar)).toBe("«Webinar Gratuito»");
  });
});

describe("¿pide el enlace de un evento?", () => {
  const day = { eventDay: true };
  const notDay = { eventDay: false };

  test("lo que escribieron el 29-nov (día del evento)", () => {
    for (const t of [
      "Hola, por favor me envía el link",
      "Mándame el link",
      "Link",
      "El link por favor",
      "Quiero entrar",
      "Me puede enviar el link para entrar a la sanación gracias",
      "Quiero entrar a sanación y no puedo",
      "Necesito entrar al wuebinar para hacer la sanación",
      "Hola buenos días quisiera entrar al weiber por favor",
      "Bien gracias \nPor acá me pueden enviar el link del webinar?",
      "El link para lo de ahorita",
      "Dayana me puedes enviar el link estaba en tik tok",
      "Hola me interesa en la.coferencia.me.envias el link",
    ]) {
      expect([t, asksForEventLink([t], day)]).toEqual([t, true]);
    }
  });

  test("otro día hace falta nombrar el evento", () => {
    expect(asksForEventLink(["Mándame el link"], notDay)).toBe(false);
    expect(asksForEventLink(["Me pasas el link del webinar?"], notDay)).toBe(true);
    expect(asksForEventLink(["quiero registrarme para la clase de mañana domingo"], notDay)).toBe(true);
    expect(asksForEventLink(["¿Dónde me inscribo a la masterclass?"], notDay)).toBe(true);
  });

  test("no es pedir el enlace", () => {
    for (const t of [
      "Ya me registré",
      "Me inscribí por supuesto que voy asistir",
      "Ok este link es para mañana gracias",
      "Le escribía Dra para el webinar gratuito de mañana",
      "Mándame el link de pago",
      "El link para unirme a la comunidad",
      "Me pasas el link del taller?",
      "Quiero el enlace para pagar la terapia",
      "Ya me deja entrar al grupo",
    ]) {
      expect([t, asksForEventLink([t], notDay)]).toEqual([t, false]);
    }
    // El día del evento tampoco cuando es de otra cosa.
    expect(asksForEventLink(["Mándame el link de pago"], day)).toBe(false);
    expect(asksForEventLink(["Hola Dayana, te escribo desde tu página de enlaces."], notDay)).toBe(false);
    expect(asksForEventLink(["Hola Dayana, te escribo desde tu página de enlaces."], day)).toBe(false);
    expect(asksForEventLink(["Gracias, ya pude entrar"], day)).toBe(false);
    // Pero «no me deja entrar» sí: se le vuelve a dar.
    expect(asksForEventLink(["No me deja entrar"], day)).toBe(true);
    // El botón + un pedido sí cuenta.
    expect(asksForEventLink(["Hola Dayana, te escribo desde tu página de enlaces.\nMe envías el link"], day)).toBe(true);
  });
});
