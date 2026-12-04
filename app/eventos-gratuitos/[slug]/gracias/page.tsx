import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import FreeEventThanksPage from "@/app/components/webinar/FreeEventThanksPage";
import { pickVista } from "@/app/components/webinar/event-view";
import { BRAND } from "@/lib/contact";
import { isFreeEventEnded } from "@/lib/crm/free-event-rules";
import { findFreeEventByPublicSlug, getOpenFreeEvent } from "@/lib/crm/free-webinar";
import { getServerUserCountry } from "@/lib/geo/user-country";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Tu lugar está reservado | ${BRAND.name}`,
  robots: { index: false, follow: false },
};

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ vista?: string | string[] }>;
};

/**
 * «Gracias» de un evento concreto (adonde lleva el formulario de su página):
 *
 * - el alias del evento actual → el evento abierto ahora;
 * - una URL vieja → la de ahora;
 * - borrador o inexistente → 404;
 * - ya realizado → su página (que cuenta qué pasó);
 * - publicado o con inscripciones cerradas → la confirmación (quien se
 *   inscribió justo antes del cierre también llega aquí).
 */
const Page = async ({ params, searchParams }: PageProps) => {
  const [{ slug }, { vista }] = await Promise.all([params, searchParams]);
  const v = pickVista(vista);
  const query = v ? `?vista=${v}` : "";

  const found = await findFreeEventByPublicSlug(slug);
  if (found.kind === "redirect") redirect(`${found.to}/gracias${query}`);
  if (found.kind === "not_found") notFound();

  const event = found.kind === "current" ? await getOpenFreeEvent() : found.event;
  if (!event || event.status === "DRAFT") notFound();
  if (isFreeEventEnded(event)) redirect(`${event.publicPath}${query}`);

  const userCountry = await getServerUserCountry();
  return <FreeEventThanksPage event={event} userCountry={userCountry} vista={v} />;
};

export default Page;
