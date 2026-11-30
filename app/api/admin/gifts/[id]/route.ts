import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, readJson, withStaff } from "@/lib/api/handler";
import { campaignResults, createCampaignReminder } from "@/lib/crm/gifts/campaign";
import { cancelGift, getGift, processGiftBatch } from "@/lib/crm/gifts/send";
import { canBroadcastNotifications } from "@/lib/crm/staff-permissions";

export const dynamic = "force-dynamic";
// Una tanda de 10 entregas (algunas con varios archivos por WhatsApp) cabe de sobra.
export const maxDuration = 120;

type Params = { id: string };

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("next") }),
  z.object({ action: z.literal("cancel") }),
  // Campaña: un recordatorio a quien no respondió (una vez por campaña).
  z.object({ action: z.literal("remind"), message: z.string().trim().min(10).max(900) }),
]);

export const GET = withStaff<Params>("read", async ({ params, staff }) => {
  const gift = await getGift(params.id);
  if (!gift) return apiError("not_found", 404);
  const results = gift.kind === "campana" ? await campaignResults(gift.id).catch(() => null) : null;
  return NextResponse.json({ ...gift, results, canSend: canBroadcastNotifications(staff.role) });
});

/** `next`: la siguiente tanda (la página la pide hasta terminar). `cancel`: detiene lo que falta. */
export const POST = withStaff<Params>("write", async ({ req, staff, params }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError("invalid_body", 400);
  if (!canBroadcastNotifications(staff.role)) {
    return apiError("forbidden", 403, { message: "Solo la dueña puede enviar regalos." });
  }
  if (parsed.data.action === "remind") {
    const r = await createCampaignReminder({ sendId: params.id, message: parsed.data.message, staffId: staff.id });
    if (r.status === "not_found") return apiError("not_found", 404);
    if (r.status === "empty") return apiError("empty_audience", 400, { message: "No queda nadie a quien recordarle: todas respondieron, se dieron de baja o ya tuvieron su recordatorio." });
    return NextResponse.json(r);
  }
  if (parsed.data.action === "cancel") {
    await cancelGift({ sendId: params.id, staffId: staff.id });
    return NextResponse.json({ ok: true });
  }
  try {
    return NextResponse.json(await processGiftBatch({ sendId: params.id, staffId: staff.id }));
  } catch (e) {
    if (e instanceof Error && e.message === "not_found") return apiError("not_found", 404);
    throw e;
  }
});
