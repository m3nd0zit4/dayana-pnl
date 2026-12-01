import { describe, expect, test } from "bun:test";
import { chatCheckVerdict, isPlainAck, personCalledOff, type CheckLine } from "./call-chat-check-rules";

const t0 = new Date("2026-11-30T17:09:54Z");
let n = 0;
const at = () => new Date(t0.getTime() + ++n * 60_000);
const person = (body: string | null): CheckLine => ({ direction: "INBOUND", body, human: false, auto: false, sentAt: at() });
const dayana = (body: string): CheckLine => ({ direction: "OUTBOUND", body, human: true, auto: false, sentAt: at() });
const auto = (body: string): CheckLine => ({ direction: "OUTBOUND", body, human: false, auto: true, sentAt: at() });

describe("¿sigue en pie la llamada? (30-nov)", () => {
  test("sin cambios: solo «ok», «gracias», un sticker o automáticos → se envía sin revisar", () => {
    expect(chatCheckVerdict([person("Ok"), auto("Hola 🙏 Te recuerdo…"), person("Siii"), person("Gracias 🙏"), person(null)], t0)).toBe("unchanged");
    expect(chatCheckVerdict([], t0)).toBe("unchanged");
  });
  test("Jamilton: «A esa hora voy a estar ocupado, puede ser para otra ocasión» → no", () => {
    expect(chatCheckVerdict([person("Siii"), dayana("Tenemos la agenda un poco llena… a las 7:30 P.M."), person("Te entiendo"), person("A esa hora voy a estar ocupado, puede ser para otra ocasión")], t0)).toBe("off");
    expect(personCalledOff("No la verdad no me da")).toBe(true);
  });
  test("+57 322…: «Si mejor mil gracias q pena» a la oferta de reagendar → no", () => {
    expect(personCalledOff("Si mejor mil gracias q pena")).toBe(true);
    expect(personCalledOff("Para reagendar xfa")).toBe(true);
  });
  test("llegar un poco tarde no la cancela; si Dayana escribió, lo revisa el modelo", () => {
    expect(personCalledOff("Buenas noches si si q pena tratarte se llegar a casa estoy en la calle xq salí de trabajar un poco más tarde")).toBe(false);
    expect(chatCheckVerdict([person("estoy en la calle, ya voy llegando"), dayana("No te preocupes")], t0)).toBe("review");
  });
  test("lo de antes de agendar no cuenta", () => {
    const old: CheckLine = { direction: "INBOUND", body: "hoy no puedo", human: false, auto: false, sentAt: new Date(t0.getTime() - 3600_000) };
    expect(chatCheckVerdict([old, person("ok")], t0)).toBe("unchanged");
  });
  test("acuses", () => {
    for (const t of ["ok", "Sí, gracias", "perfecto ahí estaré", "Vale muchas gracias", "👍", "Amén bendiciones"]) expect(isPlainAck(t)).toBe(true);
    for (const t of ["no puedo", "a qué hora era?", "estoy en la calle"]) expect(isPlainAck(t)).toBe(false);
  });
});
