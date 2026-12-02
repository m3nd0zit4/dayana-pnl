import { foldForSearch } from "../search-normalize";
import { COMMUNITY_ABOUT } from "./community";

/**
 * Dice explícitamente que no tiene dinero, al inicio, antes de su llamada gratis (dueña, 2-dic:
 * «cuando la persona dice explícitamente que no tiene dinero, que no puede pagar o cosas así…
 * si dice que no tiene dinero o en un audio que no tiene solvencia económica, el modelo le
 * dice: ok, no te preocupes, nosotros también tenemos eventos gratuitos y de mínima inversión
 * a los que puedes acceder, y le envía el link de la comunidad. Pero tiene que ser
 * explícitamente a los que dicen esto»).
 *
 * Por eso esta lista es más estricta que `saysCantAfford` (la de después de la llamada): solo
 * «no tengo dinero / plata / recursos / solvencia», «no puedo pagar(lo)», «no me alcanza»,
 * «no cuento con el dinero», «estoy sin plata», «mi situación económica está difícil»… Nunca
 * «está muy caro», «lo voy a pensar», «primero ahorraré», «después pago», cuotas, un descuento,
 * el enlace que no abre, quien ya tiene el dinero, ni «no puedo pagar mi casa» (cuenta su vida:
 * Alexis, 30-nov; ahí sigue la llamada gratis primero).
 *
 * Puro: lo usa `brain.ts` (la respuesta la pone el código, el enlace va debajo).
 */

const MONEY =
  "(dinero|plata|platica|recursos|recursos economicos|fondos|solvencia|solvencia economica|presupuesto|un peso|ni un peso|ni un centavo|los medios|medios economicos|capacidad economica)";

/** Lo dice ella, de sí misma, en primera persona. */
const EXPLICIT: RegExp[] = [
  // «No tengo dinero», «ahorita no tengo plata», «no tengo los recursos», «no tengo solvencia económica».
  new RegExp(`\\bno (tengo|tenemos|cuento con|contamos con|dispongo de|dispongo del)( (el|los|la|las|mucho|mucha|suficiente|suficientes))? ${MONEY}\\b`),
  // «No me alcanza», «no nos alcanza (la plata)».
  /\bno (me|nos) alcanza\b/,
  // «Estoy sin plata», «estoy corta de dinero», «ando sin un peso».
  new RegExp(`\\b(estoy|ando|estamos|andamos|me quede|quede) (sin|corta de|corto de|escasa de|escaso de|mal de|apretada de|apretado de) ${MONEY}\\b`),
  /\b(estoy|ando|estamos) (quebrad[ao]s?|en la quiebra|pelad[ao]s?)\b/,
  // «Mi situación económica está difícil», «económicamente estoy mal».
  /\b(mi|nuestra) (situacion|parte|condicion) economica (es|esta|anda) (muy )?(dificil|mala|complicada|critica|apretada|fatal)\b/,
  /\beconomicamente (estoy|ando|estamos) (muy )?(mal|fatal|apretad[ao]s?|complicad[ao]s?)\b/,
];

/**
 * «No puedo pagar(lo)», «no tengo para pagar la terapia», «no podría invertir ahora»: solo si es
 * eso, su proceso o nada más (no «no puedo pagar mi casa»).
 */
const CANT_PAY =
  /\bno (puedo|podria|podemos|alcanzo a|estoy en condiciones de|estoy en capacidad de|tengo para|tenemos para|tengo con que|tengo como) (pagar|invertir|costear|cubrir)(lo|la|los|las|le)?\b(.{0,40})/g;
const PAY_OBJECT =
  /^\s*($|[,.!?;:]|(eso|esto|ahora|ahorita|ya|todavia|aun|por ahora|en este momento|nada|ni|y|pero|porque|la verdad|en ti|en mi|en esto|en eso|tu|su|sus|la terapia|las terapias|una terapia|la consulta|las consultas|una consulta|la sesion|las sesiones|una sesion|el proceso|un proceso|mi proceso|el tratamiento|el valor|el precio|el paquete|los paquetes|ese valor|ese precio|el curso|las clases|ninguna|ningun)\b)/;
const saysCantPay = (t: string): boolean => [...t.matchAll(CANT_PAY)].some((m) => PAY_OBJECT.test(m[4] ?? ""));

/** No es «no tengo dinero»: quiere pagar, ya lo tiene, cuotas o un descuento, o el pago no pasa. */
const NOT_THIS =
  /\b(ya (tengo|consegui|reuni|junte) (el |la |los )?(dinero|plata|recursos)|ya lo resolvi|cuotas?|a plazos|abonos?|por partes|descuento|rebaja|otra forma de pago|no (me )?(deja|abre|funciona|carga|acepta|pasa)|(el|la) (link|enlace|pagina|tarjeta) no|no es que no tenga|a que cuenta|numero de cuenta|como (te |le )?pago|cuando (empezamos|iniciamos|empiezo))\b/;

/** ¿Dice ella, explícitamente, que no tiene dinero o que no puede pagar? (también en una nota de voz) */
export const saysNoMoney = (texts: (string | null | undefined)[]): boolean => {
  const joined = texts
    .filter((t): t is string => Boolean(t?.trim()))
    .map((t) => t.replace(/^🎤\s*/, ""))
    .join("\n");
  if (!joined.trim()) return false;
  const t = foldForSearch(joined).replace(/\s+/g, " ");
  if (NOT_THIS.test(t)) return false;
  return EXPLICIT.some((re) => re.test(t)) || saysCantPay(t);
};

/** La respuesta (el enlace de la comunidad lo pega el código debajo). */
export const noMoneyReply = (first: string | null): string =>
  `No te preocupes${first ? `, ${first}` : ""} 🙏 Nosotros también tenemos eventos gratuitos y de mínima inversión a los que puedes acceder. Te dejo aquí abajo el enlace de la comunidad de Dayana. ${COMMUNITY_ABOUT}`;
