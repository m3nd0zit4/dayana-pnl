import { describe, expect, test } from "bun:test";

import { dualZoneLabel } from "./free-call-rules";
import { promiseBreach } from "./promise-guard";
import { getTimeLabelInTz } from "@/lib/datetime/zoned-time";

import { bookedLabelsFor, bookedMessage, claimMatches, offerList, offerMessage, replyToOffer, resolveChoice, withoutSlotLines, type OfferedSlot } from "./slot-choice";

const BOG = "America/Bogota";
const MEX = "America/Mexico_City";
const MAD = "Europe/Madrid";

// Natalia, 21-oct (miércoles): hoy 12:15, 12:30 y 12:45 p. m. (Perú = Colombia).
const natalia: OfferedSlot[] = [
  { startIso: "2026-10-21T17:15:00.000Z", label: "miércoles, 21 de octubre, 12:15 p. m." },
  { startIso: "2026-10-21T17:30:00.000Z", label: "miércoles, 21 de octubre, 12:30 p. m." },
  { startIso: "2026-10-21T17:45:00.000Z", label: "miércoles, 21 de octubre, 12:45 p. m." },
];
const nataliaNow = new Date("2026-10-21T16:24:00.000Z");
const peru = { personTz: "America/Lima", dayanaTz: BOG, now: nataliaNow };

// Jueves 29 3:00 p. m., viernes 30 9:00 a. m. y 3:00 p. m. (Colombia); hoy es el miércoles 28.
const week: OfferedSlot[] = [
  { startIso: "2026-10-29T20:00:00.000Z", label: "jueves, 29 de octubre, 3:00 p. m." },
  { startIso: "2026-10-30T14:00:00.000Z", label: "viernes, 30 de octubre, 9:00 a. m." },
  { startIso: "2026-10-30T20:00:00.000Z", label: "viernes, 30 de octubre, 3:00 p. m." },
];
const col = { personTz: BOG, dayanaTz: BOG, now: new Date("2026-10-28T15:00:00.000Z") };

const one = (r: ReturnType<typeof resolveChoice>) => (r.kind === "one" ? r.option.startIso : r.kind);

describe("resolveChoice: lo que la persona eligió de la última lista", () => {
  test("Natalia: «Ya hoy a las 12:45 pm» es la tercera", () => {
    expect(one(resolveChoice("Ya hoy a las 12:45 pm", natalia, peru))).toBe("2026-10-21T17:45:00.000Z");
  });
  test("el número o el ordinal", () => {
    expect(one(resolveChoice("2", week, col))).toBe(week[1].startIso);
    expect(one(resolveChoice("La 3", week, col))).toBe(week[2].startIso);
    expect(one(resolveChoice("opción 1 por favor", week, col))).toBe(week[0].startIso);
    expect(one(resolveChoice("la primera", week, col))).toBe(week[0].startIso);
    expect(one(resolveChoice("La última 🙏", week, col))).toBe(week[2].startIso);
    expect(one(resolveChoice("Sí, la segunda", week, col))).toBe(week[1].startIso);
  });
  test("un número fuera de la lista no es nada", () => {
    expect(resolveChoice("5", week, col).kind).toBe("none");
  });
  test("día + hora, día solo o hora sola si es única", () => {
    expect(one(resolveChoice("el viernes a las 3", week, col))).toBe(week[2].startIso);
    expect(one(resolveChoice("jueves", week, col))).toBe(week[0].startIso);
    expect(one(resolveChoice("a las 9 am", week, col))).toBe(week[1].startIso);
    expect(one(resolveChoice("El 29 de octubre", week, col))).toBe(week[0].startIso);
  });
  test("varias posibles: se pregunta (many), no se adivina", () => {
    const r = resolveChoice("el viernes", week, col);
    expect(r.kind).toBe("many");
    if (r.kind === "many") expect(r.options.map((o) => o.startIso)).toEqual([week[1].startIso, week[2].startIso]);
    expect(resolveChoice("a las 3", week, col).kind).toBe("many");
  });
  test("«mañana» es el día, «de la mañana» la franja", () => {
    // Hoy es miércoles 28: mañana = jueves 29.
    expect(one(resolveChoice("mañana", week, col))).toBe(week[0].startIso);
    expect(one(resolveChoice("a las 9 de la mañana", week, col))).toBe(week[1].startIso);
  });
  test("en su hora o en la de Colombia (México: una hora menos en octubre)", () => {
    const mx = { personTz: MEX, dayanaTz: BOG, now: col.now };
    expect(one(resolveChoice("el jueves a las 2", week, mx))).toBe(week[0].startIso);
    expect(one(resolveChoice("el jueves a las 3 hora Colombia", week, mx))).toBe(week[0].startIso);
  });
  test("cruzando la medianoche: el día en su zona", () => {
    // 9:00 p. m. del jueves en Colombia = 3:00 a. m. del viernes en Madrid; la otra, 3:00 p. m. del viernes.
    const late: OfferedSlot[] = [{ startIso: "2026-10-30T02:00:00.000Z", label: "x" }, { startIso: "2026-10-30T14:00:00.000Z", label: "y" }];
    const es = { personTz: MAD, dayanaTz: BOG, now: col.now };
    expect(one(resolveChoice("el viernes a las 3 am", late, es))).toBe(late[0].startIso);
  });
  test("no elige: preguntas, «no puedo», otro día, otra cosa, mensajes largos", () => {
    for (const t of [
      "¿la de las 3 es hora de Colombia?",
      "el jueves no puedo",
      "ninguna me sirve",
      "¿tienes otro día?",
      "el jueves tengo cita médica a las 3",
      "mejor otra hora",
      "Sii está bien",
      "ok",
      "Gracias",
      "jueves a las 3 está bien pero antes quería preguntarte si la llamada tiene algún costo porque no tengo dinero ahora mismo",
    ]) {
      expect([t, resolveChoice(t, week, col).kind]).toEqual([t, "none"]);
    }
  });
  test("revisión 21-oct: lo que no es elegir no agenda nada", () => {
    for (const t of [
      "Mañana te confirmo",
      "Lo pienso y mañana te escribo",
      "dame chance hasta mañana",
      "Dame un segundo",
      "Un segundo y te digo",
      "Primero quiero saber de qué se trata",
      "Primero ahorraré",
      "Es la primera vez que hago esto",
      "La última vez me fue mal",
      "Salgo a las 3",
      "Llego a las 9",
      "a la 1",
      "el 3",
      "la 2 mejor la 3",
      "la 1, perdón la 2",
      "Déjame ver el martes",
      "Lo reviso con mi esposo el jueves",
      "la 2. también quiero info del taller",
    ]) {
      expect([t, resolveChoice(t, week, col).kind]).toEqual([t, "none"]);
    }
  });
  test("lo que sí es elegir sigue funcionando con el texto pulido («1. Jueves», «Sii»)", () => {
    expect(one(resolveChoice("Sii, la 1", week, col))).toBe(week[0].startIso);
    expect(one(resolveChoice("la primera opción", week, col))).toBe(week[0].startIso);
    expect(one(resolveChoice("el jueves a las 3 hora de Colombia", week, col))).toBe(week[0].startIso);
    expect(one(resolveChoice("Perfecto, el viernes a las 9 por favor", week, col))).toBe(week[1].startIso);
  });
  test("número y hora que no cuadran: nada", () => {
    expect(resolveChoice("la 1 a las 9", week, col).kind).toBe("none");
  });
  test("sin lista: nada", () => {
    expect(resolveChoice("la primera", [], col).kind).toBe("none");
  });
});

describe("los mensajes del código pasan el freno de promesas", () => {
  // Como arma run.ts el respaldo: las horas de la reserva por zona y `bookedLabelsFor`.
  const backingFor = (iso: string, zones: string[]) => {
    const d = new Date(iso);
    return {
      backing: zones.map((z) => getTimeLabelInTz(d, z)),
      bookedLabels: bookedLabelsFor([d], zones, BOG),
      hasBooking: true,
      bookingToday: false,
    };
  };
  test("agendada, en Colombia, en México y cruzando la medianoche (Madrid)", () => {
    const cases: [string, string, string][] = [
      ["2026-10-29T20:00:00.000Z", BOG, BOG],
      ["2026-10-29T20:00:00.000Z", MEX, BOG],
      ["2026-10-30T02:00:00.000Z", MAD, BOG],
    ];
    for (const [iso, person, dayana] of cases) {
      const label = dualZoneLabel(iso, person, dayana);
      for (const kind of ["booked", "moved"] as const) {
        const text = bookedMessage(kind, label, "Natalia");
        expect([text, promiseBreach({ text, ...backingFor(iso, [...new Set([person, dayana])]) })]).toEqual([text, null]);
      }
    }
  });
  test("la lista de horas ofrecidas en esta vuelta", () => {
    const options = week.map((o) => ({ ...o, label: dualZoneLabel(o.startIso, MEX, BOG) }));
    const text = offerMessage("Con gusto.", options, true);
    expect(promiseBreach({ text, backing: options.map((o) => o.label), bookedLabels: [], hasBooking: false, bookingToday: false })).toBeNull();
  });
});

describe("offerMessage, bookedMessage", () => {
  test("la frase del modelo sin horas, y la lista debajo", () => {
    expect(offerMessage("Maravilloso, Natalia. Tengo hoy a las 12:15 p. m. ¿Cuál te sirve?", natalia.slice(0, 1), true)).toBe(
      "Maravilloso, Natalia.\n\n1. miércoles, 21 de octubre, 12:15 p. m.\n\n¿Cuál te queda mejor? Puedes responderme con el número."
    );
    expect(offerMessage("¿Cuál te sirve? 12:15 p. m.", natalia.slice(0, 1), false).startsWith("En lo que me dijiste no hay espacio")).toBe(true);
  });
  test("agrupadas (12-nov): lo antes posible / un poco más adelante, numeración seguida, invita a coordinar", () => {
    const now = new Date("2026-11-12T15:00:00.000Z"); // jueves 12, 10:00 a. m. en Bogotá
    const at = (iso: string) => ({ startIso: iso, label: dualZoneLabel(iso, BOG, BOG) });
    const options = [at("2026-11-12T20:15:00.000Z"), at("2026-11-13T14:00:00.000Z"), at("2026-11-16T14:00:00.000Z"), at("2026-11-17T19:00:00.000Z")];
    const text = offerMessage("Con gusto, te cuento los espacios que tiene Dayana.", options, null, { now, personTz: BOG });
    expect(text).toBe(
      [
        "Con gusto, te cuento los espacios que tiene Dayana.",
        "",
        "Si quieres hablar con Dayana lo antes posible (hoy o mañana):",
        `1. ${options[0].label}`,
        `2. ${options[1].label}`,
        "",
        "Si te queda mejor un poco más adelante:",
        `3. ${options[2].label}`,
        `4. ${options[3].label}`,
        "",
        "¿Cuál te queda mejor? Puedes responderme con el número, o dime qué día y a qué hora te sirve y lo coordinamos.",
      ].join("\n")
    );
    // Sigue siendo «la lista»: su «3» se agenda por código.
    const offer = { at: now, options };
    const lines = [
      { direction: "INBOUND", body: "3", sentAt: new Date(now.getTime() + 120_000) },
      { direction: "OUTBOUND", body: text, sentAt: new Date(now.getTime() + 1_000) },
    ];
    const reply = replyToOffer(lines, offer);
    expect(reply).toBe("3");
    expect(one(resolveChoice(reply!, options, { personTz: BOG, dayanaTz: BOG, now }))).toBe(options[2].startIso);
    // Un solo grupo: la lista de siempre, con el cierre para coordinar.
    const soonOnly = offerMessage("Con gusto.", options.slice(0, 2), null, { now, personTz: BOG });
    expect(soonOnly).not.toContain("lo antes posible");
    expect(soonOnly.endsWith("lo coordinamos.")).toBe(true);
    // Solo hoy: «(hoy)».
    expect(offerMessage("", [options[0], options[2]], null, { now, personTz: BOG })).toContain("lo antes posible (hoy):");
  });
  test("la confirmación", () => {
    expect(bookedMessage("booked", "miércoles, 21 de octubre, 12:45 p. m.", "Natalia")).toBe(
      "Listo, Natalia. Tu llamada gratis con Dayana quedó para el miércoles, 21 de octubre, 12:45 p. m. Dayana te llama por WhatsApp a este número."
    );
    expect(bookedMessage("moved", "jueves, 29 de octubre, 3:00 p. m.", null)).toBe(
      "Listo. Tu llamada gratis con Dayana pasó al jueves, 29 de octubre, 3:00 p. m. Dayana te llama por WhatsApp a este número."
    );
  });
});

describe("replyToOffer: la persona le contesta a la lista", () => {
  const at = new Date("2026-10-21T16:23:51.000Z");
  const offer = { at, options: natalia };
  const list = offerMessage("Maravilloso, Natalia.", natalia, true);
  const out = (body: string, sentAt: Date, extra = {}) => ({ direction: "OUTBOUND", body, sentAt, ...extra });
  const inb = (body: string, sentAt: Date, extra = {}) => ({ direction: "INBOUND", body, sentAt, ...extra });
  const t = (s: number) => new Date(at.getTime() + s * 1000);
  test("Natalia: «Ya hoy a las 12:45 pm» + «Sii está bien» justo después de la lista", () => {
    expect(replyToOffer([inb("Sii está bien", t(45)), inb("Ya hoy a las 12:45 pm", t(39)), out(list, t(12))], offer)).toBe(
      "Ya hoy a las 12:45 pm Sii está bien"
    );
  });
  test("lo último no fue la lista (la conversación siguió): no", () => {
    expect(replyToOffer([inb("el jueves", t(300)), out("Claro, la llamada dura 15 minutos.", t(200)), inb("¿cuánto dura?", t(100)), out(list, t(12))], offer)).toBeNull();
  });
  test("la lista es de antes de esa oferta, o no trae sus horas: no", () => {
    expect(replyToOffer([inb("la 2", t(50)), out(list, t(-600))], offer)).toBeNull();
    expect(replyToOffer([inb("la 2", t(50)), out("¿Qué día te queda bien?", t(12))], offer)).toBeNull();
  });
  test("la confirmación trae la hora agendada pero no es la lista: «la 2» después no mueve nada (e2e 21-oct)", () => {
    const confirmed = bookedMessage("booked", natalia[2].label, "Natalia");
    expect(replyToOffer([inb("la 2", t(80)), out(confirmed, t(60)), inb("Sii", t(50)), out(list, t(12))], offer)).toBeNull();
  });
  test("con foto, o muchos mensajes: no", () => {
    expect(replyToOffer([inb("la 2", t(50), { attachments: [{ kind: "image" }] }), out(list, t(12))], offer)).toBeNull();
    expect(replyToOffer([inb("a", t(54)), inb("b", t(53)), inb("c", t(52)), inb("la 2", t(51)), out(list, t(12))], offer)).toBeNull();
  });
  test("revisión 21-oct: la lista llega pulida («1. Miércoles…»): se reconoce igual", () => {
    const polished = list.replace(/(\d\. )([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
    expect(polished).not.toBe(list);
    expect(replyToOffer([inb("la 2", t(50)), out(polished, t(12))], offer)).toBe("la 2");
  });
  test("el mensaje de reagendar se guarda un instante después de enviarse: cuenta", () => {
    expect(replyToOffer([inb("la 2", t(50)), out(list, t(-1))], offer)).toBe("la 2");
    expect(replyToOffer([inb("la 2", t(50)), out(list, t(-600))], offer)).toBeNull();
  });
  test("un aviso del sistema o un envío fallido en medio no cuenta", () => {
    expect(replyToOffer([inb("la 2", t(50)), out("x", t(40), { kind: "system" }), out("y", t(30), { status: "FAILED" }), out(list, t(12))], offer)).toBe("la 2");
  });
});

describe("offerList y withoutSlotLines", () => {
  test("la lista numerada que pega el código", () => {
    expect(offerList(week.slice(0, 2))).toBe(
      "1. jueves, 29 de octubre, 3:00 p. m.\n2. viernes, 30 de octubre, 9:00 a. m.\n\n¿Cuál te queda mejor? Puedes responderme con el número."
    );
  });
  test("del texto del modelo se quitan las horas y la pregunta (las pone el código)", () => {
    expect(
      withoutSlotLines(
        "Maravilloso, Natalia. Tengo disponibilidad hoy, miércoles 21 de octubre, a las 12:15 p. m., a las 12:30 p. m. o a las 12:45 p. m. de tu hora. ¿Cuál de estos horarios te queda mejor?"
      )
    ).toBe("Maravilloso, Natalia.");
    expect(withoutSlotLines("Claro.\n• jueves 23, 3:00 p. m.\n• viernes 24, 9:00 a. m.\n¿Te sirve alguna?")).toBe("Claro.");
    expect(withoutSlotLines("En la tarde que pediste no hay espacio, pero estas horas sí.")).toBe(
      "En la tarde que pediste no hay espacio, pero estas horas sí."
    );
    // Revisión 21-oct: «hoy mismo» sin la hora (la lista la trae) hacía saltar el freno.
    expect(withoutSlotLines("Claro. Hoy mismo Dayana tiene espacio.")).toBe("Claro.");
    expect(withoutSlotLines("Con gusto, mañana en la tarde hay espacio.")).toBe("");
  });
});

// Laura, 26-oct (lunes): miércoles 28 8:15 a. m., jueves 29 11:15 a. m. y viernes 30 9:00 a. m.
const laura: OfferedSlot[] = [
  { startIso: "2026-10-28T13:15:00.000Z", label: "miércoles, 28 de octubre, 8:15 a. m." },
  { startIso: "2026-10-29T16:15:00.000Z", label: "jueves, 29 de octubre, 11:15 a. m." },
  { startIso: "2026-10-30T14:00:00.000Z", label: "viernes, 30 de octubre, 9:00 a. m." },
];
const lauraCtx = { personTz: BOG, dayanaTz: BOG, now: new Date("2026-10-26T18:08:14.000Z") };

describe("Laura, 26-oct: la cortesía alrededor de la elección", () => {
  test("«Disculpa mejor viernes, 30 de octubre, 9:00 a.m.» + «Te agradezco mucho» es la tercera", () => {
    expect(one(resolveChoice("Disculpa mejor viernes, 30 de octubre, 9:00 a.m. Te agradezco mucho", laura, lauraCtx))).toBe(laura[2].startIso);
    expect(one(resolveChoice("Perdón, mejor la 2, muchas gracias doctora", laura, lauraCtx))).toBe(laura[1].startIso);
  });
  test("lo que no es elegir sigue sin serlo", () => {
    expect(resolveChoice("Disculpa, el viernes no puedo", laura, lauraCtx).kind).toBe("none");
    expect(resolveChoice("Te agradezco mucho", laura, lauraCtx).kind).toBe("none");
  });
  test("lenient (lo respalda la confirmación del modelo): lee lo largo, pero no un «no» ni una pregunta", () => {
    const long = "Ay qué pena contigo, me equivoqué de día, mejor el viernes 30 de octubre a las 9:00 a.m. que salgo temprano";
    expect(resolveChoice(long, laura, lauraCtx).kind).toBe("none");
    expect(one(resolveChoice(long, laura, lauraCtx, { lenient: true }))).toBe(laura[2].startIso);
    expect(resolveChoice("el viernes no me sirve, ¿hay otro?", laura, lauraCtx, { lenient: true }).kind).toBe("none");
  });
  test("claimMatches: la confirmación del modelo es esa opción", () => {
    const claim = "Perfecto, Laura. Tu llamada con Dayana queda para el viernes 30 de octubre a las 9:00 a. m.";
    expect(claimMatches(claim, laura[2], lauraCtx)).toBe(true);
    expect(claimMatches(claim, laura[1], lauraCtx)).toBe(false);
    expect(claimMatches("Listo, quedó agendada 🙏", laura[2], lauraCtx)).toBe(false);
  });
});

describe("Sandy (13-nov): «Viernes 13 7:30 pn» y la entrada que quedó suelta", () => {
  const now = new Date("2026-11-13T21:04:00.000Z");
  const at = (iso: string) => ({ startIso: iso, label: dualZoneLabel(iso, BOG, BOG) });
  const options = [at("2026-11-13T22:00:00.000Z"), at("2026-11-14T00:30:00.000Z"), at("2026-11-14T19:00:00.000Z")];
  test("«pn» es «pm»: elige la 2", () => {
    expect(one(resolveChoice("Viernes 13 7:30 pn", options, { personTz: BOG, dayanaTz: BOG, now }))).toBe(options[1].startIso);
  });
  test("un resto de la pregunta de la lista no queda como frase de entrada", () => {
    expect(withoutSlotLines("Puedes responderme con el número.")).toBe("");
    expect(withoutSlotLines("Con gusto. ¿Cuál te queda mejor? Puedes responderme con el número.")).toBe("Con gusto.");
  });
});

describe("la hora con punto (30-nov, +57 322…: «1.45»)", () => {
  const ctx = { personTz: "America/Bogota", dayanaTz: "America/Bogota", now: new Date("2026-11-30T17:00:00Z") };
  const list: OfferedSlot[] = [
    { label: "lunes, 30 de noviembre, 1:15 p. m.", startIso: "2026-11-30T18:15:00.000Z" },
    { label: "lunes, 30 de noviembre, 1:45 p. m.", startIso: "2026-11-30T18:45:00.000Z" },
    { label: "lunes, 30 de noviembre, 7:15 p. m.", startIso: "2026-12-01T00:15:00.000Z" },
  ];
  test("«1.45» es la 1:45, no la opción 1 ni otra", () => {
    const c = resolveChoice("1.45", list, ctx);
    expect(c.kind).toBe("one");
    if (c.kind === "one") expect(c.option.startIso).toBe("2026-11-30T18:45:00.000Z");
  });
  test("«18.45, 6.45 sería» con una lista de la tarde es la 6:45 p. m.", () => {
    const evening: OfferedSlot[] = [
      { label: "jueves, 15 de octubre, 3:00 p. m.", startIso: "2026-10-15T20:00:00.000Z" },
      { label: "jueves, 15 de octubre, 6:45 p. m.", startIso: "2026-10-15T23:45:00.000Z" },
    ];
    const c = resolveChoice("18.45, 6.45 sería", evening, { ...ctx, now: new Date("2026-10-14T19:00:00Z") });
    expect(c.kind).toBe("one");
    if (c.kind === "one") expect(c.option.startIso).toBe("2026-10-15T23:45:00.000Z");
  });
  test("una hora con punto que no está en la lista no agenda otra", () => {
    const later: OfferedSlot[] = [
      { label: "lunes, 30 de noviembre, 7:30 p. m.", startIso: "2026-12-01T00:30:00.000Z" },
      { label: "lunes, 30 de noviembre, 7:45 p. m.", startIso: "2026-12-01T00:45:00.000Z" },
    ];
    expect(resolveChoice("1.45", later, ctx).kind).toBe("none");
  });
});
