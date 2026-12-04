import type { Metadata } from "next";
import { notFound } from "next/navigation";
import FreeEventThanksPage from "@/app/components/webinar/FreeEventThanksPage";
import { BRAND } from "@/lib/contact";
import { getOpenFreeEvent } from "@/lib/crm/free-webinar";
import { getServerUserCountry } from "@/lib/geo/user-country";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Tu lugar está reservado | ${BRAND.name}`,
  robots: { index: false, follow: false },
};

/** «Gracias» del evento publicado ahora (la dirección de siempre). */
const Page = async ({ searchParams }: { searchParams: Promise<{ vista?: string | string[] }> }) => {
  const event = await getOpenFreeEvent();
  if (!event) notFound();
  const [userCountry, { vista }] = await Promise.all([getServerUserCountry(), searchParams]);
  return <FreeEventThanksPage event={event} userCountry={userCountry} vista={vista} />;
};

export default Page;
