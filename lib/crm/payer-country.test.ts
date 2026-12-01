import { expect, test } from "bun:test";
import { payerCountryOf } from "./payer-country";

test("el país de quien pagó (Francisco, 30-nov: PayPal desde Texas)", () => {
  expect(payerCountryOf({ payerCountryIso: null, rawPayload: { payer: { address: { country_code: "US" } } } })).toBe("US");
  expect(payerCountryOf({ payerCountryIso: "co", rawPayload: null })).toBe("CO");
  expect(payerCountryOf({ payerCountryIso: null, rawPayload: { payer: {} } })).toBeNull();
  expect(payerCountryOf({ payerCountryIso: null, rawPayload: { payer: { address: { country_code: "USA" } } } })).toBeNull();
});
