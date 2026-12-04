import { describe, expect, test } from "bun:test";
import {
  createGithubClient,
  getPreviewStatus,
  GithubError,
  MISSING_TOKEN_MESSAGE,
  proposeDesignChange,
  readDesignFile,
  readGithubConfig,
} from "./github";

type Call = { method: string; url: string; body: unknown; auth: string | null };

const API = "https://api.github.com/repos/o/r";
const TOKEN = "test-token-not-real";
const NOW = new Date("2026-12-04T15:00:00Z");

/** A fake GitHub: routes keyed by "METHOD path" (path without the API prefix). */
const fakeGithub = (routes: Record<string, (body: unknown) => { status: number; json?: unknown }>) => {
  const calls: Call[] = [];
  const fetchImpl = async (input: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const headers = new Headers(init?.headers);
    calls.push({ method, url: input, body, auth: headers.get("authorization") });
    const key = `${method} ${input.replace(API, "")}`;
    const handler = routes[key];
    const res = handler ? handler(body) : { status: 404, json: { message: "Not Found" } };
    return new Response(res.json === undefined ? null : JSON.stringify(res.json), { status: res.status });
  };
  const client = createGithubClient({ token: TOKEN, owner: "o", repo: "r" }, fetchImpl);
  return { client, calls };
};

const writesTo = (calls: Call[]) => calls.filter((c) => c.method !== "GET");

const FILES = [
  { path: "app/components/campana/CampaignHome.tsx", content: 'import CampaignCta from "./CampaignCta";\nexport default function X() { return null; }\n' },
  { path: "app/components/campana/Viejo.tsx", delete: true as const },
  { path: "public/campanas/nueva.png", base64: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64") },
];

describe("config", () => {
  test("missing token gives the owner's instructions", () => {
    const r = readGithubConfig({});
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.message).toBe(MISSING_TOKEN_MESSAGE);
      expect(r.message).toContain("SITE_DESIGN_GITHUB_TOKEN");
      expect(r.message).toContain("Contents");
    }
  });

  test("default repo, and custom repo", () => {
    expect(readGithubConfig({ SITE_DESIGN_GITHUB_TOKEN: "t" })).toEqual({
      ok: true,
      config: { token: "t", owner: "m3nd0zit4", repo: "dayana-pnl" },
    });
    const r = readGithubConfig({ SITE_DESIGN_GITHUB_TOKEN: "t", SITE_DESIGN_GITHUB_REPO: "a/b" });
    expect(r.ok && r.config.repo).toBe("b");
    expect(readGithubConfig({ SITE_DESIGN_GITHUB_TOKEN: "t", SITE_DESIGN_GITHUB_REPO: "nope" }).ok).toBe(false);
  });
});

describe("propose: new branch from main", () => {
  test("ref lookup, blobs, tree, commit, create ref — and nothing else", async () => {
    let blobN = 0;
    const { client, calls } = fakeGithub({
      "GET /git/ref/heads/main": () => ({ status: 200, json: { object: { sha: "main-sha" } } }),
      "GET /git/ref/heads/diseno/20261204-boton-dorado": () => ({ status: 404, json: { message: "Not Found" } }),
      "GET /git/commits/main-sha": () => ({ status: 200, json: { tree: { sha: "main-tree" } } }),
      "POST /git/blobs": () => ({ status: 201, json: { sha: `blob-${++blobN}` } }),
      "POST /git/trees": () => ({ status: 201, json: { sha: "new-tree" } }),
      "POST /git/commits": () => ({ status: 201, json: { sha: "commit-sha", html_url: "https://github.com/o/r/commit/commit-sha" } }),
      "POST /git/refs": () => ({ status: 201, json: { ref: "refs/heads/diseno/20261204-boton-dorado" } }),
    });

    const result = await proposeDesignChange(client, { title: "Botón dorado", summary: "Brillo en el botón", files: FILES }, NOW);
    expect(result).toEqual({
      ok: true,
      branch: "diseno/20261204-boton-dorado",
      created: true,
      commitSha: "commit-sha",
      commitUrl: "https://github.com/o/r/commit/commit-sha",
      compareUrl: "https://github.com/o/r/compare/main...diseno/20261204-boton-dorado",
      files: [
        { path: FILES[0].path, op: "write" },
        { path: FILES[1].path, op: "delete" },
        { path: FILES[2].path, op: "write" },
      ],
    });

    expect(calls.map((c) => `${c.method} ${c.url.replace(API, "")}`)).toEqual([
      "GET /git/ref/heads/main",
      "GET /git/ref/heads/diseno/20261204-boton-dorado",
      "GET /git/commits/main-sha",
      "POST /git/blobs",
      "POST /git/blobs",
      "POST /git/trees",
      "POST /git/commits",
      "POST /git/refs",
    ]);
    expect(calls.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);

    const [textBlob, imageBlob] = calls.filter((c) => c.url.endsWith("/git/blobs")).map((c) => c.body);
    expect(textBlob).toEqual({ content: FILES[0].content, encoding: "utf-8" });
    expect(imageBlob).toEqual({ content: FILES[2].base64, encoding: "base64" });

    expect(calls.find((c) => c.url.endsWith("/git/trees"))?.body).toEqual({
      base_tree: "main-tree",
      tree: [
        { path: FILES[0].path, mode: "100644", type: "blob", sha: "blob-1" },
        { path: FILES[1].path, mode: "100644", type: "blob", sha: null },
        { path: FILES[2].path, mode: "100644", type: "blob", sha: "blob-2" },
      ],
    });
    const commit = calls.find((c) => c.url.endsWith("/git/commits") && c.method === "POST")?.body as {
      message: string;
      tree: string;
      parents: string[];
    };
    expect(commit.tree).toBe("new-tree");
    expect(commit.parents).toEqual(["main-sha"]);
    expect(commit.message).toContain("Botón dorado");
    expect(calls.at(-1)?.body).toEqual({ ref: "refs/heads/diseno/20261204-boton-dorado", sha: "commit-sha" });

    // main is only ever READ.
    expect(writesTo(calls).some((c) => c.url.includes("main") || JSON.stringify(c.body).includes("refs/heads/main"))).toBe(false);
  });

  test("an existing branch name gets a suffix", async () => {
    const { client, calls } = fakeGithub({
      "GET /git/ref/heads/main": () => ({ status: 200, json: { object: { sha: "m" } } }),
      "GET /git/ref/heads/diseno/20261204-x": () => ({ status: 200, json: { object: { sha: "old" } } }),
      "GET /git/ref/heads/diseno/20261204-x-2": () => ({ status: 404 }),
      "GET /git/commits/m": () => ({ status: 200, json: { tree: { sha: "t" } } }),
      "POST /git/blobs": () => ({ status: 201, json: { sha: "b" } }),
      "POST /git/trees": () => ({ status: 201, json: { sha: "t2" } }),
      "POST /git/commits": () => ({ status: 201, json: { sha: "c" } }),
      "POST /git/refs": () => ({ status: 201, json: {} }),
    });
    const r = await proposeDesignChange(client, { title: "x", summary: "y", files: [FILES[0]] }, NOW);
    expect(r.ok && r.branch).toBe("diseno/20261204-x-2");
    expect(r.ok && r.commitUrl).toBe("https://github.com/o/r/commit/c");
    expect(calls.at(-1)?.body).toEqual({ ref: "refs/heads/diseno/20261204-x-2", sha: "c" });
  });
});

describe("propose: existing design branch", () => {
  test("adds a commit on top and moves the ref without force", async () => {
    const { client, calls } = fakeGithub({
      "GET /git/ref/heads/diseno/20261201-hero": () => ({ status: 200, json: { object: { sha: "head" } } }),
      "GET /git/commits/head": () => ({ status: 200, json: { tree: { sha: "head-tree" } } }),
      "POST /git/blobs": () => ({ status: 201, json: { sha: "b" } }),
      "POST /git/trees": () => ({ status: 201, json: { sha: "t" } }),
      "POST /git/commits": () => ({ status: 201, json: { sha: "c2" } }),
      "PATCH /git/refs/heads/diseno/20261201-hero": () => ({ status: 200, json: {} }),
    });
    const r = await proposeDesignChange(
      client,
      { title: "Ajuste", summary: "Más aire", branch: "diseno/20261201-hero", files: [FILES[0]] },
      NOW
    );
    expect(r.ok && r.created).toBe(false);
    expect(calls.find((c) => c.method === "POST" && c.url.endsWith("/git/commits"))?.body).toMatchObject({ parents: ["head"] });
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { sha: "c2", force: false } });
    expect(calls.some((c) => c.url.includes("/heads/main"))).toBe(false);
  });

  test("a missing design branch is an error, not a new branch", async () => {
    const { client, calls } = fakeGithub({});
    await expect(
      proposeDesignChange(client, { title: "a", summary: "b", branch: "diseno/no-existe", files: [FILES[0]] }, NOW)
    ).rejects.toBeInstanceOf(GithubError);
    expect(writesTo(calls)).toEqual([]);
  });
});

describe("propose: refusals never reach GitHub", () => {
  for (const branch of ["main", "feat/paginas-campana", "refs/heads/main", "diseno/../main", "Diseno/x", "diseno/"]) {
    test(`branch «${branch}» is refused`, async () => {
      const { client, calls } = fakeGithub({});
      const r = await proposeDesignChange(client, { title: "a", summary: "b", branch, files: [FILES[0]] }, NOW);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.some((e) => e.path === "branch")).toBe(true);
      expect(calls).toEqual([]);
    });
  }

  test("invalid files: all errors, zero requests", async () => {
    const { client, calls } = fakeGithub({});
    const r = await proposeDesignChange(
      client,
      {
        title: "",
        summary: "b",
        files: [
          { path: "lib/db.ts", content: "x" },
          { path: "app/components/campana/X.tsx", content: "process.env.X" },
        ],
      },
      NOW
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.path)).toEqual(["title", "lib/db.ts", "app/components/campana/X.tsx"]);
    expect(calls).toEqual([]);
  });
});

describe("errors never leak the token", () => {
  test("401 message is Spanish and token-free", async () => {
    const { client } = fakeGithub({
      "GET /git/ref/heads/main": () => ({ status: 401, json: { message: "Bad credentials" } }),
    });
    try {
      await proposeDesignChange(client, { title: "a", summary: "b", files: [FILES[0]] }, NOW);
      throw new Error("should have failed");
    } catch (e) {
      expect(e).toBeInstanceOf(GithubError);
      expect((e as Error).message).toContain("token");
      expect((e as Error).message).not.toContain(TOKEN);
    }
  });
});

describe("reading", () => {
  test("reads a file from main, decoded", async () => {
    const { client, calls } = fakeGithub({
      "GET /contents/app/components/campana/Countdown.tsx?ref=main": () => ({
        status: 200,
        json: { type: "file", sha: "s", size: 5, encoding: "base64", content: Buffer.from("hola\n").toString("base64") },
      }),
    });
    const r = await readDesignFile(client, "app/components/campana/Countdown.tsx", "main");
    expect(r).toMatchObject({ kind: "component", content: "hola\n" });
    expect(calls).toHaveLength(1);
  });

  test("refuses non-design paths and refs", async () => {
    const { client, calls } = fakeGithub({});
    await expect(readDesignFile(client, ".env", "main")).rejects.toBeInstanceOf(GithubError);
    await expect(readDesignFile(client, "app/components/campana/X.tsx", "feat/x")).rejects.toBeInstanceOf(GithubError);
    expect(calls).toEqual([]);
  });
});

describe("preview status", () => {
  test("deployment by ref + latest status + check runs", async () => {
    const { client } = fakeGithub({
      "GET /git/ref/heads/diseno/20261204-x": () => ({ status: 200, json: { object: { sha: "head" } } }),
      "GET /deployments?ref=diseno%2F20261204-x&per_page=5": () => ({
        status: 200,
        json: [{ id: 7, sha: "head", ref: "diseno/20261204-x", environment: "Preview", created_at: "2026-12-04T15:00:00Z" }],
      }),
      "GET /deployments/7/statuses?per_page=1": () => ({
        status: 200,
        json: [{ state: "success", environment_url: "https://x-preview.vercel.app", target_url: "https://vercel.com/log", created_at: "" }],
      }),
      "GET /commits/head/check-runs?per_page=50": () => ({
        status: 200,
        json: { check_runs: [{ name: "Vercel", status: "completed", conclusion: "success", html_url: "https://h" }] },
      }),
    });
    const s = await getPreviewStatus(client, "diseno/20261204-x");
    expect(s.deployment).toMatchObject({ state: "success", url: "https://x-preview.vercel.app", isForHead: true });
    expect(s.checks).toEqual([{ name: "Vercel", status: "completed", conclusion: "success", url: "https://h" }]);
    expect(s.summary).toContain("https://x-preview.vercel.app");
  });

  test("falls back to the head sha and reports no deployment yet", async () => {
    const { client } = fakeGithub({
      "GET /git/ref/heads/diseno/a": () => ({ status: 200, json: { object: { sha: "h" } } }),
      "GET /deployments?ref=diseno%2Fa&per_page=5": () => ({ status: 200, json: [] }),
      "GET /deployments?sha=h&per_page=5": () => ({ status: 200, json: [] }),
      "GET /commits/h/check-runs?per_page=50": () => ({ status: 200, json: { check_runs: [] } }),
    });
    const s = await getPreviewStatus(client, "diseno/a");
    expect(s.deployment).toBeNull();
    expect(s.summary).toContain("todavía no");
  });

  test("only design branches", async () => {
    const { client, calls } = fakeGithub({});
    await expect(getPreviewStatus(client, "main")).rejects.toBeInstanceOf(GithubError);
    expect(calls).toEqual([]);
  });
});
