import { defineTool, always } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import { auditAgentWrite, requireWriteStaff } from "@/lib/crm-tools/guard";
import { createGithubClient, GithubError, proposeDesignChange, readGithubConfig } from "@/lib/site-design-code/github";
import { checkDesignFiles, MAX_FILES } from "@/lib/site-design-code/guard";
import { isDesignBranch } from "@/lib/site-design-code/paths";

const fileSchema = z.union([
  z.object({ path: z.string(), content: z.string() }).strict(),
  z.object({ path: z.string(), delete: z.literal(true) }).strict(),
  z.object({ path: z.string(), base64: z.string() }).strict(),
]);

const NOTE =
  "Nada de esto llega al sitio público hasta que la dueña revise la vista previa y fusione la rama. Esta herramienta nunca toca main.";

export default defineTool({
  description:
    "Propone un cambio del CÓDIGO de diseño de las páginas de campaña (inicio / y /enlaces) en una rama `diseno/…` de GitHub, nunca en main. Crea la rama `diseno/<aaaammdd>-<título>` desde main (o, con `branch: \"diseno/…\"`, añade un commit encima de una ya propuesta; cualquier otra rama se rechaza) con UN commit que trae todos los archivos. Sólo archivos de diseño: app/components/campana/<PascalCase>.tsx, app/components/campana/campana.css y public/campanas/<nombre>.(webp|avif|png|jpg) (imagen en `base64`); `{ path, delete: true }` borra un archivo no protegido. Todo se valida antes (imports permitidos, sin process.env/prisma/fetch/«use server», colores sólo por tokens var(--cmp-*)/var(--color-*), CSS con selectores .cmp…, imágenes reales ≤ 3 MB, máx. 12 archivos): si algo falla NO se crea nada y `errors` dice qué corregir en cada archivo. Lee antes con site_design_files; después consulta site_design_preview_status { branch } y pásale a la dueña la URL de la vista previa: ella revisa y fusiona. Los cambios rápidos de aspecto (paleta, fuentes, disposición, botones, movimiento, secciones) van por site_campaign_update `style` (instantáneo, sin código); esto es para rediseños más grandes. Los textos y la acción siguen en la config (site_campaign_update).",
  inputSchema: z.object({
    title: z.string().min(3).max(80).describe("Título corto del cambio (también nombra la rama)."),
    summary: z.string().min(3).max(2000).describe("Qué cambia y por qué, para la dueña."),
    branch: z.string().optional().describe("Rama diseno/… existente a la que añadir el commit. Sin ella se crea una nueva."),
    files: z.array(fileSchema).min(1).max(MAX_FILES),
  }),
  approval: always(),
  async execute({ title, summary, branch, files }, ctx) {
    requireWriteStaff(ctx);
    // Validar ANTES de mirar la clave de GitHub: un archivo prohibido se
    // rechaza siempre con su motivo, haya o no acceso configurado.
    if (branch !== undefined && !isDesignBranch(branch)) {
      return {
        ok: false as const,
        error: "invalid",
        errors: [{ path: "branch", message: "Sólo ramas diseno/…; nunca main ni otra rama." }],
        message: "No se creó nada. Corrige: branch: sólo ramas diseno/….",
      };
    }
    const precheck = checkDesignFiles(files);
    if (!precheck.ok) {
      return {
        ok: false as const,
        error: "invalid",
        errors: precheck.errors,
        message: `No se creó nada. Corrige: ${precheck.errors.map((e) => `${e.path || "(propuesta)"}: ${e.message}`).join("; ")}`,
      };
    }
    const cfg = readGithubConfig();
    if (!cfg.ok) return { ok: false as const, error: "not_configured", message: cfg.message };
    const client = createGithubClient(cfg.config);

    let result;
    try {
      result = await proposeDesignChange(client, { title, summary, branch, files });
    } catch (e) {
      if (e instanceof GithubError) return { ok: false as const, error: "github", message: e.message };
      throw e;
    }
    if (!result.ok) {
      return {
        ok: false as const,
        error: "invalid",
        errors: result.errors,
        message: `No se creó nada. Corrige: ${result.errors.map((e) => `${e.path || "(propuesta)"}: ${e.message}`).join("; ")}`,
      };
    }

    await auditAgentWrite(ctx, {
      action: "PROPOSE",
      entityType: "SiteDesign",
      entityId: result.branch,
      changes: {
        title,
        summary,
        branch: result.branch,
        newBranch: result.created,
        commitSha: result.commitSha,
        files: result.files,
      },
    });

    return {
      ok: true as const,
      branch: result.branch,
      commitSha: result.commitSha,
      commitUrl: result.commitUrl,
      compareUrl: result.compareUrl,
      previewHint: `Vercel despliega la rama en 1–3 minutos. Consulta site_design_preview_status { branch: "${result.branch}" } para saber si compiló y la URL de la vista previa (añade ?vista=navidad o ?vista=normal para ver cada diseño).`,
      note: NOTE,
    };
  },
});
