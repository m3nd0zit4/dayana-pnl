import { prisma } from "@/lib/db";

import type { GiftContent, GiftFile, GiftLink } from "./types";
import { verifyGiftToken } from "./token";

/**
 * Lo que la página del regalo y su ruta de archivos comparten: verifica el
 * token y que la persona tenga de verdad una entrega de ese envío.
 */
export type GiftAccess = {
  sendId: string;
  contactId: string;
  contactFirstName: string | null;
  content: Pick<GiftContent, "title" | "message">;
  links: GiftLink[];
  files: GiftFile[];
};

export const loadGiftAccess = async (token: string): Promise<GiftAccess | null> => {
  let parsed: { sendId: string; contactId: string } | null;
  try {
    parsed = verifyGiftToken(token);
  } catch (e) {
    console.error("[regalo] no se pudo verificar el token", e instanceof Error ? e.message : e);
    return null;
  }
  if (!parsed) return null;

  const send = await prisma.giftSend.findUnique({
    where: { id: parsed.sendId },
    select: { id: true, status: true, title: true, message: true, links: true, files: true },
  });
  if (!send || send.status === "CANCELLED") return null;

  const delivery = await prisma.giftDelivery.findFirst({
    where: { sendId: send.id, contactId: parsed.contactId, status: { not: "CANCELLED" } },
    select: { id: true, contact: { select: { firstName: true } } },
  });
  if (!delivery) return null;

  return {
    sendId: send.id,
    contactId: parsed.contactId,
    contactFirstName: delivery.contact.firstName ?? null,
    content: { title: send.title, message: send.message },
    links: Array.isArray(send.links) ? (send.links as GiftLink[]) : [],
    files: Array.isArray(send.files) ? (send.files as GiftFile[]) : [],
  };
};
