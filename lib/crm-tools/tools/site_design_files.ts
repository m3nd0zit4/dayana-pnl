import { defineTool } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import { requireStaff } from "@/lib/crm-tools/guard";
import { DESIGN_CODE_RULES } from "@/lib/site-design-code/guard";
import { createGithubClient, GithubError, listDesignFiles, readDesignFile, readGithubConfig } from "@/lib/site-design-code/github";

export default defineTool({
  description:
    "Lee el CÓDIGO de diseño de las páginas de campaña (inicio / y /enlaces): sin `path` lista los archivos editables (app/components/campana/*.tsx, campana.css, public/campanas/*) y las normas (`rules`); con `path` devuelve el contenido de ese archivo. Lee de `main` (lo publicado, por defecto) o de una rama `diseno/…` ya propuesta (`ref`). Flujo para un rediseño grande: 1) site_design_files para leer, 2) site_design_propose para crear una rama diseno/… con el cambio, 3) site_design_preview_status para ver si la vista previa de Vercel compiló y su URL, 4) la dueña revisa esa URL y fusiona; nada llega al sitio público antes. Para cambios rápidos de aspecto (paleta, fuentes, disposición, botones, movimiento, secciones) usa site_campaign_update con `style`: es instantáneo y no toca código.",
  inputSchema: z.object({
    ref: z.string().optional().describe("«main» (por defecto) o una rama «diseno/…»."),
    path: z.string().optional().describe("Archivo a leer, p. ej. app/components/campana/CampaignHome.tsx. Sin él, lista."),
  }),
  async execute({ ref = "main", path }, ctx) {
    requireStaff(ctx);
    const cfg = readGithubConfig();
    if (!cfg.ok) return { ok: false as const, error: "not_configured", message: cfg.message };
    const client = createGithubClient(cfg.config);
    try {
      if (path) return { ok: true as const, file: await readDesignFile(client, path, ref) };
      return { ok: true as const, ref, files: await listDesignFiles(client, ref), rules: DESIGN_CODE_RULES };
    } catch (e) {
      if (e instanceof GithubError) return { ok: false as const, error: "github", message: e.message };
      throw e;
    }
  },
});
