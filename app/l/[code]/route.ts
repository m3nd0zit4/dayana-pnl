import { NextResponse } from "next/server";

import { decodeShortLink } from "@/lib/short-link";
import { SITE_HOME } from "@/lib/crm/whatsapp-templates-v2";

export const dynamic = "force-dynamic";

/**
 * Botón de enlace de una plantilla de WhatsApp (`lib/short-link.ts`): abre el enlace firmado.
 * Un código roto no deja a nadie en un error: va a la página de inicio.
 */
export const GET = async (_req: Request, { params }: { params: Promise<{ code: string }> }) => {
  const { code } = await params;
  const target = decodeShortLink(decodeURIComponent(code));
  return NextResponse.redirect(target ?? SITE_HOME, { status: 302, headers: { "Cache-Control": "no-store" } });
};
