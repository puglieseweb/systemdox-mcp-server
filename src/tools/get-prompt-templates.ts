import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SystemDoxApiClient } from "../lib/api-client.js";
import { configLink, workspaceBase } from "../lib/config-links.js";
import { TEMPLATES_PATH, answer, fenced, type PromptTemplate } from "../lib/prompt-templates.js";

export type { PromptTemplate } from "../lib/prompt-templates.js";

const tagsPart = (t: PromptTemplate) => (t.tags.length > 0 ? `, tags: ${t.tags.join(", ")}` : "");

/** One line: what an agent needs to choose a template (contract.md §1). */
function brief(t: PromptTemplate): string {
  return (
    `- **${t.name}** (id: ${t.id}, updated: ${t.updatedAt}${tagsPart(t)})` +
    (t.description ? `: ${t.description}` : "")
  );
}

function full(t: PromptTemplate): string {
  return (
    `## ${t.name}\n\n` +
    `id: ${t.id} · version ${t.version} · updated ${t.updatedAt}` +
    (t.tags.length > 0 ? ` · tags: ${t.tags.join(", ")}` : "") +
    "\n\n" +
    (t.description ? `*${t.description}*\n\n` : "") +
    fenced(t.prompt)
  );
}

export function registerGetPromptTemplates(
  server: McpServer,
  apiClient: SystemDoxApiClient
): void {
  server.registerTool(
    "get_prompt_templates",
    {
      title: "Get Prompt Templates",
      description:
        "List the reusable prompt templates in SystemDox Standards (preconfigured prompts for tasks such as code reviews, documentation or analysis), one line each: id, name, description, tags and when it last changed, without the prompts. " +
        "Then read the one you need in full with get_prompt_template (id), and change or remove it by id with update_prompt_template or delete_prompt_template. " +
        "Narrow the list with query (words in the name or description) or tag; include_prompt: true lists every prompt in full, which can be very long.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe("Keep templates whose name or description contains these words (case is ignored)"),
        tag: z.string().optional().describe("Keep templates carrying this tag (e.g. 'playwright-setup')"),
        include_prompt: z
          .boolean()
          .optional()
          .describe("List every template with its whole prompt (default false: one line each)"),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ query, tag, include_prompt }) => {
      const templates = await apiClient.get<PromptTemplate[]>(TEMPLATES_PATH);

      if (templates.length === 0) {
        return answer(
          `No prompt templates found. Add templates at ${configLink("/docs/prompts", await workspaceBase(apiClient))}`
        );
      }

      const words = query?.toLowerCase();
      const wanted = tag?.toLowerCase();
      const kept = templates.filter(
        (t) =>
          (words === undefined ||
            t.name.toLowerCase().includes(words) ||
            t.description.toLowerCase().includes(words)) &&
          (wanted === undefined || t.tags.includes(wanted))
      );
      const filtered = query !== undefined || tag !== undefined;

      if (kept.length === 0) {
        const filter = [
          ...(query !== undefined ? [`query "${query}"`] : []),
          ...(tag !== undefined ? [`tag "${tag}"`] : []),
        ].join(" and ");
        return answer(`No prompt template matches ${filter} (the workspace has ${templates.length}).`);
      }

      const head = filtered
        ? `Found ${kept.length} of ${templates.length} prompt template(s):`
        : `Found ${kept.length} prompt template(s):`;

      if (include_prompt) {
        return answer(`${head}\n\n${kept.map(full).join("\n\n---\n\n")}`);
      }
      return answer(
        `${head}\n\n${kept.map(brief).join("\n")}\n\n` +
          "Read one in full with get_prompt_template (id), or list them in full with include_prompt: true."
      );
    }
  );
}
