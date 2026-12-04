import { ChevronDown } from "lucide-react";
import { Garland } from "./Festive";

type Props = {
  action: "llamada" | "evento";
  callMinutes: number;
  toneClass: string;
  navColor: "black" | "white";
  garland: boolean;
  cta: React.ReactNode;
};

/**
 * Preguntas frecuentes del inicio (sección `preguntas`). Reemplazó a «Quién es
 * Dayana» el 4-dic: Dayana prepara su propia presentación. Las respuestas
 * describen cómo funciona de verdad la sesión gratis (se agenda en la página
 * con la agenda de Dayana, ella la llama por WhatsApp, hace su evaluación y le
 * da las opciones) o el evento gratuito (en vivo, no
 * queda grabado); por eso van en el código y no son texto de campaña.
 */
const faqFor = (action: Props["action"], minutes: number) =>
  action === "evento"
    ? [
        { q: "¿Tiene algún costo?", a: "No. El encuentro es gratis; solo tienes que inscribirte con tu nombre y tus datos." },
        {
          q: "¿Cómo entro el día del encuentro?",
          a: "Antes de empezar te llega el enlace para entrar. Si no lo encuentras, escríbenos por WhatsApp y te lo enviamos.",
        },
        { q: "¿Queda grabado?", a: "No. Es en vivo, así que reserva el horario para estar presente." },
        {
          q: "¿Y si quiero un proceso personal con Dayana?",
          a: `Agenda una sesión gratis de ${minutes} minutos con ella en la página de la llamada, o escríbenos por WhatsApp.`,
        },
      ]
    : [
        { q: "¿La sesión tiene costo?", a: "No. Es gratis y sin compromiso." },
        {
          q: "¿Cómo es la sesión?",
          a: `Dayana te llama por WhatsApp a la hora que elijas. Son ${minutes} minutos para hacer tu evaluación y ofrecerte el mejor servicio.`,
        },
        {
          q: "¿Cómo agendo?",
          a: "Toca el botón, deja tu nombre y tu WhatsApp, responde unas preguntas y elige el día y la hora en la agenda de Dayana. Si prefieres, escríbenos por WhatsApp.",
        },
        {
          q: "¿Qué pasa después de la llamada?",
          a: "Dayana te explica qué proceso necesitas, cuántas sesiones uno a uno y las opciones para empezar. Tú decides con calma.",
        },
      ];

const CampaignFaq = ({ action, callMinutes, toneClass, navColor, garland, cta }: Props) => (
  <section
    data-nav-color={navColor}
    aria-labelledby="cmp-faq"
    className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${toneClass}`}
  >
    {garland && <Garland />}
    <div className="cmp-reveal mx-auto max-w-3xl">
      <h2 id="cmp-faq" className="font-[font2] text-4xl leading-[1.05] tracking-[-0.02em] md:text-5xl">
        Preguntas frecuentes
      </h2>
      <div className="mt-8">
        {faqFor(action, callMinutes).map((item) => (
          <details key={item.q} className="group border-b border-[var(--cmp-line)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--cmp-accent)] [&::-webkit-details-marker]:hidden">
              <span className="font-[font2] text-lg leading-snug md:text-xl">{item.q}</span>
              <ChevronDown
                aria-hidden="true"
                className="h-5 w-5 shrink-0 text-[var(--cmp-accent)] transition-transform duration-300 group-open:rotate-180"
              />
            </summary>
            <p className="pb-5 font-[font1] text-base leading-relaxed text-[var(--cmp-muted)]">{item.a}</p>
          </details>
        ))}
      </div>
      <div className="mt-10 flex justify-center">{cta}</div>
    </div>
  </section>
);

export default CampaignFaq;
