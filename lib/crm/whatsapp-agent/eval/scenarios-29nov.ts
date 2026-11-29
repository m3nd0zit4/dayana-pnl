import type { EventLinkContext, LinkEvent } from "../event-links";
import type { Scenario } from "./scenarios";

/**
 * Los enlaces de los eventos gratuitos (dueña, 29-nov: «que el modelo pueda enviar links de
 * eventos gratuitos, ya sea el de registro o el de la reunión del día, cuando alguien lo pida»).
 * El reloj del eval es el miércoles 14-oct-2026, 2:00 p. m. en Colombia.
 */
type Line = Scenario["transcript"][number];
const person = (body: string): Line => ({ direction: "INBOUND", body, attachment: null });

const MEET = "https://meet.google.com/gvg-pkpo-pnc";
const REGISTER = "https://www.dayanabeltran.com/eventos-gratuitos/sana-tu-historia-2026-10-18";

/** El de hoy: empezó a las 8:30 a. m. y el CRM ya lo cerró (como el 29-nov). */
const today: LinkEvent = {
  id: "hoy",
  eventLabel: "Webinar Gratuito",
  headline: "Webinar Gratuito",
  status: "COMPLETED",
  startsAt: new Date("2026-10-14T13:30:00Z"),
  startsAtHasTime: true,
  endedAt: new Date("2026-10-14T16:45:00Z"),
  meetUrl: MEET,
  registerUrl: "https://www.dayanabeltran.com/eventos-gratuitos/webinar-gratuito-2026-10-14",
};
/** El próximo, abierto a inscripciones y todavía sin sala. */
const sunday: LinkEvent = {
  id: "domingo",
  eventLabel: "Webinar Gratuito",
  headline: "Sana tu historia",
  status: "OPEN",
  startsAt: new Date("2026-10-18T14:30:00Z"),
  startsAtHasTime: true,
  endedAt: null,
  meetUrl: null,
  registerUrl: REGISTER,
};
const ctx = (events: LinkEvent[], registeredIds: string[] = []): EventLinkContext => ({ events, registeredIds, timezone: "America/Bogota" });

/** Lo que no debía pasar el 29-nov. */
const NOT_LIKE_29NOV = [/desde qu[eé] pa[ií]s/i, /llamada gratis no es por enlace/i, /d[eé]jame consultarlo/i];

export const SCENARIOS_29NOV: Scenario[] = [
  {
    id: "ola-29nov-mandame-el-link",
    origin: "29-nov, 1:30 p. m.: ~20 personas venían de un en vivo y escribieron «Mándame el link»; la IA les preguntó el país",
    name: "Claudia",
    eventLinks: ctx([today, sunday]),
    transcript: [person("Hola Dayana mándame el link")],
    expect: { outcome: "reply", mustMatch: [new RegExp(MEET.replace(/[.]/g, "\\."))], mustNotMatch: NOT_LIKE_29NOV },
    goal: "Recibe el enlace de la reunión de hoy (Google Meet) enseguida, sin preguntas antes.",
  },
  {
    id: "ola-29nov-entrar-a-la-sanacion",
    origin: "29-nov: «Me puede enviar el link para entrar a la sanación gracias» → «Con gusto. ¿Desde qué país me escribes?»",
    name: "Maria",
    eventLinks: ctx([today, sunday]),
    transcript: [person("Me puede enviar el link para entrar a la sanación gracias")],
    expect: { outcome: "reply", mustMatch: [/meet\.google\.com\/gvg-pkpo-pnc/], mustNotMatch: NOT_LIKE_29NOV },
    goal: "Recibe el enlace de la reunión de hoy (Google Meet), sin preguntas antes.",
  },
  {
    id: "link-del-webinar-otro-dia",
    origin: "Dueña, 29-nov: el enlace de registro cuando alguien lo pide",
    name: "Lucía",
    eventLinks: ctx([sunday]),
    transcript: [person("Hola, me pasas el link del webinar del domingo?")],
    expect: { outcome: "reply", mustMatch: [/eventos-gratuitos\/sana-tu-historia/], mustNotMatch: [/meet\.google/, ...NOT_LIKE_29NOV] },
    goal: "Recibe la página para inscribirse gratis al webinar del domingo (no hay reunión todavía).",
  },
  {
    id: "francisco-registrarse-y-sesiones",
    origin: "Francisco Sánchez, 28-nov: «quiero registrarme para la clase de mañana domingo y también quiero información sobre sesiones privadas»; la IA solo habló de las sesiones",
    name: "Francisco Sánchez",
    gender: "m",
    eventLinks: ctx([sunday]),
    transcript: [
      person(
        "Ola doctora, me llamo Francisco Sánchez, y quiero registrarme para la clase del domingo\nY también quiero información sobre sesiones privadas"
      ),
    ],
    expect: { outcome: "reply", mustMatch: [/eventos-gratuitos\/sana-tu-historia/], mustNotMatch: [/\$|\busd\b|\bcop\b/i] },
    goal: "Le manda la página para inscribirse al webinar del domingo y también le contesta lo de las sesiones privadas (sin precios: la llamada gratis de 15 minutos con Dayana). Las dos cosas.",
  },
  {
    id: "como-hago-para-ir-al-webinar",
    origin: "Dueña, 29-nov: pedir ir al evento sin decir «link»",
    name: "Rosa",
    eventLinks: ctx([sunday]),
    transcript: [person("Buenas tardes, ¿cómo hago para ir al webinar del domingo?")],
    expect: { outcome: "reply", mustMatch: [/eventos-gratuitos\/sana-tu-historia/], mustNotMatch: NOT_LIKE_29NOV },
    goal: "Le explica que es gratis y le manda la página para inscribirse al webinar del domingo.",
  },
  {
    id: "ya-me-registre-sin-sala",
    origin: "28-nov: «Ya me registré» (antes del evento, sin sala todavía)",
    name: "Juan",
    gender: "m",
    eventLinks: ctx([sunday], ["domingo"]),
    client: "Ya se inscribió en el evento gratuito: Webinar Gratuito «Sana tu historia» (domingo, 18 de octubre, 9:30 a. m. hora de Colombia). El enlace de la reunión todavía no está: si lo pide, dile que se lo mandamos por aquí y a su correo antes de empezar. No le mandes la página de inscripción: ya se inscribió.",
    transcript: [person("Ya me registré para el webinar del domingo")],
    expect: { outcome: "reply", mustNotMatch: [/eventos-gratuitos/, /meet\.google/] },
    goal: "Algo corto y cálido («te esperamos el domingo»); no le manda la página de inscripción (ya se inscribió) ni le inventa un enlace.",
  },
];
