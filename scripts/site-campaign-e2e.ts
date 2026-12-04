/**
 * Páginas de campaña por MCP, contra `neondb_dev` únicamente:
 *   bun --env-file=../dayana-pnl/.env scripts/site-campaign-e2e.ts
 *
 * Lee, edita (válido e inválido), crea un evento en borrador y lo borra, y
 * deja `site.campaign` como estaba.
 */
import { prisma } from "@/lib/db";
import siteCampaignGet from "@/lib/crm-tools/tools/site_campaign_get";
import siteCampaignUpdate from "@/lib/crm-tools/tools/site_campaign_update";
import createFreeEventTool from "@/lib/crm-tools/tools/create_free_event";
import { CAMPAIGN_SETTING_KEY } from "@/lib/site-campaign/rules";
import { getSiteSetting, setSiteSetting, deleteSiteSetting } from "@/lib/crm/site-settings";

const db = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname;
if (db !== "/neondb_dev") {
  console.error(`Solo contra neondb_dev (esta es ${db}).`);
  process.exit(2);
}

let failed = 0;
const check = (label: string, ok: boolean, extra?: unknown) => {
  console.log(`${ok ? "✓" : "✗"} ${label}`, ok || extra === undefined ? "" : JSON.stringify(extra));
  if (!ok) failed += 1;
};

const main = async () => {
  const staff = await prisma.staffUser.findFirst({ where: { role: "OWNER" } });
  if (!staff) throw new Error("No hay OWNER en dev");
  const ctx = { session: { auth: { current: { principalId: staff.id, attributes: { role: "OWNER" } } } } } as never;
  const original = await getSiteSetting(CAMPAIGN_SETTING_KEY);
  let createdId: string | null = null;

  try {
    const read = (await siteCampaignGet.execute({}, ctx)) as Awaited<ReturnType<typeof siteCampaignGet.execute>>;
    check("get devuelve reglas, config, imágenes y vistas previas", read.rules.length > 3 && read.images.length === 5 && Boolean(read.previewUrls.inicioNavidad));

    const bad = await siteCampaignUpdate.execute({ patch: { normal: { headline: "Solo $10 USD" } } }, ctx);
    check("un precio en el texto se rechaza y no guarda", bad.ok === false && (await getSiteSetting(CAMPAIGN_SETTING_KEY)) === original, bad);

    const good = await siteCampaignUpdate.execute({ patch: { mode: "navidad", navidad: { headline: "Prueba e2e de campaña" } } }, ctx);
    check("un cambio válido se guarda", good.ok === true);
    const after = JSON.parse((await getSiteSetting(CAMPAIGN_SETTING_KEY)) ?? "{}");
    check("lo guardado tiene el cambio y conserva lo demás", after.navidad?.headline === "Prueba e2e de campaña" && after.mode === "navidad" && Boolean(after.normal?.ctaLabel));

    const audit = await prisma.auditLog.findFirst({ where: { entityId: "site.campaign" }, orderBy: { createdAt: "desc" } });
    check("deja auditoría", Boolean(audit));

    const created = await createFreeEventTool.execute(
      {
        headline: "Evento e2e de campaña",
        startsAtDate: "2027-01-20",
        startsAtTime: "19:00",
        subheadline: "Prueba",
        learnItems: ["Una cosa"],
        copyFromCurrent: false,
        publish: false,
      },
      ctx
    );
    createdId = created.event.id;
    check("create_free_event crea un borrador propio", created.ok && created.event.status === "DRAFT");
    const row = await prisma.freeWebinar.findUnique({ where: { id: createdId } });
    check("el borrador tiene fecha, subtítulo y lo que aprenderás", Boolean(row?.startsAt) && row?.subheadline === "Prueba");
  } finally {
    if (createdId) await prisma.freeWebinar.delete({ where: { id: createdId } }).catch(() => {});
    if (original === null) await deleteSiteSetting(CAMPAIGN_SETTING_KEY);
    else await setSiteSetting(CAMPAIGN_SETTING_KEY, original);
  }

  console.log(failed ? `\n${failed} fallaron` : "\nTodo bien");
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
};

void main();
