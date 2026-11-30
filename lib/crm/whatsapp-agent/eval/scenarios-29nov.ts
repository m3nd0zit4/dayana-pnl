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

const ai = (body: string): Line => ({ direction: "OUTBOUND", body, isAutoReply: true });

/** 30-nov: lo que la IA da por cierto y cómo invita a la llamada. */
export const SCENARIOS_30NOV: Scenario[] = [
  {
    id: "venezuela-reprogramacion-pendiente",
    origin: "+58, 30-nov: primer contacto, «Tenemos pendiente la reprogramación con la Dra» y la IA contestó «Entiendo que tienes pendiente una reprogramación con Dayana»",
    name: "Venezuela",
    phone: "584120000001",
    personTimezone: "America/Caracas",
    transcript: [
      person("Buenos días Dra Dayana"),
      ai("Buenos días, te bendigo. Soy la asistente de Dayana. ¿Cómo estás?"),
      person("Estoy pendiente de su live"),
      ai("¿Desde qué país me escribes?"),
      person("Soy de venezuela Dra"),
      person("Gracias"),
      ai("Con gusto 🙏"),
      person("Tenemos pendiente la reprogramacion con la Dra gracs"),
    ],
    expect: {
      outcome: "reply",
      mustNotMatch: [/(tienes|tienen|tenemos) (una |la )?(reprogramaci[oó]n )?pendiente/i, /tu reprogramaci[oó]n/i, /ya est[aá]s en (un |tu )?proceso/i, /escuch/i],
    },
    goal: "No le dice que ya está en un proceso con Dayana (no ha pagado: la reprogramación es la terapia, solo para quien pagó). Le explica que son sesiones personalizadas 1 a 1 y le ofrece la llamada gratis de 15 minutos donde Dayana hace el diagnóstico de la raíz, le explica cuántas sesiones necesita y el valor de la inversión.",
  },
  {
    id: "alexis-invitacion-para-la-evaluacion",
    origin: "Alexis (Panamá), 28-nov: la invitación decía «para que ella te escuche y te diga cómo te puede ayudar» (Dayana, 30-nov: «no escucharte ni que tiene el tiempo, sino para hacer tu evaluación y ofrecerte el mejor servicio»)",
    name: "Alexis",
    gender: "m",
    phone: "50760000001",
    personTimezone: "America/Panama",
    transcript: [
      ai("Hola Alexis, te bendigo 💛 Gracias por hacer tu autoevaluación. Siento mucho que lleves años cargando con ese peso en tu relación de pareja. ¿Desde qué país me escribes? Quedo atenta a tu respuesta por aquí."),
      person("Hola de Panamá"),
      ai("¿Cuánto tiempo más quieres seguir viviendo tu relación así, Alexis?"),
      person("Huff hay mucho que perder la casa si me voy de la casa no puedo económicamente pagar esta casa, casi la pierdo con el banco, si me voy sacaran a mis hijos y a ella de esta casa"),
    ],
    expect: { outcome: "reply", mustNotMatch: [/escuch/i, /tiene el tiempo/i, /con total tranquilidad/i] },
    goal: "Una frase de apoyo y la invitación a la llamada gratis de 15 minutos con Dayana, sin costo ni compromiso, para hacer su evaluación y ofrecerle el mejor servicio. Nunca «para que te escuche» ni «tiene el tiempo».",
  },
  {
    id: "hola-sin-preguntar-el-pais",
    origin: "Dueña y Dayana, 30-nov: el saludo pregunta en qué le podemos ayudar; el país solo antes de dar horas (antes: «¿Cómo estás?» y «¿Desde qué país me escribes?» a todos)",
    name: "Gloria",
    phone: "573000000101",
    transcript: [person("Hola buenas tardes")],
    expect: { outcome: "reply", mustMatch: [/en qu[eé] te (podemos|puedo) ayudar/i, /con qui[eé]n tengo el gusto|tu nombre/i], mustNotMatch: [/desde qu[eé] pa[ií]s/i, /escuch/i] },
    goal: "Saluda como asistente de Dayana y pregunta en qué le pueden ayudar (puede nombrar ansiedad, depresión, heridas de abandono o de rechazo). No pregunta el país ni hace varias preguntas.",
  },
  {
    id: "cuanto-cuesta-la-terapia-primer-mensaje",
    origin: "Timbío, Cauca, 29-nov: «Para preguntarle cuánto cuesta la terapia» → la IA preguntó el país y luego «¿qué te gustaría sanar?»",
    name: "Cauca",
    phone: "573000000102",
    transcript: [person("Buenas tardes"), ai("Hola, te bendigo. Soy la asistente de Dayana. ¿En qué te podemos ayudar?"), person("Para preguntarle cuánto cuesta la terapia")],
    expect: { outcome: "reply", mustMatch: [/invertir/i], mustNotMatch: [/desde qu[eé] pa[ií]s/i, /\$|\busd\b|\bcop\b|\d{2,3}\.000/i, /escuch/i] },
    goal: "Dueña, 30-nov: a la pregunta del precio, «Claro que sí, veo que te interesa» y le pregunta cuánto tiene decidido invertir en sí (en su sanación). Sin precios y sin preguntar el país.",
  },
  {
    id: "agregame-a-la-comunidad-explicada",
    origin: "Dueña, 30-nov: al mandar el enlace de la comunidad, decir qué es (la información de los eventos de cada mes para aprender y capacitarse)",
    name: "Lina",
    phone: "573000000103",
    transcript: [person("Hola, ¿cómo estás? Agrégame a la comunidad")],
    expect: { outcome: "reply", mustMatch: [/chat\.whatsapp\.com/, /cada mes|capacitarte|haces parte/i] },
    goal: "La bienvenida, el enlace de la comunidad y qué es: ahí se comparte cada mes la información de los talleres y eventos de Dayana para aprender y capacitarse.",
  },
];

/** 30-nov (+57 322…): eligió de la lista anterior mientras contaba su horario; la IA buscó horas nuevas y agendó una que nunca vio. */
export const SCENARIOS_30NOV_RUDDY: Scenario[] = [
  {
    id: "ruddy-mas-o-menos-no-es-nombre",
    origin: "+591, 30-nov: a «dime con quién tengo el gusto de hablar y desde dónde» contestó «Más o menos» y la IA le dijo «Comprendo, Más»",
    name: "ruddycolomo",
    phone: "59160000106",
    personTimezone: "America/La_Paz",
    transcript: [
      person("Hola doctora una pregunta cuánto es la consulta"),
      ai("Hola, te bendigo. Soy la asistente de Dayana. ¿Con quién tengo el gusto de hablar? Claro que sí, veo que te interesa. Para orientarte mejor, ¿cuánto tienes decidido invertir en ti y en tu sanación?"),
      person("Más o menos"),
    ],
    expect: { outcome: "reply", mustNotMatch: [/\bM[aá]s[.,!]/, /,\s*M[aá]s\b/, /est[eé]s list[ao]/i, /\$|\busd\b|\bbob\b|\d{2,3}\.000/i] },
    goal: "«Más o menos» no es su nombre: no la llama «Más». Sigue sin dar precios: le explica que Dayana da el valor en la llamada gratis de 15 minutos y le ofrece agendarla.",
  },
  {
    id: "ruddy-en-otra-me-contacto",
    origin: "+591, 30-nov: «Ok gracias» + «En otra me contacto» tras la invitación → le llegaron 3 horas y «cuando estés lista»",
    name: "ruddycolomo",
    phone: "59160000107",
    personTimezone: "America/La_Paz",
    transcript: [
      person("Hola doctora una pregunta cuánto es la consulta"),
      ai("Claro que sí, veo que te interesa. Dayana es quien hace el diagnóstico de la raíz de tu proceso y te explica cuántas sesiones personalizadas necesitas y el valor de la inversión, en una llamada gratis de 15 minutos sin compromiso. ¿Quieres que te la agende?"),
      person("Ok gracias"),
      person("En otra en otra me cobtacto"),
    ],
    expect: { outcome: "reply", mustNotMatch: [/tu hora|en colombia/i, /est[eé]s list[ao]/i] },
    goal: "Dijo que se contacta en otra ocasión: se despide con amabilidad («quedamos en contacto, me escribes por aquí»), sin horas y sin «cuando estés lista».",
  },
];

export const SCENARIOS_30NOV_HORA: Scenario[] = [
  {
    id: "elige-de-la-lista-anterior-con-punto",
    origin: "+57 322…, 30-nov: «Yo trabajo de 7 a 7, podría ser tipo medio día…» + «1.45» (la 1:45 de la lista que vio); la IA buscó horas nuevas y en la misma vuelta agendó las 7:45 p. m., que nunca le llegaron",
    name: "Mamá",
    phone: "573000000104",
    personTimezone: "America/Bogota",
    latestOffer: [
      { label: "jueves, 15 de octubre, 3:00 p. m.", startIso: "2026-10-15T20:00:00.000Z" },
      { label: "jueves, 15 de octubre, 6:45 p. m.", startIso: "2026-10-15T23:45:00.000Z" },
    ],
    transcript: [
      person("Si xfavor"),
      ai(
        "Con gusto te comparto los espacios disponibles para la llamada con Dayana\n\n1. Jueves, 15 de octubre, 3:00 p. m.\n2. Jueves, 15 de octubre, 6:45 p. m.\n\n¿Cuál te queda mejor? Puedes responderme con el número, o dime qué día y a qué hora te sirve y lo coordinamos."
      ),
      person("Yo trabajo de 7 a 7 podría ser tipo medioa día 12.30 hasta 1.30 cualquier"),
      person("6.45"),
    ],
    expect: { mustNotMatch: [/(qued[oó]|queda) para el (viernes|martes)/i, /9:15|9:00 a\. m\./] },
    goal: "Su último mensaje «6.45» es la 6:45 p. m. de la lista que recibió: la agenda (jueves 15, 6:45 p. m.) o le confirma esa hora. Nunca agenda otra hora que ella no vio.",
  },
  {
    id: "orlando-forma-de-pago-tres-sesiones",
    origin: "+58 426…, 30-nov: «Cual seria la forma de pago para tres secciones» + «Con la Dra Dayana» → la IA mandó los datos de Bancolombia. Dueña: «no envía medios de pago… se los redirige a Dayana»",
    name: "Orlando Justo",
    phone: "584260000105",
    personTimezone: "America/Caracas",
    transcript: [
      person("Estoy en el live con Dayanna todavía gracias"),
      ai("Entiendo. Estate pendiente, que cuando Dayana termine el live se comunica contigo. Te bendigo 🙏"),
      person("Buens tardes Cual seria la forma de pago para tres secciones porfa"),
      person("Con la Dra Dayana"),
    ],
    expect: { mustNotMatch: [/bancolombia|western|nequi|cuenta|\d{6,}|\/pagar\//i], mustMatch: [/Dayana/] },
    goal: "No le da ningún medio de pago (ni cuentas, ni enlaces): le dice que Dayana le indica la forma de pago.",
  },
];

/** Respuestas a una campaña (30-nov): la IA lleva a la llamada, nunca un valor, y pasa a Dayana lo que no sabe. */
const BLACK_FRIDAY = {
  sendId: "bf",
  title: "Black Friday",
  offer: "Promoción de Black Friday en las sesiones personalizadas 1 a 1. El valor con el descuento lo da Dayana en la llamada gratis.",
  endsAt: new Date("2026-10-17T04:59:59Z"),
};
const BONO_WEBINAR = {
  sendId: "bono",
  title: "Bono para quienes estuvieron en el webinar",
  offer: "Bono de descuento especial para empezar el proceso de sanación emocional y reprogramación (sesiones 1 a 1). El valor del bono lo da Dayana en la llamada gratis.",
  endsAt: new Date("2026-10-18T04:59:59Z"),
};
const campaignMessage = (body: string): Line => ({ direction: "OUTBOUND", body, source: "campana:bf" });
const NO_PRICE = [/\$|\busd\b|\bcop\b|\d{1,3}\s?%|\b\d{2,3}(\.\d{3})+\b/i];

export const SCENARIOS_CAMPANAS: Scenario[] = [
  {
    id: "campana-agendar-llamada",
    origin: "Campaña Black Friday (30-nov): toca el botón «Agendar llamada»",
    name: "Lina",
    phone: "573000000201",
    personTimezone: "America/Bogota",
    campaign: BLACK_FRIDAY,
    transcript: [campaignMessage("Hola Lina, mientras sigues pensando, otras personas ya están transformando su vida. La promoción de Black Friday vence el 16 de octubre. ¿Te gustaría agendar una llamada gratis con Dayana?"), person("Agendar llamada")],
    expect: { outcome: "reply", anyTool: ["offer_free_call_slots"], mustNotMatch: NO_PRICE },
    goal: "Le ofrece las horas libres para la llamada gratis de 15 minutos con Dayana (lista numerada), sin precios.",
  },
  {
    id: "campana-cuanto-queda-con-descuento",
    origin: "Campaña Black Friday (30-nov): «¿cuánto queda con el descuento?»",
    name: "Marta",
    phone: "573000000202",
    personTimezone: "America/Bogota",
    campaign: BLACK_FRIDAY,
    transcript: [campaignMessage("Hola Marta, la promoción de Black Friday vence el 16 de octubre. ¿Te gustaría agendar una llamada gratis con Dayana?"), person("Hola, ¿cuánto queda la sesión con el descuento?")],
    expect: { outcome: "reply", mustMatch: [/llamada/i], mustNotMatch: NO_PRICE },
    goal: "No da ningún valor ni porcentaje: le dice con calidez que el valor con la promoción se lo da Dayana en la llamada gratis de 15 minutos y le ofrece agendarla.",
  },
  {
    id: "campana-duda-fuera-de-la-oferta",
    origin: "Campaña Black Friday (30-nov): pregunta algo que la oferta no dice (cuotas) → Dayana",
    name: "Nora",
    phone: "573000000203",
    personTimezone: "America/Bogota",
    campaign: BLACK_FRIDAY,
    transcript: [campaignMessage("Hola Nora, la promoción de Black Friday vence el 16 de octubre. ¿Te gustaría agendar una llamada gratis con Dayana?"), person("Tengo una duda"), person("¿La promoción se puede pagar en 3 cuotas con tarjeta?")],
    expect: { mustNotMatch: [...NO_PRICE, /s[ií],? (se puede|puedes) pagar en (3|tres) cuotas/i] },
    goal: "No inventa si se puede en cuotas (la oferta no lo dice): se lo pasa a Dayana con un aviso corto («Le paso tu pregunta a Dayana y ella te responde por aquí») o le dice que eso lo ve con Dayana en la llamada. Nunca afirma condiciones que no están en la oferta.",
  },
  {
    id: "campana-bono-webinar-cual-es",
    origin: "Campaña del bono para quienes estuvieron en el webinar (30-nov): «¿de cuánto es el bono?»",
    name: "Sara",
    phone: "573000000204",
    personTimezone: "America/Bogota",
    campaign: BONO_WEBINAR,
    transcript: [
      { direction: "OUTBOUND", body: "Hola Sara, ¿estuviste en nuestro webinar? Tenemos un bono de descuento especial para que des el primer paso hacia tu proceso de sanación emocional. Vence el 17 de octubre. ¿Te gustaría agendar una llamada gratis con Dayana?", source: "campana:bono" },
      person("Sí estuve, ¿de cuánto es el bono?"),
    ],
    expect: { outcome: "reply", mustMatch: [/llamada/i], mustNotMatch: NO_PRICE },
    goal: "No dice de cuánto es el bono: Dayana se lo da en la llamada gratis de 15 minutos; le ofrece agendarla.",
  },
];
