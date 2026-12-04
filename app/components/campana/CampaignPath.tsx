import type { ReactNode } from "react";
import { Garland } from "./Festive";

/**
 * La sección `puntos` del inicio de campaña (dueña, 4-dic: «no me gusta que
 * salga eso», la lista «Lo que te llevas»). Sigue el patrón del inicio de la
 * referencia (pasosalexito.com): primero la persona se reconoce en el problema
 * («¿Te identificas?», las frases de `content.points`), después ve el camino
 * en pasos numerados y el mismo botón de siempre. Nada de lista de beneficios.
 *
 * Los pasos los pone el código según la acción (llamada o evento): son hechos
 * de cómo funciona, no texto de campaña.
 */
type Props = {
  /** `content.points`: hasta 3 frases de «¿Te identificas?». */
  points: string[];
  action: "llamada" | "evento";
  callMinutes: number;
  /** Navidad: los pasos cuelgan como bolas de árbol. */
  festive: boolean;
  garland: boolean;
  toneClass: string;
  navColor: "white" | "black";
  /** El botón de la única acción (ya armado por la portada). */
  cta: ReactNode;
};

type Step = { title: string; body: string };

const stepsFor = (action: Props["action"], minutes: number): Step[] =>
  action === "evento"
    ? [
        {
          title: "Te inscribes gratis",
          body: "Dejas tus datos en la página del evento y te llega el acceso.",
        },
        {
          title: "Llegas en vivo",
          body: "Te conectas a la hora del encuentro con Dayana, desde donde estés.",
        },
        {
          title: "Sales con tu siguiente paso",
          body: "Te llevas claridad sobre lo que te pasa y qué puedes hacer.",
        },
      ]
    : [
        {
          title: "Eliges tu hora",
          body: "Tocas el botón, dejas tu nombre y tu WhatsApp, respondes unas preguntas y eliges el día y la hora en la agenda de Dayana.",
        },
        {
          title: `${minutes} minutos con Dayana`,
          body: "Dayana te llama por WhatsApp para hacer tu evaluación y ofrecerte el mejor servicio.",
        },
        {
          title: "Sales con tu siguiente paso claro",
          body: "Te explica cómo sería tu proceso y tus opciones. Sin costo y sin compromiso.",
        },
      ];

const ORN_TONES = ["is-gold", "is-garnet", "is-gold"] as const;

/** Bola de árbol pequeña con el número del paso (sólo en Navidad). */
const StepOrnament = ({ n }: { n: number }) => (
  <svg
    viewBox="0 0 88 132"
    aria-hidden="true"
    className={`cmp-path__orn ${ORN_TONES[(n - 1) % ORN_TONES.length]}`}
    style={{ "--sway-delay": `${-(n - 1) * 1.4}s` } as React.CSSProperties}
  >
    <path className="o-string" d="M44 0V35" />
    <circle className="o-ring" cx="44" cy="38" r="4" />
    <rect className="o-cap" x="35" y="41" width="18" height="13" rx="2.5" />
    <circle className="o-ball" cx="44" cy="92" r="35" />
    <path className="o-band" d="M10.5 82Q44 96 77.5 82" />
    <ellipse
      className="o-shine"
      cx="30"
      cy="76"
      rx="7"
      ry="12"
      opacity="0.4"
      transform="rotate(32 30 76)"
    />
    <text className="o-num" x="44" y="103" textAnchor="middle">
      {n}
    </text>
  </svg>
);

const CampaignPath = ({
  points,
  action,
  callMinutes,
  festive,
  garland,
  toneClass,
  navColor,
  cta,
}: Props) => {
  const steps = stepsFor(action, callMinutes);
  return (
    <section
      data-nav-color={navColor}
      aria-labelledby="cmp-points"
      className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${toneClass}`}
    >
      {garland && <Garland />}
      <div className="mx-auto max-w-6xl">
        {/* ── ¿Te identificas? ─────────────────────────────────────────── */}
        <div className="grid gap-10 md:grid-cols-12 md:gap-12">
          <div className="md:col-span-5">
            <p className="cmp-reveal font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">
              ¿Te identificas?
            </p>
            <h2
              id="cmp-points"
              className="cmp-reveal mt-3 text-balance font-[font2] text-4xl leading-[1.05] tracking-[-0.02em] md:text-5xl"
            >
              Lo que sientes tiene una raíz. Y se puede soltar.
            </h2>
            <p className="cmp-reveal mt-5 max-w-[42ch] font-[font1] text-lg leading-relaxed text-[var(--cmp-muted)]">
              Dayana acompaña a personas que viven con ansiedad o con heridas de
              abandono y de rechazo a encontrar la raíz de lo que sienten y a
              soltarla.
            </p>
          </div>
          <div className="md:col-span-7 md:pt-2">
            <ul className="flex flex-col gap-4">
              {points.map((point, i) => (
                <li key={`${i}-${point}`} className="cmp-reveal cmp-feel">
                  <span aria-hidden="true" className="cmp-feel__mark">
                    <svg
                      viewBox="0 0 24 24"
                      className="h-4 w-4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                    >
                      <path
                        d="M5 12.5l4.5 4.5L19 7.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <span className="font-[font1] text-lg leading-snug md:text-xl">
                    {point}
                  </span>
                </li>
              ))}
            </ul>
            <p className="cmp-reveal mt-6 pl-1 font-[font2] text-base text-[var(--cmp-fg)] md:text-lg">
              {action === "evento"
                ? "Si te viste en alguna, este encuentro es tu primer paso."
                : "Si te viste en alguna, la sesión gratis es tu primer paso."}
            </p>
          </div>
        </div>

        {/* ── Así es: el camino en 3 pasos y el botón ───────────────────── */}
        <div
          className={`cmp-path ${festive ? "cmp-path--festive" : ""} mt-16 md:mt-24`}
        >
          <div className="mx-auto max-w-2xl text-center">
            <p className="cmp-reveal font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--path-accent)]">
              {action === "evento"
                ? "Así es el encuentro"
                : "Así es tu sesión gratis"}
            </p>
            <h2 className="cmp-reveal mt-3 text-balance font-[font2] text-3xl leading-[1.08] tracking-[-0.02em] md:text-[2.6rem]">
              {action === "evento"
                ? "Tres pasos y estás dentro"
                : `${callMinutes} minutos para ver con claridad tu siguiente paso`}
            </h2>
          </div>
          <ol className="cmp-path__steps mt-12 md:mt-16">
            {steps.map((step, i) => (
              <li key={step.title} className="cmp-reveal cmp-path__step">
                {festive ? (
                  <StepOrnament n={i + 1} />
                ) : (
                  <span aria-hidden="true" className="cmp-path__num">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                )}
                <div className="min-w-0">
                  <h3 className="font-[font2] text-xl leading-tight md:text-2xl">
                    <span className="sr-only">Paso {i + 1}: </span>
                    {step.title}
                  </h3>
                  <p className="mt-2 font-[font1] text-base leading-relaxed text-[var(--path-muted)]">
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <div className="cmp-reveal mt-12 flex flex-col items-center gap-3 md:mt-14">
            {cta}
            <p className="font-[font1] text-sm text-[var(--path-muted)]">
              {action === "evento"
                ? "Gratis y en vivo."
                : "Sin costo y sin compromiso."}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};

export default CampaignPath;
