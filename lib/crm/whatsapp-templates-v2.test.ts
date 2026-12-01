import { describe, expect, test } from "bun:test";

import { buildTemplatePayload } from "@/lib/meta/whatsapp-payload";
import { headerImageProblem, headerImageScope } from "./whatsapp-outbound-plan";
import { templateBodyProblem, toMetaBody } from "./whatsapp-template-rules";
import { STARTER_TEMPLATES } from "./whatsapp-templates";
import {
  createComponentsFor,
  dynamicLinkButtons,
  SITE_HOME,
  SUCCESSOR_OF,
  V2_TEMPLATES,
  v2TemplateProblem,
} from "./whatsapp-templates-v2";

describe("plantillas v2", () => {
  test("todas cumplen las reglas de Meta y de la dueña", () => {
    for (const t of V2_TEMPLATES) {
      expect(`${t.key}: ${templateBodyProblem(t.body)}`).toBe(`${t.key}: null`);
      expect(`${t.key}: ${v2TemplateProblem(t)}`).toBe(`${t.key}: null`);
      expect(t.key).toMatch(/^[a-z0-9_]+_v2$/);
    }
  });

  test("ninguna dice videollamada: son llamadas por WhatsApp", () => {
    for (const t of V2_TEMPLATES) expect(t.body.toLowerCase()).not.toContain("videollamada");
  });

  test("las de marketing llevan la página web", () => {
    for (const t of V2_TEMPLATES.filter((x) => x.category === "MARKETING")) {
      expect(t.buttons.some((b) => b.type === "URL" && "url" in b && b.url === SITE_HOME)).toBe(true);
    }
  });

  test("el enlace va en el botón, no en el texto", () => {
    for (const t of V2_TEMPLATES) expect(t.body).not.toContain("{{enlace}}");
  });

  test("solo usan variables que ya mandaba la vieja (los envíos no cambian)", () => {
    for (const t of V2_TEMPLATES.filter((x) => x.replaces?.length)) {
      const old = STARTER_TEMPLATES.find((s) => s.key === t.replaces![0])!;
      const oldVars = new Set(toMetaBody(old.body).varNames);
      for (const v of toMetaBody(t.body).varNames) expect(`${t.key}.${v}: ${oldVars.has(v)}`).toBe(`${t.key}.${v}: true`);
    }
  });

  test("cada vieja con reemplazo queda «reemplazada» y la nueva en las recomendadas", () => {
    for (const [old, next] of Object.entries(SUCCESSOR_OF)) {
      expect(STARTER_TEMPLATES.find((s) => s.key === old)?.replacedBy).toContain(next);
      expect(STARTER_TEMPLATES.some((s) => s.key === next)).toBe(true);
    }
    expect(STARTER_TEMPLATES.find((s) => s.key === "taller_registro_pagina")?.replacedBy).toEqual([]);
  });

  test("los ejemplos cubren todas las variables", () => {
    for (const t of STARTER_TEMPLATES.filter((s) => s.key.endsWith("_v2"))) {
      for (const v of toMetaBody(t.body).varNames) expect(`${t.key}.${v}: ${Boolean(t.example[v])}`).toBe(`${t.key}.${v}: true`);
    }
  });

  test("crear: cabecera con ejemplo y botón dinámico con /l/{{1}}", () => {
    const t = V2_TEMPLATES.find((x) => x.key === "evento_invitacion_video_v2")!;
    const [header, buttons] = createComponentsFor(t) as [Record<string, unknown>, { buttons: Record<string, unknown>[] }];
    expect(header).toMatchObject({ type: "HEADER", format: "VIDEO" });
    expect(buttons.buttons[0]).toMatchObject({ type: "URL", url: "https://www.dayanabeltran.com/l/{{1}}" });
    expect(buttons.buttons[1]).toEqual({ type: "URL", text: "Visitar página web", url: SITE_HOME });
    expect(dynamicLinkButtons(t)).toEqual([{ index: 0, linkVar: "enlace" }]);
  });

  test("el índice del botón dinámico cuenta las respuestas rápidas de antes", () => {
    const t = V2_TEMPLATES.find((x) => x.key === "taller_invitacion_v2")!;
    expect(dynamicLinkButtons(t)).toEqual([{ index: 1, linkVar: "enlace" }]);
  });
});

describe("envío con archivo y botones", () => {
  test("cabecera de video y parámetro del botón", () => {
    const p = buildTemplatePayload({
      name: "campana_video_v2",
      language: "es",
      variables: ["Ana"],
      headerImage: { id: "m1" },
      headerKind: "video",
      urlButtons: [{ index: 1, suffix: "abc.def" }],
    });
    expect(p.components).toEqual([
      { type: "header", parameters: [{ type: "video", video: { id: "m1" } }] },
      { type: "body", parameters: [{ type: "text", text: "Ana" }] },
      { type: "button", sub_type: "url", index: "1", parameters: [{ type: "text", text: "abc.def" }] },
    ]);
  });

  test("documento con nombre de archivo", () => {
    const p = buildTemplatePayload({ name: "x", language: "es", headerImage: { id: "d" }, headerKind: "document", headerFilename: "guia.pdf" });
    expect(p.components?.[0]).toEqual({ type: "header", parameters: [{ type: "document", document: { id: "d", filename: "guia.pdf" } }] });
  });

  test("el archivo tiene que ser del tipo de la cabecera", () => {
    expect(headerImageProblem({ hasImage: true, templateTitle: "Campaña con video", headerFormat: "VIDEO", mimeType: "image/jpeg" })).toContain("lleva un video arriba");
    expect(headerImageProblem({ hasImage: true, templateTitle: "Campaña con video", headerFormat: "VIDEO", mimeType: "video/mp4" })).toBeNull();
    expect(headerImageProblem({ hasImage: false, templateTitle: "Campaña con PDF", headerFormat: "DOCUMENT" })).toContain("documento");
    expect(headerImageScope("DOCUMENT", "application/pdf")).toBe("all");
    expect(headerImageScope("IMAGE", "video/mp4")).toBe("window");
    expect(headerImageScope("IMAGE")).toBe("all");
  });
});
