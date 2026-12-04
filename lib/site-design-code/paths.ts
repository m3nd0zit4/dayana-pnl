/**
 * Qué archivos puede tocar un agente externo cuando propone un cambio de
 * DISEÑO de las páginas de campaña por código (`site_design_propose`). Puro:
 * sin red, sin disco, sin base de datos.
 *
 * Sólo el aspecto: componentes de `app/components/campana/`, su hoja
 * `campana.css` y las imágenes de `public/campanas/`. Nada de datos, rutas,
 * API, `lib/` ni configuración: eso nunca pasa por esta puerta.
 */

export const CAMPAIGN_COMPONENTS_DIR = "app/components/campana";
export const CAMPAIGN_CSS_PATH = `${CAMPAIGN_COMPONENTS_DIR}/campana.css`;
export const CAMPAIGN_IMAGES_DIR = "public/campanas";

/** Directorios que `site_design_files` lista (los únicos con archivos editables). */
export const DESIGN_DIRS = [CAMPAIGN_COMPONENTS_DIR, CAMPAIGN_IMAGES_DIR] as const;

export const IMAGE_EXTENSIONS = ["webp", "avif", "png", "jpg"] as const;
export type ImageExtension = (typeof IMAGE_EXTENSIONS)[number];

/** Componente plano en PascalCase: `app/components/campana/MiSeccion.tsx`. */
const COMPONENT_RE = /^app\/components\/campana\/[A-Z][A-Za-z0-9]*\.tsx$/;
/** Imagen en kebab-case: `public/campanas/navidad-hero.webp`. */
const IMAGE_RE = /^public\/campanas\/[a-z0-9]+(?:-[a-z0-9]+)*\.(webp|avif|png|jpg)$/;

/**
 * Archivos que nunca se borran: los que el sitio importa directamente
 * (`app/page.tsx`, `app/enlaces`, el layout, `globals.css`) y las imágenes que
 * `CAMPAIGN_IMAGES` (lib/site-campaign/rules.ts) ofrece en la config. Se
 * pueden EDITAR, no borrar.
 */
export const PROTECTED_PATHS: readonly string[] = [
  `${CAMPAIGN_COMPONENTS_DIR}/CampaignHome.tsx`,
  `${CAMPAIGN_COMPONENTS_DIR}/CampaignCta.tsx`,
  `${CAMPAIGN_COMPONENTS_DIR}/CampaignAnnouncement.tsx`,
  `${CAMPAIGN_COMPONENTS_DIR}/EnlacesFeatured.tsx`,
  `${CAMPAIGN_COMPONENTS_DIR}/Countdown.tsx`,
  CAMPAIGN_CSS_PATH,
  `${CAMPAIGN_IMAGES_DIR}/navidad-hero.webp`,
  `${CAMPAIGN_IMAGES_DIR}/navidad-popup.webp`,
  `${CAMPAIGN_IMAGES_DIR}/navidad-wide.webp`,
  `${CAMPAIGN_IMAGES_DIR}/normal-hero.webp`,
  `${CAMPAIGN_IMAGES_DIR}/normal-wide.webp`,
];

export type DesignFileKind = "component" | "css" | "image";

export type PathCheck =
  | { ok: true; kind: DesignFileKind; imageExt?: ImageExtension }
  | { ok: false; message: string };

/** ¿Es un archivo de diseño editable? Devuelve el tipo o por qué no. */
export const classifyDesignPath = (path: string): PathCheck => {
  if (typeof path !== "string" || path.length === 0) {
    return { ok: false, message: "Falta la ruta del archivo." };
  }
  if (path.length > 200) return { ok: false, message: "La ruta es demasiado larga." };
  if (path.includes("\\")) return { ok: false, message: "Usa «/» en la ruta, nunca «\\»." };
  if (path.startsWith("/")) return { ok: false, message: "La ruta va sin «/» al principio (p. ej. app/components/campana/Hero.tsx)." };
  if (path.split("/").some((part) => part === ".." || part === "." || part === "")) {
    return { ok: false, message: "La ruta no puede tener «..», «.» ni «//»." };
  }
  if (path === CAMPAIGN_CSS_PATH) return { ok: true, kind: "css" };
  if (COMPONENT_RE.test(path)) return { ok: true, kind: "component" };
  const image = IMAGE_RE.exec(path);
  if (image) return { ok: true, kind: "image", imageExt: image[1] as ImageExtension };
  if (path.startsWith(`${CAMPAIGN_COMPONENTS_DIR}/`)) {
    return {
      ok: false,
      message:
        "En app/components/campana/ sólo se editan componentes .tsx con nombre en PascalCase (sin subcarpetas) y campana.css.",
    };
  }
  if (path.startsWith(`${CAMPAIGN_IMAGES_DIR}/`)) {
    return {
      ok: false,
      message: "Las imágenes van en public/campanas/ con nombre en minúsculas-con-guiones y extensión .webp, .avif, .png o .jpg.",
    };
  }
  return {
    ok: false,
    message:
      "Ese archivo no es de diseño. Sólo se pueden tocar app/components/campana/*.tsx, app/components/campana/campana.css y public/campanas/<nombre>.(webp|avif|png|jpg).",
  };
};

export const isProtectedPath = (path: string) => PROTECTED_PATHS.includes(path);

/**
 * Ramas de diseño: `diseno/<algo-en-minúsculas>`. Nunca `main` ni ninguna
 * otra. Es la ÚNICA familia de ramas en la que estas herramientas escriben.
 */
const DESIGN_BRANCH_RE = /^diseno\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const isDesignBranch = (branch: string): boolean =>
  typeof branch === "string" && branch.length <= 100 && DESIGN_BRANCH_RE.test(branch);

/** `main` o una rama `diseno/*`: las únicas que se pueden LEER. */
export const isReadableRef = (ref: string): boolean => ref === "main" || isDesignBranch(ref);

/** Título → trozo de nombre de rama: sin tildes, minúsculas, guiones, ≤ 40. */
export const slugifyTitle = (title: string): string => {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug || "cambio";
};

/** `yyyymmdd` en hora de Bogotá (la del negocio). */
export const bogotaDateStamp = (now: Date): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}`;
};

export const designBranchName = (title: string, now: Date): string =>
  `diseno/${bogotaDateStamp(now)}-${slugifyTitle(title)}`;
