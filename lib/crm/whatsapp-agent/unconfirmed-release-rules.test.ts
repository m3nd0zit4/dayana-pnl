import { describe, expect, test } from "bun:test";

import { releaseDecision, releaseText, type ReleaseInput } from "./unconfirmed-release-rules";

// Llamada a las 3:00 p. m. en Colombia (20:00 UTC); recordatorio el día anterior a las 3:00 p. m.
const startsAt = new Date("2026-12-01T20:00:00Z");
const base: ReleaseInput = {
  startsAt,
  reminderSentAt: new Date("2026-11-30T20:00:00Z"),
  reminderError: null,
  confirmedAt: null,
  lastInboundAt: new Date("2026-11-29T15:00:00Z"),
  lastDayanaAt: null,
  now: new Date("2026-12-01T17:30:00Z"),
  hoursBefore: 3,
};

describe("¿se libera la llamada sin confirmar?", () => {
  test("no contestó el recordatorio y faltan menos de 3 h: se libera", () => {
    expect(releaseDecision(base).action).toBe("release");
  });
  test("todavía faltan más de 3 h: espera", () => {
    expect(releaseDecision({ ...base, now: new Date("2026-12-01T16:00:00Z") }).action).toBe("wait");
  });
  test("contestó cualquier cosa después del recordatorio («Si gracias», Alexis): sigue", () => {
    expect(releaseDecision({ ...base, lastInboundAt: new Date("2026-11-30T20:50:00Z") }).action).toBe("keep");
  });
  test("confirmó, Dayana le escribió, o no le llegó el recordatorio: sigue", () => {
    expect(releaseDecision({ ...base, confirmedAt: new Date() }).action).toBe("keep");
    expect(releaseDecision({ ...base, lastDayanaAt: new Date("2026-12-01T12:00:00Z") }).action).toBe("keep");
    expect(releaseDecision({ ...base, reminderSentAt: null }).action).toBe("keep");
    expect(releaseDecision({ ...base, reminderError: "Falta la plantilla" }).action).toBe("keep");
  });
  test("la llamada ya empezó: no se toca", () => {
    expect(releaseDecision({ ...base, now: new Date("2026-12-01T20:05:00Z") }).action).toBe("keep");
  });
});

describe("el aviso", () => {
  test("con la comunidad y el evento, y cómo pedir otra", () => {
    const t = releaseText({
      name: "Ana",
      hour: "3:00 p. m.",
      community: "https://chat.whatsapp.com/X",
      event: { url: "https://www.dayanabeltran.com/eventos-gratuitos/sana", name: "«Webinar Gratuito»" },
    });
    expect(t).toStartWith("Hola Ana 🙏 Como no recibimos la confirmación de tu llamada gratis de hoy a las 3:00 p. m., la llamada no se realizará.");
    expect(t).toContain("https://chat.whatsapp.com/X");
    expect(t).toContain("https://www.dayanabeltran.com/eventos-gratuitos/sana");
    expect(t).toContain("Si quieres agendar otra llamada, escríbeme por aquí");
    expect(t).not.toMatch(/invitad[ao]|escuch/);
  });
  test("sin nombre, sin comunidad ni evento: igual se le dice", () => {
    const t = releaseText({ name: null, hour: "3:00 p. m.", community: null, event: null });
    expect(t).toStartWith("Hola 🙏 Como no recibimos");
    expect(t).not.toContain("comunidad");
    expect(t).toContain("Si quieres agendar otra llamada");
  });
});
