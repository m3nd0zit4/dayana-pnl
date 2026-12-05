import { describe, expect, test } from "bun:test";

import { v2TemplateByKey } from "@/lib/crm/whatsapp-templates-v2";
import { WEB_BOOKING_TEMPLATE_KEY, welcomeText, welcomeWhen } from "./welcome";

describe("bienvenida a quien agenda en la página (dueña, 4-dic)", () => {
  const start = new Date("2026-12-08T20:00:00Z"); // 3:00 p. m. en Bogotá

  test("fecha y hora en su zona; si no es la de Dayana, se dice", () => {
    expect(welcomeWhen(start, "America/Bogota", "America/Bogota")).toEqual({ fecha: "martes 8 de diciembre", hora: "3:00 p. m." });
    const mx = welcomeWhen(start, "America/Mexico_City", "America/Bogota");
    expect(mx.hora).toBe("2:00 p. m. (tu hora)");
  });

  test("el texto dentro de las 24 h lleva la bienvenida, la cita y el enlace", () => {
    const t = welcomeText({ nombre: "Ana", fecha: "martes 8 de diciembre", hora: "3:00 p. m.", enlace: "https://www.dayanabeltran.com/llamada/abc" });
    expect(t).toStartWith("Hola Ana, ¡te damos la bienvenida!");
    expect(t).toContain("iniciar tu proceso con Dayana");
    expect(t).toContain("quedó agendada para el martes 8 de diciembre a las 3:00 p. m.");
    expect(t).toContain("https://www.dayanabeltran.com/llamada/abc");
    expect(welcomeText({ nombre: null, fecha: "x", hora: "y", enlace: "z" })).toStartWith("Hola, ¡te damos");
  });

  test("la plantilla existe, es de utilidad y tiene sus tres botones", () => {
    const t = v2TemplateByKey(WEB_BOOKING_TEMPLATE_KEY);
    expect(t?.category).toBe("UTILITY");
    expect(t?.buttons.map((b) => b.text)).toEqual(["Sí, ahí estaré", "Necesito cambiarla", "Ver mi cita"]);
  });
});
