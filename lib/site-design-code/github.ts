/**
 * Cliente mínimo de la API REST de GitHub para proponer cambios de DISEÑO de
 * las páginas de campaña en una rama `diseno/*` (nunca en `main`). Vercel
 * despliega cada rama empujada como vista previa; la dueña la revisa y fusiona.
 *
 * `fetch` es inyectable (las pruebas simulan GitHub entero). El token sale de
 * `SITE_DESIGN_GITHUB_TOKEN` y nunca se escribe en un log, un error ni una
 * respuesta.
 */
import { checkDesignFiles, type DesignFileInput, type GuardError } from "./guard";
import {
  classifyDesignPath,
  DESIGN_DIRS,
  designBranchName,
  isDesignBranch,
  isProtectedPath,
  isReadableRef,
} from "./paths";

export const DEFAULT_REPO = "m3nd0zit4/dayana-pnl";
export const BASE_BRANCH = "main";

export const MISSING_TOKEN_MESSAGE =
  "Falta configurar el acceso a GitHub. La dueña tiene que crear un token «fine-grained» en GitHub (Settings → Developer settings → Fine-grained tokens) SOLO para el repositorio m3nd0zit4/dayana-pnl, con permisos Contents: read and write, Deployments: read, Checks: read y Commit statuses: read, y pegarlo en Vercel como la variable SITE_DESIGN_GITHUB_TOKEN (y volver a desplegar).";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type GithubConfig = { token: string; owner: string; repo: string };

export type ConfigResult = { ok: true; config: GithubConfig } | { ok: false; message: string };

export const readGithubConfig = (env: Record<string, string | undefined> = process.env): ConfigResult => {
  const token = env.SITE_DESIGN_GITHUB_TOKEN?.trim();
  if (!token) return { ok: false, message: MISSING_TOKEN_MESSAGE };
  const full = env.SITE_DESIGN_GITHUB_REPO?.trim() || DEFAULT_REPO;
  const m = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(full);
  if (!m) return { ok: false, message: `SITE_DESIGN_GITHUB_REPO debe ser «dueño/repositorio» (es «${full}»).` };
  return { ok: true, config: { token, owner: m[1], repo: m[2] } };
};

export class GithubError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

/** Mensaje en español para un fallo de GitHub. Nunca incluye el token. */
const githubErrorMessage = (status: number, what: string, apiMessage: string) => {
  const detail = apiMessage ? ` (GitHub: ${apiMessage.slice(0, 200)})` : "";
  if (status === 401) return `GitHub rechazó el token: está vencido o mal pegado. Hay que crear otro y actualizar SITE_DESIGN_GITHUB_TOKEN en Vercel.${detail}`;
  if (status === 403) return `El token de GitHub no tiene permiso para ${what}. Revisa que tenga Contents: read and write, Deployments: read y Checks: read en este repositorio.${detail}`;
  if (status === 404) return `GitHub no encontró ${what}.${detail}`;
  if (status === 409 || status === 422) return `GitHub no aceptó ${what}.${detail}`;
  return `GitHub falló al ${what} (HTTP ${status}).${detail}`;
};

const encodePath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

export type GithubClient = ReturnType<typeof createGithubClient>;

export const createGithubClient = (config: GithubConfig, fetchImpl: FetchLike = fetch) => {
  const base = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;

  const request = async <T>(method: string, path: string, what: string, body?: unknown): Promise<T> => {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${config.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "site-design-tools",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      let apiMessage = "";
      try {
        apiMessage = String(((await res.json()) as { message?: unknown }).message ?? "");
      } catch {
        /* cuerpo vacío o no JSON */
      }
      throw new GithubError(res.status, githubErrorMessage(res.status, what, apiMessage));
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  };

  return {
    owner: config.owner,
    repo: config.repo,
    webUrl: `https://github.com/${config.owner}/${config.repo}`,
    get: <T>(path: string, what: string) => request<T>("GET", path, what),
    post: <T>(path: string, what: string, body: unknown) => request<T>("POST", path, what, body),
    patch: <T>(path: string, what: string, body: unknown) => request<T>("PATCH", path, what, body),
  };
};

// ── Lectura ───────────────────────────────────────────────────────────────

type ContentsEntry = { type: string; path: string; size: number; sha: string };

export type DesignFileListing = {
  path: string;
  kind: "component" | "css" | "image";
  size: number;
  sha: string;
  protected: boolean;
};

const assertReadable = (ref: string) => {
  if (!isReadableRef(ref)) {
    throw new GithubError(400, `Sólo se puede leer «main» o una rama «diseno/…» (se pidió «${ref}»).`);
  }
};

/** Los archivos editables de las carpetas de diseño en `ref`. */
export const listDesignFiles = async (client: GithubClient, ref: string): Promise<DesignFileListing[]> => {
  assertReadable(ref);
  const out: DesignFileListing[] = [];
  for (const dir of DESIGN_DIRS) {
    let entries: ContentsEntry[];
    try {
      entries = await client.get<ContentsEntry[]>(
        `/contents/${encodePath(dir)}?ref=${encodeURIComponent(ref)}`,
        `la carpeta ${dir} en ${ref}`
      );
    } catch (e) {
      if (e instanceof GithubError && e.status === 404 && dir !== DESIGN_DIRS[0]) continue;
      throw e;
    }
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (entry.type !== "file") continue;
      const kind = classifyDesignPath(entry.path);
      if (!kind.ok) continue;
      out.push({ path: entry.path, kind: kind.kind, size: entry.size, sha: entry.sha, protected: isProtectedPath(entry.path) });
    }
  }
  return out;
};

export type DesignFileContent =
  | { path: string; ref: string; sha: string; size: number; kind: "component" | "css"; content: string }
  | { path: string; ref: string; sha: string; size: number; kind: "image"; note: string };

/** El contenido de un archivo editable en `ref` (las imágenes sólo su tamaño). */
export const readDesignFile = async (client: GithubClient, path: string, ref: string): Promise<DesignFileContent> => {
  assertReadable(ref);
  const kind = classifyDesignPath(path);
  if (!kind.ok) throw new GithubError(400, kind.message);
  const file = await client.get<{ type: string; sha: string; size: number; content?: string; encoding?: string }>(
    `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`,
    `el archivo ${path} en ${ref}`
  );
  if (file.type !== "file") throw new GithubError(400, `${path} no es un archivo.`);
  if (kind.kind === "image") {
    return { path, ref, sha: file.sha, size: file.size, kind: "image", note: "Imagen: no se devuelve su contenido. Para cambiarla, manda otra con el mismo nombre en base64." };
  }
  const content = file.encoding === "base64" && file.content ? Buffer.from(file.content, "base64").toString("utf8") : "";
  return { path, ref, sha: file.sha, size: file.size, kind: kind.kind, content };
};

// ── Propuesta ─────────────────────────────────────────────────────────────

export type ProposeInput = {
  title: string;
  summary: string;
  branch?: string;
  files: DesignFileInput[];
};

export type ProposeResult =
  | {
      ok: true;
      branch: string;
      created: boolean;
      commitSha: string;
      commitUrl: string;
      compareUrl: string;
      files: { path: string; op: "write" | "delete" }[];
    }
  | { ok: false; error: "invalid"; errors: GuardError[] };

type RefResponse = { object: { sha: string } };

const refPath = (branch: string) => `/git/ref/heads/${encodePath(branch)}`;

/**
 * La ÚNICA función que mueve una rama. Se niega a tocar cualquier cosa que no
 * sea `diseno/*`: `main` jamás se escribe desde aquí.
 */
const writeDesignRef = async (client: GithubClient, branch: string, sha: string, create: boolean) => {
  if (!isDesignBranch(branch) || branch === BASE_BRANCH) {
    throw new GithubError(400, `Por seguridad sólo se escribe en ramas «diseno/…» (se pidió «${branch}»).`);
  }
  if (create) {
    await client.post("/git/refs", `crear la rama ${branch}`, { ref: `refs/heads/${branch}`, sha });
  } else {
    await client.patch(`/git/refs/heads/${encodePath(branch)}`, `actualizar la rama ${branch}`, { sha, force: false });
  }
};

const refExists = async (client: GithubClient, branch: string): Promise<string | null> => {
  try {
    return (await client.get<RefResponse>(refPath(branch), `la rama ${branch}`)).object.sha;
  } catch (e) {
    if (e instanceof GithubError && e.status === 404) return null;
    throw e;
  }
};

/**
 * Valida (todo o nada) y crea UN commit con todos los archivos en una rama
 * `diseno/*`: nueva desde `main`, o encima de una existente si se da `branch`.
 */
export const proposeDesignChange = async (
  client: GithubClient,
  input: ProposeInput,
  now: Date = new Date()
): Promise<ProposeResult> => {
  const title = input.title.trim();
  const summary = input.summary.trim();
  const errors: GuardError[] = [];
  if (!title) errors.push({ path: "title", message: "Falta el título del cambio." });
  if (!summary) errors.push({ path: "summary", message: "Falta el resumen del cambio." });
  if (input.branch !== undefined && !isDesignBranch(input.branch)) {
    errors.push({
      path: "branch",
      message: `Sólo se puede añadir a una rama «diseno/…» (se pidió «${input.branch}»). Nunca main ni otras ramas.`,
    });
  }
  const guard = checkDesignFiles(input.files);
  if (!guard.ok) errors.push(...guard.errors);
  if (errors.length > 0) return { ok: false, error: "invalid", errors };

  // 1) Rama y commit padre.
  let branch: string;
  let parentSha: string;
  let create: boolean;
  if (input.branch !== undefined) {
    branch = input.branch;
    const head = await refExists(client, branch);
    if (!head) throw new GithubError(404, `La rama ${branch} no existe. Omite «branch» para crear una nueva.`);
    parentSha = head;
    create = false;
  } else {
    parentSha = (await client.get<RefResponse>(refPath(BASE_BRANCH), "la rama main")).object.sha;
    const baseName = designBranchName(title, now);
    branch = baseName;
    for (let n = 2; (await refExists(client, branch)) !== null; n++) {
      if (n > 20) throw new GithubError(409, `Ya hay demasiadas ramas llamadas ${baseName}. Usa otro título.`);
      branch = `${baseName}-${n}`;
    }
    create = true;
  }
  const parent = await client.get<{ tree: { sha: string } }>(`/git/commits/${parentSha}`, "el último commit de la rama");

  // 2) Blobs + árbol.
  const tree: { path: string; mode: "100644"; type: "blob"; sha: string | null }[] = [];
  for (const file of input.files) {
    if ("delete" in file) {
      tree.push({ path: file.path, mode: "100644", type: "blob", sha: null });
      continue;
    }
    const blob =
      "base64" in file
        ? { content: file.base64.replace(/^data:image\/[\w+.-]+;base64,/, "").replace(/\s+/g, ""), encoding: "base64" }
        : { content: file.content, encoding: "utf-8" };
    const created = await client.post<{ sha: string }>("/git/blobs", `subir ${file.path}`, blob);
    tree.push({ path: file.path, mode: "100644", type: "blob", sha: created.sha });
  }
  const newTree = await client.post<{ sha: string }>("/git/trees", "armar el árbol del commit", {
    base_tree: parent.tree.sha,
    tree,
  });

  // 3) Commit.
  const message = `diseño: ${title}\n\n${summary}\n\nPropuesto por un agente externo (MCP, site_design_propose). Revisar la vista previa de Vercel antes de fusionar.`;
  const commit = await client.post<{ sha: string; html_url?: string }>("/git/commits", "crear el commit", {
    message,
    tree: newTree.sha,
    parents: [parentSha],
  });

  // 4) Mover (o crear) la rama de diseño. Nunca main.
  await writeDesignRef(client, branch, commit.sha, create);

  return {
    ok: true,
    branch,
    created: create,
    commitSha: commit.sha,
    commitUrl: commit.html_url || `${client.webUrl}/commit/${commit.sha}`,
    compareUrl: `${client.webUrl}/compare/${BASE_BRANCH}...${encodePath(branch)}`,
    files: input.files.map((f) => ({ path: f.path, op: "delete" in f ? ("delete" as const) : ("write" as const) })),
  };
};

// ── Estado de la vista previa ─────────────────────────────────────────────

type Deployment = { id: number; sha: string; ref: string; environment: string; created_at: string };
type DeploymentStatus = { state: string; environment_url?: string; target_url?: string; created_at: string; description?: string };
type CheckRun = { name: string; status: string; conclusion: string | null; html_url?: string; details_url?: string };

export type PreviewStatus = {
  branch: string;
  headSha: string;
  deployment: null | {
    id: number;
    sha: string;
    isForHead: boolean;
    environment: string;
    createdAt: string;
    state: string | null;
    url: string | null;
    logUrl: string | null;
    description: string | null;
  };
  checks: { name: string; status: string; conclusion: string | null; url: string | null }[];
  summary: string;
};

/** Último despliegue (Vercel) de la rama y los checks de su último commit. */
export const getPreviewStatus = async (client: GithubClient, branch: string): Promise<PreviewStatus> => {
  if (!isDesignBranch(branch)) {
    throw new GithubError(400, `Sólo ramas «diseno/…» (se pidió «${branch}»).`);
  }
  const headSha = (await client.get<RefResponse>(refPath(branch), `la rama ${branch}`)).object.sha;

  // Vercel registra el despliegue con ref = rama o ref = commit según el caso.
  let deployments = await client.get<Deployment[]>(
    `/deployments?ref=${encodeURIComponent(branch)}&per_page=5`,
    "los despliegues de la rama"
  );
  if (!Array.isArray(deployments) || deployments.length === 0) {
    deployments = await client.get<Deployment[]>(`/deployments?sha=${headSha}&per_page=5`, "los despliegues del commit");
  }
  const latest = Array.isArray(deployments) && deployments.length > 0 ? deployments[0] : null;

  let deployment: PreviewStatus["deployment"] = null;
  if (latest) {
    const statuses = await client.get<DeploymentStatus[]>(
      `/deployments/${latest.id}/statuses?per_page=1`,
      "el estado del despliegue"
    );
    const st = Array.isArray(statuses) && statuses.length > 0 ? statuses[0] : null;
    deployment = {
      id: latest.id,
      sha: latest.sha,
      isForHead: latest.sha === headSha,
      environment: latest.environment,
      createdAt: latest.created_at,
      state: st?.state ?? null,
      url: st?.environment_url || null,
      logUrl: st?.target_url || null,
      description: st?.description ?? null,
    };
  }

  const runs = await client.get<{ check_runs: CheckRun[] }>(
    `/commits/${headSha}/check-runs?per_page=50`,
    "los checks del commit"
  );
  const checks = (runs?.check_runs ?? []).map((r) => ({
    name: r.name,
    status: r.status,
    conclusion: r.conclusion,
    url: r.html_url || r.details_url || null,
  }));

  let summary: string;
  if (!deployment) summary = "Vercel todavía no registró un despliegue de esta rama: espera un minuto y vuelve a consultar.";
  else if (!deployment.isForHead) summary = "El último despliegue es de un commit anterior: el nuevo aún se está preparando.";
  else if (deployment.state === "success") summary = `La vista previa está lista: ${deployment.url ?? deployment.logUrl ?? "(sin URL)"}. Pásale el enlace a la dueña para que la revise.`;
  else if (deployment.state === "failure" || deployment.state === "error") summary = `El despliegue falló. Revisa el registro: ${deployment.logUrl ?? "(sin URL)"} y corrige con site_design_propose { branch }.`;
  else summary = `El despliegue está en curso (${deployment.state ?? "sin estado"}).`;
  const failed = checks.filter((c) => c.conclusion && !["success", "neutral", "skipped"].includes(c.conclusion));
  if (failed.length > 0) summary += ` Checks con problemas: ${failed.map((c) => `${c.name} (${c.conclusion})`).join(", ")}.`;

  return { branch, headSha, deployment, checks, summary };
};
