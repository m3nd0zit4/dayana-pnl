import { prisma } from "@/lib/db";
import { phoneFromWhatsAppId } from "@/lib/phone";

import type { CampaignInfo } from "./campaign-reply";

/** La campaña (un `GiftSend` de tipo `campana`) por su id, o null. */
export const loadCampaign = async (sendId: string): Promise<CampaignInfo | null> => {
  const s = await prisma.giftSend.findUnique({ where: { id: sendId }, select: { id: true, kind: true, title: true, offer: true, endsAt: true } });
  if (!s || s.kind !== "campana") return null;
  return { sendId: s.id, title: s.title, offer: s.offer, endsAt: s.endsAt };
};

/**
 * «No me interesa» (30-nov): la persona sale de las próximas campañas. Por el contacto del chat
 * o, sin él, por su número. Devuelve si encontró a quién.
 */
export const optOutOfCampaigns = async (input: { contactId: string | null; phone: string | null; now?: Date }): Promise<boolean> => {
  let contactId = input.contactId;
  if (!contactId && input.phone) {
    const phoneE164 = phoneFromWhatsAppId(input.phone)?.phoneE164;
    if (phoneE164) contactId = (await prisma.contact.findUnique({ where: { phoneE164 }, select: { id: true } }))?.id ?? null;
  }
  if (!contactId) return false;
  await prisma.contact.updateMany({ where: { id: contactId, marketingOptOutAt: null }, data: { marketingOptOutAt: input.now ?? new Date() } });
  return true;
};
