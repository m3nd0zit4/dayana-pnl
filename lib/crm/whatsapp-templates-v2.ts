/**
 * Plantillas de WhatsApp, versión 2 (dueña, 1-dic: «mejora todas las plantillas con botones y
 * links a páginas… que se puedan con imagen o video o doc… las viejas elimínalas después de que
 * las nuevas estén aprobadas»; «que no diga videollamada» —son llamadas por WhatsApp—; «en las de
 * marketing siempre añade la página web»).
 *
 * Cada una reemplaza a una vieja (`replaces`): mientras Meta no la apruebe, el CRM sigue con la
 * vieja (`approvedTemplateFor`); en cuanto la aprueba, la usa sola. Las variables son las mismas
 * que ya mandan los envíos (nombre, fecha, hora…), así nadie cambia.
 *
 * - Enlaces en BOTÓN, no en el texto: un botón de enlace «dinámico» lleva a
 *   `https://www.dayanabeltran.com/l/<código>` (`lib/short-link.ts`), que abre el enlace de
 *   verdad (Meet, pago, comunidad, grabación). Meta solo deja variar el final de un enlace de
 *   botón, y los destinos son de sitios distintos.
 * - Respuesta rápida: tocarla llega como su texto (la IA y las reglas ya lo leen).
 * - Cabecera IMAGE / VIDEO / DOCUMENT: Meta la fija al aprobar (no es opcional), por eso cada
 *   una con archivo es una plantilla aparte.
 *
 * Puro (sin base de datos): lo usan la creación, el envío y las pruebas.
 */

import { EVENT_ACCESS_BODY, EVENT_INVITATION_BODY } from "./event-template-vars";

export type TemplateHeader = "IMAGE" | "VIDEO" | "DOCUMENT";

export type TemplateButton =
  | { type: "QUICK_REPLY"; text: string }
  /** Enlace fijo (la página web). */
  | { type: "URL"; text: string; url: string }
  /** Enlace que cambia en cada envío: el valor de esa variable, por `/l/<código>`. */
  | { type: "URL"; text: string; linkVar: string };

export const SITE_HOME = "https://www.dayanabeltran.com/";
/** Base del botón de enlace dinámico: Meta guarda esto + {{1}}. */
export const SHORT_LINK_BASE = "https://www.dayanabeltran.com/l/";

/** Ejemplos públicos que Meta descarga para revisar la cabecera. */
export const HEADER_SAMPLES: Record<TemplateHeader, string> = {
  IMAGE: "https://www.dayanabeltran.com/hero/hero-mobile.jpg",
  VIDEO: "https://www.dayanabeltran.com/plantillas/muestra.mp4",
  DOCUMENT: "https://www.dayanabeltran.com/plantillas/muestra.pdf",
};

const WEB: TemplateButton = { type: "URL", text: "Visitar página web", url: SITE_HOME };
const qr = (text: string): TemplateButton => ({ type: "QUICK_REPLY", text });
const link = (text: string, linkVar = "enlace"): TemplateButton => ({ type: "URL", text, linkVar });

export type V2Template = {
  key: string;
  title: string;
  category: "UTILITY" | "MARKETING";
  body: string;
  example: Record<string, string>;
  header?: TemplateHeader;
  buttons: TemplateButton[];
  /** La clave vieja a la que reemplaza (el CRM la sigue usando hasta que Meta apruebe esta). */
  replaces?: string[];
};

const EX = { nombre: "Ana" };
const EX_CITA = { ...EX, servicio: "Sesión 1 a 1", fecha: "martes 8 de diciembre", hora: "3:00 p. m." };
const EX_EVENTO = { ...EX, evento: "«Reprograma tu mente con PNL»", fecha: "domingo 4 de octubre, 9:30 a. m." };

/** «Inscríbete aquí: {{enlace}}» → el botón. */
const invitationBody = EVENT_INVITATION_BODY.replace("Inscríbete aquí: {{enlace}}", "Inscríbete con el botón de abajo.");
/** «Enlace para ingresar: {{enlace}}» → el botón. */
const accessBody = EVENT_ACCESS_BODY.replace("Enlace para ingresar: {{enlace}}", "Para ingresar, toca el botón de abajo.");

const campaign = (key: string, title: string, header: TemplateHeader, replaces?: string[]): V2Template => ({
  key,
  title,
  category: "MARKETING",
  header,
  body: "Hola {{nombre}}, {{mensaje}}\n\nToca una opción o respóndeme por aquí.",
  example: { ...EX, mensaje: "por haberte inscrito a nuestro webinar te compartimos nuestra oferta especial de fin de año." },
  buttons: [qr("Agendar llamada"), qr("Tengo una duda"), qr("No me interesa"), WEB],
  ...(replaces ? { replaces } : {}),
});

const eventInvitation = (key: string, title: string, header?: TemplateHeader, replaces?: string[]): V2Template => ({
  key,
  title,
  category: "MARKETING",
  ...(header ? { header } : {}),
  body: invitationBody,
  example: {}, // lo llena `withEventExample` (horarios por país)
  buttons: [link("Inscribirme"), WEB],
  ...(replaces ? { replaces } : {}),
});

const communityAnnouncement = (key: string, title: string, header?: TemplateHeader, replaces?: string[]): V2Template => ({
  key,
  title,
  category: "MARKETING",
  ...(header ? { header } : {}),
  body: "Hola {{nombre}}, te bendigo 💛 Novedad en {{comunidad}}: {{mensaje}} Un abrazo.",
  example: { ...EX, comunidad: "la comunidad Mujeres que sanan", mensaje: "El jueves tenemos meditación en vivo a las 7 p. m." },
  buttons: [WEB],
  ...(replaces ? { replaces } : {}),
});

export const V2_TEMPLATES: V2Template[] = [
  // ── Citas y llamadas (UTILIDAD: llamadas por WhatsApp, nunca videollamada) ──
  {
    key: "cita_confirmacion_v2",
    title: "Cita: confirmación (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, tu cita de {{servicio}} quedó para el {{fecha}} a las {{hora}}. Dayana te llamará por WhatsApp a este número. Si necesitas cambiarla, toca el botón o escríbeme por aquí.",
    example: EX_CITA,
    buttons: [qr("Necesito cambiarla")],
    replaces: ["cita_confirmacion"],
  },
  {
    // Bienvenida a quien agendó su llamada gratis en la página /llamada (dueña, 4-dic: «después de
    // que la gente agenda ahí… la plantilla de muchas gracias, bienvenidos, por iniciar su proceso»).
    // Esa persona puede no haberle escrito nunca al WhatsApp: sin esta plantilla no le llegaba nada.
    key: "llamada_agendada_web_v2",
    title: "Llamada agendada en la página: bienvenida (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, ¡te damos la bienvenida! Gracias por dar el primer paso para iniciar tu proceso con Dayana. Tu llamada gratis quedó agendada para el {{fecha}} a las {{hora}}. Dayana te llamará por WhatsApp a este número: busca un espacio tranquilo a esa hora.",
    example: { ...EX, fecha: "martes 8 de diciembre", hora: "3:00 p. m." },
    buttons: [qr("Sí, ahí estaré"), qr("Necesito cambiarla"), link("Ver mi cita")],
  },
  {
    key: "cita_recordatorio_v2",
    title: "Cita: recordatorio 24 h (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, te recuerdo tu cita de {{servicio}} mañana {{fecha}} a las {{hora}}. Dayana te llamará por WhatsApp a este número. ¿Me confirmas tu asistencia?",
    example: EX_CITA,
    buttons: [qr("Sí, confirmo"), qr("Necesito cambiarla")],
    replaces: ["cita_recordatorio"],
  },
  {
    key: "cita_recordatorio_llamada_v2",
    title: "Llamada: recordatorio 24 h (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, te recuerdo que mañana {{fecha}} a las {{hora}} Dayana te llamará por WhatsApp a este número para tu llamada. ¿Me confirmas tu asistencia?",
    example: EX_CITA,
    buttons: [qr("Sí, confirmo"), qr("Necesito cambiarla")],
    replaces: ["cita_recordatorio_llamada"],
  },
  {
    key: "cita_recordatorio_hoy_v2",
    title: "Llamada: recordatorio de hoy (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, te recuerdo que hoy a las {{hora}} Dayana te llamará por WhatsApp a este número para tu llamada. Busca un espacio tranquilo para que puedan hablar con calma.",
    example: EX_CITA,
    buttons: [qr("Listo, aquí estaré"), qr("Necesito cambiarla")],
    replaces: ["cita_recordatorio_hoy"],
  },
  {
    key: "llamada_no_confirmada_v2",
    title: "Llamada: no se confirmó (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, como no recibimos la confirmación de tu llamada de hoy a las {{hora}}, la llamada no se realizará. Si quieres agendar otra, toca el botón o respóndeme por aquí.",
    example: EX_CITA,
    buttons: [qr("Quiero agendar otra")],
    replaces: ["llamada_no_confirmada"],
  },
  {
    key: "cita_seguimiento_v2",
    title: "Llamada: ¿pudiste hablar? (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, ¿pudiste hablar con Dayana en tu llamada del {{fecha}}? Cuéntame por aquí.",
    example: EX_CITA,
    buttons: [qr("Sí, hablamos"), qr("No pudimos hablar")],
    replaces: ["cita_seguimiento"],
  },
  {
    key: "cita_no_contestada_v2",
    title: "Llamada: no contestó (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, Dayana te llamó para tu llamada del {{fecha}} y no lograron comunicarse. Con gusto la reagendamos. Horarios disponibles: {{horarios}}. Responde con el que te quede mejor.",
    example: { ...EX_CITA, horarios: "mañana 10:00 a. m., mañana 4:00 p. m." },
    buttons: [qr("Quiero reagendar")],
    replaces: ["cita_no_contestada"],
  },
  {
    key: "cita_reprogramar_v2",
    title: "Cita: reprogramar (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, necesito mover tu cita de {{servicio}} del {{fecha}}. ¿Te sirve otro horario? Responde por aquí y lo acomodamos.",
    example: EX_CITA,
    buttons: [qr("Sí, otro horario"), qr("Hablar con Dayana")],
    replaces: ["cita_reprogramar"],
  },
  {
    key: "sesion_no_asistio_v2",
    title: "Sesión: no se logró la llamada (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, Dayana te llamó para tu sesión de hoy a las {{hora}} y no lograron comunicarse. Escríbeme por aquí para reagendarla.",
    example: EX_CITA,
    buttons: [qr("Quiero reagendar")],
    replaces: ["sesion_no_asistio"],
  },

  // ── Eventos y talleres (UTILIDAD) ──
  {
    key: "evento_acceso_v2",
    title: "Evento o taller: acceso con horarios (v2)",
    category: "UTILITY",
    body: accessBody,
    example: {},
    buttons: [qr("Ya no puedo asistir"), link("Entrar al evento")],
    replaces: ["evento_acceso"],
  },
  {
    key: "evento_recordatorio_v2",
    title: "Evento: recordatorio a inscritas (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, te escribimos porque te inscribiste en {{evento}}. Recordatorio: es el {{fecha}}. Para ingresar, toca el botón de abajo.",
    example: EX_EVENTO,
    buttons: [qr("Ya no puedo asistir"), link("Entrar al evento")],
    replaces: ["evento_inscrita_recordatorio", "evento_gratis_recordatorio"],
  },
  {
    key: "evento_gratis_confirmacion_v2",
    title: "Evento: confirmación de inscripción (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, quedaste inscrita en {{evento}} el {{fecha}}. Antes de empezar te mando por aquí el enlace para entrar.",
    example: EX_EVENTO,
    buttons: [qr("Ya no puedo asistir")],
    replaces: ["evento_gratis_confirmacion"],
  },
  {
    key: "taller_recordatorio_v2",
    title: "Taller: recordatorio (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, te recuerdo que {{evento}} es el {{fecha}}. Para ingresar, toca el botón de abajo. ¡Te espero!",
    example: EX_EVENTO,
    buttons: [qr("Ya no puedo asistir"), link("Entrar al taller")],
    replaces: ["taller_recordatorio"],
  },
  {
    key: "enlace_de_pago_v2",
    title: "Enlace de pago (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, aquí tienes el enlace para pagar {{paquete}}. Está en el botón de abajo; cualquier duda me escribes por aquí.",
    example: { ...EX, paquete: "el paquete de 4 sesiones" },
    buttons: [qr("Tengo una duda"), link("Pagar ahora")],
    replaces: ["enlace_de_pago"],
  },
  {
    key: "evento_grabacion_v2",
    title: "Evento: grabación o material (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, aquí tienes {{evento}}. Toca el botón para verlo. Espero que te sirva mucho.",
    example: { ...EX, evento: "la grabación de «Reprograma tu mente con PNL»" },
    buttons: [link("Ver ahora")],
    replaces: ["evento_grabacion"],
  },
  {
    key: "evento_grabacion_video_v2",
    title: "Evento: grabación con video (v2)",
    category: "UTILITY",
    header: "VIDEO",
    body: "Hola {{nombre}}, aquí tienes {{evento}}. Espero que te sirva mucho.",
    example: { ...EX, evento: "la grabación de «Reprograma tu mente con PNL»" },
    buttons: [],
  },
  {
    key: "evento_grabacion_documento_v2",
    title: "Evento: material en documento (v2)",
    category: "UTILITY",
    header: "DOCUMENT",
    body: "Hola {{nombre}}, aquí tienes {{evento}}. Espero que te sirva mucho.",
    example: { ...EX, evento: "el material de «Reprograma tu mente con PNL»" },
    buttons: [],
  },
  {
    key: "regalo_v2",
    title: "Regalo para inscritas (v2)",
    category: "UTILITY",
    body: "Hola {{nombre}}, por tu registro Dayana te comparte {{regalo}}. Toca el botón para abrirlo. Que lo disfrutes.",
    example: { ...EX, regalo: "la grabación del webinar" },
    buttons: [link("Abrir mi regalo")],
    replaces: ["regalo_registro"],
  },
  {
    key: "regalo_documento_v2",
    title: "Regalo en documento (v2)",
    category: "UTILITY",
    header: "DOCUMENT",
    body: "Hola {{nombre}}, por tu registro Dayana te comparte {{regalo}}. Que lo disfrutes.",
    example: { ...EX, regalo: "la guía del webinar" },
    buttons: [],
  },

  // ── Marketing: siempre con la página web ──
  campaign("campana_imagen_v2", "Campaña con imagen (v2)", "IMAGE", ["campana_imagen"]),
  campaign("campana_video_v2", "Campaña con video (v2)", "VIDEO"),
  campaign("campana_documento_v2", "Campaña con documento (v2)", "DOCUMENT"),
  eventInvitation("evento_invitacion_v2", "Evento o taller: invitación (v2)", undefined, ["evento_invitacion"]),
  eventInvitation("evento_invitacion_imagen_v2", "Evento o taller: invitación con imagen (v2)", "IMAGE", ["evento_invitacion_imagen"]),
  eventInvitation("evento_invitacion_video_v2", "Evento o taller: invitación con video (v2)", "VIDEO"),
  {
    key: "evento_gratis_invitacion_v2",
    title: "Evento gratuito: invitación (v2)",
    category: "MARKETING",
    body: "Hola {{nombre}}, te bendigo 💛 Te invito a {{evento}}, gratis, el {{fecha}}. Reserva tu lugar con el botón de abajo. ¡Te espero!",
    example: EX_EVENTO,
    buttons: [link("Reservar mi lugar"), WEB],
    replaces: ["evento_gratis_invitacion"],
  },
  {
    key: "evento_gratis_invitacion_imagen_v2",
    title: "Evento gratuito: invitación con imagen (v2)",
    category: "MARKETING",
    header: "IMAGE",
    body: "Hola {{nombre}}, te bendigo 💛 Te invito a {{evento}}, gratis, el {{fecha}}. Reserva tu lugar con el botón de abajo. ¡Te espero!",
    example: EX_EVENTO,
    buttons: [link("Reservar mi lugar"), WEB],
  },
  {
    key: "taller_invitacion_v2",
    title: "Taller: invitación (v2)",
    category: "MARKETING",
    body: "Hola {{nombre}}, te bendigo 💛 Abrimos {{evento}}, el {{fecha}}. Toda la información está en el botón de abajo. ¡Me encantaría verte!",
    example: EX_EVENTO,
    buttons: [qr("Quiero una llamada"), link("Ver el taller"), WEB],
    replaces: ["taller_invitacion"],
  },
  {
    key: "taller_invitacion_imagen_v2",
    title: "Taller: invitación con imagen (v2)",
    category: "MARKETING",
    header: "IMAGE",
    body: "Hola {{nombre}}, te bendigo 💛 Abrimos {{evento}}, el {{fecha}}. Toda la información está en el botón de abajo. ¡Me encantaría verte!",
    example: EX_EVENTO,
    buttons: [qr("Quiero una llamada"), link("Ver el taller"), WEB],
  },
  {
    key: "seguimiento_diagnostico_v2",
    title: "Seguimiento del cuestionario (v2)",
    category: "MARKETING",
    body: "Hola {{nombre}}, te bendigo 💛 Vi tu cuestionario y me gustaría escucharte. ¿Te regalo una consulta gratis de 15 minutos? Toca el botón o respóndeme por aquí.",
    example: EX,
    buttons: [qr("Sí, quiero mi llamada"), qr("Ahora no"), WEB],
    replaces: ["seguimiento_diagnostico"],
  },
  {
    key: "autoevaluacion_bienvenida_v2",
    title: "Después de la autoevaluación (v2)",
    category: "MARKETING",
    body: "Hola {{nombre}}, te bendigo 💛 Gracias por hacer tu autoevaluación. {{mensaje}} Quedo atenta a tu respuesta por aquí.",
    example: { ...EX, mensaje: "Vi tus respuestas y me gustaría regalarte una llamada de 15 minutos con Dayana." },
    buttons: [qr("Agendar llamada"), WEB],
    replaces: ["autoevaluacion_bienvenida"],
  },
  {
    key: "retomar_conversacion_v2",
    title: "Retomar la conversación (v2)",
    category: "MARKETING",
    body: "Hola {{nombre}}, te bendigo 💛 Te escribo para retomar nuestra conversación. {{mensaje}} Quedo atenta a tu respuesta por aquí.",
    example: { ...EX, mensaje: "¿Pudiste pensar en lo que hablamos?" },
    buttons: [qr("Agendar llamada"), qr("Tengo una duda"), WEB],
    replaces: ["retomar_conversacion"],
  },
  {
    key: "seguimiento_proceso_v2",
    title: "Seguimiento: iniciar el proceso (v2)",
    category: "MARKETING",
    body: "Hola {{nombre}}, te escribo de parte de Dayana. Ella queda muy atenta para iniciar tu proceso personalizado. ¿Cuándo te gustaría empezar? Si tienes alguna duda, me cuentas por aquí.",
    example: EX,
    buttons: [qr("Quiero empezar"), qr("Tengo una duda"), WEB],
    replaces: ["seguimiento_proceso"],
  },
  {
    key: "comunidad_invitacion_v2",
    title: "Comunidad: invitación (v2)",
    category: "MARKETING",
    body: "Hola {{nombre}}, te bendigo 💛 Te invito a unirte a {{comunidad}}. Entra con el botón de abajo. ¡Te espero!",
    example: { ...EX, comunidad: "la comunidad Mujeres que sanan" },
    buttons: [link("Unirme a la comunidad"), WEB],
    replaces: ["comunidad_invitacion"],
  },
  communityAnnouncement("comunidad_anuncio_v2", "Comunidad: anuncio (v2)", undefined, ["comunidad_anuncio"]),
  communityAnnouncement("comunidad_anuncio_imagen_v2", "Comunidad: anuncio con imagen (v2)", "IMAGE"),
  communityAnnouncement("comunidad_anuncio_video_v2", "Comunidad: anuncio con video (v2)", "VIDEO"),
];

/** Las viejas que se van sin reemplazo (contradicen reglas de la dueña: enlace de pago del taller, registro quitado el 13-nov). */
export const RETIRED_WITHOUT_REPLACEMENT = ["taller_invitacion_inscritas", "taller_registro_pagina"];

/** Clave vieja → la nueva que la reemplaza (la primera que la nombra). */
export const SUCCESSOR_OF: Record<string, string> = Object.fromEntries(
  V2_TEMPLATES.flatMap((t) => (t.replaces ?? []).map((old) => [old, t.key] as const))
);

/** Clave vieja → las nuevas que la reemplazan (para «Quitar de WhatsApp»). */
export const replacementsOf = (oldKey: string): string[] => V2_TEMPLATES.filter((t) => t.replaces?.includes(oldKey)).map((t) => t.key);

const BY_KEY = new Map(V2_TEMPLATES.map((t) => [t.key, t]));
export const v2TemplateByKey = (key: string | null | undefined): V2Template | null => (key ? (BY_KEY.get(key) ?? null) : null);
/** Por el nombre en Meta (igual a la clave: minúsculas y guion bajo). */
export const v2TemplateByMetaName = (name: string | null | undefined): V2Template | null => v2TemplateByKey(name);

/**
 * Los componentes HEADER y BUTTONS para crearla en 360dialog (el BODY lo arma quien llama).
 * `sampleLink`: el ejemplo del botón dinámico que Meta revisa.
 */
export const createComponentsFor = (t: Pick<V2Template, "header" | "buttons">): Record<string, unknown>[] => {
  const components: Record<string, unknown>[] = [];
  if (t.header) components.push({ type: "HEADER", format: t.header, example: { header_handle: [HEADER_SAMPLES[t.header]] } });
  if (t.buttons.length) {
    components.push({
      type: "BUTTONS",
      buttons: t.buttons.map((b) =>
        b.type === "QUICK_REPLY"
          ? { type: "QUICK_REPLY", text: b.text }
          : "url" in b
            ? { type: "URL", text: b.text, url: b.url }
            : { type: "URL", text: b.text, url: `${SHORT_LINK_BASE}{{1}}`, example: [`${SHORT_LINK_BASE}ejemplo`] }
      ),
    });
  }
  return components;
};

/** Los botones de enlace dinámico, con su posición (Meta los cuenta desde 0 entre TODOS los botones). */
export const dynamicLinkButtons = (t: Pick<V2Template, "buttons">): { index: number; linkVar: string }[] =>
  t.buttons.flatMap((b, index) => (b.type === "URL" && "linkVar" in b ? [{ index, linkVar: b.linkVar }] : []));

/** Lo que Meta exige: hasta 10 botones, 2 de enlace, textos de 25, respuestas rápidas juntas. */
export const v2TemplateProblem = (t: V2Template): string | null => {
  if (t.buttons.length > 10) return "más de 10 botones";
  if (t.buttons.filter((b) => b.type === "URL").length > 2) return "más de 2 botones de enlace";
  const long = t.buttons.find((b) => b.text.length > 25);
  if (long) return `el botón «${long.text}» pasa de 25 caracteres`;
  const kinds = t.buttons.map((b) => b.type);
  const firstUrl = kinds.indexOf("URL");
  if (firstUrl !== -1 && kinds.slice(firstUrl).includes("QUICK_REPLY")) return "las respuestas rápidas van antes de los enlaces";
  if (/videollamada/i.test(t.body)) return "dice videollamada (son llamadas por WhatsApp)";
  if (t.category === "MARKETING" && !t.buttons.some((b) => b.type === "URL" && "url" in b && b.url === SITE_HOME)) {
    return "una de marketing sin el botón de la página web";
  }
  return null;
};
