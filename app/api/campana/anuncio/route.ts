import { NextResponse } from "next/server";
import { getResolvedCampaign } from "@/lib/site-campaign/store";

export const dynamic = "force-dynamic";

const HEADERS = {
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
};

/**
 * El anuncio que sale al bajar por las páginas públicas
 * (`CampaignAnnouncement`). Nunca falla: ante cualquier error responde
 * `announcement: null` y la página sigue sin anuncio.
 *
 * `targetPath` es la página a la que lleva el botón (null si abre WhatsApp):
 * ahí no se muestra, sería anunciar la página en la que ya está.
 */
export async function GET() {
  try {
    const campaign = await getResolvedCampaign();
    const announcement = campaign?.announcement ?? null;
    return NextResponse.json(
      {
        design: campaign?.design ?? null,
        announcement,
        targetPath: announcement && !announcement.external ? announcement.href : null,
        style: campaign ? { palette: campaign.style.palette, buttonShape: campaign.style.buttonShape } : null,
      },
      { headers: HEADERS }
    );
  } catch {
    return NextResponse.json({ design: null, announcement: null, targetPath: null }, { headers: HEADERS });
  }
}
