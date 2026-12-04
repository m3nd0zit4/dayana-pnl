import { describe, expect, test } from "bun:test";
import {
  confirmationEmbedUrl,
  confirmationInputSchema,
  confirmationSettingKey,
  parseConfirmation,
  parseYoutubeUrl,
  toConfirmation,
} from "./rules";

const ID = "SVR7_4Z5VJ4";

describe("video de la confirmación", () => {
  test("la clave va por evento", () => {
    expect(confirmationSettingKey("abc")).toBe("free_event.confirmation.abc");
  });

  test("lee los enlaces de YouTube", () => {
    expect(parseYoutubeUrl(`https://www.youtube.com/watch?v=${ID}`)).toEqual({ youtubeId: ID, vertical: false });
    expect(parseYoutubeUrl(`https://youtube.com/watch?v=${ID}&t=12s`)).toEqual({ youtubeId: ID, vertical: false });
    expect(parseYoutubeUrl(`https://m.youtube.com/watch?v=${ID}`)?.youtubeId).toBe(ID);
    expect(parseYoutubeUrl(`https://youtu.be/${ID}?si=abc`)).toEqual({ youtubeId: ID, vertical: false });
    expect(parseYoutubeUrl(`https://www.youtube.com/shorts/${ID}`)).toEqual({ youtubeId: ID, vertical: true });
    expect(parseYoutubeUrl(`  https://youtu.be/${ID}  `)?.youtubeId).toBe(ID);
  });

  test("rechaza lo que no es un video de YouTube", () => {
    for (const url of [
      "https://vimeo.com/123",
      `https://youtube.com.evil.com/watch?v=${ID}`,
      `https://evil.com/?u=https://youtu.be/${ID}`,
      "https://www.youtube.com/watch?v=corto",
      "https://www.youtube.com/@dayana",
      "https://www.youtube.com/playlist?list=PL123",
      `javascript:alert(1)//youtu.be/${ID}`,
      `https://user:pw@youtu.be/${ID}`,
      `ftp://youtu.be/${ID}`,
      "no es un enlace",
      "",
    ]) {
      expect(parseYoutubeUrl(url)).toBeNull();
    }
  });

  test("el título no lleva enlaces ni precios", () => {
    const ok = { videoUrl: `https://youtu.be/${ID}` };
    expect(confirmationInputSchema.safeParse(ok).success).toBe(true);
    expect(confirmationInputSchema.safeParse({ ...ok, title: "Un mensaje de Dayana" }).success).toBe(true);
    expect(confirmationInputSchema.safeParse({ ...ok, title: null }).success).toBe(true);
    for (const title of ["Mira www.otra.com", "Sólo hoy USD 37", "Precio $50.000", "x".repeat(71), ""]) {
      expect(confirmationInputSchema.safeParse({ ...ok, title }).success).toBe(false);
    }
    expect(confirmationInputSchema.safeParse({ ...ok, autoplay: true }).success).toBe(false);
    expect(confirmationInputSchema.safeParse({ videoUrl: "https://vimeo.com/1" }).success).toBe(false);
  });

  test("guarda el id, no la URL", () => {
    const c = toConfirmation({ videoUrl: `https://www.youtube.com/shorts/${ID}`, title: "Hola" });
    expect(c).toEqual({ youtubeId: ID, vertical: true, title: "Hola" });
    expect(toConfirmation({ videoUrl: `https://youtu.be/${ID}` }).title).toBeNull();
  });

  test("leer tolera basura y devuelve null", () => {
    expect(parseConfirmation(null)).toBeNull();
    expect(parseConfirmation("{no json")).toBeNull();
    expect(parseConfirmation(JSON.stringify({ youtubeId: "x", vertical: false, title: null }))).toBeNull();
    expect(parseConfirmation(JSON.stringify({ youtubeId: ID, vertical: false, title: null }))?.youtubeId).toBe(ID);
  });

  test("se reproduce con youtube-nocookie", () => {
    expect(confirmationEmbedUrl(ID).startsWith(`https://www.youtube-nocookie.com/embed/${ID}?`)).toBe(true);
  });
});
