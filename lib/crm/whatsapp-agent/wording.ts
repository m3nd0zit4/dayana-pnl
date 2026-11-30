/**
 * Lo que Dayana no dice, corregido antes de enviar (no depende de que el
 * modelo se acuerde):
 * - «De nada» → «Con gusto».
 * - Frases hechas que no usa: «¿Qué te trae por aquí?», «Qué alegría tenerte
 *   por aquí», «¿Hay algo más en lo que te pueda ayudar?».
 * - Nada de apodos cariñosos («querida», «cariño», «mi amor», «hermosa», «mi
 *   reina», «linda», «amiga»…) ni corazones: la dueña pidió un tono más serio,
 *   aunque amable (2026-10-14). Antes se permitía uno por conversación.
 */

/**
 * La llamada gratis no es «para que Dayana te escuche» ni «Dayana tiene el tiempo para
 * escucharte» (Dayana, 30-nov): es para hacer su evaluación y ofrecerle el mejor servicio.
 * El modelo lo escribía con muchas variantes («para que ella te escuche y te diga cómo te
 * puede ayudar», «para que te escuche y te ayude con tu proceso», «para que hables con Dayana
 * con total tranquilidad»).
 */
const EVALUATION = "para hacer tu evaluación y ofrecerte el mejor servicio";
export const withoutListeningPromise = (text: string): string =>
  text
    // «para que (ella|Dayana) (tenga el tiempo de) te escuche (con calma) y te diga cómo te puede ayudar…»
    .replace(
      /\bpara que (?:ella |Dayana )?(?:tenga (?:el |todo el )?tiempo (?:de |para )?)?te escuche(?: con (?:calma|atenci[oó]n|tranquilidad))?(?:\s*(?:,\s*)?y\s+te (?:diga|ayude|oriente|explique|acompa[nñ]e)[^.!?\n]*)?/gi,
      EVALUATION
    )
    // «Dayana tiene (todo) el tiempo para escucharte» (antes de «para escucharte» a secas)
    .replace(/\b(?:tiene|tendr[aá]) (?:todo )?el tiempo (?:de |para )escucharte\b/gi, "hace tu evaluación y te ofrece el mejor servicio")
    // «para escucharte (y orientarte…)»
    .replace(/\bpara escucharte(?:\s+y\s+(?:orientarte|ayudarte|guiarte)[^.!?\n]*)?/gi, EVALUATION)
    // «Ella te escucha y te dice cómo te puede ayudar.»
    .replace(
      /\b(ella|Ella|Dayana) te escucha(?:\s+(?:con calma|con atenci[oó]n))?(?:\s*(?:,\s*)?y\s+te (?:dice|ayuda|orienta|explica)[^.!?\n]*)?/g,
      (_m, who: string) => `${who} hace tu evaluación y te ofrece el mejor servicio`
    )
    // «quiere escucharte»
    .replace(/\bquiere escucharte\b/gi, "quiere hacer tu evaluación")
    // «para que hables con Dayana con total tranquilidad»
    .replace(/\bpara que (?:hables|puedas hablar) con (Dayana|ella) con (?:total |toda )?(?:tranquilidad|calma)\b/gi, (_m, who: string) => `para que ${who} haga tu evaluación y te ofrezca el mejor servicio`);

export const withDayanaWording = (text: string): string =>
  withoutListeningPromise(text)
    .replace(/(^|[.!?¡¿\n]\s*)de nada\b/gi, "$1Con gusto")
    // La asistente no va al evento (Sergio, 24-oct: «Con gusto nos vemos mañana en el webinar»).
    // No «no nos vemos…» ni «nos vemos obligados a mover el taller» (revisión 24-oct).
    .replace(
      /(?<!\b[Nn]o\s)\b([Nn])os vemos\b(?!\s+(?:obligad|forzad|en la necesidad))(?=[^.!?\n]{0,25}\b(?:webinar|evento|clase|taller|en vivo)\b)/g,
      (_m, n: string) => (n === "N" ? "Te esperamos" : "te esperamos")
    );

const BANNED: RegExp[] = [
  // «Cuéntame, ¿qué te trae por aquí (hoy)?» / «¿Y qué la trae por acá?»
  /(?:cu[eé]ntame,?\s*)?¿?\s*(?:y\s+)?qu[eé]\s+(?:te|la|lo|los|las|les)\s+trae\s+por\s+(?:aqu[ií]|ac[aá])(?:\s+hoy)?\s*\??/gi,
  // «¡Qué alegría tenerte por aquí!» / «Qué alegría leerte por acá, …»
  /¡?\s*qu[eé]\s+alegr[ií]a\s+(?:tenerte|leerte|verte|saludarte)\s+por\s+(?:aqu[ií]|ac[aá])[^.!?\n]*[.!?]*/gi,
  // «¿Hay algo más en lo que te pueda ayudar hoy?»
  /¿?\s*hay\s+algo\s+m[aá]s\s+en\s+(?:lo\s+)?(?:que|qu[eé])\s+(?:te\s+)?(?:pueda|puedo)\s+(?:ayudar|servir)[^?\n]*\??/gi,
];

// Apodos cariñosos. Los que también son nombres (Bella, Linda, Reina…) solo
// cuentan en minúscula o con «mi» delante.
const PET_ANY = "hermos[ao]|precios[ao]|querid[ao]|cariño|amor|coraz[oó]n|corazoncito|nen[ao]|guap[ao]|amig[ao]|mami|mamita|reina|rey|bell[ao]|lind[ao]|vida|cielo|niñ[ao]|bonit[ao]";
const PET_LOWER_ONLY = new Set(["bella", "bello", "linda", "lindo", "reina", "rey", "vida", "cielo", "niña", "niño", "bonita", "bonito"]);
// Delante de un nombre («Querida María»): solo los que nunca son otra cosa.
const PET_BEFORE_NAME_WORDS = "[Qq]uerid[ao]|[Hh]ermos[ao]|[Pp]recios[ao]|[Cc]ariño|[Nn]en[ao]|[Gg]uap[ao]";
const PET_VOCATIVE = `(?:${PET_ANY})`;

// «mi hermosa», «mi amor», «mi reina» (no «mi amiga»: puede ser literal).
const MY_PET = new RegExp(String.raw`(,\s*)?\bmi\s+(?:${PET_ANY.replace("|amig[ao]", "")})\b(\s*,)?`, "giu");
// «Gracias, hermosa.» / «Te bendigo, amiga!»: el apodo al final de la frase.
const TRAILING_PET = new RegExp(String.raw`,\s*(${PET_VOCATIVE})(?=\s*(?:[.!?…\n]|$))`, "giu");
// «Hola querida, …» / «Querida, …»: al empezar la frase o después del saludo.
const LEADING_PET = new RegExp(
  String.raw`(^|[.!?¡¿\n]\s*|\b(?:hola|buenas|buenos días|buenas tardes|buenas noches|gracias)\s+)(${PET_VOCATIVE})(\s*,\s*|\s+(?=[¿¡]))`,
  "giu"
);
// «Te entiendo, hermosa, es normal» → «Te entiendo, es normal». Only words that
// are never anything else: «paz, amor, salud» is a list, not a vocative.
const MID_PET = new RegExp(String.raw`,\s*(?:${PET_BEFORE_NAME_WORDS})\s*,`, "gu");
// «Sí, hermosa, …» / «Claro hermosa, …» / «Ay amiga, …»: right after a short
// interjection (Ailén, 8-nov: «Sí, hermosa…»).
const AFTER_INTERJECTION_PET = new RegExp(
  String.raw`(^|[.!?¡¿\n]\s*)((?:s[ií]|claro|ay|ok|okey|vale|listo|bueno|perfecto|tranquil[ao]|con gusto)[,]?)\s+(${PET_VOCATIVE})(?=\s*(?:[,.!?…\n]|$))`,
  "giu"
);
// «Querida María» → «María».
const PET_BEFORE_NAME = new RegExp(String.raw`\b(?:${PET_BEFORE_NAME_WORDS})\s+(?=\p{Lu}\p{Ll})`, "gu");
const HEART = /(?:💛|❤️|❤|🤍|💖|💕|💗|💓|🥰|😍|💙|💜|🧡|💚|😘|💞|💝)/gu;

/** ¿Este apodo, tal como está escrito, es un apodo (y no un nombre propio)? */
const isPet = (word: string): boolean => {
  const lower = word.toLocaleLowerCase("es");
  if (!PET_LOWER_ONLY.has(lower)) return true;
  return word === lower;
};

/** Espacios, comas sueltas y mayúsculas después de quitar algo. */
const tidy = (text: string): string =>
  text
    .split("\n")
    .map((line) =>
      line
        .replace(/[ \t]{2,}/g, " ")
        .replace(/\s+([,.!?;:])/g, "$1")
        .replace(/,\s*([.!?])/g, "$1")
        .replace(/([¿¡])\s+/g, "$1")
        .replace(/,{2,}/g, ",")
        .replace(/^[\s,.;:]+/, "")
        .replace(/[\s,;:]+$/, "")
        // Mayúscula al empezar y después de un punto (no en «3:00 p. m.», ni en un
        // enlace o un correo: «Https://…» no abre, Ruth, 23-oct).
        .replace(/(^|[.!?]\s+)([¿¡]?)(\p{Ll})/gu, (full: string, a: string, b: string, c: string, offset: number, whole: string) =>
          /(?:(?:^|[\s(\d])[ap]\.|[ap]\.\s?m\.)\s+$/i.test(whole.slice(0, offset + a.length)) ||
          /^(?:https?:|www\.)|^[^\s@]+@/i.test(whole.slice(offset + a.length + b.length))
            ? full
            : `${a}${b}${c.toUpperCase()}`
        )
        .trim()
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Quita los apodos cariñosos sin dejar la frase rota. */
export const dropEndearments = (text: string): string =>
  text
    .replace(MY_PET, (_m: string, before: string | undefined, after: string | undefined, offset: number, whole: string) => {
      if (before && after) return ", ";
      if (after) {
        // «Hola mi hermosa, te bendigo» → «Hola, te bendigo»; al empezar, nada.
        const prev = whole.slice(0, offset).trimEnd();
        return prev && !/[.!?¡¿\n]$/.test(prev) ? ", " : "";
      }
      return "";
    })
    .replace(TRAILING_PET, (m: string, pet: string) => (isPet(pet) ? "" : m))
    .replace(LEADING_PET, (m: string, lead: string, pet: string) => {
      if (!isPet(pet)) return m;
      // Después de «Hola»/«Gracias» queda la coma; al empezar una frase, nada.
      return /[\p{L}]\s+$/u.test(lead) ? `${lead.trimEnd()}, ` : lead;
    })
    .replace(AFTER_INTERJECTION_PET, (m: string, lead: string, word: string, pet: string) =>
      isPet(pet) ? `${lead}${word.replace(/,$/, "")}` : m
    )
    .replace(MID_PET, ",")
    .replace(PET_BEFORE_NAME, "");

/** Quita un corazón; si separaba dos frases («… 💛 Me alegra»), deja un punto. */
const dropHeart = (text: string): string =>
  text.replace(new RegExp(`\\s*${HEART.source}\\s*`, "gu"), (m, offset: number, whole: string) => {
    const prev = whole.slice(0, offset).trimEnd().slice(-1);
    const next = whole.slice(offset + m.length).trimStart().charAt(0);
    if (!prev || !next) return "";
    if (/[\p{L}\d)]/u.test(prev) && /[\p{Lu}¿¡]/u.test(next)) return ". ";
    return m.includes("\n") ? "\n" : " ";
  });

/** Deja el mensaje como lo diría Dayana (con el tono que pidió la dueña). */
/**
 * «Cuando estés lista», «cuando te sientas preparado» adivinan el género (Ruddy, 30-nov):
 * siempre «cuando puedas», que sirve para cualquiera.
 */
export const withoutReadyGuess = (text: string): string =>
  text
    .replace(/\b(te sientas|estés|estes) (list|preparad|dispuest)[ao]s?( y (list|preparad|dispuest)[ao]s?)?\b/gi, (m) =>
      /^[A-ZÉ]/.test(m) ? "Puedas" : "puedas"
    )
    .replace(/\b(puedas),? y puedas\b/gi, "$1");

export const polishReply = (text: string): string => {
  const original = withoutReadyGuess(withDayanaWording(text));
  let out = original;
  for (const re of BANNED) out = out.replace(re, " ");
  out = dropHeart(dropEndearments(out));
  const result = tidy(out);
  // Nunca se manda vacío: si todo era frase hecha, queda el original sin apodos.
  return result || tidy(dropHeart(dropEndearments(original))) || tidy(original);
};

/**
 * Para lo que la IA LEE (ejemplos reales, guía de estilo): sin apodos ni
 * corazones, para que no aprenda a ponerlos.
 */
export const softenForPrompt = (text: string): string => tidy(dropHeart(dropEndearments(text)));
