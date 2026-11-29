import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { signGiftToken, verifyGiftToken } from "./token";

const prev = process.env.AUTH_SECRET;
beforeAll(() => {
  process.env.AUTH_SECRET = "secreto-de-prueba";
});
afterAll(() => {
  if (prev === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = prev;
});

describe("gift token", () => {
  test("ida y vuelta", () => {
    const t = signGiftToken("clsend123", "clcontact456");
    expect(t).toMatch(/^1\.clsend123\.clcontact456\.[A-Za-z0-9_-]+$/);
    expect(verifyGiftToken(t)).toEqual({ sendId: "clsend123", contactId: "clcontact456" });
  });

  test("compacto con ids cuid reales", () => {
    const id = "cmabcdefghijklmnopqrstuvw";
    expect(signGiftToken(id, id).length).toBeLessThanOrEqual(72);
  });

  test("rechaza firma alterada, ids alterados y basura", () => {
    const t = signGiftToken("a", "b");
    const [v, a, b, s] = t.split(".");
    expect(verifyGiftToken(`${v}.${a}.c.${s}`)).toBeNull();
    expect(verifyGiftToken(`${v}.${a}.${b}.${s.slice(0, -2)}AA`)).toBeNull();
    expect(verifyGiftToken(`2.${a}.${b}.${s}`)).toBeNull();
    expect(verifyGiftToken("")).toBeNull();
    expect(verifyGiftToken("x.y")).toBeNull();
    expect(verifyGiftToken(`${v}.${a}.${b}.`)).toBeNull();
    expect(verifyGiftToken("1.%%.%%.%%")).toBeNull();
    expect(verifyGiftToken("1.a." + "a".repeat(500) + ".b")).toBeNull();
  });

  test("otra clave no verifica", () => {
    const t = signGiftToken("a", "b");
    process.env.AUTH_SECRET = "otra";
    expect(verifyGiftToken(t)).toBeNull();
    process.env.AUTH_SECRET = "secreto-de-prueba";
  });

  test("sin AUTH_SECRET lanza", () => {
    process.env.AUTH_SECRET = "  ";
    expect(() => signGiftToken("a", "b")).toThrow();
    expect(() => verifyGiftToken("1.a.b.c")).toThrow();
    process.env.AUTH_SECRET = "secreto-de-prueba";
  });
});

describe("gift token: firma exacta", () => {
  test("un carácter de más al final no abre el regalo", () => {
    process.env.AUTH_SECRET = "secreto-de-prueba";
    const t = signGiftToken("cmsend1", "cmcontact1");
    expect(verifyGiftToken(t)).not.toBeNull();
    for (const extra of ["x", "A", "_", "-"]) expect(verifyGiftToken(`${t}${extra}`)).toBeNull();
    expect(verifyGiftToken(t.slice(0, -1))).toBeNull();
  });
});
