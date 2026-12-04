import { describe, expect, test } from "bun:test";
import { parsePremium, premiumSchema, premiumSettingKey } from "./rules";

const ok = {
  enabled: true,
  title: "Cupo Premium",
  pitch: "El encuentro en vivo y además un acompañamiento más cercano.",
  priceLabel: "USD 37",
  compareAtLabel: "antes USD 97",
  extras: ["Grabación del encuentro", "Sesión de preguntas privada"],
  ctaLabel: "Quiero el cupo premium",
  checkoutPath: "/pagar/p/cupo-premium",
  ribbon: "Recomendado por Dayana",
};

describe("cupo premium", () => {
  test("la clave va por evento", () => {
    expect(premiumSettingKey("abc")).toBe("free_event.premium.abc");
  });

  test("una config válida pasa", () => {
    expect(premiumSchema.safeParse(ok).success).toBe(true);
    expect(premiumSchema.safeParse({ ...ok, checkoutPath: "/pagar/tok_123" }).success).toBe(true);
  });

  test("el pago sólo por el checkout del sitio", () => {
    for (const checkoutPath of ["https://paypal.me/x", "/pagar/../admin", "//otro.com/pagar/x", "/pagar/p/a b"]) {
      expect(premiumSchema.safeParse({ ...ok, checkoutPath }).success).toBe(false);
    }
  });

  test("campos de más, sin extras o demasiados extras se rechazan", () => {
    expect(premiumSchema.safeParse({ ...ok, color: "red" }).success).toBe(false);
    expect(premiumSchema.safeParse({ ...ok, extras: [] }).success).toBe(false);
    expect(premiumSchema.safeParse({ ...ok, extras: Array(7).fill("x") }).success).toBe(false);
  });

  test("leer tolera basura y devuelve null", () => {
    expect(parsePremium(null)).toBeNull();
    expect(parsePremium("{no json")).toBeNull();
    expect(parsePremium(JSON.stringify({ ...ok, checkoutPath: "https://x.com" }))).toBeNull();
    expect(parsePremium(JSON.stringify(ok))?.title).toBe("Cupo Premium");
  });
});
