import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";

import { allTherapiesMetadata, cleanDescription, ogImageFor, packageLinkMetadata, paymentLinkFallbackMetadata } from "./payment-link-og";

const og = (m: ReturnType<typeof packageLinkMetadata>) => m.openGraph as { title: string; description: string; images: { url: string }[] };

describe("vista previa de los enlaces de pago", () => {
  test("cada paquete con imagen tiene su archivo", () => {
    for (const id of ["therapy-1", "therapy-3", "therapy-6", "therapy-12", "therapy-24", "course-live", null]) {
      expect(existsSync(`public${ogImageFor(id)}`)).toBe(true);
    }
    expect(existsSync("public/og/pagar/terapias.jpg")).toBe(true);
  });

  test("paquete: título, descripción e imagen del paquete, fuera de buscadores", () => {
    const m = packageLinkMetadata({ id: "therapy-6", title: "Terapia Inicio de Transformacion 6", sessionsLabel: "Paquete de 6 Sesiones" });
    expect(og(m).title).toBe("Inicio de Transformación · Paquete de 6 Sesiones | Dayana Beltrán");
    expect(og(m).images[0].url).toBe("/og/pagar/therapy-6.jpg");
    expect(m.robots).toEqual({ index: false, follow: false });
  });

  test("paquete sin imagen propia (un taller): su nombre, su descripción y la imagen genérica", () => {
    const m = packageLinkMetadata({ id: "taller-x", title: "Taller X", sessionsLabel: "Inscripción", description: "Seciones en vivo\nDomingo" });
    expect(og(m).title).toBe("Inscripción | Dayana Beltrán");
    expect(og(m).description).toBe("Sesiones en vivo · Domingo");
    expect(og(m).images[0].url).toBe("/og/pagar/enlace.jpg");
  });

  test("sin paquete o monto libre: la genérica, sin datos de la persona", () => {
    expect(og(paymentLinkFallbackMetadata()).title).toBe("Tu enlace de pago | Dayana Beltrán");
    expect(og(packageLinkMetadata(null)).images[0].url).toBe("/og/pagar/enlace.jpg");
    expect(og(allTherapiesMetadata()).images[0].url).toBe("/og/pagar/terapias.jpg");
  });

  test("descripción de la base: corrige «Seciones» y recorta", () => {
    expect(cleanDescription("Modalidad: Seciones 1:1")).toBe("Modalidad: Sesiones 1:1");
    expect(cleanDescription("")).toBeNull();
    expect(cleanDescription("x".repeat(300))!.length).toBe(198);
  });
});
