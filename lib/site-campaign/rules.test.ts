import { describe, expect, test } from "bun:test";
import {
  announcementAllowedOn,
  applyCampaignPatch,
  BOOK_PATH,
  defaultCampaignConfig,
  inSeason,
  monthDayIn,
  parseCampaignConfig,
  resolveCampaign,
  resolveDesign,
  type CampaignEvent,
} from "./rules";

const wa = (m: string) => `https://wa.me/573105833188?text=${encodeURIComponent(m)}`;
// 15 dic 2026 12:00 Bogotá = 17:00 UTC
const DEC_15 = new Date("2026-12-15T17:00:00Z");
const JUL_10 = new Date("2026-07-10T17:00:00Z");

const event = (over: Partial<CampaignEvent> = {}): CampaignEvent => ({
  headline: "Cierra tu año en paz",
  publicPath: "/eventos-gratuitos/cierra-tu-ano",
  startsAtIso: "2026-12-18T01:00:00.000Z",
  startsAtHasTime: true,
  ...over,
});

describe("temporada", () => {
  test("cruza el año: 12-01 → 01-06", () => {
    expect(inSeason("12-01", "12-01", "01-06")).toBe(true);
    expect(inSeason("12-31", "12-01", "01-06")).toBe(true);
    expect(inSeason("01-06", "12-01", "01-06")).toBe(true);
    expect(inSeason("01-07", "12-01", "01-06")).toBe(false);
    expect(inSeason("11-30", "12-01", "01-06")).toBe(false);
  });

  test("ventana normal", () => {
    expect(inSeason("03-10", "03-01", "03-31")).toBe(true);
    expect(inSeason("04-01", "03-01", "03-31")).toBe(false);
  });

  test("el día se cuenta en Bogotá, no en UTC", () => {
    // 1 dic 02:00 UTC = 30 nov 21:00 en Bogotá
    expect(monthDayIn(new Date("2026-12-01T02:00:00Z"))).toBe("11-30");
    expect(monthDayIn(new Date("2026-12-01T06:00:00Z"))).toBe("12-01");
  });

  test("auto elige Navidad dentro y normal fuera; los modos fijos mandan", () => {
    const c = defaultCampaignConfig();
    expect(resolveDesign(c, DEC_15).design).toBe("navidad");
    expect(resolveDesign(c, JUL_10).design).toBe("normal");
    expect(resolveDesign({ ...c, mode: "normal" }, DEC_15).design).toBe("normal");
    expect(resolveDesign({ ...c, mode: "apagado" }, DEC_15).design).toBe("apagado");
    expect(
      resolveDesign({ ...c, navidadSeason: { ...c.navidadSeason, enabled: false } }, DEC_15).design
    ).toBe("normal");
  });
});

describe("resolución", () => {
  test("Navidad por defecto: el inicio agenda la llamada y el anuncio lleva al evento", () => {
    const r = resolveCampaign(defaultCampaignConfig(), DEC_15, event(), wa)!;
    expect(r.design).toBe("navidad");
    expect(r.action).toBe("llamada");
    // «Agendar mi sesión gratis» lleva a la agenda de la página, no a WhatsApp.
    expect(r.href).toBe(BOOK_PATH);
    expect(r.external).toBe(false);
    // WhatsApp es el botón verde aparte.
    expect(r.callHref.startsWith("https://wa.me/")).toBe(true);
    expect(r.countdownTo).toBeNull();
    expect(r.announcement?.href).toBe("/eventos-gratuitos/cierra-tu-ano");
    expect(r.announcement?.external).toBe(false);
  });

  test("Navidad sin evento: el anuncio también es la llamada", () => {
    const r = resolveCampaign(defaultCampaignConfig(), DEC_15, null, wa)!;
    expect(r.announcement?.href).toBe(BOOK_PATH);
    expect(r.announcement?.external).toBe(false);
    expect(r.announcement?.title).toBe(defaultCampaignConfig().announcement.normal.title);
  });

  test("Navidad con acción evento y evento abierto: botón al evento y cuenta regresiva real", () => {
    const c = defaultCampaignConfig();
    c.navidad.action = "evento";
    const r = resolveCampaign(c, DEC_15, event(), wa)!;
    expect(r.design).toBe("navidad");
    expect(r.action).toBe("evento");
    expect(r.href).toBe("/eventos-gratuitos/cierra-tu-ano");
    expect(r.external).toBe(false);
    expect(r.countdownTo).toBe("2026-12-18T01:00:00.000Z");
    expect(r.announcement?.href).toBe(r.href);
  });

  test("sin evento abierto un diseño de evento cae a la llamada, con sus textos", () => {
    const c = defaultCampaignConfig();
    c.navidad.action = "evento";
    const r = resolveCampaign(c, DEC_15, null, wa)!;
    expect(r.action).toBe("llamada");
    expect(r.actionFellBack).toBe(true);
    expect(r.href).toBe(BOOK_PATH);
    expect(r.countdownTo).toBeNull();
    expect(r.content.ctaLabel).toBe(c.normal.ctaLabel);
    expect(r.announcement?.title).toBe(c.announcement.normal.title);
  });

  test("sin hora o ya empezado: no hay cuenta regresiva", () => {
    const c = defaultCampaignConfig();
    expect(resolveCampaign(c, DEC_15, event({ startsAtHasTime: false }), wa)!.countdownTo).toBeNull();
    expect(
      resolveCampaign(c, DEC_15, event({ startsAtIso: "2026-12-10T01:00:00.000Z" }), wa)!.countdownTo
    ).toBeNull();
  });

  test("diseño normal: agenda en la página aunque haya evento; WhatsApp con su mensaje", () => {
    const r = resolveCampaign(defaultCampaignConfig(), JUL_10, event(), wa)!;
    expect(r.design).toBe("normal");
    expect(r.action).toBe("llamada");
    expect(r.actionFellBack).toBe(false);
    expect(r.href).toBe(BOOK_PATH);
    expect(decodeURIComponent(r.callHref)).toContain("15 minutos");
  });

  test("apagado devuelve null (el inicio de siempre)", () => {
    expect(resolveCampaign({ ...defaultCampaignConfig(), mode: "apagado" }, DEC_15, event(), wa)).toBeNull();
  });

  test("anuncio apagado = null", () => {
    const c = defaultCampaignConfig();
    c.announcement.navidad.enabled = false;
    expect(resolveCampaign(c, DEC_15, event(), wa)!.announcement).toBeNull();
  });
});

describe("cambios de un agente", () => {
  const base = defaultCampaignConfig();

  test("un cambio válido parcial se mezcla con lo demás", () => {
    const r = applyCampaignPatch(base, { navidad: { headline: "Un nuevo comienzo" }, mode: "navidad" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.navidad.headline).toBe("Un nuevo comienzo");
      expect(r.config.navidad.ctaLabel).toBe(base.navidad.ctaLabel);
      expect(r.config.mode).toBe("navidad");
    }
  });

  test("precios, enlaces e imágenes externas se rechazan con el motivo", () => {
    for (const patch of [
      { normal: { headline: "Sesión a solo $20 USD" } },
      { normal: { subheadline: "Entra en https://otro.com ya" } },
      { normal: { image: "https://cdn.otro.com/foto.jpg" } },
      { normal: { image: "/campanas/../../etc/passwd.png" } },
      { navidadSeason: { from: "13-01" } },
      { announcement: { navidad: { scrollPercent: 100 } } },
      { normal: { points: ["a", "b", "c", "d"] } },
    ]) {
      const r = applyCampaignPatch(base, patch);
      expect(r.ok).toBe(false);
    }
  });

  test("campos que no existen se rechazan (no se ignoran en silencio)", () => {
    const r = applyCampaignPatch(base, { normal: { color: "#ff0000" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0].path).toBe("normal.color");
  });

  test("la lectura tolera basura: cada campo roto vuelve a su valor de fábrica", () => {
    const raw = JSON.stringify({ mode: "fiesta", navidad: { headline: "Otro título", image: "http://x/y.jpg" } });
    const c = parseCampaignConfig(raw);
    expect(c.mode).toBe("auto");
    expect(c.navidad.headline).toBe("Otro título");
    expect(c.navidad.image).toBe(base.navidad.image);
    expect(parseCampaignConfig("{no json")).toEqual(base);
  });

  test("points guardados con los textos de fábrica viejos («Lo que te llevas») toman los de «¿Te identificas?»", () => {
    const old = ["15 minutos, en vivo y solo para ti", "Suelta lo que te pesa de este año", "Tu siguiente paso claro para el nuevo año"];
    const mine = ["Una frase de la dueña"];
    const c = parseCampaignConfig(JSON.stringify({ navidad: { points: old }, normal: { points: mine } }));
    expect(c.navidad.points).toEqual(base.navidad.points);
    expect(c.normal.points).toEqual(mine);
  });
});

describe("dónde sale el anuncio", () => {
  test("inicio = sólo /", () => {
    expect(announcementAllowedOn("/", "inicio", null)).toBe(true);
    expect(announcementAllowedOn("/terapias", "inicio", null)).toBe(false);
  });

  test("sitio = todas las públicas menos pago, panel, enlaces y el destino", () => {
    expect(announcementAllowedOn("/terapias", "sitio", "/eventos-gratuitos/x")).toBe(true);
    for (const p of ["/admin", "/miembros/cursos", "/pagar/abc", "/pago/exito", "/enlaces", "/llamada", "/llamada/abc", "/eventos-gratuitos/x"]) {
      expect(announcementAllowedOn(p, "sitio", "/eventos-gratuitos/x")).toBe(false);
    }
  });
});

describe("estilo (lo estético por MCP)", () => {
  const apply = applyCampaignPatch;
  const defaults = defaultCampaignConfig;
  const parse = parseCampaignConfig;
  const resolve = resolveCampaign;

  test("Navidad trae por defecto toda la página en pino, nieve y guirnalda", () => {
    const s = defaults().style.navidad;
    expect(s.palette).toBe("pino-oro");
    expect(s.snow).toBe("mucha");
    expect(s.garland).toBe(true);
    expect(s.sections).toEqual(["puntos", "historias", "preguntas", "cierre"]);
  });

  test("un cambio de estilo válido se aplica y no toca el contenido", () => {
    const r = apply(defaults(), {
      style: { navidad: { palette: "granate-oro", buttonShape: "recto", sections: ["historias", "cierre"] } },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.config.style.navidad.palette).toBe("granate-oro");
    expect(r.config.style.navidad.sections).toEqual(["historias", "cierre"]);
    expect(r.config.style.navidad.snow).toBe("mucha");
    expect(r.config.navidad.headline).toBe(defaults().navidad.headline);
  });

  test("una paleta inventada o un color suelto se rechaza", () => {
    expect(apply(defaults(), { style: { navidad: { palette: "#ff0000" } } }).ok).toBe(false);
    expect(apply(defaults(), { style: { normal: { color: "red" } } }).ok).toBe(false);
  });

  test("secciones repetidas o vacías se rechazan", () => {
    expect(apply(defaults(), { style: { normal: { sections: ["puntos", "puntos"] } } }).ok).toBe(false);
    expect(apply(defaults(), { style: { normal: { sections: [] } } }).ok).toBe(false);
  });

  test("un estilo roto guardado vuelve a su valor de fábrica campo a campo", () => {
    const c = parse(JSON.stringify({ style: { navidad: { palette: "rosa", snow: "poca" } } }));
    expect(c.style.navidad.palette).toBe("pino-oro");
    expect(c.style.navidad.snow).toBe("poca");
  });

  test("lo resuelto lleva el estilo del diseño que se ve", () => {
    const c = defaults();
    c.mode = "navidad";
    c.style.navidad.motion = "ninguna";
    expect(resolve(c, new Date(), null, wa)?.style.motion).toBe("ninguna");
  });
});

describe("sección vieja «quien»", () => {
  test("una config guardada con `quien` sale con `preguntas`", () => {
    const raw = JSON.stringify({ style: { navidad: { sections: ["quien", "cierre"] } } });
    expect(parseCampaignConfig(raw).style.navidad.sections).toEqual(["preguntas", "cierre"]);
  });
});
