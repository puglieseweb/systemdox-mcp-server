import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SystemDoxApiClient, SystemDoxApiError } from "../lib/api-client.js";
import {
  afterWrite,
  answer,
  badTags,
  blankField,
  notInWorkspace,
  refusalCode,
  refused,
  templatePath,
  type PromptTemplate,
} from "../lib/prompt-templates.js";

export function registerUpdatePromptTemplate(
  server: McpServer,
  apiClient: SystemDoxApiClient
): void {
  server.registerTool(
    "update_prompt_template",
    {
      title: "Update Prompt Template",
      description:
        "Change a prompt template in SystemDox Standards by its id (get_prompt_templates lists the ids). The update is partial: only the fields you give change, and the template keeps its id. " +
        "The version it replaces is kept, so get_prompt_template (id, version) reads it back and saving it again undoes the change. " +
        "Give expected_version (the version you read) to be refused if someone changed the template since.",
      inputSchema: {
        id: z.string().describe("The template's id, as get_prompt_templates shows it (e.g. 'tpl_…')"),
        name: z.string().optional().describe("The new name, not blank"),
        description: z.string().optional().describe("The new description; an empty string clears it"),
        prompt: z.string().optional().describe("The new prompt text, not blank"),
        tags: z
          .array(z.string())
          .optional()
          .describe("The new tags, replacing the old ones (at most 10, lowercase letters, digits and hyphens); [] clears them"),
        expected_version: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("The version you read (get_prompt_template shows it); the change is refused if the template is no longer at it"),
      },
      annotations: {
        readOnlyHint: false,
      },
    },
    async ({ id, name, description, prompt, tags, expected_version }) => {
      if (name === undefined && description === undefined && prompt === undefined && tags === undefined) {
        return refused(`Give a new name, description, prompt or tags to change prompt template ${id}.`);
      }
      const invalid = blankField({ name, prompt }) ?? (tags !== undefined ? badTags(tags) : undefined);
      if (invalid) return invalid;

      let saved: PromptTemplate;
      try {
        saved = await apiClient.put<PromptTemplate>(templatePath(id), {
          ...(name !== undefined ? { name } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(prompt !== undefined ? { prompt } : {}),
          ...(tags !== undefined ? { tags } : {}),
          ...(expected_version !== undefined ? { expectedVersion: expected_version } : {}),
        });
      } catch (err) {
        const status = (err as { status?: unknown }).status;
        if (status === 404 && refusalCode(err) === "SYD-K035") return notInWorkspace(id);
        if (status === 409 && refusalCode(err) === "SYD-K034") {
          const current = ((err as SystemDoxApiError).body as { currentVersion?: unknown } | undefined)?.currentVersion;
          const read = expected_version ?? /not (\d+)/.exec((err as Error).message)?.[1];
          return refused(
            `Prompt template ${id} is at version ${current}, not ${read}: it changed since it was read. ` +
              `Read it again with get_prompt_template, then retry with expected_version: ${current}.`
          );
        }
        throw err;
      }

      afterWrite(apiClient);

      return answer(
        `Prompt template updated: **${saved.name}** (id: ${saved.id}, version: ${saved.version}, updated: ${saved.updatedAt})` +
          (saved.description ? `\nDescription: ${saved.description}` : "") +
          (saved.tags.length > 0 ? `\nTags: ${saved.tags.join(", ")}` : "")
      );
    }
  );
}
