import { beforeAll, describe, expect, test } from "bun:test";

import { decodeShortLink, encodeShortLink } from "./short-link";

beforeAll(() => {
  process.env.AUTH_SECRET ||= "secreto-de-prueba";
});

describe("enlace corto firmado", () => {
  test("ida y vuelta", () => {
    const url = "https://meet.google.com/abc-defg-hij";
    expect(decodeShortLink(encodeShortLink(url))).toBe(url);
  });
  test("firma alterada o destino cambiado: nada", () => {
    const code = encodeShortLink("https://dayanabeltran.com/pagar/p/1");
    expect(decodeShortLink(`${code.slice(0, -1)}x`)).toBeNull();
    const [, sig] = code.split(".");
    expect(decodeShortLink(`${Buffer.from("https://malo.com").toString("base64url")}.${sig}`)).toBeNull();
    expect(decodeShortLink("inicio")).toBeNull();
  });
  test("solo https", () => {
    expect(() => encodeShortLink("http://x.com")).toThrow();
    expect(() => encodeShortLink("javascript:alert(1)")).toThrow();
  });
});
