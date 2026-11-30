import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SystemDoxApiClient } from "../lib/api-client.js";
import {
  TEMPLATES_PATH,
  afterWrite,
  answer,
  badTags,
  blankField,
  type PromptTemplate,
} from "../lib/prompt-templates.js";

export function registerCreatePromptTemplate(
  server: McpServer,
  apiClient: SystemDoxApiClient
): void {
  server.registerTool(
    "create_prompt_template",
    {
      title: "Create Prompt Template",
      description:
        "Create a new reusable prompt template in SystemDox Standards. Use this to store preconfigured prompts for common AI tasks like code reviews, documentation generation, or analysis frameworks. " +
        "To change one that exists, use update_prompt_template instead of creating a copy; tag alternatives of one task alike (e.g. 'playwright-setup') so they list together.",
      inputSchema: {
        name: z.string().describe("Short name for the template"),
        description: z
          .string()
          .optional()
          .describe("Brief description of when to use this template"),
        prompt: z
          .string()
          .describe("The full prompt text that Gen AI will use when generating content"),
        tags: z
          .array(z.string())
          .optional()
          .describe("Tags that group related templates (at most 10, lowercase letters, digits and hyphens)"),
      },
      annotations: {
        readOnlyHint: false,
      },
    },
    async ({ name, description, prompt, tags }) => {
      const invalid = blankField({ name, prompt }) ?? (tags !== undefined ? badTags(tags) : undefined);
      if (invalid) return invalid;

      const saved = await apiClient.post<PromptTemplate>(TEMPLATES_PATH, {
        name,
        description: description ?? "",
        prompt,
        ...(tags !== undefined ? { tags } : {}),
      });

      afterWrite(apiClient);

      return answer(`Prompt template created: **${saved.name}** (id: ${saved.id})`);
    }
  );
}
