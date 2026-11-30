import { describe, expect, test } from "bun:test";
import { bookNameMap, chatNames, cleanName } from "./display-name";

describe("cleanName", () => {
  test("quita marcas de dirección y descarta números", () => {
    expect(cleanName("‪+57 319 705 5580‬")).toBeNull();
    expect(cleanName("  Ana   taller ")).toBe("Ana taller");
    expect(cleanName("")).toBeNull();
    expect(cleanName(null)).toBeNull();
  });
});

describe("chatNames", () => {
  test("la libreta de Dayana gana y el perfil queda de secundario", () => {
    const n = chatNames({ book: "Rosa webinar", contact: "Rosa Pérez", profile: "DIOS ES AMOR", phone: "573001112233" });
    expect(n).toEqual({ name: "Rosa webinar", nameSource: "libreta", profileName: "DIOS ES AMOR", contactName: "Rosa Pérez" });
  });
  test("sin libreta: contacto, luego perfil, luego número", () => {
    expect(chatNames({ book: null, contact: "Rosa", profile: "rosa", phone: "57300" })).toEqual({
      name: "Rosa",
      nameSource: "contacto",
      profileName: null,
      contactName: null,
    });
    expect(chatNames({ book: "‪+57300‬", contact: null, profile: "Lu", phone: "57300" }).name).toBe("Lu");
    expect(chatNames({ book: null, contact: "", profile: null, phone: "57300" })).toMatchObject({ name: "+57300", nameSource: "numero" });
  });
  test("mismo nombre con o sin tildes no se repite", () => {
    expect(chatNames({ book: "Sofía", contact: null, profile: "sofia", phone: "1" }).profileName).toBeNull();
  });
});

test("bookNameMap ignora nombres vacíos o que son números", () => {
  const m = bookNameMap([
    { phone: "1", name: "Ana" },
    { phone: "2", name: "+57 300" },
    { phone: "3", name: null },
  ]);
  expect([...m.entries()]).toEqual([["1", "Ana"]]);
});
