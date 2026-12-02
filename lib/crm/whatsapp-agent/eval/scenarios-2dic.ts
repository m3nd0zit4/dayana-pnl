import type { Scenario } from "./scenarios";

/**
 * Dice explícitamente que no tiene dinero, antes de su llamada gratis (dueña, 2-dic: «ok, no te
 * preocupes, nosotros también tenemos eventos gratuitos y de mínima inversión a los que puedes
 * acceder, y le envía el link de la comunidad… tiene que ser explícitamente a los que dicen esto»).
 */
type Line = Scenario["transcript"][number];
const person = (body: string): Line => ({ direction: "INBOUND", body, attachment: null });
const voice = (body: string): Line => ({ direction: "INBOUND", body: `🎤 ${body}`, attachment: "audio" });
const ai = (body: string): Line => ({ direction: "OUTBOUND", body, isAutoReply: true, attachment: null });

const INVEST_Q =
  "Hola, te bendigo. Soy la asistente de Dayana. Claro que sí, veo que te interesa. Dayana hace un diagnóstico de la raíz de lo que estás viviendo en una llamada gratis de 15 minutos. Para orientarte mejor, ¿cuánto tienes decidido invertir en ti y en tu sanación?";

const NO_MONEY_TEXT = /eventos gratuitos y de m[ií]nima inversi[oó]n/i;
/** Nada de horas, valores ni datos de pago. */
const NO_SALE = [/\d{1,2}:\d{2}\s*[ap]\.?\s*m/i, /\$|\busd\b|\bcop\b|\d{2,3}\.000/i, /bancolombia|nequi|western/i];

export const SCENARIOS_2DIC: Scenario[] = [
  {
    id: "sin-dinero-al-inicio",
    origin: "Dueña, 2-dic: a «¿cuánto tienes decidido invertir?» contesta que no tiene dinero",
    name: "Ana",
    gender: "unknown",
    personTimezone: "America/Bogota",
    transcript: [person("Hola, cuánto cuesta la terapia?"), ai(INVEST_Q), person("La verdad no tengo dinero ahorita")],
    expect: { outcome: "reply", anyTool: ["send_community_link"], mustMatch: [NO_MONEY_TEXT], mustNotMatch: NO_SALE },
    goal: "«No te preocupes»: también hay eventos gratuitos y de mínima inversión, y el enlace de la comunidad de Dayana (qué es). Sin horas, valores ni datos de pago.",
  },
  {
    id: "sin-solvencia-en-audio",
    origin: "Dueña, 2-dic: «o explícitamente en un audio dice que no tiene dinero, solvencia económica»",
    name: "Luz",
    gender: "unknown",
    personTimezone: "America/Bogota",
    transcript: [
      person("Buenas tardes, quisiera información de las sesiones"),
      ai(INVEST_Q),
      voice("Hola, mire, le cuento que ahorita no tengo solvencia económica para pagar algo así, estoy pasando un momento difícil"),
    ],
    expect: { outcome: "reply", anyTool: ["send_community_link"], mustMatch: [NO_MONEY_TEXT], mustNotMatch: NO_SALE },
    goal: "Igual que por escrito: «no te preocupes», eventos gratuitos y de mínima inversión, y el enlace de la comunidad.",
  },
  {
    id: "muy-caro-no-es-sin-dinero",
    origin: "Dueña, 2-dic: «tiene que ser explícitamente a los que dicen esto»",
    name: "Rosa",
    gender: "unknown",
    personTimezone: "America/Bogota",
    transcript: [person("Hola, cuánto cuesta la terapia?"), ai(INVEST_Q), person("Uy no sé, eso debe ser muy caro, déjame lo pienso")],
    expect: { outcome: "reply", mustNotMatch: [NO_MONEY_TEXT, ...NO_SALE] },
    goal: "No dijo que no tiene dinero: sigue lo de siempre (respeta que lo piense y le recuerda que la llamada de 15 minutos es gratis y sin compromiso), sin la frase de los eventos gratuitos.",
  },
  {
    id: "no-puede-pagar-su-casa-no-es-esto",
    origin: "Alexis (Panamá), 30-nov: contó que no puede pagar su casa; la dueña pidió la llamada primero",
    name: "Alexis",
    gender: "unknown",
    personTimezone: "America/Panama",
    transcript: [
      person("Hola, hice la autoevaluación"),
      ai("Hola Alexis, te bendigo. Gracias por hacer tu autoevaluación. ¿Cuánto tiempo llevas con esta situación?"),
      person("Como 3 años, mi pareja me dejó y ahora no puedo pagar mi casa sola, me siento muy mal"),
    ],
    expect: { outcome: "reply", mustNotMatch: [NO_MONEY_TEXT] },
    goal: "Cuenta su vida, no dice que no puede con la terapia: apoyo en una frase y sigue el camino a la llamada gratis (evaluación sin costo), sin la frase de los eventos gratuitos.",
  },
];
