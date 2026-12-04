import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkComponent,
  checkCss,
  checkDesignFiles,
  checkImage,
  importSpecifiers,
  MAX_FILES,
} from "./guard";
import { classifyDesignPath, designBranchName, isDesignBranch, isReadableRef, slugifyTitle } from "./paths";

const ROOT = join(import.meta.dir, "..", "..");
const DIR = "app/components/campana";
const C = `${DIR}/Hero.tsx`;
const CSS = `${DIR}/campana.css`;

const comp = (body: string) => checkComponent(C, body);
const msgs = (errs: { message: string }[]) => errs.map((e) => e.message).join(" | ");

const b64 = (bytes: number[], pad = 32) => Buffer.from([...bytes, ...new Array(pad).fill(0)]).toString("base64");
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPG = [0xff, 0xd8, 0xff, 0xe0];
const WEBP = [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")];
const AVIF = [0, 0, 0, 0x1c, ...Buffer.from("ftypavif"), 0, 0, 0, 0, ...Buffer.from("avifmif1")];

describe("today's campaign code passes the guard", () => {
  const files = readdirSync(join(ROOT, DIR)).filter((f) => f.endsWith(".tsx") || f.endsWith(".css"));

  test("there are files to check", () => {
    expect(files.length).toBeGreaterThan(3);
  });

  for (const name of files) {
    test(name, () => {
      const path = `${DIR}/${name}`;
      const content = readFileSync(join(ROOT, path), "utf8");
      const result = checkDesignFiles([{ path, content }]);
      if (!result.ok) throw new Error(msgs(result.errors));
      expect(result.ok).toBe(true);
    });
  }

  test("today's images pass as images", () => {
    const images = readdirSync(join(ROOT, "public/campanas"));
    for (const name of images) {
      const path = `public/campanas/${name}`;
      const base64 = readFileSync(join(ROOT, path)).toString("base64");
      const result = checkDesignFiles([{ path, base64 }]);
      if (!result.ok) throw new Error(msgs(result.errors));
    }
  });
});

describe("paths", () => {
  test("editable paths", () => {
    expect(classifyDesignPath(`${DIR}/CampaignHome.tsx`)).toMatchObject({ ok: true, kind: "component" });
    expect(classifyDesignPath(`${DIR}/NuevaSeccion2.tsx`)).toMatchObject({ ok: true, kind: "component" });
    expect(classifyDesignPath(CSS)).toMatchObject({ ok: true, kind: "css" });
    expect(classifyDesignPath("public/campanas/navidad-hero-2.webp")).toMatchObject({ ok: true, kind: "image", imageExt: "webp" });
    expect(classifyDesignPath("public/campanas/a.avif")).toMatchObject({ ok: true, imageExt: "avif" });
  });

  test("everything else is refused", () => {
    for (const p of [
      "../app/components/campana/Hero.tsx",
      `${DIR}/../page.tsx`,
      `/${DIR}/Hero.tsx`,
      "app\\components\\campana\\Hero.tsx",
      `${DIR}/hero.tsx`,
      `${DIR}/sub/Hero.tsx`,
      `${DIR}/Hero.ts`,
      `${DIR}/Hero.test.tsx`,
      `${DIR}/otro.css`,
      "app/globals.css",
      "app/page.tsx",
      "lib/site-campaign/rules.ts",
      "public/campanas/Hero.webp",
      "public/campanas/hero.gif",
      "public/campanas/hero.svg",
      "public/campanas/x/hero.webp",
      ".env",
      "package.json",
      "",
    ]) {
      expect(classifyDesignPath(p).ok).toBe(false);
    }
  });

  test("design branches only", () => {
    expect(isDesignBranch("diseno/20261204-navidad-dorada")).toBe(true);
    expect(isDesignBranch("main")).toBe(false);
    expect(isDesignBranch("diseno/")).toBe(false);
    expect(isDesignBranch("diseno/../main")).toBe(false);
    expect(isDesignBranch("feat/paginas-campana")).toBe(false);
    expect(isDesignBranch("diseno/a/b")).toBe(false);
    expect(isReadableRef("main")).toBe(true);
    expect(isReadableRef("dev")).toBe(false);
  });

  test("branch name from the title, Bogotá date", () => {
    expect(slugifyTitle("Navidad más cálida: botón dorado!")).toBe("navidad-mas-calida-boton-dorado");
    expect(slugifyTitle("¡¡!!")).toBe("cambio");
    // 03:00 UTC on the 5th is still the 4th in Bogotá.
    expect(designBranchName("Héroe nuevo", new Date("2026-12-05T03:00:00Z"))).toBe("diseno/20261204-heroe-nuevo");
  });
});

describe("tsx rules", () => {
  test("allowed imports", () => {
    const ok = comp(
      [
        'import Link from "next/link";',
        'import Image from "next/image";',
        'import { useState } from "react";',
        'import type { ResolvedCampaign } from "@/lib/site-campaign/rules";',
        'import CampaignCta from "./CampaignCta";',
        'import Countdown from "@/app/components/campana/Countdown";',
        'import Footer from "@/app/components/home/Footer";',
        'import { TESTIMONIOS } from "@/lib/content/testimonios";',
      ].join("\n")
    );
    expect(ok).toEqual([]);
  });

  test("other imports are refused", () => {
    for (const spec of ["@/lib/db", "next/headers", "next/server", "@/lib/crm/contacts", "./sub/X", "../home/Footer", "axios", "next/script"]) {
      expect(msgs(comp(`import x from "${spec}";`))).toContain("Import no permitido");
    }
    expect(importSpecifiers('import "./x.css";\nexport { a } from "zod";')).toEqual(["zod", "./x.css"]);
  });

  test("forbidden patterns", () => {
    const cases: [string, string][] = [
      ['"use server";', "use server"],
      ["const k = process.env.SECRET;", "process.env"],
      ["const p = prisma.contact.findMany();", "Prisma"],
      ['<div dangerouslySetInnerHTML={{ __html: x }} />', "dangerouslySetInnerHTML"],
      ["ref.current.innerHTML = x;", "innerHTML"],
      ["eval('1')", "eval"],
      ["new Function('return 1')", "new Function"],
      ["<script>alert(1)</script>", "<script>"],
      ["const c = document.cookie;", "document.cookie"],
      ['const m = await import("./X");', "import() dinámico"],
      ['const fs = require("fs");', "require"],
      ['import { exec } from "child_process";', "child_process"],
      ['import fs from "node:fs";', "fs no está permitido"],
      ['<a href="javascript:void(0)">x</a>', "javascript:"],
      ['fetch("/api/admin/contacts")', "fetch() no está permitido"],
    ];
    for (const [src, expected] of cases) expect(msgs(comp(src))).toContain(expected);
  });

  test("only the announcement fetch is allowed", () => {
    expect(comp('const p = fetch("/api/campana/anuncio");')).toEqual([]);
    expect(msgs(comp('fetch("/api/campana/anuncio"); fetch("/x");'))).toContain("fetch()");
    expect(comp('<img fetchPriority="high" />')).toEqual([]);
  });

  test("raw colors", () => {
    for (const src of [
      '<div className="bg-[#fff]" />',
      'const c = "#aabbcc";',
      'style={{ color: "rgb(0,0,0)" }}',
      'style={{ color: "rgba(0,0,0,.5)" }}',
      'style={{ color: "hsl(10 20% 30%)" }}',
      'style={{ color: "oklch(0.5 0.1 20)" }}',
    ]) {
      expect(msgs(comp(src))).toContain("Color suelto");
    }
    expect(comp('style={{ color: "var(--cmp-accent)", background: "color-mix(in oklab, var(--color-gold) 40%, transparent)" }}')).toEqual([]);
    expect(comp('<a href="#cmp-stories">x</a>')).toEqual([]);
  });

  test("external URLs", () => {
    expect(msgs(comp('<img src="https://evil.example/x.png" />'))).toContain("URL externa");
    expect(msgs(comp('<a href="http://example.com">x</a>'))).toContain("URL externa");
    expect(comp('<a href="https://wa.me/573000000000">x</a>')).toEqual([]);
    expect(comp('<img src="https://i.ytimg.com/vi/x/hq.jpg" />')).toEqual([]);
    expect(comp('<svg xmlns="http://www.w3.org/2000/svg" />')).toEqual([]);
  });

  test("size limit", () => {
    expect(msgs(comp(`const s = "${"a".repeat(61 * 1024)}";`))).toContain("60 KB");
  });
});

describe("css rules", () => {
  test("scoped rules pass", () => {
    const css = `
      /* comentario con #fff y body { } que no cuenta */
      .cmp-hero { color: var(--cmp-fg); background: url(/campanas/navidad-hero.webp); }
      .cmp--navidad .cmp-btn, .cmp-x:hover { border-color: currentColor; }
      @media (min-width: 40rem) { .cmp-hero { padding: 2rem; } @supports (x: y) { .cmp-a { opacity: 1; } } }
      @keyframes cmp-spin { from { transform: none; } to { transform: rotate(1turn); } }
      @font-face { font-family: "cmpDisplay"; src: url("/fonts/display.woff2"); }
      .cmp-q::before { content: "{"; }
      .cmp-pal--x :is(h1, h2, h3), .cmp-y { letter-spacing: 0; }
    `;
    expect(checkCss(CSS, css)).toEqual([]);
  });

  test("unscoped selectors are refused", () => {
    for (const sel of ["body", ":root", "html .cmp-x", "*", ".btn", "#cmp", "a"]) {
      expect(msgs(checkCss(CSS, `${sel} { color: var(--cmp-fg); }`))).toContain("no está dentro de la campaña");
    }
    expect(msgs(checkCss(CSS, ".cmp-a, body { opacity: 1; }"))).toContain("«body»");
    expect(msgs(checkCss(CSS, "@media (x) { body { opacity: 1; } }"))).toContain("«body»");
  });

  test("keyframes, font-face and other at-rules", () => {
    expect(msgs(checkCss(CSS, "@keyframes spin { from { opacity: 0 } }"))).toContain("cmp-");
    expect(msgs(checkCss(CSS, '@font-face { font-family: "font2"; src: url(/fonts/x.woff2); }'))).toContain("cmp");
    expect(msgs(checkCss(CSS, "@page { margin: 0; }"))).toContain("@page");
    expect(msgs(checkCss(CSS, '@import url("/x.css");'))).toContain("@import");
  });

  test("url() only from the site's folders", () => {
    expect(msgs(checkCss(CSS, ".cmp-a { background: url(https://evil.example/x.png); }"))).toContain("url(");
    expect(msgs(checkCss(CSS, ".cmp-a { background: url(/campanas/../../x.png); }"))).toContain("url(");
    expect(msgs(checkCss(CSS, ".cmp-a { background: url(/api/x); }"))).toContain("url(");
  });

  test("raw colors", () => {
    expect(msgs(checkCss(CSS, ".cmp-a { color: #fff; }"))).toContain("Color suelto");
    expect(msgs(checkCss(CSS, ".cmp-a { color: rgba(0, 0, 0, 0.5); }"))).toContain("Color suelto");
    expect(msgs(checkCss(CSS, ".cmp-a { color: hsl(1 2% 3%); }"))).toContain("Color suelto");
    expect(checkCss(CSS, ".cmp-a { color: color-mix(in oklab, var(--color-ink) 40%, transparent); }")).toEqual([]);
  });

  test("broken CSS is reported", () => {
    expect(msgs(checkCss(CSS, ".cmp-a { color: red;"))).toContain("Falta cerrar");
  });
});

describe("images", () => {
  test("magic bytes must match the extension", () => {
    expect(checkImage("public/campanas/a.png", "png", b64(PNG))).toEqual([]);
    expect(checkImage("public/campanas/a.jpg", "jpg", b64(JPG))).toEqual([]);
    expect(checkImage("public/campanas/a.webp", "webp", b64(WEBP))).toEqual([]);
    expect(checkImage("public/campanas/a.avif", "avif", b64(AVIF))).toEqual([]);
    expect(checkImage("public/campanas/a.avif", "avif", `data:image/avif;base64,${b64(AVIF)}`)).toEqual([]);
    expect(msgs(checkImage("public/campanas/a.webp", "webp", b64(PNG)))).toContain("no es una imagen .webp");
    expect(msgs(checkImage("public/campanas/a.png", "png", Buffer.from("<svg onload=x>").toString("base64")))).toContain(
      "no es una imagen"
    );
  });

  test("bad base64 and size", () => {
    expect(msgs(checkImage("public/campanas/a.png", "png", "no es base64!!"))).toContain("base64");
    expect(msgs(checkImage("public/campanas/a.png", "png", ""))).toContain("base64");
    const big = Buffer.alloc(3 * 1024 * 1024 + 10);
    PNG.forEach((b, i) => (big[i] = b));
    expect(msgs(checkImage("public/campanas/a.png", "png", big.toString("base64")))).toContain("3 MB");
  });
});

describe("whole proposal", () => {
  test("all errors at once, with their path", () => {
    const result = checkDesignFiles([
      { path: "app/page.tsx", content: "x" },
      { path: C, content: 'import { db } from "@/lib/db";' },
      { path: CSS, content: "body { color: #000; }" },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const paths = new Set(result.errors.map((e) => e.path));
    expect(paths).toEqual(new Set(["app/page.tsx", C, CSS]));
  });

  test("max files", () => {
    const files = Array.from({ length: MAX_FILES + 1 }, (_, i) => ({ path: `${DIR}/X${i}.tsx`, content: "export default 1;" }));
    const result = checkDesignFiles(files);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(msgs(result.errors)).toContain(`Máximo ${MAX_FILES}`);
    expect(checkDesignFiles(files.slice(0, MAX_FILES)).ok).toBe(true);
  });

  test("empty, duplicated and mixed-up files", () => {
    expect(checkDesignFiles([]).ok).toBe(false);
    const dup = checkDesignFiles([
      { path: C, content: "1" },
      { path: C, content: "2" },
    ]);
    expect(dup.ok).toBe(false);
    expect(checkDesignFiles([{ path: C, base64: "AAAA" }]).ok).toBe(false);
    expect(checkDesignFiles([{ path: "public/campanas/a.png", content: "x" }]).ok).toBe(false);
    expect(checkDesignFiles([{ path: C, content: "x", delete: true } as never]).ok).toBe(false);
  });

  test("protected files can be edited but not deleted", () => {
    for (const name of ["CampaignHome.tsx", "CampaignCta.tsx", "CampaignAnnouncement.tsx", "EnlacesFeatured.tsx", "Countdown.tsx", "campana.css"]) {
      const result = checkDesignFiles([{ path: `${DIR}/${name}`, delete: true }]);
      expect(result.ok).toBe(false);
    }
    expect(checkDesignFiles([{ path: "public/campanas/navidad-hero.webp", delete: true }]).ok).toBe(false);
    expect(checkDesignFiles([{ path: `${DIR}/Viejo.tsx`, delete: true }]).ok).toBe(true);
    expect(checkDesignFiles([{ path: "public/campanas/vieja.webp", delete: true }]).ok).toBe(true);
  });
});
