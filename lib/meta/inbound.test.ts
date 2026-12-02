import { describe, expect, test } from "bun:test";

import { normalizeMetaPayload, whatsAppHandle } from "./inbound";

const wrap = (value: Record<string, unknown>, field = "messages") => ({
  object: "whatsapp_business_account",
  entry: [{ id: "waba", changes: [{ field, value: { metadata: { phone_number_id: "pn1" }, ...value } }] }],
});

describe("normalizeMetaPayload (WhatsApp)", () => {
  test("un mensaje sin `from` (nombre de usuario) no se pierde: usa el contacto", () => {
    const events = normalizeMetaPayload(
      wrap({
        contacts: [{ wa_id: "51987654321", profile: { name: "Rosa" } }],
        messages: [{ id: "wamid.1", timestamp: "1790000000", type: "text", text: { body: "Hola" } }],
      })
    );
    expect(events).toHaveLength(1);
    const m = events[0];
    expect(m.kind).toBe("message");
    if (m.kind === "message") {
      expect(m.threadId).toBe("51987654321");
      expect(m.participantName).toBe("Rosa");
      expect(m.body).toBe("Hola");
    }
  });

  test("reacción, ubicación y abrir el chat se vuelven texto", () => {
    const events = normalizeMetaPayload(
      wrap({
        messages: [
          { id: "a", from: "573001", timestamp: "1", type: "reaction", reaction: { emoji: "❤️" } },
          { id: "b", from: "573001", timestamp: "2", type: "location", location: { latitude: 4.6, longitude: -74.1, name: "Casa" } },
          { id: "c", from: "573001", timestamp: "3", type: "request_welcome" },
        ],
      })
    );
    const bodies = events.map((e) => (e.kind === "message" ? e.body : null));
    expect(bodies[0]).toBe("Reaccionó ❤️");
    expect(bodies[1]).toContain("📍 Ubicación: Casa");
    expect(bodies[1]).toContain("maps.google.com");
    expect(bodies[2]).toBe("👋 Abrió el chat");
  });

  test("un mensaje que llega por un anuncio lo dice", () => {
    const events = normalizeMetaPayload(
      wrap({
        messages: [
          {
            id: "d",
            from: "573001",
            timestamp: "4",
            type: "text",
            text: { body: "Info" },
            referral: { headline: "Terapia online" },
          },
        ],
      })
    );
    expect(events[0].kind === "message" && events[0].body).toBe("Info\n(Llegó desde un anuncio: Terapia online)");
  });
});

describe("archivos que «no cargaban»", () => {
  test("un video mandado como archivo se guarda como video", () => {
    const [m] = normalizeMetaPayload(
      wrap({
        messages: [
          { id: "v", from: "573001", timestamp: "1", type: "document", document: { id: "media1", mime_type: "video/mp4", filename: "clip.mp4" } },
        ],
      })
    );
    expect(m.kind === "message" && m.attachments[0]?.kind).toBe("video");
  });
  test("un PDF sigue siendo documento", () => {
    const [m] = normalizeMetaPayload(
      wrap({
        messages: [
          { id: "d", from: "573001", timestamp: "1", type: "document", document: { id: "media2", mime_type: "application/pdf" } },
        ],
      })
    );
    expect(m.kind === "message" && m.attachments[0]?.kind).toBe("document");
  });
  test("un tipo nuevo sin archivo dice qué es, no un adjunto vacío", () => {
    const [m] = normalizeMetaPayload(
      wrap({ messages: [{ id: "p", from: "573001", timestamp: "1", type: "poll", poll: { question: "¿?" } }] })
    );
    expect(m.kind === "message" && m.attachments).toHaveLength(0);
    expect(m.kind === "message" && m.body).toContain("tipo «poll»");
  });
});

describe("mensajes fantasma y avisos de sistema", () => {
  const one = (m: Record<string, unknown>) => normalizeMetaPayload(wrap({ messages: [{ id: "u", from: "573001", timestamp: "1", ...m }] }));

  test("un marcador interno no es un mensaje: no se guarda nada", () => {
    expect(one({ type: "unsupported", unsupported: { type: "media_placeholder" } })).toHaveLength(0);
    expect(one({ type: "unsupported", unsupported: { type: "keep_in_chat" } })).toHaveLength(0);
    expect(one({ type: "unsupported", unsupported: { type: "pin" } })).toHaveLength(0);
  });
  test("una encuesta o un editado es un aviso gris, no algo que la persona escribió", () => {
    const [poll] = one({ type: "unsupported", unsupported: { type: "poll_creation" } });
    expect(poll.kind === "message" && poll.system).toBe(true);
    expect(poll.kind === "message" && poll.body).toContain("encuesta");
    const [edit] = one({ type: "unsupported", unsupported: { type: "edit" } });
    expect(edit.kind === "message" && edit.system && edit.body).toContain("Editó");
  });
  test("errores de WhatsApp (131051) dicen qué pasó", () => {
    const [m] = one({ type: "unknown", errors: [{ code: 131051, title: "Unsupported message type" }] });
    expect(m.kind === "message" && m.system).toBe(true);
    expect(m.kind === "message" && m.body).toContain("131051");
  });
  test("una reacción no despierta a la IA", () => {
    const [r] = one({ type: "reaction", reaction: { emoji: "❤️", message_id: "x" } });
    expect(r.kind === "message" && r.system).toBe(true);
  });
  test("un texto normal no es aviso", () => {
    const [t] = one({ type: "text", text: { body: "Hola" } });
    expect(t.kind === "message" && t.system).toBeFalsy();
  });
});

describe("aviso de Meta sobre una plantilla", () => {
  test("aprobada o rechazada llega como evento de plantilla", () => {
    const [ok] = normalizeMetaPayload(
      wrap({ event: "APPROVED", message_template_name: "seguimiento_diagnostico", message_template_language: "es", reason: "NONE" }, "message_template_status_update")
    );
    expect(ok).toEqual({ kind: "template", name: "seguimiento_diagnostico", language: "es", status: "APPROVED", reason: null, newCategory: null });
    const [no] = normalizeMetaPayload(
      wrap({ event: "REJECTED", message_template_name: "x", reason: "INVALID_FORMAT" }, "message_template_status_update")
    );
    expect(no.kind === "template" && no.reason).toBe("INVALID_FORMAT");
  });
  test("cambio de categoría", () => {
    const [c] = normalizeMetaPayload(
      wrap({ message_template_name: "x", previous_category: "UTILITY", new_category: "MARKETING" }, "template_category_update")
    );
    expect(c.kind === "template" && c.newCategory).toBe("MARKETING");
  });
});

describe("una persona, un chat (ids de usuario)", () => {
  test("con teléfono e id de usuario: el teléfono es el hilo y el id va de alterno", () => {
    const [m] = normalizeMetaPayload(
      wrap({
        contacts: [{ wa_id: "573001112233", user_id: "CO.1076407405194545", profile: { name: "Ana" } }],
        messages: [{ id: "w1", from: "573001112233", from_user_id: "CO.1076407405194545", timestamp: "1", type: "text", text: { body: "Hola" } }],
      })
    );
    expect(m.kind === "message" && m.threadId).toBe("573001112233");
    expect(m.kind === "message" && m.altThreadIds).toEqual(["CO.1076407405194545"]);
  });

  test("lo que Dayana escribe desde el celular a un id de usuario no abre un chat fantasma", () => {
    const [m] = normalizeMetaPayload(
      wrap(
        { message_echoes: [{ id: "e1", from: "573105833188", to: "PE.2290670648352185", timestamp: "1", type: "text", text: { body: "Hola" } }] },
        "smb_message_echoes"
      )
    );
    expect(m.kind === "message" && m.threadId).toBe("PE.2290670648352185");
    expect(m.kind === "message" && m.isEcho).toBe(true);
  });

  test("eco con teléfono e id de usuario: el id de usuario va de alterno", () => {
    const [m] = normalizeMetaPayload(
      wrap(
        { message_echoes: [{ id: "e2", from: "573105833188", to: "51987654321", to_user_id: "PE.2290670648352185", timestamp: "1", type: "text", text: { body: "Hola" } }] },
        "smb_message_echoes"
      )
    );
    expect(m.kind === "message" && m.threadId).toBe("51987654321");
    expect(m.kind === "message" && m.altThreadIds).toEqual(["PE.2290670648352185"]);
  });

  test("un mensaje normal no trae alternos", () => {
    const [m] = normalizeMetaPayload(
      wrap({ messages: [{ id: "w2", from: "573001112233", timestamp: "1", type: "text", text: { body: "Hola" } }] })
    );
    expect(m.kind === "message" && m.altThreadIds).toBeUndefined();
  });
});

describe("ids alternos de la persona correcta", () => {
  test("dos personas en el mismo aviso: cada una con sus propios alternos", () => {
    const events = normalizeMetaPayload(
      wrap({
        contacts: [
          { wa_id: "573001110001", user_id: "CO.1111111111111111", profile: { name: "Ana" } },
          { wa_id: "573001110002", user_id: "CO.2222222222222222", profile: { name: "Bea" } },
        ],
        messages: [
          { id: "m1", from: "573001110001", timestamp: "1", type: "text", text: { body: "Hola" } },
          { id: "m2", from: "573001110002", timestamp: "2", type: "text", text: { body: "Hola" } },
        ],
      })
    );
    const alts = events.map((e) => (e.kind === "message" ? e.altThreadIds : null));
    expect(alts).toEqual([["CO.1111111111111111"], ["CO.2222222222222222"]]);
  });

  test("un contacto que no es el remitente no presta sus ids", () => {
    const [m] = normalizeMetaPayload(
      wrap({
        contacts: [{ wa_id: "573001110009", user_id: "CO.9999999999999999" }],
        messages: [{ id: "m3", from: "573001110003", timestamp: "1", type: "text", text: { body: "Hola" } }],
      })
    );
    expect(m.kind === "message" && m.altThreadIds).toBeUndefined();
  });
});

describe("@usuario de WhatsApp (dueña, 2-dic)", () => {
  test("se guarda el nombre de usuario del perfil", () => {
    const [m] = normalizeMetaPayload(
      wrap({
        contacts: [{ user_id: "CO.1475612778093223", profile: { username: "saracon_S" } }],
        messages: [{ id: "u1", from_user_id: "CO.1475612778093223", timestamp: "1", type: "text", text: { body: "Hola" } }],
      })
    );
    expect(m.kind === "message" && m.threadId).toBe("CO.1475612778093223");
    expect(m.kind === "message" && m.participantHandle).toBe("@saracon_S");
  });

  test("sin `from` pero con el número en su contacto: el chat es el número (Sara, 2-dic)", () => {
    const [m] = normalizeMetaPayload(
      wrap({
        contacts: [{ wa_id: "573042493025", user_id: "CO.1475612778093223", profile: { username: "saracon_S" } }],
        messages: [{ id: "u2", from_user_id: "CO.1475612778093223", timestamp: "1", type: "text", text: { body: "Hola" } }],
      })
    );
    expect(m.kind === "message" && m.threadId).toBe("573042493025");
    expect(m.kind === "message" && m.altThreadIds).toEqual(["CO.1475612778093223"]);
    expect(m.kind === "message" && m.participantHandle).toBe("@saracon_S");
  });

  test("sin nombre de usuario no hay @", () => {
    const [m] = normalizeMetaPayload(
      wrap({
        contacts: [{ wa_id: "573001112233", profile: { name: "Ana" } }],
        messages: [{ id: "u3", from: "573001112233", timestamp: "1", type: "text", text: { body: "Hola" } }],
      })
    );
    expect(m.kind === "message" && m.participantHandle).toBeUndefined();
  });

  test("whatsAppHandle", () => {
    expect(whatsAppHandle("saracon_S")).toBe("@saracon_S");
    expect(whatsAppHandle("@@nelsy.2")).toBe("@nelsy.2");
    expect(whatsAppHandle("  ")).toBeNull();
    expect(whatsAppHandle("con espacio")).toBeNull();
    expect(whatsAppHandle(null)).toBeNull();
  });
});
