import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SystemDoxApiClient } from "../lib/api-client.js";
import { afterWrite, answer, notInWorkspace, refusalCode, templatePath } from "../lib/prompt-templates.js";

export function registerDeletePromptTemplate(
  server: McpServer,
  apiClient: SystemDoxApiClient
): void {
  server.registerTool(
    "delete_prompt_template",
    {
      title: "Delete Prompt Template",
      description:
        "Delete a prompt template from SystemDox Standards by its id (get_prompt_templates lists the ids). It disappears from every listing and its earlier versions are deleted with it, so it cannot be read back afterwards.",
      inputSchema: {
        id: z.string().describe("The template's id, as get_prompt_templates shows it (e.g. 'tpl_…')"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
      },
    },
    async ({ id }) => {
      let deleted: { deleted: boolean; id: string; name: string };
      try {
        deleted = await apiClient.delete<{ deleted: boolean; id: string; name: string }>(templatePath(id));
      } catch (err) {
        if ((err as { status?: unknown }).status === 404 && refusalCode(err) === "SYD-K035") return notInWorkspace(id);
        throw err;
      }

      afterWrite(apiClient);

      return answer(`Prompt template deleted: **${deleted.name}** (id: ${deleted.id})`);
    }
  );
}
