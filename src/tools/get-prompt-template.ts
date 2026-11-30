import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SystemDoxApiClient } from "../lib/api-client.js";
import {
  answer,
  fenced,
  notInWorkspace,
  refusalCode,
  refused,
  templatePath,
  type PromptTemplateRead,
} from "../lib/prompt-templates.js";

/** The version line of contract.md §2: the current one with the earlier ones
 * kept, or an earlier one with how to undo. */
function versionLine(t: PromptTemplateRead): string {
  if (t.version !== t.currentVersion) {
    return `- version: ${t.version} of ${t.currentVersion} (an earlier version: save it again with update_prompt_template to undo a change)`;
  }
  const earlier = t.earlierVersions.map((v) => v.version);
  return `- version: ${t.version}` + (earlier.length > 0 ? ` (earlier versions kept: ${earlier.join(", ")})` : "");
}

export function registerGetPromptTemplate(
  server: McpServer,
  apiClient: SystemDoxApiClient
): void {
  server.registerTool(
    "get_prompt_template",
    {
      title: "Get Prompt Template",
      description:
        "Read one prompt template in full by its id (get_prompt_templates lists the ids): its name, description, tags, prompt, when it was created and last changed, and the numbers of the earlier versions kept. " +
        "Give version to read an earlier version; saving that version's fields again with update_prompt_template undoes a change.",
      inputSchema: {
        id: z.string().describe("The template's id, as get_prompt_templates shows it (e.g. 'tpl_…')"),
        version: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("An earlier version's number, to read what that version held"),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ id, version }) => {
      let t: PromptTemplateRead;
      try {
        // Fresh, never cached: a template just changed by any session reads as it now is.
        t = await apiClient.getFresh<PromptTemplateRead>(
          templatePath(id) + (version !== undefined ? `?version=${version}` : "")
        );
      } catch (err) {
        if ((err as { status?: unknown }).status === 404 && refusalCode(err) === "SYD-K035") {
          return version !== undefined && /keeps no version/.test((err as Error).message)
            ? refused(`Prompt template ${id} keeps no version ${version}.`)
            : notInWorkspace(id);
        }
        throw err;
      }

      return answer(
        `# ${t.name}\n\n` +
          `- id: ${t.id}\n` +
          `${versionLine(t)}\n` +
          `- updated: ${t.updatedAt}\n` +
          `- created: ${t.createdAt}\n` +
          (t.tags.length > 0 ? `- tags: ${t.tags.join(", ")}\n` : "") +
          (t.description ? `- description: ${t.description}\n` : "") +
          `\n${fenced(t.prompt)}`
      );
    }
  );
}
