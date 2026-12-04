import { defineTool } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import { requireStaff } from "@/lib/crm-tools/guard";
import { createGithubClient, getPreviewStatus, GithubError, readGithubConfig } from "@/lib/site-design-code/github";

export default defineTool({
  description:
    "Estado de la vista previa de una rama de diseño `diseno/…` creada con site_design_propose: el último despliegue de Vercel de esa rama (estado success / failure / in_progress…, la URL de la vista previa y el registro) y los checks del último commit (si compiló). Cuando `deployment.state` es success y `deployment.isForHead` es true, pásale `deployment.url` a la dueña (con ?vista=navidad o ?vista=normal) para que revise y fusione; si falló, corrige con site_design_propose { branch }. Nada llega al sitio público hasta que ella fusiona.",
  inputSchema: z.object({
    branch: z.string().describe("Rama diseno/… que devolvió site_design_propose."),
  }),
  async execute({ branch }, ctx) {
    requireStaff(ctx);
    const cfg = readGithubConfig();
    if (!cfg.ok) return { ok: false as const, error: "not_configured", message: cfg.message };
    try {
      return { ok: true as const, ...(await getPreviewStatus(createGithubClient(cfg.config), branch)) };
    } catch (e) {
      if (e instanceof GithubError) return { ok: false as const, error: "github", message: e.message };
      throw e;
    }
  },
});
