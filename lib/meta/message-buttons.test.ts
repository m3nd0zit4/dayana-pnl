import { describe, expect, test } from "bun:test";

import { V2_TEMPLATES } from "@/lib/crm/whatsapp-templates-v2";
import { fitsInteractive, replyTitle, replyTitles, templateButtons, templateButtonsByKey } from "./message-buttons";

describe("botones de las plantillas", () => {
  test("una v2 por su nombre", () => {
    expect(templateButtons("cita_seguimiento_v2")).toEqual([
      { text: "Sí, hablamos", kind: "reply" },
      { text: "No pudimos hablar", kind: "reply" },
    ]);
    expect(templateButtons("evento_grabacion_video_v2")).toBeNull();
    expect(templateButtons("wa_black_friday_ultimo_dia_2")).toBeNull();
  });

  test("la clave vieja toma los de su v2", () => {
    expect(templateButtonsByKey("cita_seguimiento")?.map((b) => b.text)).toEqual(["Sí, hablamos", "No pudimos hablar"]);
    expect(templateButtonsByKey(null)).toBeNull();
    expect(templateButtonsByKey("no_existe")).toBeNull();
  });

  test("dentro de las 24 h solo van los de respuesta, máximo 3", () => {
    const campana = templateButtonsByKey("campana_imagen_v2");
    expect(replyTitles(campana)).toEqual(["Agendar llamada", "Tengo una duda", "No me interesa"]);
    expect(replyTitles(templateButtonsByKey("comunidad_anuncio_v2"))).toEqual([]);
    expect(replyTitles(null)).toEqual([]);
  });

  test("ningún botón de respuesta de una v2 pasa de 20 (o tiene su versión corta)", () => {
    for (const t of V2_TEMPLATES) {
      for (const b of t.buttons) {
        if (b.type !== "QUICK_REPLY") continue;
        const title = replyTitle(b.text);
        expect(title, `${t.key}: «${b.text}»`).not.toBeNull();
        expect(title!.length).toBeLessThanOrEqual(20);
      }
    }
    expect(replyTitle("Sí, quiero mi llamada")).toBe("Sí, quiero llamada");
  });

  test("el texto del mensaje interactivo cabe en 1024", () => {
    expect(fitsInteractive("Hola")).toBe(true);
    expect(fitsInteractive("")).toBe(false);
    expect(fitsInteractive("a".repeat(1025))).toBe(false);
  });
});
