import {
  BookOpen,
  CalendarDays,
  ChartColumn,
  Clapperboard,
  Gift,
  CreditCard,
  Inbox,
  GraduationCap,
  Home,
  Compass,
  Link2,
  MessageCircle,
  MessageSquare,
  Package,
  PhoneIncoming,
  Receipt,
  Sparkles,
  Tag,
  Users,
  UsersRound,
  Video,
  type LucideIcon,
} from "lucide-react";

/**
 * Identificador estable de cada entrada. La barra inferior del móvil y
 * cualquier otro sitio que necesite «la entrada de Pagos» la buscan por `id`,
 * nunca por el título: un buscador que buscaba la sección «Clientes» se quedó
 * sin atajos el día que esa sección cambió de nombre, sin que nada fallara.
 */
export type CrmMenuItemId =
  | "home"
  | "stats"
  | "payments"
  | "payment-links"
  | "products"
  | "promo-codes"
  | "contacts"
  | "call-funnel"
  | "memberships"
  | "diagnostics"
  | "messages"
  | "magnets"
  | "courses"
  | "modules"
  | "comments"
  | "workshops"
  | "free-events"
  | "free-events-list"
  | "free-events-people"
  | "gifts"
  | "inbox"
  | "whatsapp"
  | "content"
  | "costs";

export type CrmMenuItem = {
  id: CrmMenuItemId;
  icon: LucideIcon;
  label: string;
  /** Etiqueta corta para la barra inferior del móvil, donde caben ~9 caracteres. */
  shortLabel?: string;
  href: string;
  external?: boolean;
  /**
   * Solo se muestra a quien puede administrar el equipo (OWNER).
   *
   * El filtrado lo hace `CrmMenu`. Es cosmético: cada ruta y cada endpoint
   * vuelve a exigir el rol por su cuenta. Está aquí para no pintar un enlace
   * que lleva a un rebote — un enlace visible que da 403 es peor que ninguno.
   */
  ownerOnly?: boolean;
  /**
   * Solo se muestra si la función correspondiente está encendida.
   *
   * Las páginas detrás de un interruptor hacen `notFound()` cuando está
   * apagado, así que pintar el enlace sin comprobarlo llevaría a un 404 — el
   * mismo problema que `ownerOnly` evita con los 403.
   */
  flag?: "metaInbox" | "socialPublishing";
  /**
   * Marcar como activo sólo con la ruta exacta, no con sus descendientes.
   * Hace falta cuando una entrada es prefijo de otra. `{ except }`: con sus
   * descendientes, salvo esas rutas (la lista de eventos y su detalle, pero no
   * Inscritas).
   */
  exact?: boolean | { except: string[] };
  /** One level of nesting only (sidebar sub-items). */
  items?: Omit<CrmMenuItem, "items">[];
};

export type CrmMenuSection = {
  id: string;
  title: string;
  items: CrmMenuItem[];
  /**
   * Grupo plegado por defecto: lo que casi no se usa sigue a un toque, pero no
   * ocupa sitio en la lista diaria. Se abre solo si la página actual es suya.
   */
  collapsible?: boolean;
};

/** Standalone item rendered above every section, no group label — the logo lives in the top bar now, not the sidebar, so this is the only "go home" link. */
export const crmHomeItem: CrmMenuItem = {
  id: "home",
  icon: Home,
  label: "Inicio",
  href: "/admin",
};

/**
 * WhatsApp, junto a Inicio: es donde se atiende el día a día. Abre su propia
 * sección con su propio menú (chats, estado de la IA, agenda, ajustes).
 */
export const crmWhatsAppItem: CrmMenuItem = {
  id: "whatsapp",
  icon: MessageCircle,
  label: "WhatsApp",
  shortLabel: "WhatsApp",
  href: "/admin/whatsapp",
};

/**
 * Estadísticas vuelve al menú, en Ventas debajo de Pagos (dueña, 30-nov: «agrégame un botón
 * para poder acceder a estadísticas»; desde oct. solo se llegaba por «Ver todas las
 * estadísticas» en Inicio). `ownerOnly`: un enlace visible al resto del staff daría 403.
 */
export const crmStatsItem: CrmMenuItem = {
  id: "stats",
  icon: ChartColumn,
  label: "Estadísticas",
  href: "/admin/estadisticas",
  ownerOnly: true,
};

/**
 * El menú sigue lo que Dayana hace cada día, en ese orden.
 *
 * - **Personas** es quién es quién: contactos, el embudo de la llamada gratis,
 *   membresías y diagnósticos.
 * - **Ventas** son los que se usan a diario: Pagos, Enlaces de pago y Paquetes
 *   (Dayana pidió dejar Paquetes aquí, debajo de Enlaces: es de los que más se
 *   usan).
 * - **Clases** es todo lo que hay que impartir.
 * - **Catálogo y textos** va plegado (oct. 2026): lo que se configura una vez y
 *   casi no se toca — códigos, los textos para escribirle a la gente (mensajes
 *   rápidos, palabras clave) y la publicación en TikTok. Antes estaba repartido
 *   entre Ventas, Personas y Herramientas.
 * - **Herramientas** va plegado: la bandeja de Meta (Instagram y Messenger),
 *   que aparece únicamente si su interruptor está encendido, y **Costos** (lo
 *   que cuesta la plataforma cada mes), que solo ve la dueña.
 *
 * Nada de lo que salió se perdió:
 *
 * - **Web pública** era un grupo de una sola entrada que repetía el icono de la
 *   barra superior, que está en todos los tamaños.
 * - **Ajustes** vive en el pie de la barra lateral; **Staff** y **Auditoría**,
 *   dentro de Ajustes. **Notificaciones** es el historial de la campana.
 * - **Miembros** y **Suscripciones** son **Membresías**, con una pestaña para
 *   cada una. Las rutas antiguas redirigen.
 */
export const crmMenuSections: CrmMenuSection[] = [
  {
    id: "personas",
    title: "Personas",
    items: [
      { id: "contacts", icon: Users, label: "Contactos", href: "/admin/contacts" },
      // Quién pidió su llamada gratis en la página (`/llamada`), de dónde llegó
      // y a quién hay que escribirle. Va con las personas, junto a Contactos:
      // se mira a diario mientras haya campañas en redes.
      { id: "call-funnel", icon: PhoneIncoming, label: "Embudo", href: "/admin/embudo" },
      { id: "memberships", icon: UsersRound, label: "Membresías", href: "/admin/membresias" },
      // El diagnóstico se mira para saber QUIÉN es quien llega y qué necesita,
      // no para cobrarle. Por eso vive con las personas y no con el dinero.
      { id: "diagnostics", icon: Compass, label: "Diagnósticos", href: "/admin/diagnosticos" },
    ],
  },
  {
    id: "ventas",
    title: "Ventas",
    items: [
      { id: "payments", icon: CreditCard, label: "Pagos", href: "/admin/payments" },
      crmStatsItem,
      { id: "payment-links", icon: Link2, label: "Enlaces de pago", href: "/admin/enlaces-pago" },
      // De los que más se usan: se mira y se toca a menudo, no se configura una vez.
      { id: "products", icon: Package, label: "Paquetes", href: "/admin/products" },
    ],
  },
  {
    id: "clases",
    title: "Clases",
    items: [
      {
        id: "courses",
        icon: GraduationCap,
        label: "Cursos",
        href: "/admin/curso/modulos",
        items: [
          { id: "modules", icon: BookOpen, label: "Módulos", href: "/admin/curso/modulos" },
          { id: "comments", icon: MessageCircle, label: "Comentarios", href: "/admin/curso/comentarios" },
        ],
      },
      { id: "workshops", icon: CalendarDays, label: "Talleres", href: "/admin/workshops" },
      // Antes «Webinar gratuito». Como Talleres: cada evento es una edición
      // con su página, sus inscritas y su historia; Inscritas cruza todos.
      {
        id: "free-events",
        icon: Video,
        label: "Eventos gratuitos",
        shortLabel: "Eventos",
        href: "/admin/eventos",
        items: [
          {
            id: "free-events-list",
            icon: Video,
            label: "Eventos",
            href: "/admin/eventos",
            // Activo en la lista y en cada evento, no en Inscritas.
            exact: { except: ["/admin/eventos/inscritas"] },
          },
          {
            id: "free-events-people",
            icon: UsersRound,
            label: "Inscritas",
            href: "/admin/eventos/inscritas",
          },
        ],
      },
      // Campañas de venta por WhatsApp y regalos (30-nov: «los regalos van a ser campañas»).
      { id: "gifts", icon: Gift, label: "Campañas", href: "/admin/regalos" },
    ],
  },
  {
    // Lo que se configura una vez y casi no se toca. Plegado; se abre solo
    // cuando la página actual es de uno de ellos.
    id: "catalogo",
    title: "Catálogo y textos",
    collapsible: true,
    items: [
      { id: "promo-codes", icon: Tag, label: "Códigos promocionales", href: "/admin/promo-codes" },
      // Textos para escribirle a una persona: se usan desde su ficha.
      { id: "messages", icon: MessageSquare, label: "Mensajes rápidos", href: "/admin/messages" },
      // «Comenta ÉXITO y te mando el material»: la palabra de cada video, su
      // material y la respuesta lista para pegar.
      { id: "magnets", icon: Sparkles, label: "Palabras clave", shortLabel: "Palabras", href: "/admin/palabras-clave" },
      {
        id: "content",
        icon: Clapperboard,
        label: "Contenido",
        href: "/admin/contenido",
        flag: "socialPublishing",
      },
    ],
  },
  {
    id: "herramientas",
    title: "Herramientas",
    collapsible: true,
    items: [
      {
        id: "inbox",
        icon: Inbox,
        label: "Bandeja de entrada",
        href: "/admin/inbox",
        flag: "metaInbox",
      },
      // Se mira una vez al mes. Solo la dueña: la ruta rebota al resto.
      { id: "costs", icon: Receipt, label: "Costos", href: "/admin/costos", ownerOnly: true },
    ],
  },
];

/**
 * Los cuatro accesos de la barra inferior del móvil (el quinto es siempre
 * «Más»). Inicio lleva «Para hoy», que enlaza a diagnósticos, membresías y
 * enlaces sin pasar por el menú. WhatsApp está porque es donde se atiende el
 * día a día, y desde el teléfono hay que llegar en un toque.
 */
export const CRM_BOTTOM_TABS = ["home", "whatsapp", "contacts", "payments"] as const satisfies readonly CrmMenuItemId[];

export const findMenuItem = (id: CrmMenuItemId): CrmMenuItem | undefined => {
  if (crmHomeItem.id === id) return crmHomeItem;
  if (crmWhatsAppItem.id === id) return crmWhatsAppItem;
  if (crmStatsItem.id === id) return crmStatsItem;
  for (const section of crmMenuSections) {
    for (const item of section.items) {
      if (item.id === id) return item;
      const child = item.items?.find((c) => c.id === id);
      if (child) return child;
    }
  }
  return undefined;
};

/**
 * `/admin` sólo es activo con la ruta exacta; el resto, con sus descendientes.
 * `exact` es para entradas cuya ruta es prefijo de otra del menú; con
 * `{ except }`, con sus descendientes salvo esas.
 */
export const isCrmPathActive = (pathname: string, href: string, exact?: CrmMenuItem["exact"]) => {
  if (href === "/") return false;
  if (href === "/admin" || exact === true) return pathname === href;
  const inside = pathname === href || pathname.startsWith(`${href}/`);
  if (inside && exact && typeof exact === "object") {
    return !exact.except.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  }
  return inside;
};
