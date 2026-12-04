/**
 * Normas de contenido para los cambios de DISEÑO que propone un agente externo
 * (`site_design_propose`). Puro: recibe los archivos propuestos y devuelve
 * todos los errores `{ path, message }` (en español: los lee la dueña). Todo
 * o nada: si hay un solo error no se crea ninguna rama ni commit.
 *
 * Lo que se protege: que un cambio «de aspecto» no pueda leer datos, secretos
 * ni la base, ni ejecutar código en el servidor, ni cargar nada de fuera, ni
 * saltarse los colores del sistema (DESIGN.md: sólo tokens).
 *
 * La revisión final la hace una persona en la vista previa de Vercel antes de
 * fusionar: esto es el primer filtro, no el único.
 */
import { classifyDesignPath, isProtectedPath, type ImageExtension } from "./paths";

export type DesignFileInput =
  | { path: string; content: string }
  | { path: string; delete: true }
  | { path: string; base64: string };

export type GuardError = { path: string; message: string };

export const MAX_FILES = 12;
export const MAX_TEXT_BYTES = 60 * 1024;
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

// ── Imports ───────────────────────────────────────────────────────────────

/**
 * Módulos que un componente de campaña puede importar. Los marcados «(en uso)»
 * no estaban en la lista pedida pero los importan los archivos actuales
 * (comprobado en disco el 4-dic-2026), y el guard no puede rechazar el código
 * de hoy:
 * - `next/navigation` (en uso): `usePathname` en CampaignAnnouncement.tsx.
 * - `lucide-react` (en uso): iconos en CampaignAnnouncement / CampaignWhen.
 * - `@/app/components/whatsapp/reportWhatsAppClick` (en uso): el medidor de
 *   clics de WhatsApp de CampaignCta.tsx.
 * - `@/app/components/datetime/LocalInstantText` (en uso): la fecha del evento
 *   en la hora de quien mira, en CampaignWhen.tsx.
 */
export const ALLOWED_IMPORTS: readonly string[] = [
  "react",
  "next/link",
  "next/image",
  "next/navigation",
  "lucide-react",
  "@/app/components/home/Footer",
  "@/app/components/whatsapp/reportWhatsAppClick",
  "@/app/components/datetime/LocalInstantText",
  "@/lib/site-campaign/rules",
  "@/lib/site-campaign/announcement-path",
  "@/lib/content/testimonios",
];

/** `./X` o `@/app/components/campana/X`: otro componente de la misma carpeta. */
const SIBLING_IMPORT_RE = /^(?:\.\/|@\/app\/components\/campana\/)[A-Z][A-Za-z0-9]*$/;

export const isAllowedImport = (spec: string) => ALLOWED_IMPORTS.includes(spec) || SIBLING_IMPORT_RE.test(spec);

/** Todos los especificadores de `import … from "x"`, `import "x"` y `export … from "x"`. */
export const importSpecifiers = (source: string): string[] => {
  const specs: string[] = [];
  const fromRe = /\bfrom\s*["']([^"'\n]+)["']/g;
  const bareRe = /\bimport\s*["']([^"'\n]+)["']/g;
  for (const re of [fromRe, bareRe]) {
    for (const m of source.matchAll(re)) specs.push(m[1]);
  }
  return specs;
};

// ── Patrones prohibidos en .tsx ───────────────────────────────────────────

/**
 * La única llamada a `fetch` permitida: la que ya hace CampaignAnnouncement.tsx
 * para leer el anuncio (`/api/campana/anuncio`, GET público, sin datos de la
 * persona). El medidor de clics de WhatsApp vive fuera de esta carpeta
 * (`reportWhatsAppClick`), así que aquí no necesita excepción.
 */
const ALLOWED_FETCH = 'fetch("/api/campana/anuncio")';

const FORBIDDEN_TSX: { re: RegExp; message: string }[] = [
  { re: /["']use server["']/, message: "«use server» no está permitido: un componente de diseño no ejecuta acciones en el servidor." },
  { re: /\bprocess\s*\.\s*env\b/, message: "process.env no está permitido: el diseño no lee variables de entorno ni secretos." },
  { re: /\bprisma\b/i, message: "Prisma no está permitido: el diseño no toca la base de datos." },
  { re: /@\/lib\/db\b/, message: "@/lib/db no está permitido: el diseño no toca la base de datos." },
  { re: /dangerouslySetInnerHTML/, message: "dangerouslySetInnerHTML no está permitido." },
  { re: /\.\s*(?:innerHTML|outerHTML)\b|insertAdjacentHTML/, message: "innerHTML / outerHTML / insertAdjacentHTML no están permitidos." },
  { re: /\beval\s*\(/, message: "eval() no está permitido." },
  { re: /\bnew\s+Function\b/, message: "new Function no está permitido." },
  { re: /<script\b/i, message: "<script> no está permitido." },
  { re: /document\s*\.\s*cookie/, message: "document.cookie no está permitido." },
  { re: /\bimport\s*\(/, message: "import() dinámico no está permitido." },
  { re: /\brequire\s*\(/, message: "require() no está permitido." },
  { re: /\bchild_process\b/, message: "child_process no está permitido." },
  { re: /["'](?:node:)?fs(?:\/promises)?["']/, message: "El módulo fs no está permitido." },
  { re: /javascript\s*:/i, message: "Los enlaces «javascript:» no están permitidos." },
];

/**
 * URLs externas que un componente puede escribir. Hoy ningún archivo trae una
 * URL literal (WhatsApp llega de la config, YouTube por los ayudantes de
 * testimonios), pero son los destinos que la campaña ya usa: WhatsApp, YouTube
 * y sus miniaturas. `http://www.w3.org/2000/svg` es el espacio de nombres de un
 * SVG en línea, no una carga.
 */
export const ALLOWED_URL_PREFIXES: readonly string[] = [
  "https://wa.me/",
  "https://www.youtube.com/",
  "https://i.ytimg.com/",
  "http://www.w3.org/2000/svg",
];

const URL_RE = /\bhttps?:\/\/[^\s"'`)<>{}]*/gi;

// ── Colores ───────────────────────────────────────────────────────────────

/** Hex de color (#abc, #abcd, #aabbcc, #aabbccdd) que no sea parte de una palabra. */
const HEX_RE = /(?<![\w&/])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/;
/** Funciones de color sueltas. `color-mix(…)` sobre tokens sí vale. */
const COLOR_FN_RE = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\s*\(/i;

const rawColorError = (text: string): string | null => {
  const hex = HEX_RE.exec(text);
  if (hex) return `Color suelto «${hex[0]}»: usa los tokens var(--cmp-*) o var(--color-*) (DESIGN.md).`;
  const fn = COLOR_FN_RE.exec(text);
  if (fn) return `Color suelto «${fn[0].trim()}…)»: usa los tokens var(--cmp-*) o var(--color-*), o color-mix() sobre ellos (DESIGN.md).`;
  return null;
};

// ── .tsx ──────────────────────────────────────────────────────────────────

export const checkComponent = (path: string, source: string): GuardError[] => {
  const errors: GuardError[] = [];
  const add = (message: string) => errors.push({ path, message });

  if (Buffer.byteLength(source, "utf8") > MAX_TEXT_BYTES) add("El archivo pasa de 60 KB.");

  for (const spec of importSpecifiers(source)) {
    if (!isAllowedImport(spec)) {
      add(
        `Import no permitido: «${spec}». Sólo: ${ALLOWED_IMPORTS.join(", ")}, ./Componente o @/app/components/campana/Componente.`
      );
    }
  }

  for (const { re, message } of FORBIDDEN_TSX) if (re.test(source)) add(message);

  const fetchCalls = source.match(/\bfetch\s*\(/g)?.length ?? 0;
  const allowedFetches = source.split(ALLOWED_FETCH).length - 1;
  if (fetchCalls > allowedFetches) {
    add(`fetch() no está permitido (sólo ${ALLOWED_FETCH}, que ya usa el anuncio).`);
  }

  for (const m of source.matchAll(URL_RE)) {
    if (!ALLOWED_URL_PREFIXES.some((p) => m[0].startsWith(p))) {
      add(`URL externa no permitida: «${m[0]}». Usa imágenes del sitio (/campanas/…) y los enlaces que da la config.`);
    }
  }

  const color = rawColorError(source);
  if (color) add(color);
  return errors;
};

// ── .css ──────────────────────────────────────────────────────────────────

const stripCssComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

/** Índice de la llave que cierra la que abre en `open`, respetando cadenas. */
const matchBrace = (css: string, open: number): number => {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
};

/** Siguiente `{` o `;` fuera de cadenas. */
const nextDelimiter = (css: string, from: number): number => {
  let quote: string | null = null;
  for (let i = from; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{" || ch === ";" || ch === "}") return i;
  }
  return -1;
};

/** Separa una lista de selectores por las comas de primer nivel (no las de `:is(a, b)`). */
const splitSelectors = (prelude: string): string[] => {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < prelude.length; i++) {
    const ch = prelude[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      out.push(prelude.slice(start, i));
      start = i + 1;
    }
  }
  out.push(prelude.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
};

const WRAPPER_AT_RULES = new Set(["media", "supports", "container", "layer"]);

/**
 * Cada regla tiene que quedar dentro de una clase `.cmp…`: los selectores de
 * cada regla (de primer nivel o dentro de @media/@supports/@container/@layer)
 * empiezan por `.cmp`, las animaciones se llaman `cmp-*` y una @font-face
 * declara una familia `cmp…`. Lo de dentro de una regla (declaraciones,
 * anidamiento con &) hereda ese alcance.
 */
const checkCssBlock = (css: string, path: string, errors: GuardError[]) => {
  let i = 0;
  while (i < css.length) {
    while (i < css.length && /\s/.test(css[i])) i++;
    if (i >= css.length) return;
    const delim = nextDelimiter(css, i);
    if (delim === -1) {
      errors.push({ path, message: `CSS incompleto cerca de «${css.slice(i, i + 40).trim()}».` });
      return;
    }
    const prelude = css.slice(i, delim).trim();
    if (css[delim] === "}") {
      errors.push({ path, message: "Hay una «}» de más en el CSS." });
      return;
    }
    if (css[delim] === ";") {
      if (prelude.startsWith("@")) {
        errors.push({ path, message: `«${prelude}» no está permitido en campana.css.` });
      } else if (prelude) {
        errors.push({ path, message: `Declaración fuera de una regla: «${prelude}».` });
      }
      i = delim + 1;
      continue;
    }
    const close = matchBrace(css, delim);
    if (close === -1) {
      errors.push({ path, message: `Falta cerrar la llave de «${prelude.slice(0, 60)}».` });
      return;
    }
    const body = css.slice(delim + 1, close);

    if (prelude.startsWith("@")) {
      const at = /^@([\w-]+)\s*([\s\S]*)$/.exec(prelude);
      const name = at?.[1]?.toLowerCase() ?? "";
      const arg = at?.[2]?.trim() ?? "";
      if (WRAPPER_AT_RULES.has(name)) {
        checkCssBlock(body, path, errors);
      } else if (name === "keyframes" || name === "-webkit-keyframes") {
        if (!/^cmp-[\w-]+$/.test(arg)) {
          errors.push({ path, message: `La animación «${arg}» debe llamarse cmp-… para no chocar con el resto del sitio.` });
        }
      } else if (name === "font-face") {
        const family = /font-family\s*:\s*["']?([^"';]+)/i.exec(body)?.[1]?.trim() ?? "";
        if (!/^cmp/i.test(family)) {
          errors.push({ path, message: `La fuente «${family || "(sin nombre)"}» debe llamarse cmp… para no reemplazar las del sitio.` });
        }
      } else {
        errors.push({ path, message: `@${name} no está permitido en campana.css (sólo @media, @supports, @container, @layer, @keyframes cmp-* y @font-face).` });
      }
    } else {
      for (const sel of splitSelectors(prelude)) {
        if (!sel.startsWith(".cmp")) {
          errors.push({
            path,
            message: `El selector «${sel}» no está dentro de la campaña: cada selector debe empezar por una clase .cmp… (p. ej. .cmp-hero, .cmp--navidad .cmp-btn).`,
          });
        }
      }
    }
    i = close + 1;
  }
};

const ALLOWED_CSS_URL_RE = /^url\(\s*(["']?)\/(?:campanas|fonts)\/[A-Za-z0-9._\-/]+\1\s*\)$/;

export const checkCss = (path: string, source: string): GuardError[] => {
  const errors: GuardError[] = [];
  const add = (message: string) => errors.push({ path, message });

  if (Buffer.byteLength(source, "utf8") > MAX_TEXT_BYTES) add("El archivo pasa de 60 KB.");
  const css = stripCssComments(source);

  if (/@import\b/i.test(css)) add("@import no está permitido: todo el CSS de la campaña va en campana.css.");
  for (const m of css.matchAll(/url\s*\([^)]*\)/gi)) {
    if (!ALLOWED_CSS_URL_RE.test(m[0]) || m[0].includes("..")) {
      add(`«${m[0]}» no está permitido: sólo url(/campanas/…) y url(/fonts/…).`);
    }
  }
  if (/expression\s*\(|javascript\s*:|-moz-binding|behavior\s*:/i.test(css)) add("Hay código ejecutable dentro del CSS.");

  const color = rawColorError(css);
  if (color) add(color);

  checkCssBlock(css, path, errors);
  return errors;
};

// ── Imágenes ──────────────────────────────────────────────────────────────

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

export const imageMatchesExtension = (bytes: Uint8Array, ext: ImageExtension): boolean => {
  switch (ext) {
    case "png":
      return bytes.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b);
    case "jpg":
      return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "webp":
      return bytes.length > 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP";
    case "avif": {
      if (bytes.length < 16 || ascii(bytes, 4, 8) !== "ftyp") return false;
      const boxSize = (bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3];
      const brands = ascii(bytes, 8, Math.min(bytes.length, Math.max(16, boxSize)));
      return brands.includes("avif") || brands.includes("avis");
    }
  }
};

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** Decodifica el base64 de una imagen (acepta un prefijo `data:image/…;base64,`). */
export const decodeImageBase64 = (input: string): Uint8Array | null => {
  const raw = input.replace(/^data:image\/[\w+.-]+;base64,/, "").replace(/\s+/g, "");
  if (!raw || raw.length % 4 !== 0 || !BASE64_RE.test(raw)) return null;
  return new Uint8Array(Buffer.from(raw, "base64"));
};

export const checkImage = (path: string, ext: ImageExtension, base64: string): GuardError[] => {
  // Tamaño aproximado antes de decodificar: no reservar memoria para algo enorme.
  if (base64.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 200) {
    return [{ path, message: "La imagen pasa de 3 MB." }];
  }
  const bytes = decodeImageBase64(base64);
  if (!bytes || bytes.length === 0) return [{ path, message: "El base64 de la imagen no es válido." }];
  if (bytes.length > MAX_IMAGE_BYTES) return [{ path, message: "La imagen pasa de 3 MB." }];
  if (!imageMatchesExtension(bytes, ext)) {
    return [{ path, message: `El contenido no es una imagen .${ext} (los primeros bytes no coinciden con la extensión).` }];
  }
  return [];
};

// ── La propuesta completa ─────────────────────────────────────────────────

export type GuardResult = { ok: true } | { ok: false; errors: GuardError[] };

/** Revisa TODOS los archivos de una propuesta y devuelve todos los errores juntos. */
export const checkDesignFiles = (files: readonly DesignFileInput[]): GuardResult => {
  const errors: GuardError[] = [];
  if (!Array.isArray(files) || files.length === 0) {
    return { ok: false, errors: [{ path: "", message: "La propuesta no trae archivos." }] };
  }
  if (files.length > MAX_FILES) {
    errors.push({ path: "", message: `Máximo ${MAX_FILES} archivos por propuesta (trae ${files.length}). Divide el cambio.` });
  }
  const seen = new Set<string>();
  for (const file of files) {
    const path = typeof file?.path === "string" ? file.path : "";
    const where = classifyDesignPath(path);
    if (!where.ok) {
      errors.push({ path, message: where.message });
      continue;
    }
    if (seen.has(path)) {
      errors.push({ path, message: "El mismo archivo viene dos veces." });
      continue;
    }
    seen.add(path);

    const hasContent = "content" in file && typeof file.content === "string";
    const hasBase64 = "base64" in file && typeof file.base64 === "string";
    const isDelete = "delete" in file && file.delete === true;
    if (Number(hasContent) + Number(hasBase64) + Number(isDelete) !== 1) {
      errors.push({ path, message: "Cada archivo lleva exactamente uno de: content (texto), base64 (imagen) o delete: true." });
      continue;
    }

    if (isDelete) {
      if (isProtectedPath(path)) {
        errors.push({ path, message: "Este archivo está protegido: se puede editar pero no borrar (el sitio lo usa directamente)." });
      }
      continue;
    }
    if (where.kind === "image") {
      if (!hasBase64) {
        errors.push({ path, message: "Una imagen se manda en base64, no como texto." });
        continue;
      }
      errors.push(...checkImage(path, where.imageExt as ImageExtension, (file as { base64: string }).base64));
      continue;
    }
    if (!hasContent) {
      errors.push({ path, message: "Un .tsx o .css se manda como texto (content), no en base64." });
      continue;
    }
    const content = (file as { content: string }).content;
    errors.push(...(where.kind === "css" ? checkCss(path, content) : checkComponent(path, content)));
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
};

/** Lo que el agente tiene que saber antes de proponer (lo devuelve site_design_files). */
export const DESIGN_CODE_RULES: readonly string[] = [
  "Sólo se editan: app/components/campana/<PascalCase>.tsx (sin subcarpetas), app/components/campana/campana.css y public/campanas/<minusculas-con-guiones>.(webp|avif|png|jpg).",
  `Máximo ${MAX_FILES} archivos por propuesta; .tsx y .css ≤ 60 KB; imágenes ≤ 3 MB en base64, con contenido real de esa extensión.`,
  `Imports permitidos: ${ALLOWED_IMPORTS.join(", ")}, y otros componentes de la carpeta (./X o @/app/components/campana/X).`,
  "Prohibido: «use server», process.env, prisma, @/lib/db, fetch (salvo el del anuncio), dangerouslySetInnerHTML, innerHTML, eval, new Function, <script>, document.cookie, import() dinámico, require, fs, child_process, «javascript:».",
  "Colores sólo con tokens var(--cmp-*) / var(--color-*) o color-mix() sobre ellos; nunca #hex, rgb(), hsl(), oklch()…",
  `URLs externas sólo: ${ALLOWED_URL_PREFIXES.join(", ")}. Las imágenes son del sitio (/campanas/…).`,
  "CSS: cada selector empieza por .cmp…; @keyframes cmp-*; sin @import; url() sólo /campanas/ o /fonts/.",
  "No se borran: CampaignHome.tsx, CampaignCta.tsx, CampaignAnnouncement.tsx, EnlacesFeatured.tsx, Countdown.tsx, campana.css ni las imágenes que usa la config.",
  "Los textos, la acción, las fechas y las imágenes elegidas viven en la config (site_campaign_update), no en el código: no escribas precios ni textos de la campaña a mano.",
];
