/**
 * Las herramientas de las páginas de campaña, por el servidor MCP DE VERDAD:
 * peticiones HTTP al `/api/mcp` del servidor de desarrollo que esté corriendo
 * (como lo haría un agente externo), con tokens MCP reales del OWNER de dev.
 *
 *   bun --env-file=../dayana-pnl/.env scripts/mcp/site-campaign-mcp-http-e2e.ts [http://localhost:3210]
 *
 * Comprueba: auth, tools/list por scope, site_campaign_get (normas, estilo y
 * opciones), que un cambio inválido no guarda nada, que un cambio de estilo
 * válido se ve en la página servida (`/?vista=navidad`), que queda auditado,
 * que create_free_event crea y publica un evento cuya página responde y al que
 * apunta el botón del inicio, el cupo premium y el video opcional de la
 * confirmación (`/gracias`: premium después de los pasos, video ↔ foto), y las
 * herramientas de diseño por código si ya están. Restaura la config de campaña y borra sus tokens al terminar.
 *
 * El evento publicado se QUEDA en dev (`--borrar-evento` lo borra): es el que
 * la dueña usa para probar «Reservar mi lugar». Sólo contra neondb_dev.
 */
export {};

const dbName = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? "").pathname;
  } catch {
    return "";
  }
})();
if (dbName !== "/neondb_dev") {
  console.error("Solo contra neondb_dev. DATABASE_URL apunta a otra base: no hago nada.");
  process.exit(1);
}

const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3210";
const DELETE_EVENT = process.argv.includes("--borrar-evento");

const { prisma } = await import("@/lib/db");
const { createMcpToken } = await import("@/lib/mcp/tokens");
const { CAMPAIGN_SETTING_KEY } = await import("@/lib/site-campaign/rules");
const { getSiteSetting, setSiteSetting, deleteSiteSetting } = await import("@/lib/crm/site-settings");

const PROTOCOL = "2025-06-18";
const results: string[] = [];
let failures = 0;
const check = (label: string, ok: boolean, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

let rpcId = 0;
const rpc = async (token: string | null, method: string, params: Record<string, unknown> = {}) => {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  const id = ++rpcId;
  const res = await fetch(`${BASE}/api/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await res.text();
  let body: { result?: Record<string, unknown>; error?: { message: string } } | null = null;
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    body =
      text
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => JSON.parse(l.slice(5).trim()))
        .find((m) => m.id === id) ?? null;
  } else if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  return { status: res.status, body };
};

const call = async (token: string, name: string, args: Record<string, unknown>) => {
  const res = await rpc(token, "tools/call", { name, arguments: args });
  const result = res.body?.result as
    | { isError?: boolean; content?: { text?: string }[]; structuredContent?: Record<string, unknown> }
    | undefined;
  const text = result?.content?.[0]?.text ?? "";
  let data: Record<string, unknown> | null = result?.structuredContent ?? null;
  if (!data && text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { status: res.status, rpcError: res.body?.error?.message ?? null, isError: Boolean(result?.isError), text, data };
};

const listTools = async (token: string) => {
  const res = await rpc(token, "tools/list");
  return ((res.body?.result?.tools ?? []) as { name: string }[]).map((t) => t.name);
};

const page = async (path: string) => {
  const res = await fetch(`${BASE}${path}`, { cache: "no-store" });
  return { status: res.status, html: await res.text() };
};

const tokenIds: string[] = [];
const originalSetting = await getSiteSetting(CAMPAIGN_SETTING_KEY);
let eventId: string | null = null;

try {
  const owner = await prisma.staffUser.findFirst({
    where: { role: "OWNER", isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, role: true },
  });
  if (!owner) throw new Error("No hay OWNER activo en neondb_dev.");
  const mk = async (name: string, scopes: string[]) => {
    const { token, record } = await createMcpToken({ staff: owner, name: `e2e campaña ${name}`, scopes, expiresInDays: 30 });
    tokenIds.push(record.id);
    return token;
  };
  const full = await mk("completo", ["read", "edit", "execute"]);
  const reader = await mk("lectura", ["read"]);

  // ── auth + catálogo ─────────────────────────────────────────────────────
  const init = await rpc(full, "initialize", {
    protocolVersion: PROTOCOL,
    capabilities: {},
    clientInfo: { name: "campana-http-e2e", version: "1.0.0" },
  });
  check("initialize por HTTP con token del OWNER", init.status === 200, `HTTP ${init.status}`);
  check("sin token → 401", (await rpc(null, "tools/list")).status === 401);

  const names = await listTools(full);
  for (const t of ["site_campaign_get", "site_campaign_update", "create_free_event", "update_free_webinar"]) {
    check(`tools/list (completo) incluye ${t}`, names.includes(t));
  }
  const readerNames = await listTools(reader);
  check("token de solo lectura ve site_campaign_get", readerNames.includes("site_campaign_get"));
  check("token de solo lectura NO ve site_campaign_update", !readerNames.includes("site_campaign_update"));
  check("token de solo lectura NO ve create_free_event", !readerNames.includes("create_free_event"));
  const denied = await call(reader, "site_campaign_update", { patch: { mode: "apagado" } });
  check("solo lectura no puede cambiar la página", denied.isError || Boolean(denied.rpcError), denied.rpcError ?? denied.text.slice(0, 80));

  // ── leer ────────────────────────────────────────────────────────────────
  const got = await call(full, "site_campaign_get", {});
  const cfg = got.data?.config as { style?: { navidad?: { palette?: string } } } | undefined;
  check("site_campaign_get responde", !got.isError && Boolean(got.data), got.isError ? got.text.slice(0, 120) : "");
  check("trae las normas", Array.isArray(got.data?.rules) && (got.data?.rules as unknown[]).length > 3);
  check("trae el estilo de cada diseño", Boolean(cfg?.style?.navidad?.palette));
  check("trae las opciones de estilo", Boolean((got.data?.styleOptions as Record<string, unknown> | undefined)?.palette));

  // ── cambio inválido: no guarda nada ─────────────────────────────────────
  const before = await getSiteSetting(CAMPAIGN_SETTING_KEY);
  const bad = await call(full, "site_campaign_update", {
    patch: { style: { navidad: { palette: "#ff0000" } }, navidad: { headline: "Solo hoy a $50.000" } },
  });
  check("paleta inventada + precio → rechazado", bad.data?.ok === false, JSON.stringify(bad.data?.errors ?? bad.text).slice(0, 160));
  check("…y no se guardó nada", (await getSiteSetting(CAMPAIGN_SETTING_KEY)) === before);

  // ── cambio de estilo válido: se ve en la página servida ─────────────────
  const good = await call(full, "site_campaign_update", {
    patch: { style: { navidad: { palette: "granate-oro", buttonShape: "recto", sections: ["historias", "puntos", "cierre"] } } },
  });
  check("cambio de estilo válido se guarda", good.data?.ok === true, good.isError ? good.text.slice(0, 160) : "");
  const home = await page("/?vista=navidad");
  check("el inicio servido usa la paleta nueva", home.html.includes("cmp-pal--granate-oro"));
  check("…y la forma de botón nueva", home.html.includes("cmp-shape--recto"));
  const iStories = home.html.indexOf('id="cmp-stories"');
  const iPoints = home.html.indexOf('id="cmp-points"');
  check("…y el orden de secciones nuevo (historias antes que puntos)", iStories > 0 && iPoints > iStories);
  check("…y quitó «Quién es Dayana»", !home.html.includes('id="cmp-about"'));
  const audit = await prisma.auditLog.findFirst({ where: { entityId: "site.campaign" }, orderBy: { createdAt: "desc" } });
  check("el cambio quedó auditado", Boolean(audit && Date.now() - audit.createdAt.getTime() < 120_000));

  // ── crear y publicar un evento gratuito hablando ────────────────────────
  const created = await call(full, "create_free_event", {
    headline: "Cierra tu año en paz (demo)",
    startsAtDate: "2026-12-18",
    startsAtTime: "19:00",
    subheadline: "Encuentro en vivo y gratuito con Dayana para soltar lo que pesa de este año.",
    learnItems: ["Soltar lo que pesa", "Cerrar el año en calma", "Tu intención para el próximo"],
    publish: true,
  });
  const ev = created.data?.event as { id?: string; slug?: string } | undefined;
  eventId = ev?.id ?? null;
  check("create_free_event crea el evento", Boolean(ev?.slug), created.isError ? created.text.slice(0, 160) : "");
  check("…y lo publica", created.data?.published === true, String(created.data?.publishError ?? ""));
  if (ev?.slug) {
    const evPage = await page(`/eventos-gratuitos/${ev.slug}`);
    check("la página del evento responde 200", evPage.status === 200, `HTTP ${evPage.status}`);
    // El inicio navideño agenda la llamada; el evento va en /enlaces y en el anuncio.
    const homeEv = await page("/?vista=navidad");
    check("el inicio navideño agenda la llamada (wa.me)", homeEv.html.includes("wa.me/"));
    const enl = await page("/enlaces?vista=navidad");
    check("/enlaces destaca el evento", enl.html.includes(`/eventos-gratuitos/${ev.slug}`));
    check("…con el botón de WhatsApp directo", enl.html.includes("Escribir a Dayana por WhatsApp"));
    const now = (await call(full, "site_campaign_get", {})).data?.now as
      | { action?: string; announcement?: { href?: string } | null }
      | undefined;
    check("site_campaign_get: acción llamada y anuncio al evento", now?.action === "llamada" && Boolean(now?.announcement?.href?.endsWith(`/eventos-gratuitos/${ev.slug}`)), JSON.stringify(now?.announcement ?? null).slice(0, 120));

    // ── cupo premium del evento (página de confirmación) ──────────────────
    check("tools/list incluye free_event_premium_set", names.includes("free_event_premium_set"));
    check("solo lectura NO ve free_event_premium_set", !readerNames.includes("free_event_premium_set"));
    const badPremium = await call(full, "free_event_premium_set", {
      premium: { enabled: true, title: "VIP", pitch: "x", priceLabel: "USD 37", compareAtLabel: null, extras: ["a"], ctaLabel: "Pagar", checkoutPath: "https://paypal.me/otra", ribbon: null },
    });
    check("premium con pago externo → rechazado", badPremium.data?.ok === false, JSON.stringify(badPremium.data?.errors ?? badPremium.text).slice(0, 120));
    const premiumTitle = "Cupo Premium (demo)";
    const goodPremium = await call(full, "free_event_premium_set", {
      premium: {
        enabled: true,
        title: premiumTitle,
        pitch: "Todo lo del encuentro gratis y un acompañamiento más cercano para cerrar tu año.",
        priceLabel: "USD 37",
        compareAtLabel: "antes USD 97",
        extras: ["Material exclusivo hecho por Dayana", "Tus preguntas se responden primero en el encuentro", "Grabación del encuentro por 7 días"],
        ctaLabel: "Quiero el cupo premium",
        checkoutPath: "/pagar/p/therapy-1",
        ribbon: "Recomendado por Dayana",
      },
    });
    check("premium válido se guarda", goodPremium.data?.ok === true, goodPremium.isError ? goodPremium.text.slice(0, 160) : "");
    const gotPremium = await call(full, "free_event_premium_get", {});
    check("free_event_premium_get lo devuelve", JSON.stringify(gotPremium.data ?? {}).includes(premiumTitle), gotPremium.text.slice(0, 120));
    const thanks = await page(`/eventos-gratuitos/${ev.slug}/gracias`);
    check("la página de gracias responde 200", thanks.status === 200, `HTTP ${thanks.status}`);
    check("…y muestra el cupo premium", thanks.html.includes(premiumTitle));
    check("…con el pago del sitio", thanks.html.includes("/pagar/p/therapy-1"));
    // El premium va DESPUÉS de los pasos: nunca en la primera pantalla.
    const iPasos = thanks.html.indexOf('id="gr-pasos"');
    const iPremium = thanks.html.indexOf('id="gr-cupos"');
    check("…el premium va después de los pasos (no en la primera pantalla)", iPasos > 0 && iPremium > iPasos);
    check("…y el precio no sale en la portada", !thanks.html.slice(0, iPasos).includes("USD 37"));

    // ── video de la confirmación (opcional) ───────────────────────────────
    check("tools/list incluye free_event_confirmation_set", names.includes("free_event_confirmation_set"));
    check("solo lectura NO ve free_event_confirmation_set", !readerNames.includes("free_event_confirmation_set"));
    const badVideo = await call(full, "free_event_confirmation_set", { video: { videoUrl: "https://vimeo.com/123456" } });
    check("video que no es de YouTube → rechazado", badVideo.data?.ok === false, JSON.stringify(badVideo.data?.errors ?? badVideo.text).slice(0, 120));
    const badTitle = await call(full, "free_event_confirmation_set", {
      video: { videoUrl: "https://youtu.be/SVR7_4Z5VJ4", title: "Sólo hoy USD 37" },
    });
    check("título con precio → rechazado", badTitle.data?.ok === false, JSON.stringify(badTitle.data?.errors ?? badTitle.text).slice(0, 120));
    const videoTitle = "Un mensaje de Dayana (demo)";
    const goodVideo = await call(full, "free_event_confirmation_set", {
      video: { videoUrl: "https://www.youtube.com/watch?v=SVR7_4Z5VJ4&t=3s", title: videoTitle },
    });
    check("video válido se guarda (sólo el id)", goodVideo.data?.ok === true && JSON.stringify(goodVideo.data?.video ?? {}).includes('"youtubeId":"SVR7_4Z5VJ4"'), goodVideo.isError ? goodVideo.text.slice(0, 160) : "");
    const gotVideo = await call(full, "free_event_confirmation_get", {});
    check("free_event_confirmation_get lo devuelve", JSON.stringify(gotVideo.data ?? {}).includes("SVR7_4Z5VJ4"), gotVideo.text.slice(0, 120));
    const withVideo = await page(`/eventos-gratuitos/${ev.slug}/gracias`);
    check("/gracias muestra el video (reproductor en la página)", withVideo.html.includes(`Ver el video: ${videoTitle}`) && withVideo.html.includes("SVR7_4Z5VJ4"));
    const removed = await call(full, "free_event_confirmation_set", { remove: true });
    check("remove:true borra el video", removed.data?.ok === true && removed.data?.video === null, removed.text.slice(0, 120));
    const noVideo = await page(`/eventos-gratuitos/${ev.slug}/gracias`);
    check("…y /gracias vuelve a la foto de Dayana", !noVideo.html.includes("SVR7_4Z5VJ4") && noVideo.html.includes("te espera en vivo"));
    const videoAudit = await prisma.auditLog.findFirst({ where: { entityId: `free_event.confirmation.${eventId}` }, orderBy: { createdAt: "desc" } });
    check("el video quedó auditado", Boolean(videoAudit && Date.now() - videoAudit.createdAt.getTime() < 120_000));
  }

  // ── diseño por código (si ya está registrado) ───────────────────────────
  if (names.includes("site_design_files")) {
    const files = await call(full, "site_design_files", {});
    check("site_design_files responde (lista o pide la clave de GitHub)", !files.rpcError, files.text.slice(0, 160));
    const forbidden = await call(full, "site_design_propose", {
      title: "prueba prohibida",
      summary: "intenta tocar la base",
      files: [{ path: "lib/db.ts", content: "export const x = 1;" }],
    });
    check(
      "site_design_propose rechaza un archivo fuera de diseño",
      forbidden.data?.error === "invalid",
      forbidden.text.slice(0, 160)
    );
    check("token de solo lectura NO ve site_design_propose", !readerNames.includes("site_design_propose"));
  } else {
    results.push("SKIP  herramientas de diseño por código aún no registradas");
  }
} finally {
  if (originalSetting === null) await deleteSiteSetting(CAMPAIGN_SETTING_KEY);
  else await setSiteSetting(CAMPAIGN_SETTING_KEY, originalSetting);
  if (eventId && DELETE_EVENT) await prisma.freeWebinar.delete({ where: { id: eventId } }).catch(() => {});
  if (tokenIds.length) await prisma.mcpAccessToken.deleteMany({ where: { id: { in: tokenIds } } });
  await prisma.$disconnect();
}

console.log(results.join("\n"));
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo bien");
if (eventId && !DELETE_EVENT) console.log(`Evento de demo publicado en dev: ${eventId}`);
process.exit(failures ? 1 : 0);
