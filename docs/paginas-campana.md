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

## Normas que el esquema hace cumplir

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

«Crear una masterclass hablando», p. ej.: `create_free_event` (título, fecha,
hora, lo que aprenderán, `publish: true`) → `site_campaign_update`
`{ navidad: { action: "evento", headline, … } }` → revisar `previewUrls`.
`execute` = sólo tokens de la dueña (OWNER), como todo lo que ve el público.

Prueba: `bun --env-file=../dayana-pnl/.env scripts/site-campaign-e2e.ts`
(sólo `neondb_dev`) y `bun test lib/site-campaign`.

## Imágenes

`public/campanas/*.webp`, generadas el 4-dic con Higgsfield (GPT Image 2.5,
referencias del canon de Dayana `C:\AI\dayana_canon`, sin texto dentro). Una
imagen nueva: archivo en `public/campanas/` + entrada en `CAMPAIGN_IMAGES`.

## Pendiente / siguiente paso

- Subir imágenes por MCP (Blob privado + proxy como las portadas de productos).
- Enchufar la agenda web del embudo de noviembre como destino de `llamada`.
- Medir: clics del botón y del anuncio (hoy `reportWhatsAppClick` para la llamada).
