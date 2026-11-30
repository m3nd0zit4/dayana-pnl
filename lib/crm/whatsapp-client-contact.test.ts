import { expect, test } from "bun:test";
import { contactName } from "./whatsapp-client-contact";

test("el contacto nunca queda con el nombre de quien recibe el pago (David, 30-nov)", () => {
  expect(contactName("A...D...💪🏽", "Diana Milena Beltran Riveros", "David")).toEqual({ firstName: "David" });
  expect(contactName("A...D...💪🏽", "Diana Milena Beltran Riveros")).toEqual({ firstName: "Cliente WhatsApp" });
  expect(contactName(null, "Gina Catalina Sánchez")).toEqual({ firstName: "Gina", lastName: "Catalina Sánchez" });
});
