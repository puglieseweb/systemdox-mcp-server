/**
 * What the five prompt-template tools share
 * (specs/changes/edit-prompt-templates-over-mcp/contract.md): the template as
 * the Standards API answers it, the tag rule, the fence that shows a prompt
 * whole, and the refusals the contract words.
 */
import type { SystemDoxApiClient, SystemDoxApiError } from "./api-client.js";

export const TEMPLATES_PATH = "/v1/standards/prompt-templates";

export interface PromptTemplate {
  id: string;
  name: string;
  description: string;
  prompt: string;
  tags: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** GET of one template: the version asked for, with the template's current number. */
export interface PromptTemplateRead extends PromptTemplate {
  currentVersion: number;
  earlierVersions: { version: number; updatedAt: string }[];
}

export const templatePath = (id: string) => `${TEMPLATES_PATH}/${encodeURIComponent(id)}`;

const TAG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const TAGS_MAX = 10;

export type ToolAnswer = { content: { type: "text"; text: string }[]; isError?: boolean };

export const answer = (text: string): ToolAnswer => ({ content: [{ type: "text" as const, text }] });
export const refused = (text: string): ToolAnswer => ({ ...answer(text), isError: true });

/** The refusal of tags that break the rule, or undefined when they keep it. */
export function badTags(tags: string[]): ToolAnswer | undefined {
  const bad = tags.find((tag) => !TAG.test(tag));
  if (bad === undefined && new Set(tags).size <= TAGS_MAX) return undefined;
  return refused(
    "Tags are at most 10, each 1 to 40 lowercase letters, digits and hyphens" +
      (bad === undefined ? "." : `: "${bad}".`)
  );
}

/** The refusal of a blank name or prompt, or undefined. */
export function blankField(fields: { name?: string; prompt?: string }): ToolAnswer | undefined {
  if (fields.name !== undefined && fields.name.trim() === "") return refused("A prompt template's name cannot be empty.");
  if (fields.prompt !== undefined && fields.prompt.trim() === "") return refused("A prompt template's prompt cannot be empty.");
  return undefined;
}

export const notInWorkspace = (id: string) => refused(`No prompt template ${id} in this workspace.`);

/** The SYD code of an API refusal (SystemDoxApiError reads it from the body's
 * code or the text). Read off the error, not by instanceof: each tsup entry
 * bundles its own copy of the class. */
export function refusalCode(err: unknown): string | undefined {
  const code = (err as Partial<SystemDoxApiError> | undefined)?.code;
  return typeof code === "string" ? code : undefined;
}

/** A fence longer than any run of backticks in the text, so the text is shown whole. */
export function fence(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  return "`".repeat(Math.max(3, longest + 1));
}

export function fenced(text: string): string {
  const f = fence(text);
  return `${f}\n${text}\n${f}`;
}

/** Each write drops the cached list; a single template is never cached (read fresh). */
export function afterWrite(apiClient: SystemDoxApiClient): void {
  apiClient.invalidateCache(TEMPLATES_PATH);
}
