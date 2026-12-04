/**
 * Temporada del «cromo» del sitio (menú, transición entre páginas, botones de
 * cuenta): `<html data-temporada="navidad|normal">`.
 *
 * El layout raíz es estático, así que no puede leer la base. Un script en
 * `<head>` pone la temporada ANTES de pintar (sin parpadeo de colores): usa la
 * última que dijo el servidor si es reciente y, si no, la fecha de Bogotá con
 * la temporada de fábrica (12-01 → 01-06). `SeasonSync` luego pregunta a
 * `/api/campana/anuncio` (que respeta `mode` y las fechas que cambie un
 * agente) y corrige.
 */
export const TEMPORADA_STORAGE_KEY = "campana.temporada";
/** Cuánto vale lo que dijo el servidor antes de volver a la fecha. */
export const TEMPORADA_TTL_MS = 6 * 3_600_000;

export type Temporada = "navidad" | "normal";

/**
 * Dónde se viste el sitio de temporada (`<html data-sitio>`): todas las
 * páginas públicas. Quedan fuera el CRM (`/admin`) y el interior del portal de
 * miembros (cursos y módulos), que son paneles con su propio tema.
 */
export const SIN_TEMPORADA_RE = /^\/(admin|api)(\/|$)|^\/miembros(\/(curso|modulos)(\/|$)|\/?$)/;
export const isSitioPath = (pathname: string) => !SIN_TEMPORADA_RE.test(pathname);
export const applySitio = (pathname: string) => {
  if (isSitioPath(pathname)) document.documentElement.setAttribute("data-sitio", "");
  else document.documentElement.removeAttribute("data-sitio");
};

/**
 * `?vista=navidad|normal` (la vista previa de la dueña) manda sobre todo lo
 * demás en esa carga: sin ella, una página en «vista normal» seguía con la
 * nieve y las luces de la temporada.
 */
export const vistaFromSearch = (search: string): Temporada | null => {
  const v = new URLSearchParams(search).get("vista");
  return v === "navidad" || v === "normal" ? v : null;
};

export const TEMPORADA_SCRIPT = `(function(){try{var d=null;var v=new URLSearchParams(location.search).get("vista");var c=JSON.parse(localStorage.getItem(${JSON.stringify(
  TEMPORADA_STORAGE_KEY
)})||"null");if(v==="navidad"||v==="normal"){d=v}else if(c&&Date.now()-c.t<${TEMPORADA_TTL_MS}){d=c.d}else{var p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bogota",month:"2-digit",day:"2-digit"}).formatToParts(new Date());var g=function(t){for(var i=0;i<p.length;i++){if(p[i].type===t)return p[i].value}return"01"};var m=g("month")+"-"+g("day");d=(m>="12-01"||m<="01-06")?"navidad":"normal"}var h=document.documentElement;h.setAttribute("data-temporada",d==="navidad"?"navidad":"normal");if(!${SIN_TEMPORADA_RE}.test(location.pathname))h.setAttribute("data-sitio","")}catch(e){}})();`;

/** Lo que devuelve el servidor (`design`, null = campaña apagada) → temporada. */
export const temporadaFrom = (design: string | null | undefined): Temporada =>
  design === "navidad" ? "navidad" : "normal";

export const applyTemporada = (t: Temporada) => {
  document.documentElement.setAttribute("data-temporada", t);
  try {
    window.localStorage.setItem(TEMPORADA_STORAGE_KEY, JSON.stringify({ d: t, t: Date.now() }));
  } catch {
    /* sin almacenamiento: el script vuelve a la fecha */
  }
};
