import type { Metadata } from "next";
import { notFound } from "next/navigation";

import WhatsAppButton from "@/app/components/campana/WhatsAppButton";
import CallFrame from "@/app/components/llamada/CallFrame";
import MyCall from "@/app/components/llamada/MyCall";
import { MyCallPick } from "@/app/components/llamada/MyCallPick";
import { body, h2 } from "@/app/components/llamada/MyCallUi";
import { MyCallWhen } from "@/app/components/llamada/MyCallWhen";
import { pickVista } from "@/app/components/webinar/event-view";
import { BRAND, buildWhatsAppUrl } from "@/lib/contact";
import { getFunnelPage, type FunnelPage } from "@/lib/crm/call-funnel/server";
import { getCampaignLook } from "@/lib/site-campaign/store";

export const dynamic = "force-dynamic";

/**
 * La página lleva la cita de una persona tras un enlace secreto. `noindex` y
 * sin canónica (la del sitio apuntaría a la portada); el título es el mismo
 * para todos: el nombre nunca va en los metadatos. `referrer: same-origin`
 * para que la dirección —que ES el secreto— no viaje como referente a WhatsApp,
 * Google Calendar ni a ningún otro sitio al que se salga desde aquí.
 */
export const metadata: Metadata = {
  title: "Tu llamada con Dayana",
  robots: { index: false, follow: false },
  alternates: { canonical: null },
  referrer: "same-origin",
};

type PageProps = {
  params: Promise<{ token: string }>;
  /** `?vista=navidad|normal`: vista previa de un diseño. */
  searchParams: Promise<{ vista?: string | string[] }>;
};

const STEPS = [
  {
    title: "Te llama por WhatsApp",
    text: "A la hora de tu llamada, Dayana te llama desde su número. No hay enlace ni videollamada: ten tu WhatsApp a la mano.",
  },
  {
    title: "Busca un espacio tranquilo",
    text: "Un lugar donde puedas hablar sin interrupciones durante esos minutos.",
  },
  {
    title: "Hace tu evaluación",
    text: "Con lo que le cuentes de dónde estás hoy y adónde quieres llegar, Dayana hace tu evaluación para ofrecerte el mejor servicio.",
  },
  {
    title: "Te cuenta qué te ayudaría",
    text: "Te propone el camino que te sirve: sesiones 1 a 1, un taller o las dos cosas. La llamada es gratis y sin compromiso.",
  },
] as const;

/** «Qué va a pasar»: texto fijo, se pinta en el servidor y entra en `MyCall` como hijo. */
const WhatHappens = () => (
  <section aria-labelledby="mi-llamada-que-pasa" className="mt-12 border-t border-foreground/10 pt-10">
    <h2 id="mi-llamada-que-pasa" className={h2}>
      Qué va a pasar
    </h2>
    <ol className="mt-6 flex flex-col gap-6">
      {STEPS.map((step, i) => (
        <li key={step.title} className="flex gap-4">
          <span aria-hidden="true" className="pt-0.5 font-[font2] text-sm tabular-nums text-primary">
            0{i + 1}
          </span>
          <div>
            <h3 className="font-[font2] text-base leading-snug">{step.title}</h3>
            <p className={`mt-1 ${body}`}>{step.text}</p>
          </div>
        </li>
      ))}
    </ol>
  </section>
);

/**
 * La hora de la llamada ya pasó. Aquí no se ofrece el selector de horas: una
 * segunda llamada gratis la decide Dayana, así que el siguiente paso es
 * escribirle.
 */
const pastCopy = (page: FunnelPage) => {
  const talked = page.stage === "hablaron";
  return {
    talked,
    title: talked ? `Gracias por tu tiempo, ${page.firstName}` : "¿No pudieron hablar?",
    intro: talked
      ? "Ya tuviste tu llamada con Dayana. Si quieres seguir, el siguiente paso es escribirle por WhatsApp."
      : page.stage === "no_contesto"
        ? "La hora de tu llamada ya pasó. Escríbele a Dayana por WhatsApp y coordinan una nueva hora."
        : "La hora de tu llamada ya pasó. Si no alcanzaron a hablar, escríbele a Dayana por WhatsApp y coordinan una nueva hora.",
  };
};

const PastCall = ({ page }: { page: FunnelPage }) => {
  const { talked } = pastCopy(page);
  // `helpUrl` dice «quiero elegir una hora»: sirve para coordinar otra, no para
  // quien ya habló con ella.
  const href = talked
    ? buildWhatsAppUrl(`Hola Dayana, soy ${page.firstName}. Ya tuve mi llamada contigo y quiero saber cuál es el siguiente paso.`)
    : page.helpUrl;
  return (
    <>
      {!talked && page.call ? (
        <div className="mb-5">
          <MyCallWhen variant="line" startIso={page.call.startIso} fallbackTz={page.personTz ?? page.dayanaTz} dayanaTz={page.dayanaTz} />
        </div>
      ) : null}
      <WhatsAppButton href={href} track="llamada" label={talked ? "Escribirle a Dayana" : "Coordinar una nueva hora"} block />
    </>
  );
};

/**
 * La página de quien ya se registró en `/llamada` (contrato:
 * `docs/embudo-llamada.md`), con el mismo marco de temporada que `/llamada`.
 * Aquí aterriza al elegir su hora —es la confirmación: cuándo es en SU zona,
 * que Dayana la llama por WhatsApp, confirmar por WhatsApp, añadirla al
 * calendario, cambiarla o cancelarla y qué va a pasar— y aquí vuelve desde el
 * enlace que guardó.
 *
 * Un enlace que no existe responde 404, igual que uno mal escrito.
 */
const MyCallPage = async ({ params, searchParams }: PageProps) => {
  const [{ token }, { vista }] = await Promise.all([params, searchParams]);
  const [page, look] = await Promise.all([getFunnelPage(token), getCampaignLook({ forceDesign: pickVista(vista) })]);
  if (!page) notFound();

  const past = page.stage === "hablaron" || page.stage === "no_contesto" || page.stage === "pasada";
  const booked = page.stage === "agendada" && page.call;
  const pick =
    page.stage === "cancelada"
      ? { title: "Tu llamada quedó cancelada", intro: "Puedes elegir otra hora cuando quieras." }
      : { title: `${page.firstName}, te falta elegir tu hora`, intro: "Elige la que mejor te quede. Dayana te llama por WhatsApp a esa hora." };
  const head = booked
    ? {
        title: `${page.firstName}, tu llamada está agendada`,
        intro: "Gratis. Dayana te llama por WhatsApp a la hora que elegiste para hacer tu evaluación y ofrecerte el mejor servicio.",
      }
    : past
      ? pastCopy(page)
      : pick;

  return (
    <CallFrame
      look={look}
      eyebrow={`Tu sesión gratis · ${BRAND.name}`}
      title={head.title}
      intro={<p>{head.intro}</p>}
      below={
        <p className={`${body} text-[var(--cmp-muted)]`}>
          ¿Necesitas ayuda?{" "}
          <a href={page.helpUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-[var(--cmp-fg)]">
            Escríbenos por WhatsApp
          </a>
        </p>
      }
    >
      {booked && page.call ? (
        <MyCall token={token} page={page} call={page.call} headless>
          <WhatHappens />
        </MyCall>
      ) : past ? (
        <PastCall page={page} />
      ) : (
        <MyCallPick token={token} helpUrl={page.helpUrl} heading={pick.title} lead={pick.intro} headless />
      )}
    </CallFrame>
  );
};

export default MyCallPage;
