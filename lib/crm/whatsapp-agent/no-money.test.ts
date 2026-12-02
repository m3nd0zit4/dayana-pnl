import { describe, expect, test } from "bun:test";

import { noMoneyReply, saysNoMoney } from "./no-money";

describe("saysNoMoney: solo quien lo dice explícitamente (dueña, 2-dic)", () => {
  test.each([
    "No tengo dinero",
    "ahorita no tengo plata para eso",
    "Doctora la verdad no tengo los recursos",
    "No cuento con el dinero en este momento",
    "no tengo solvencia económica",
    "🎤 Hola, mire, la verdad ahorita no tengo solvencia económica para eso",
    "No puedo pagar",
    "no puedo pagarlo ahorita",
    "No puedo pagar la terapia",
    "no tengo para pagar las sesiones",
    "No me alcanza",
    "estoy sin plata",
    "Ando sin un peso",
    "mi situación económica está muy difícil",
    "Económicamente estoy mal",
    "No podría invertir ahora",
  ])("sí: %s", (t) => {
    expect(saysNoMoney([t])).toBe(true);
  });

  test.each([
    "Está muy caro",
    "Lo voy a pensar",
    "Primero ahorraré y luego me inscribo",
    "Después pago",
    "¿Puedo pagar en cuotas? no tengo el dinero completo",
    "¿Hay algún descuento? no me alcanza",
    "No me deja pagar, el link no abre",
    "Ya tengo el dinero, ¿a qué cuenta te pago?",
    "No puedo pagar mi casa, estoy muy mal con mi pareja",
    "no tengo tiempo",
    "Mi mamá no tiene dinero",
    "",
  ])("no: %s", (t) => {
    expect(saysNoMoney([t])).toBe(false);
  });

  test("en varios mensajes seguidos", () => {
    expect(saysNoMoney(["Hola", "la verdad", "no tengo plata"])).toBe(true);
  });
});

describe("noMoneyReply", () => {
  test("lo que pidió la dueña, y qué es la comunidad", () => {
    const r = noMoneyReply("Ana");
    expect(r).toStartWith("No te preocupes, Ana 🙏");
    expect(r).toContain("eventos gratuitos y de mínima inversión");
    expect(r).toContain("comunidad de Dayana");
    expect(r).toContain("cada mes");
    expect(noMoneyReply(null)).toStartWith("No te preocupes 🙏");
  });
});
