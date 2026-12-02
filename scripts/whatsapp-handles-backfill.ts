/**
 * Guarda el «@usuario» de WhatsApp en los chats que ya existían (dueña, 2-dic: «algunos números
 * no tienen visible el número de teléfono pero sí tienen un arroba de usuario… que se guarde»).
 *
 * Lo lee de los avisos de WhatsApp guardados (`meta_webhook_payloads`, últimos 30 días):
 * `contacts[].profile.username` del contacto cuyo `user_id` o `wa_id` es el del chat. Solo llena
 * `participant_handle` vacío; no toca nada más.
 *
 *   bun --env-file=.env run scripts/whatsapp-handles-backfill.ts          # solo lista
 *   bun --env-file=.env run scripts/whatsapp-handles-backfill.ts --apply  # guarda
 */
import { prisma } from "@/lib/db";
import { whatsAppHandle } from "@/lib/meta/inbound";

const apply = process.argv.includes("--apply");

type Row = { id: string; external_thread_id: string; username: string; wa_id: string | null };

const main = async () => {
  const rows = await prisma.$queryRaw<Row[]>`
    WITH ct AS (
      SELECT p.received_at, x
      FROM meta_webhook_payloads p, jsonb_path_query(p.raw, 'strict $.**.contacts[*]') x
      WHERE p.raw::text LIKE '%"username"%'
    )
    SELECT DISTINCT ON (c.id) c.id, c.external_thread_id, ct.x->'profile'->>'username' AS username, ct.x->>'wa_id' AS wa_id
    FROM conversations c
    JOIN ct ON (ct.x->>'user_id' = c.external_thread_id OR ct.x->>'wa_id' = c.external_thread_id)
    WHERE c.channel = 'WHATSAPP' AND c.participant_handle IS NULL AND ct.x->'profile'->>'username' IS NOT NULL
    ORDER BY c.id, ct.received_at DESC`;

  let saved = 0;
  for (const r of rows) {
    const handle = whatsAppHandle(r.username);
    if (!handle) continue;
    const noPhone = !/^\d+$/.test(r.external_thread_id);
    console.log(`${noPhone ? "sin número" : "con número"}  ${handle}${noPhone && r.wa_id ? `  (WhatsApp también mandó su número: +${r.wa_id})` : ""}`);
    if (apply) {
      const res = await prisma.conversation.updateMany({ where: { id: r.id, participantHandle: null }, data: { participantHandle: handle } });
      saved += res.count;
    }
  }
  console.log(`\n${rows.length} chats con @usuario en los avisos${apply ? `; guardados: ${saved}` : " (sin cambios: usa --apply)"}.`);
};

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
