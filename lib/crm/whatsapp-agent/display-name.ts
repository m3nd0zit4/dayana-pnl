/**
 * Qué nombre se ve en el CRM para un chat de WhatsApp (owner, 30-nov: «cuando
 * miro el celular y la plataforma… los nombres no son los mismos»).
 *
 * El celular de Dayana muestra el nombre con el que ella guardó el número en su
 * libreta; si no lo guardó, el nombre de perfil de WhatsApp. El CRM mostraba el
 * del contacto (formularios) o el de perfil, así que casi nunca coincidía.
 * Orden ahora: libreta de Dayana → contacto del CRM → perfil de WhatsApp → número.
 * Los demás nombres distintos quedan como secundarios («en WhatsApp: …»).
 *
 * Solo es lo que se MUESTRA: la IA sigue saludando únicamente con un nombre
 * seguro (`lib/sure-name.ts`): cómo Dayana guardó a alguien («Ana taller») no es
 * necesariamente cómo se llama.
 */

const BIDI = /[‎‏‪-‮⁦-⁩]/g;

/** Limpia un nombre; null si está vacío o es solo un número de teléfono. */
export const cleanName = (raw: string | null | undefined): string | null => {
  const name = (raw ?? "").replace(BIDI, "").replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (/^[+\d\s().-]+$/.test(name)) return null;
  return name;
};

const same = (a: string, b: string) =>
  a.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() === b.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export type ChatNames = {
  /** El nombre principal: el mismo que ve Dayana en su celular si lo guardó. */
  name: string;
  /** De dónde salió el principal. */
  nameSource: "libreta" | "contacto" | "perfil" | "numero";
  /** Nombre de perfil de WhatsApp, si es distinto del principal. */
  profileName: string | null;
  /** Nombre del contacto del CRM, si es distinto del principal. */
  contactName: string | null;
};

export const chatNames = (input: {
  book: string | null | undefined;
  contact: string | null | undefined;
  profile: string | null | undefined;
  phone: string;
  /** «@usuario» de WhatsApp: sin número visible, es lo que la identifica (dueña, 2-dic). */
  handle?: string | null;
}): ChatNames => {
  const book = cleanName(input.book);
  const contact = cleanName(input.contact);
  const profile = cleanName(input.profile);
  const [name, nameSource]: [string, ChatNames["nameSource"]] = book
    ? [book, "libreta"]
    : contact
      ? [contact, "contacto"]
      : profile
        ? [profile, "perfil"]
        : [/^\d+$/.test(input.phone) ? `+${input.phone}` : (input.handle?.trim() || input.phone), "numero"];
  const other = (n: string | null) => (n && !same(n, name) ? n : null);
  return { name, nameSource, profileName: other(profile), contactName: other(contact) };
};

/** Nombres de la libreta por número (solo los vigentes), para un lote de chats. */
export const bookNameMap = (rows: { phone: string; name: string | null }[]): Map<string, string> => {
  const map = new Map<string, string>();
  for (const r of rows) {
    const n = cleanName(r.name);
    if (n) map.set(r.phone, n);
  }
  return map;
};
