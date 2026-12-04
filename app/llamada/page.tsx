import type { Metadata } from "next";

import WhatsAppButton from "@/app/components/campana/WhatsAppButton";
import CallFrame from "@/app/components/llamada/CallFrame";
import CallFunnel from "@/app/components/llamada/CallFunnel";
import ReturningLink from "@/app/components/llamada/ReturningLink";
import type { SlotPickerSeed } from "@/app/components/llamada/SlotPicker";
import { pickVista } from "@/app/components/webinar/event-view";
import { BRAND, buildWhatsAppUrl } from "@/lib/contact";
import { getCallFunnelConfig } from "@/lib/crm/call-funnel/config";
import { funnelSlots } from "@/lib/crm/call-funnel/server";
import { getWhatsAppAiConfig } from "@/lib/crm/whatsapp-ai-config";
import { freeCallService } from "@/lib/crm/whatsapp-agent/free-call";
import { getServerUserCountry } from "@/lib/geo/user-country";
import { getCampaignLook } from "@/lib/site-campaign/store";

const title = `Agenda tu sesión gratis con ${BRAND.name}`;
const description =
  "Elige el día y la hora en la agenda de Dayana Beltrán, coach. Es gratis: Dayana te llama por WhatsApp para hacer tu evaluación y ofrecerte el mejor servicio.";

/** A donde llevan «Agendar mi sesión gratis» (inicio, /enlaces, el anuncio) y los anuncios. */
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/llamada" },
  openGraph: {
    type: "website",
    locale: "es_ES",
    url: "/llamada",
    siteName: BRAND.shortName,
    title,
    description,
    images: [{ url: "/og-image.png", width: 1083, height: 568, alt: `${BRAND.name}, coach` }],
  },
  twitter: { card: "summary_large_image", title, description, images: ["/og-image.png"] },
};

// Lee el país de quien visita, los ajustes del embudo y las horas en cada pedido.
export const dynamic = "force-dynamic";

const WHATSAPP_MESSAGE = "Hola Dayana, quiero agendar mi sesión gratis contigo.";

/** Cuánto se espera por el calendario antes de seguir sin las horas (el selector las pide él mismo). */
const HOURS_TIMEOUT_MS = 2500;

const loadHours = async (): Promise<SlotPickerSeed | null> => {
  try {
    const result = await Promise.race([
      funnelSlots(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), HOURS_TIMEOUT_MS)),
    ]);
    if (!result || result.state !== "ok") return null;
    return { slots: result.slots.map((s) => ({ startIso: s.startIso, endIso: s.endIso })), minutes: result.minutes };
  } catch {
    return null;
  }
};

/** Los minutos de la llamada gratis: el servicio de Ajustes (el mismo con el que se agenda), nunca un número escrito aquí. */
const callMinutes = async (): Promise<number | null> => {
  try {
    return freeCallService(await getWhatsAppAiConfig()).minutes;
  } catch {
    return null;
  }
};

type Props = {
  /** `?vista=navidad|normal`: vista previa de un diseño. Los `utm_*` y `?ref=` los lee el formulario. */
  searchParams: Promise<{ vista?: string | string[] }>;
};

/**
 * La agenda de la sesión gratis (contrato: `docs/embudo-llamada.md`). Corta y
 * directa, en tres pasos dentro de la tarjeta: 1) nombre, WhatsApp y permiso;
 * 2) las preguntas; 3) la agenda de Dayana (calendario del mes → día → horas de
 * N minutos en la zona de quien mira). Al agendar va a su página
 * (`/llamada/<token>`), que es la confirmación. Quien vuelve con su enlace
 * guardado ve «Ver mi llamada».
 *
 * Debajo, el botón verde de WhatsApp para quien prefiere escribir; y si la
 * página está cerrada (Ajustes del embudo) o no hay horas, WhatsApp es la salida.
 */
const LlamadaPage = async ({ searchParams }: Props) => {
  const { vista } = await searchParams;
  const [look, config, userCountry, minutes] = await Promise.all([
    getCampaignLook({ forceDesign: pickVista(vista) }),
    getCallFunnelConfig(),
    getServerUserCountry().catch(() => null),
    callMinutes(),
  ]);
  const open = config.enabled;
  // Sin `await`: la página no espera al calendario. Las horas llegan por streaming.
  const hours = open ? loadHours() : Promise.resolve(null);
  const whatsappUrl = buildWhatsAppUrl(WHATSAPP_MESSAGE);

  return (
    <CallFrame
      look={look}
      eyebrow={`${BRAND.name} · coach`}
      title="Agenda tu sesión gratis"
      intro={
        <p>
          Gratis{minutes ? ` · ${minutes} minutos` : ""}. Eliges el día y la hora en la agenda de Dayana y ella te llama por WhatsApp para
          hacer tu evaluación y ofrecerte el mejor servicio.
        </p>
      }
      below={
        <div className="flex w-full flex-col items-center gap-3">
          <ReturningLink className="text-center" />
          <p className="font-[font1] text-sm text-[var(--cmp-muted)]">¿Prefieres escribir?</p>
          <WhatsAppButton href={whatsappUrl} track="llamada" block className="max-w-sm" />
        </div>
      }
    >
      {open ? (
        <CallFunnel defaultCountry={userCountry} hours={hours} whatsappUrl={whatsappUrl} framed />
      ) : (
        <div data-testid="llamada-cerrada">
          <h2 className="font-[font2] text-2xl leading-tight">Agenda tu sesión por WhatsApp</h2>
          <p className="mb-5 mt-2 font-[font1] text-base leading-relaxed text-muted-foreground">
            Escríbenos y buscamos contigo una hora para que Dayana te llame.
          </p>
          <WhatsAppButton href={whatsappUrl} track="llamada" label="Escríbenos por WhatsApp" block />
        </div>
      )}
    </CallFrame>
  );
};

export default LlamadaPage;
