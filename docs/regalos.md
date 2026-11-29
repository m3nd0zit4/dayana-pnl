# Regalos (`/admin/regalos`)

Pedido de la dueña (29-nov-2026): unir todos los registros de la plataforma y
poder mandar, cuando ella quiera, un mensaje masivo **personalizado** que
**entrega algo** —una grabación, un audio, material— a quien se registró. «No es
para ofrecer algo, sino para dar algo… no es una plantilla de marketing… unas
veces se regala una cosa, otras otra.» Imágenes, videos, archivos y enlaces, por
todos los canales.

## Piezas

| Pieza | Dónde |
|---|---|
| Tablas `gift_sends`, `gift_deliveries` | `prisma/schema.prisma` (`GiftSend`, `GiftDelivery`), migración `20261129120000_gift_sends` (aditiva) |
| Audiencia unificada | `lib/crm/gifts/audience.ts` (consulta) + `audience-rules.ts` (puro) |
| Página del regalo | `/regalo/[token]` (pública) + `/regalo/[token]/archivo/[fileId]` |
| Token de la página | `lib/crm/gifts/token.ts` (HMAC de `sendId.contactId`, sin columna) |
| Archivos | `POST /api/admin/gifts/files` → Blob privado `gifts/<uuid>.<ext>` |
| Envío | `lib/crm/gifts/send.ts` (máquina de estados) + `channels.ts` (uno por canal) |
| API | `app/api/admin/gifts/route.ts` (lista, preview, crear) y `app/api/admin/gifts/[id]/route.ts` (detalle, next, cancel, copiar) |
| Pantalla | `app/admin/(panel)/regalos/…` + `app/components/admin/crm/gifts/…` |

## Audiencia

Una persona entra por uno o más **orígenes**, y cada uno queda como etiqueta
(`GiftTag = { source, id?, label, at }`):

| `source` | Quién | `id` |
|---|---|---|
| `workshop` | Inscrita a una edición: `Enrollment.workshopEditionId` con estado ACTIVE/COMPLETED (o el producto heredado de la edición) | `WorkshopEdition.id` |
| `workshop_interest` | Preguntó por el taller («Interesadas»; vía `Conversation.contactId`) | `WorkshopEdition.id` |
| `free_event` | `WebinarRegistration` | `FreeWebinar.id` |
| `diagnostic` | `Diagnostic` completado con `contactId` | — |
| `magnet` | `MagnetClaim` (material por palabra clave) | `KeywordMagnet.id` |
| `payment` | `Payment` APPROVED → `Enrollment` → `Product` | `Product.id` |

El filtro (`GiftAudienceFilter`) elige orígenes y, dentro de cada uno, ediciones,
eventos o productos concretos (vacío = todos), más un rango de fechas opcional.
Es una **unión**: basta con cumplir uno.

Siempre fuera: contactos bloqueados (`blockedAt`), checkouts sin datos
(`+pending`…, `firstName` «Pendiente» sin email ni teléfono real).

Por canal (eso decide si se le puede mandar por ahí, no si está en la lista;
un canal sin credenciales en el servidor —p. ej. sin clave de Resend— cuenta
como `channel_off` para todas):

- **WhatsApp**: teléfono real (`+` seguido de dígito), `notifyWhatsapp`, número
  no ignorado (`isIgnoredNumber`) ni bloqueado (`isBlockedPhone`), chat no
  marcado a mano como personal/negocio/equipo.
- **Correo**: email y `notifyEmail`.
- **SMS**: teléfono real, `notifySms`, Twilio listo (`smsProviderReady`).

## El mensaje

- `message` con `{nombre}`: se reemplaza por el nombre **seguro**
  (`personFirstName(contact.firstName)`, nunca «Pendiente»); sin nombre seguro,
  «Hola {nombre},» queda «Hola,». Lo hace `renderGiftMessage` (puro).
- `links`: `[{label, url}]`, solo `https://`.
- `title` («Qué regalas») sale en el mensaje, en el asunto del correo, en la
  plantilla y en la página.
- `files`: subidos por el panel a Blob privado (solo los tipos de
  `GIFT_ALLOWED_MIME`; la página nunca sirve otro). Límite por archivo 4 MB (lo que
  cabe en una función de Vercel); para grabaciones largas se pega un enlace
  (Drive, YouTube).
- Cada persona tiene su **página del regalo** `/regalo/<token>`: el mensaje, los
  enlaces y los archivos para ver o descargar. Es lo que hace que el regalo
  llegue igual por cualquier canal, también fuera de la ventana de WhatsApp y
  por SMS. Al abrirla se marca `openedAt` en sus entregas.

## Por canal

- **WhatsApp dentro de 24 h**: el texto personalizado + el enlace a su página;
  los archivos van como mensajes de media (imagen, video, audio, documento),
  subidos a Meta **una vez por envío** (`uploadWhatsAppMedia`) y reutilizados
  por id (30 días).
- **WhatsApp fuera de 24 h**: la plantilla `regalo_registro` (UTILITY; la puede
  reclasificar Meta) con el nombre y el enlace a su página. Sin plantilla
  aprobada → `SKIPPED needs_template`, nunca un reintento automático.
- **Correo**: HTML propio (mensaje, enlaces como botones, «Ver tu regalo») por
  `dispatchAndRecord` **sin `campaignId`** (no es marketing: sin
  `List-Unsubscribe`, va a Principal). Archivos adjuntos si suman ≤ 8 MB; si no,
  solo enlaces. Con la cuota de Resend agotada (`emailQuotaBlockedUntil`) las
  entregas de correo quedan PENDING y el lote lo dice.
- **SMS**: texto corto sin tildes + el enlace a su página. Remitente
  transaccional.

`channelMode`: `first` (por defecto) = un solo canal por persona, en el orden
WhatsApp → correo → SMS entre los elegidos; `all` = por cada canal elegido que
tenga.

## Envío

Igual que la invitación al taller (`lib/crm/workshop-invite.ts`):

1. `preview` (lectura pura): cuántas personas, por canal, exclusiones con
   motivo, una muestra con sus etiquetas, el mensaje renderizado de ejemplo.
2. `create` con `expect` (los números que vio la confirmación): si cambiaron,
   409 `preview_changed`. Crea `GiftSend` (SENDING) y una `GiftDelivery` por
   persona y canal. Audita `GIFT_SEND_CREATED`.
3. `next`: el navegador lo llama cada 400 ms. Lotes de 10; reclama
   PENDING→SENDING con `updateMany`; las SENDING de más de 5 min vuelven a
   PENDING; nada se manda dos veces (`@@unique([sendId, contactId, channel])` y
   `clientKey` `regalo:<send>:<delivery>` en WhatsApp). Al acabar, DONE +
   `GIFT_SEND_FINISHED`.
4. `cancel`: CANCELLED + `GIFT_SEND_CANCELLED`.
5. `copy`: un regalo nuevo con el mismo contenido y `originId`; su preview
   excluye a quien ya lo recibió (SENT) en cualquier copia («Enviar a las
   nuevas»).

Ver la lista y previsualizar: cualquier persona del equipo con escritura.
Crear, enviar y cancelar: OWNER (`canBroadcastNotifications`).

## Pruebas

`lib/crm/gifts/*.test.ts` (reglas puras) y `scripts/gifts-e2e.ts` contra
`neondb_dev` con los envíos falseados (nunca WhatsApp real: la base de dev tiene
una clave real de 360dialog).
