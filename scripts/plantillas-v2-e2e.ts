/**
 * Plantillas v2 (1-dic), contra neondb_dev, sin llamar a WhatsApp:
 * 1. con la v2 pendiente el CRM usa la vieja; aprobada, la nueva;
 * 2. una vieja de Utilidad no se cambia por una nueva que Meta pasó a Marketing;
 * 3. el botón dinámico del envío lleva /l/<código> que abre el enlace de la cita;
 * 4. «Quitar de WhatsApp» la vieja: no mientras la nueva no esté aprobada.
 *
 *   bun --env-file=.env scripts/plantillas-v2-e2e.ts
 */
import { prisma } from "@/lib/db";
import { urlButtonsFor } from "@/lib/crm/whatsapp-template-buttons";
import { approvedTemplateFor, deleteRetiredWhatsAppTemplate } from "@/lib/crm/whatsapp-templates";
import { decodeShortLink } from "@/lib/short-link";

const db = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname;
if (db !== "/neondb_dev") {
  console.error(`La base es ${db}, no /neondb_dev: no corro.`);
  process.exit(1);
}

let failed = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "✔" : "✘"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed++;
};

const OLD = "cita_recordatorio";
const NEW = "cita_recordatorio_v2";
const before = await prisma.messageTemplate.findMany({ where: { key: { in: [OLD, NEW] } } });

const upsert = (key: string, status: string, category: string) =>
  prisma.messageTemplate.upsert({
    where: { key_locale: { key, locale: "es" } },
    create: { key, title: key, locale: "es", body: "Hola {{nombre}}", metaTemplateName: key, metaTemplateLang: "es", metaApprovalStatus: status, metaCategory: category, metaVarNames: ["nombre"] },
    update: { metaTemplateName: key, metaApprovalStatus: status, metaCategory: category },
  });

try {
  await upsert(OLD, "APPROVED", "UTILITY");
  await upsert(NEW, "PENDING", "UTILITY");
  check("pendiente la nueva: sale la vieja", (await approvedTemplateFor(OLD))?.key === OLD);

  let refused = false;
  try {
    await deleteRetiredWhatsAppTemplate(OLD);
  } catch (e) {
    refused = e instanceof Error && e.message.includes("Todavía no está en uso");
  }
  check("no se puede quitar la vieja mientras la nueva no esté aprobada", refused);

  await upsert(NEW, "APPROVED", "MARKETING");
  check("nueva aprobada como Marketing: sigue la vieja de Utilidad", (await approvedTemplateFor(OLD))?.key === OLD);

  await upsert(NEW, "APPROVED", "UTILITY");
  check("nueva aprobada como Utilidad: sale la nueva", (await approvedTemplateFor(OLD))?.key === NEW);

  const meet = "https://meet.google.com/abc-defg-hij";
  const buttons = urlButtonsFor("evento_acceso_v2", { enlace: meet }) ?? [];
  check("botón dinámico en la posición 1 (después de «Ya no puedo asistir»)", buttons[0]?.index === 1);
  check("/l/<código> abre el enlace", decodeShortLink(buttons[0]?.suffix ?? "") === meet);
  const noLink = urlButtonsFor("evento_acceso_v2", {}) ?? [];
  check("sin enlace: la página de inicio", decodeShortLink(noLink[0]?.suffix ?? "") === "https://www.dayanabeltran.com/");
  check("plantilla sin botón dinámico: nada", urlButtonsFor("cita_recordatorio_v2", { enlace: meet }) === undefined);
} finally {
  // Deja la base como estaba.
  await prisma.messageTemplate.deleteMany({ where: { key: { in: [OLD, NEW] } } });
  for (const row of before) await prisma.messageTemplate.create({ data: row });
  await prisma.$disconnect();
}

console.log(failed ? `\n${failed} fallaron` : "\nTodo bien");
process.exit(failed ? 1 : 0);
