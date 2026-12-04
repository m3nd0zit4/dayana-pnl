# Páginas de campaña: inicio y enlaces

Dueña, 4-dic-2026: el inicio (`dayanabeltran.com`) y la página de enlaces
(`/enlaces`) tienen **un solo objetivo** y dos diseños: **Navidad** (1-dic →
6-ene) y **normal** (el resto del año). Todo se edita «hablándolo» con un agente
externo por MCP, con normas que el código hace cumplir.

## Qué ve la gente

| Pieza | Dónde | Qué hace |
|---|---|---|
| Inicio de campaña | `/` | Portada con UNA acción (botón), cuenta regresiva si es un evento real, lo que se lleva la persona, testimonios, quién es Dayana y el botón otra vez. |
| Enlaces | `/enlaces` | Arriba una tarjeta destacada con esa misma acción; los demás enlaces quedan debajo, más discretos («Más de Dayana»). |
| Anuncio al hacer scroll | páginas públicas | Un recuadro (como el de pasosalexito.com) que sube cuando la persona baja el N % de la página, con la imagen, el evento u oferta y el botón. Se cierra con X/Escape y no vuelve a salir en `everyHours`. Nunca en pago, panel, portal, enlaces ni en la página de destino. |

Vista previa sin tocar nada: `/?vista=navidad`, `/?vista=normal`,
`/enlaces?vista=navidad`, `/enlaces?vista=normal`.

## Las dos acciones

- **`llamada`**: sesión gratis 1:1 de 15 minutos. El botón abre WhatsApp con un
  mensaje («quiero agendar mi sesión gratis de 15 minutos») y la asistente de
  WhatsApp agenda con la agenda real de Dayana (`book_free_call`): es el motor de
  agendamiento que ya está probado en producción. La página web de agenda del
  embudo de noviembre (`feat/embudo-llamada`) puede enchufarse después cambiando
  sólo el destino.
- **`evento`**: el evento gratuito publicado (`/eventos-gratuitos/<slug>`, con su
  formulario). La cuenta regresiva sale sola si el evento tiene fecha **y hora**
  y aún no empezó. Si el diseño pide `evento` y no hay ninguno publicado, el
  botón cae a la llamada (con los textos de la llamada): nunca un botón a una
  página vacía ni una cuenta regresiva inventada.

## Datos

Un `SiteSetting`, `site.campaign` (JSON), sin migración. `lib/site-campaign/`:

- `rules.ts` (puro): esquema zod, valores por defecto, `applyCampaignPatch`
  (cambio parcial de un agente: todo o nada, con errores por campo),
  `parseCampaignConfig` (lectura tolerante: un campo roto vuelve a su valor de
  fábrica), `resolveDesign` / `resolveCampaign` (qué se ve ahora), las normas
  para agentes (`CAMPAIGN_AGENT_RULES`) y las imágenes permitidas
  (`CAMPAIGN_IMAGES`).
- `store.ts`: lectura/escritura y `getResolvedCampaign()`, que nunca lanza: si
  la base falla devuelve `null` y se ve el inicio de siempre.

`mode`: `auto` (Navidad dentro de `navidadSeason`, normal fuera; fechas MM-DD en
Bogotá, la ventana puede cruzar el año), `normal`, `navidad` o `apagado` (el
inicio anterior, intacto: es el interruptor de emergencia).

## Estilo (lo estético, al instante y sin código)

`style.normal` / `style.navidad` en la misma config, editable con
`site_campaign_update` (opciones en `site_campaign_get.styleOptions`):

| Campo | Opciones |
|---|---|
| `palette` | `lino-terracota`, `arena-tinta` (claras) · `pino-oro`, `granate-oro`, `noche-oro` (oscuras: cada sección se funde con la anterior en un degradado, p. ej. pino → vino → granate) |
| `headingFont` | `marca` (Lausanne), `grotesk` |
| `heroLayout` | `foto-derecha`, `foto-izquierda`, `centrado` |
| `buttonShape` | `pildora`, `redondeado`, `recto` |
| `motion` | `ninguna`, `suave`, `viva` (brillo del botón, destellos) |
| `snow` | `no`, `poca`, `mucha` (lienzo en toda la página; los copos se apartan del cursor y un clic los sopla) |
| `garland` | guirnalda de luces arriba de cada sección |
| `sections` | orden y visibilidad de `puntos`, `historias`, `preguntas` (preguntas frecuentes), `cierre` |

Las paletas son clases de `app/components/campana/campana.css` hechas sólo
con tokens. Ese archivo es todo el CSS de campaña (importado desde
`globals.css`), para que un rediseño por código no toque el resto del sitio.

**Cromo del sitio por temporada** (menú, transición entre páginas, botón del
menú, «Crear cuenta»): `<html data-temporada="navidad|normal">`, puesto por un
script en `<head>` antes de pintar y corregido por `SeasonSync` con lo que dice
el servidor (`lib/site-campaign/temporada.ts`); colores en `--chrome-*`
(`globals.css`). En el inicio de campaña no salen «Ingresar / Crear cuenta»
(una sola acción): se entra desde el menú («Ingresar a mi cuenta»).



1. Una sola acción por diseño (`llamada` | `evento`).
2. Sin precios ni enlaces dentro de los textos.
3. Imágenes sólo del propio sitio (`/campanas/`, `/dayana-photos/`, `/hero/`).
4. Colores por diseño (tokens en `globals.css`), nunca colores sueltos.
5. Campos desconocidos = error (no se ignoran en silencio).
6. Límites de largo en cada texto; 1–3 puntos; scroll 5–90 %.

## MCP (agentes externos)

| Herramienta | Acceso | Para qué |
|---|---|---|
| `site_campaign_get` | read | Config completa, qué se ve ahora y por qué, evento abierto, imágenes, vistas previas y las normas. |
| `site_campaign_update` | execute | Cambio parcial validado (`{ patch }`). Auditado. |
| `create_free_event` | execute | Crea un evento gratuito NUEVO (masterclass / taller en vivo gratis), opcionalmente publicado. |
| `update_free_webinar` | execute | Ahora acepta `eventId` para editar el que se acaba de crear. |
| `free_event_premium_get` / `_set` | read / execute | Cupo premium OPCIONAL del evento (`free_event.premium.<id>`): título, por qué, extras, precio tal cual, pago sólo `/pagar/…`. `enabled: false` lo esconde, `remove: true` lo borra. Auditado. |
| `free_event_confirmation_get` / `_set` | read / execute | Video OPCIONAL de la confirmación (`free_event.confirmation.<id>`): sólo YouTube (`watch?v=`, `youtu.be/`, `shorts/`; se guarda el id), título ≤ 70 sin enlaces ni precios. `remove: true` lo borra (vuelve la foto). Auditado. |

«Crear una masterclass hablando», p. ej.: `create_free_event` (título, fecha,
hora, lo que aprenderán, `publish: true`) → `site_campaign_update`
`{ navidad: { action: "evento", headline, … } }` → revisar `previewUrls`.
`execute` = sólo tokens de la dueña (OWNER), como todo lo que ve el público.

Prueba por el MCP real (HTTP contra el servidor de desarrollo en marcha, con
tokens MCP del OWNER de dev): `bun --env-file=../dayana-pnl/.env
scripts/mcp/site-campaign-mcp-http-e2e.ts http://localhost:3210` (deja
publicado un evento de demo; `--borrar-evento` lo borra).

Prueba: `bun --env-file=../dayana-pnl/.env scripts/site-campaign-e2e.ts`
(sólo `neondb_dev`) y `bun test lib/site-campaign`.

## Después de pagar o inscribirse: gratis vs pago (dueña, 4-dic)

Dos flujos distintos, con la misma estética de temporada (`?vista=navidad|normal`):

**Evento GRATUITO → `/eventos-gratuitos/<slug>/gracias`** (`FreeEventThanks`),
con la lógica del `/confirmacion/` de pasosalexito.com pero más directo:

1. Primera pantalla: «¡Listo, {nombre}! Tu lugar está reservado» (nombre de
   `sessionStorage`, nunca en la URL), el mensaje de Dayana y UN solo paso:
   «Confirmar por WhatsApp». El mensaje es el video del evento si lo tiene
   (`free_event_confirmation_set`; se reproduce aquí mismo con youtube-nocookie al
   tocarlo, el póster es la foto del sitio) o, sin video, la foto de Dayana del
   diseño en el mismo marco. Fecha/hora en la hora de quien mira y la cuenta
   regresiva («En vivo ahora» durante el evento). **Sin precios.**
2. «Tus próximos pasos»: WhatsApp, calendario (Google + .ics, aviso 30 min) y qué
   preparar (con una frase de Dayana).
3. Sólo si el evento tiene cupo premium encendido: la propuesta de valor (qué
   suma y por qué) y el precio **sólo dentro de la tarjeta de la oferta**, junto a
   su botón (`/pagar/…`). Sin premium, la sección no existe.
4. Cierre: cuenta regresiva, WhatsApp y calendario otra vez.

El enlace de la reunión nunca viaja al navegador (`toFreeEventView`).

**TALLER pagado → `/pago/exito`** (la misma página de terapias y cursos; sólo
cambia la presentación cuando el producto pagado es `WORKSHOP`): «Gracias por
inscribirte al taller «…»», «Dayana revisa tu pago y te confirma por WhatsApp»
(nunca «aprobado»: lo confirma Dayana), cuándo es (`LocalScheduleChips`), guardarlo
en el calendario (sólo si aún no empieza y tiene hora) y qué preparar, más el
portal de miembros de siempre. **Sin ofertas.** La edición sale de la matrícula
(`workshopEditionId`) o, si el webhook aún no la ligó, de la ÚNICA edición de ese
producto (como `linkEnrollmentToWorkshopEdition`, sin escribir). Formulario de
contacto, conciliación, redirecciones y datos: intactos. Terapias y cursos: igual
que antes.

## Rediseños por código: ramas `diseno/*`

Para cambios rápidos de aspecto (paleta, fuentes, disposición, botones,
movimiento, secciones) está `site_campaign_update` con `style`: instantáneo y
sin código. Para un rediseño más grande, un agente externo puede editar el
**código de diseño**, pero nunca datos, la base ni `main`:

| Herramienta | Acceso | Para qué |
|---|---|---|
| `site_design_files` | read | Lista los archivos editables y las normas, o lee uno, de `main` o de una rama `diseno/…`. |
| `site_design_propose` | execute | Valida todo (todo o nada) y crea UNA rama `diseno/<aaaammdd>-<título>` desde `main` con un solo commit (o añade un commit a una `diseno/…` existente). Auditado (`MCP_PROPOSE`, `SiteDesign`). |
| `site_design_preview_status` | read | Último despliegue de Vercel de la rama (estado + URL de la vista previa) y los checks del commit. |

Flujo: leer → proponer → esperar la vista previa → **la dueña abre la URL
(`?vista=navidad|normal`), revisa y fusiona** (con el protocolo de publicación de siempre).
Nada llega al sitio público antes.

Qué se puede tocar (`lib/site-design-code/paths.ts`):
`app/components/campana/<PascalCase>.tsx` (sin subcarpetas),
`app/components/campana/campana.css` y `public/campanas/<kebab>.(webp|avif|png|jpg)`.
No se borran `CampaignHome`, `CampaignCta`, `CampaignAnnouncement`,
`EnlacesFeatured`, `Countdown`, `campana.css` ni las imágenes de `CAMPAIGN_IMAGES`.

Qué se comprueba (`lib/site-design-code/guard.ts`, mensajes en español): imports
de una lista cerrada; nada de `"use server"`, `process.env`, prisma,
`@/lib/db`, `fetch` (salvo el del anuncio), `dangerouslySetInnerHTML`/`innerHTML`,
`eval`, `new Function`, `<script>`, `document.cookie`, `import()`, `require`,
`fs`, `child_process`; colores sólo con tokens; URLs externas sólo WhatsApp y
YouTube; CSS con todos los selectores bajo `.cmp…`, `@keyframes cmp-*`, sin
`@import` y `url()` sólo de `/campanas/` o `/fonts/`; imágenes reales (bytes
mágicos) ≤ 3 MB; máx. 12 archivos. `guard.test.ts` comprueba que el código de
hoy pasa: si un cambio legítimo lo rompe, se amplía la norma ahí con su motivo.

**Configuración (dueña, una vez):** crear en GitHub un token *fine-grained*
sólo para `m3nd0zit4/dayana-pnl` con Contents: read and write, Deployments:
read, Checks: read y Commit statuses: read, y pegarlo en Vercel como
`SITE_DESIGN_GITHUB_TOKEN` (`SITE_DESIGN_GITHUB_REPO` opcional). Sin él, las
herramientas responden con estas instrucciones. El token nunca sale en logs ni
respuestas. Pruebas: `bun test lib/site-design-code` (GitHub simulado).

## Imágenes

`public/campanas/*.webp`, generadas el 4-dic con Higgsfield (GPT Image 2.5,
referencias del canon de Dayana `C:\AI\dayana_canon`, sin texto dentro). Una
imagen nueva: archivo en `public/campanas/` + entrada en `CAMPAIGN_IMAGES`.

## Pendiente / siguiente paso

- Subir imágenes por MCP (Blob privado + proxy como las portadas de productos).
- Enchufar la agenda web del embudo de noviembre como destino de `llamada`.
- Medir: clics del botón y del anuncio (hoy `reportWhatsAppClick` para la llamada).
