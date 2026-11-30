import { describe, expect, test } from "bun:test";
import { dropEndearments, polishReply, softenForPrompt, withDayanaWording } from "./wording";

test("«De nada» se vuelve «Con gusto»", () => {
  expect(withDayanaWording("De nada, mi hermosa")).toBe("Con gusto, mi hermosa");
  expect(withDayanaWording("¡De nada! Te bendigo")).toBe("¡Con gusto! Te bendigo");
  expect(withDayanaWording("Gracias a ti. de nada 💛")).toBe("Gracias a ti. Con gusto 💛");
  expect(withDayanaWording("Hola\nde nada")).toBe("Hola\nCon gusto");
  expect(withDayanaWording("No te preocupes de nada")).toBe("No te preocupes de nada");
});

test("la asistente no va al evento: «nos vemos en el webinar» → «te esperamos» (Sergio, 24-oct)", () => {
  expect(withDayanaWording("Con gusto nos vemos mañana en el webinar.")).toBe("Con gusto te esperamos mañana en el webinar.");
  expect(withDayanaWording("Nos vemos el domingo en el taller 🙏")).toBe("Te esperamos el domingo en el taller 🙏");
  // Otra cosa no se toca.
  expect(withDayanaWording("Nos vemos pronto")).toBe("Nos vemos pronto");
  expect(withDayanaWording("Nos vemos obligados a mover el taller")).toBe("Nos vemos obligados a mover el taller");
  expect(withDayanaWording("No nos vemos en la clase de hoy")).toBe("No nos vemos en la clase de hoy");
});

test("un enlace o un correo nunca va con mayúscula (Ruth, 23-oct: «Https://…» no abre)", () => {
  expect(polishReply("Puedes ingresar por aquí\n\nhttps://chat.whatsapp.com/GXPARCB8Ur0Fd0I78g2eYl")).toBe(
    "Puedes ingresar por aquí\n\nhttps://chat.whatsapp.com/GXPARCB8Ur0Fd0I78g2eYl"
  );
  expect(polishReply("Es este\n\nhttps://meet.google.com/ahn-ecia-uyh")).toBe("Es este\n\nhttps://meet.google.com/ahn-ecia-uyh");
  expect(polishReply("Listo. www.dayanabeltran.com/eventos-gratuitos")).toBe("Listo. www.dayanabeltran.com/eventos-gratuitos");
  expect(polishReply("Escríbele aquí. pagos@ejemplo.com")).toBe("Escríbele aquí. pagos@ejemplo.com");
  expect(polishReply("listo. te espero")).toBe("Listo. Te espero");
});

describe("frases que Dayana no usa", () => {
  test("¿Qué te trae por aquí?", () => {
    expect(polishReply("Hola Aida, te bendigo. ¿Qué te trae por aquí?")).toBe("Hola Aida, te bendigo.");
    expect(polishReply("Hola, te bendigo. Cuéntame, ¿qué te trae por aquí hoy? ¿Cómo estás?")).toBe(
      "Hola, te bendigo. ¿Cómo estás?"
    );
  });
  test("Qué alegría tenerte por aquí", () => {
    expect(polishReply("¡Qué alegría tenerte por aquí, Natalia! Cuéntame, ¿cómo estás?")).toBe("Cuéntame, ¿cómo estás?");
  });
  test("¿Hay algo más en lo que te pueda ayudar hoy?", () => {
    expect(polishReply("Con gusto. ¿Hay algo más en lo que te pueda ayudar hoy?")).toBe("Con gusto.");
  });
  test("nunca queda vacío", () => {
    expect(polishReply("¿Qué te trae por aquí?")).toBe("¿Qué te trae por aquí?");
  });
});

describe("sin apodos cariñosos ni corazones (tono serio y amable)", () => {
  test("se quitan siempre, aunque sea la primera vez", () => {
    expect(polishReply("Te bendigo, mi hermosa 💛")).toBe("Te bendigo");
    expect(polishReply("Mi hermosa, te bendigo 💛 Me alegra que estés aquí.")).toBe("Te bendigo. Me alegra que estés aquí.");
    expect(polishReply("Con gusto, mi bella. Un abrazo")).toBe("Con gusto. Un abrazo");
    expect(polishReply("Hola querida, ¿cómo estás?")).toBe("Hola, ¿cómo estás?");
    expect(polishReply("Querida, ya le aviso a Dayana.")).toBe("Ya le aviso a Dayana.");
    expect(polishReply("Gracias, cariño. Te escribo mañana.")).toBe("Gracias. Te escribo mañana.");
    expect(polishReply("Claro que sí, mi amor, ya te confirmo.")).toBe("Claro que sí, ya te confirmo.");
    expect(polishReply("Te bendigo, amiga!")).toBe("Te bendigo!");
    expect(polishReply("Hola linda, te cuento")).toBe("Hola, te cuento");
    expect(polishReply("Hola, linda.")).toBe("Hola.");
    expect(polishReply("Querida María, te escribo de parte de Dayana.")).toBe("María, te escribo de parte de Dayana.");
    expect(polishReply("Hola mi reina, ¿cómo vas?")).toBe("Hola, ¿cómo vas?");
    // Ailén, 8-nov: «Sí, hermosa…» went out.
    expect(dropEndearments("Sí, hermosa, te entiendo.")).toBe("Sí, te entiendo.");
    expect(dropEndearments("Claro hermosa, te paso el enlace.")).toBe("Claro, te paso el enlace.");
    expect(dropEndearments("Te entiendo, hermosa, es normal.")).toBe("Te entiendo, es normal.");
    expect(dropEndearments("Ay amiga, qué bueno.")).toBe("Ay, qué bueno.");
  });
  test("una lista no es un apodo", () => {
    expect(dropEndearments("Te deseo paz, amor, salud.")).toBe("Te deseo paz, amor, salud.");
    expect(dropEndearments("Sí, Bella, te entiendo.")).toBe("Sí, Bella, te entiendo.");
  });
  test("no toca palabras que no son apodos", () => {
    expect(polishReply("Hola Bella, ¿cómo estás?")).toBe("Hola Bella, ¿cómo estás?");
    expect(polishReply("Hola Linda, te bendigo.")).toBe("Hola Linda, te bendigo.");
    expect(polishReply("Es una hermosa oportunidad para trabajar el amor propio.")).toBe(
      "Es una hermosa oportunidad para trabajar el amor propio."
    );
    expect(polishReply("Entiendo lo que has querido decir. Con cariño te acompañamos.")).toBe(
      "Entiendo lo que has querido decir. Con cariño te acompañamos."
    );
  });
});

test("lo que lee la IA va sin apodos ni corazones", () => {
  expect(softenForPrompt("Hola mi hermosa, te bendigo 💛 ¿Cómo estás?")).toBe("Hola, te bendigo. ¿Cómo estás?");
});

test("no rompe «p. m.»", () => {
  expect(polishReply("El jueves a las 3:00 p. m. hora de La Paz. ella te confirma.")).toBe(
    "El jueves a las 3:00 p. m. hora de La Paz. Ella te confirma."
  );
});

describe("la llamada es para la evaluación, no «para que te escuche» (Dayana, 30-nov)", () => {
  test("las frases de los chats del 28 y 30-nov", () => {
    expect(
      polishReply("Si quieres, te agendo una llamada gratis de 15 minutos con Dayana, sin costo ni compromiso, para que ella te escuche y te diga cómo te puede ayudar en esta situación.")
    ).toBe("Si quieres, te agendo una llamada gratis de 15 minutos con Dayana, sin costo ni compromiso, para hacer tu evaluación y ofrecerte el mejor servicio.");
    expect(polishReply("Podemos agendar una llamada gratis de 15 minutos con ella, sin costo ni compromiso, para que te escuche y te ayude con tu proceso.")).toBe(
      "Podemos agendar una llamada gratis de 15 minutos con ella, sin costo ni compromiso, para hacer tu evaluación y ofrecerte el mejor servicio."
    );
    expect(polishReply("Estos son los espacios disponibles para que hables con Dayana con total tranquilidad")).toBe(
      "Estos son los espacios disponibles para que Dayana haga tu evaluación y te ofrezca el mejor servicio"
    );
    expect(polishReply("Ella te escucha y te dice cómo te puede ayudar.")).toBe("Ella hace tu evaluación y te ofrece el mejor servicio.");
    expect(polishReply("Dayana tiene el tiempo para escucharte.")).toBe("Dayana hace tu evaluación y te ofrece el mejor servicio.");
  });
  test("no toca lo que no es eso", () => {
    expect(polishReply("Gracias por contarme lo que estás viviendo.")).toBe("Gracias por contarme lo que estás viviendo.");
    expect(polishReply("Dayana te llama por WhatsApp a este número.")).toBe("Dayana te llama por WhatsApp a este número.");
  });
});

test("el enlace de la comunidad lleva qué es (dueña, 30-nov)", async () => {
  const { withCommunityExplained, COMMUNITY_ABOUT, COMMUNITY_REPLY } = await import("./community");
  expect(withCommunityExplained("Claro, aquí tienes el enlace")).toBe(`Claro, aquí tienes el enlace\n\n${COMMUNITY_ABOUT}`);
  expect(withCommunityExplained(COMMUNITY_REPLY)).toBe(COMMUNITY_REPLY);
  expect(COMMUNITY_REPLY).toContain("cada mes");
});

test("nunca «cuando estés lista» (Ruddy, 30-nov): «cuando puedas»", () => {
  expect(polishReply("Quedamos en contacto; cuando estés lista, me escribes por aquí.")).toBe("Quedamos en contacto; cuando puedas, me escribes por aquí.");
  expect(polishReply("Cuando te sientas preparado, me avisas.")).toContain("Cuando puedas");
});
