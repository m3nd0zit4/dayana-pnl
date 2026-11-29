import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, readJson, withStaff } from "@/lib/api/handler";
import { cancelGift, getGift, processGiftBatch } from "@/lib/crm/gifts/send";
import { canBroadcastNotifications } from "@/lib/crm/staff-permissions";

export const dynamic = "force-dynamic";
// Una tanda de 10 entregas (algunas con varios archivos por WhatsApp) cabe de sobra.
export const maxDuration = 120;

type Params = { id: string };

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("next") }),
  z.object({ action: z.literal("cancel") }),
]);

export const GET = withStaff<Params>("read", async ({ params, staff }) => {
  const gift = await getGift(params.id);
  if (!gift) return apiError("not_found", 404);
  return NextResponse.json({ ...gift, canSend: canBroadcastNotifications(staff.role) });
});

/** `next`: la siguiente tanda (la página la pide hasta terminar). `cancel`: detiene lo que falta. */
export const POST = withStaff<Params>("write", async ({ req, staff, params }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError("invalid_body", 400);
  if (!canBroadcastNotifications(staff.role)) {
    return apiError("forbidden", 403, { message: "Solo la dueña puede enviar regalos." });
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
