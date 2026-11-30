import { describe, expect, test } from "bun:test";
import { holderNames, isRecipientName, payerOrNull } from "./receipt-payer";

describe("receipt-payer", () => {
  test("el nombre de Dayana nunca es quien pagó", () => {
    expect(isRecipientName("Diana Milena Beltran Riveros")).toBe(true);
    expect(isRecipientName("DIANA BELTRÁN")).toBe(true);
    expect(isRecipientName("Dayana Beltrán")).toBe(true);
    expect(payerOrNull("Diana Milena Beltran Riveros")).toBeNull();
  });
  test("otras personas sí", () => {
    expect(payerOrNull("David Ramírez")).toBe("David Ramírez");
    expect(payerOrNull("Diana Ochoa")).toBe("Diana Ochoa");
    expect(payerOrNull("Ana Beltrán")).toBe("Ana Beltrán");
    expect(payerOrNull("")).toBeNull();
  });
  test("el titular de una cuenta de pago tampoco", () => {
    const holders = holderNames(["Nequi 3105833188\nA nombre de Julian Mendoza\n570.000", "Bancolombia\nNombre: Prueba Uno\nTipo de cuenta: Ahorros"]);
    expect(holders).toEqual(["Julian Mendoza", "Prueba Uno"]);
    expect(isRecipientName("JULIAN ESTEBAN MENDOZA", holders)).toBe(true);
    expect(isRecipientName("Julian Pérez", holders)).toBe(false);
  });
});
