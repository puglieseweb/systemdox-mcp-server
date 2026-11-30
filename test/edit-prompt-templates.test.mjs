// Binds test/features/edit-prompt-templates.feature (ids TPL-M-nn): prompt templates
// listed briefly, read one at a time, edited and deleted over MCP
// (specs/changes/edit-prompt-templates-over-mcp/contract.md).
// node:test has no expected failure, so the state tag is held to the binding
// instead, as change-page.test.mjs does: a @proposed scenario must have no
// test here, and a @built one must have one. The pull request that builds a
// scenario adds `scenario(id, fn)` below and flips its tag to @built in the
// same change, or this file fails.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { SystemDoxApiClient } from "../dist/lib/api-client.js";
import { createServer } from "../dist/server.js";

const FEATURE = join(dirname(fileURLToPath(import.meta.url)), "features", "edit-prompt-templates.feature");

// [{ id, title, tags }] in file order: the tags are the @-lines just above the Scenario line.
function readScenarios(text) {
  const found = [];
  let tags = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("@")) {
      tags.push(...line.split(/\s+/));
      continue;
    }
    const m = line.match(/^Scenario: (TPL-M-\d+) (.+)$/);
    if (m) found.push({ id: m[1], title: m[2].trim(), tags });
    if (line && !line.startsWith("#")) tags = [];
  }
  return found;
}

const SCENARIOS = readScenarios(await readFile(FEATURE, "utf8"));
const TITLES = new Map(SCENARIOS.map((s) => [s.id, s.title]));
const bound = new Set();

function scenario(id, fn) {
  assert.ok(TITLES.has(id), `${id} is not a scenario in the feature file`);
  bound.add(id);
  test(`${id} ${TITLES.get(id)}`, fn);
}

// ── Bound scenarios ──────────────────────────────────────────────────────────

const API_URL = "https://api.example.test/systemdox";
const LIST = "/systemdox/v1/standards/prompt-templates";
const ONE = /^\/systemdox\/v1\/standards\/prompt-templates\/([^/]+)$/;

/** A workspace's templates behind the Standards API, faked at fetch as
 * specs/changes/edit-prompt-templates-over-mcp/openapi.yaml serves them, with
 * the deployed error bodies (RFC 9457 with `code`, a 409 with
 * `currentVersion`). Every request is recorded in `sent`. */
function workspace(templates) {
  let clock = 0;
  const tick = () => `2026-11-26T10:${String(++clock).padStart(2, "0")}:00+00:00`;
  const held = new Map(
    templates.map((t) => [t.id, { tags: [], version: 1, updatedAt: t.createdAt, ...t, earlier: [] }])
  );
  const sent = [];
  const view = ({ earlier, ...t }) => t;
  const problem = (status, code, detail, extras = {}) =>
    Response.json({ type: "about:blank", status, code, detail: `${code}: ${detail}`, ...extras }, { status });
  const fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    const method = init.method ?? "GET";
    const body = init.body === undefined ? undefined : JSON.parse(init.body);
    sent.push({ method, path: u.pathname + u.search, body });
    if (u.pathname === LIST && method === "GET") return Response.json([...held.values()].map(view));
    if (u.pathname === LIST && method === "POST") {
      const at = tick();
      const t = { id: `tpl_new${held.size}`, description: "", tags: [], ...body, version: 1, createdAt: at, updatedAt: at, earlier: [] };
      held.set(t.id, t);
      return Response.json(view(t));
    }
    const m = ONE.exec(u.pathname);
    const id = m && decodeURIComponent(m[1]);
    const t = id && held.get(id);
    if (!t) return problem(404, "SYD-K035", `no prompt template ${id}`);
    if (method === "GET") {
      const asked = Number(u.searchParams.get("version") ?? t.version);
      const earlierVersions = t.earlier.map((e) => ({ version: e.version, updatedAt: e.updatedAt })).reverse();
      const source = asked === t.version ? t : t.earlier.find((e) => e.version === asked);
      if (!source) return problem(404, "SYD-K035", `prompt template ${id} keeps no version ${asked}`);
      return Response.json({ ...view(t), ...source, id, createdAt: t.createdAt, currentVersion: t.version, earlierVersions, earlier: undefined });
    }
    if (method === "PUT") {
      if (body.expectedVersion !== undefined && body.expectedVersion !== t.version) {
        return problem(409, "SYD-K034", `prompt template ${id} is at version ${t.version}, not ${body.expectedVersion}`, {
          currentVersion: t.version,
        });
      }
      const { expectedVersion, ...fields } = body;
      t.earlier.push({ name: t.name, description: t.description, prompt: t.prompt, tags: t.tags, version: t.version, updatedAt: t.updatedAt });
      Object.assign(t, fields, { version: t.version + 1, updatedAt: tick() });
      return Response.json(view(t));
    }
    if (method === "DELETE") {
      held.delete(id);
      return Response.json({ deleted: true, id, name: t.name });
    }
    return problem(405, "SYD-K999", "not served");
  };
  /** Someone else's change, made straight on the workspace. */
  const changeBySomeoneElse = (id, fields) => {
    const t = held.get(id);
    t.earlier.push({ name: t.name, description: t.description, prompt: t.prompt, tags: t.tags, version: t.version, updatedAt: t.updatedAt });
    Object.assign(t, fields, { version: t.version + 1, updatedAt: tick() });
  };
  return { held, sent, fetch, changeBySomeoneElse };
}

/** One agent session: the real server over the SDK's in-memory transport, with
 * the real API client and its cache, so a read after a change shows whether the
 * change reached it. `access` is a connection's access (ADR-229). */
async function session(ws, access) {
  const client = new SystemDoxApiClient({ apiKey: "sdx-test", apiUrl: API_URL, cacheTtlMs: 300_000, defaultOrg: undefined });
  const server = createServer(client, access ? { access } : {});
  const [a, b] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), mcp.connect(b)]);
  return {
    async tools() {
      return (await mcp.listTools()).tools.map((t) => t.name);
    },
    async call(name, args = {}) {
      const realFetch = globalThis.fetch;
      globalThis.fetch = ws.fetch;
      try {
        const result = await mcp.callTool({ name, arguments: args });
        return { isError: result.isError === true, text: result.content.map((c) => c.text).join("\n") };
      } finally {
        globalThis.fetch = realFetch;
      }
    },
    close: () => mcp.close(),
  };
}

/** The brief list's rows: { name, id, updated, tags, description } for each `- **…** (…)` line. */
function listed(text) {
  return text
    .split("\n")
    .map((line) => /^- \*\*(.+)\*\* \(id: ([^,]+), updated: ([^,)]+)(?:, tags: ([^)]+))?\)(?:: (.*))?$/.exec(line))
    .filter(Boolean)
    .map(([, name, id, updated, tags, description]) => ({ name, id, updated, tags: tags ?? "", description: description ?? "" }));
}

const REVIEW = {
  id: "tpl_01JD6Q",
  name: "Review gate",
  description: "Run on a brief before the hand-over",
  prompt: "Check the brief point by point.",
  createdAt: "2026-11-01T09:00:00+00:00",
};
const STRICT = {
  id: "tpl_01JD7A",
  name: "Playwright setup (strict)",
  description: "One browser and no retries",
  prompt: "Set up Playwright with one browser.",
  createdAt: "2026-11-20T09:00:00+00:00",
};
const RUNNER = {
  id: "tpl_01JD7B",
  name: "Playwright setup (runner)",
  description: "On the self-hosted runner",
  prompt: "Set up Playwright on the runner.",
  createdAt: "2026-11-21T09:00:00+00:00",
};
const TAGGED = { tags: ["playwright-setup"] };

scenario("TPL-M-01", async () => {
  // Given the workspace has a review template and two Playwright setup templates
  const ws = workspace([REVIEW, STRICT, RUNNER]);

  // When an agent lists the prompt templates
  const agent = await session(ws);
  const { text, isError } = await agent.call("get_prompt_templates");
  assert.equal(isError, false, text);

  // Then each template is shown on one line with its id, its name, its description and when it last changed
  assert.equal(
    text,
    "Found 3 prompt template(s):\n\n" +
      "- **Review gate** (id: tpl_01JD6Q, updated: 2026-11-01T09:00:00+00:00): Run on a brief before the hand-over\n" +
      "- **Playwright setup (strict)** (id: tpl_01JD7A, updated: 2026-11-20T09:00:00+00:00): One browser and no retries\n" +
      "- **Playwright setup (runner)** (id: tpl_01JD7B, updated: 2026-11-21T09:00:00+00:00): On the self-hosted runner\n\n" +
      "Read one in full with get_prompt_template (id), or list them in full with include_prompt: true."
  );
  // And no template's prompt is in the answer
  for (const t of [REVIEW, STRICT, RUNNER]) assert.ok(!text.includes(t.prompt), t.id);
  await agent.close();
});

scenario("TPL-M-02", async () => {
  // Given the workspace has a review template and two Playwright setup templates tagged "playwright-setup"
  const ws = workspace([REVIEW, { ...STRICT, ...TAGGED }, { ...RUNNER, ...TAGGED }]);
  const agent = await session(ws);

  // When an agent lists the templates whose name or description says "PLAYWRIGHT"
  const byWords = await agent.call("get_prompt_templates", { query: "PLAYWRIGHT" });

  // Then only the two Playwright setup templates are listed, out of the three
  assert.ok(byWords.text.startsWith("Found 2 of 3 prompt template(s):\n\n"), byWords.text);
  assert.deepEqual(listed(byWords.text).map((r) => r.id), [STRICT.id, RUNNER.id]);
  assert.deepEqual(listed(byWords.text).map((r) => r.tags), ["playwright-setup", "playwright-setup"]);

  // And listing the templates tagged "playwright-setup" lists the same two
  const byTag = await agent.call("get_prompt_templates", { tag: "playwright-setup" });
  assert.equal(byTag.text, byWords.text);

  // (a filter that keeps nothing says so, and how many there are)
  const none = await agent.call("get_prompt_templates", { query: "cypress", tag: "playwright-setup" });
  assert.equal(none.text, 'No prompt template matches query "cypress" and tag "playwright-setup" (the workspace has 3).');
  await agent.close();
});

scenario("TPL-M-03", async () => {
  // Given the workspace has a template whose prompt holds a code block
  const prompt = "Run this first:\n\n```bash\npnpm exec playwright install\n```\n\nThen the tests.";
  const ws = workspace([{ ...STRICT, prompt, ...TAGGED }, REVIEW]);

  // When an agent lists the prompt templates in full
  const agent = await session(ws);
  const { text } = await agent.call("get_prompt_templates", { include_prompt: true });

  // Then each template is shown with its id and its whole prompt, the code block included
  assert.equal(
    text,
    "Found 2 prompt template(s):\n\n" +
      "## Playwright setup (strict)\n\n" +
      "id: tpl_01JD7A · version 1 · updated 2026-11-20T09:00:00+00:00 · tags: playwright-setup\n\n" +
      "*One browser and no retries*\n\n" +
      `\`\`\`\`\n${prompt}\n\`\`\`\`` +
      "\n\n---\n\n" +
      "## Review gate\n\n" +
      "id: tpl_01JD6Q · version 1 · updated 2026-11-01T09:00:00+00:00\n\n" +
      "*Run on a brief before the hand-over*\n\n" +
      `\`\`\`\n${REVIEW.prompt}\n\`\`\``
  );
  await agent.close();
});

scenario("TPL-M-04", async () => {
  // Given the workspace has a review template that was changed once
  const ws = workspace([{ ...REVIEW, ...{ tags: ["gate"] } }]);
  ws.changeBySomeoneElse(REVIEW.id, { description: "Run on every brief" });

  // When an agent reads that template by its id
  const agent = await session(ws);
  const { text, isError } = await agent.call("get_prompt_template", { id: REVIEW.id });
  assert.equal(isError, false, text);

  // Then it sees the template's name, description, prompt, when it was created and when it last changed
  // And it sees that one earlier version is kept
  assert.equal(
    text,
    "# Review gate\n\n" +
      "- id: tpl_01JD6Q\n" +
      "- version: 2 (earlier versions kept: 1)\n" +
      "- updated: 2026-11-26T10:01:00+00:00\n" +
      "- created: 2026-11-01T09:00:00+00:00\n" +
      "- tags: gate\n" +
      "- description: Run on every brief\n\n" +
      "```\nCheck the brief point by point.\n```"
  );
  assert.deepEqual(ws.sent.at(-1), { method: "GET", path: `${LIST}/${REVIEW.id}`, body: undefined });
  await agent.close();
});

scenario("TPL-M-05", async () => {
  // Given the workspace has a review template
  const ws = workspace([REVIEW]);
  const agent = await session(ws);
  await agent.call("get_prompt_templates"); // this session has read the list once

  // When an agent gives that template a new description by its id
  const changed = await agent.call("update_prompt_template", { id: REVIEW.id, description: "Run on every brief" });
  assert.equal(changed.isError, false, changed.text);
  assert.equal(
    changed.text,
    "Prompt template updated: **Review gate** (id: tpl_01JD6Q, version: 2, updated: 2026-11-26T10:01:00+00:00)\n" +
      "Description: Run on every brief"
  );
  assert.deepEqual(ws.sent.at(-1), { method: "PUT", path: `${LIST}/${REVIEW.id}`, body: { description: "Run on every brief" } });

  // Then the template has the new description the next time any session reads it
  const other = await session(ws);
  for (const reader of [agent, other]) {
    const [row] = listed((await reader.call("get_prompt_templates")).text);
    assert.equal(row.description, "Run on every brief");
  }
  // And its name and its prompt are as they were
  const { text } = await other.call("get_prompt_template", { id: REVIEW.id });
  assert.ok(text.startsWith("# Review gate\n"), text);
  assert.ok(text.endsWith(`\`\`\`\n${REVIEW.prompt}\n\`\`\``), text);
  await agent.close();
  await other.close();
});

scenario("TPL-M-06", async () => {
  // Given the workspace has a review template
  const ws = workspace([REVIEW]);
  const agent = await session(ws);
  await agent.call("get_prompt_templates");

  // When an agent gives that template a new name by its id
  const renamed = await agent.call("update_prompt_template", { id: REVIEW.id, name: "Brief review gate" });
  assert.equal(renamed.isError, false, renamed.text);
  assert.deepEqual(ws.sent.at(-1).body, { name: "Brief review gate" });

  // Then the template is listed under the new name, with the same id
  const rows = listed((await agent.call("get_prompt_templates")).text);
  assert.deepEqual(rows.map((r) => [r.name, r.id]), [["Brief review gate", REVIEW.id]]);
  await agent.close();
});

scenario("TPL-M-07", async () => {
  // Given the workspace has a review template
  const ws = workspace([REVIEW]);
  const agent = await session(ws);

  // When an agent gives that template a new prompt by its id
  const words = "Check the brief against the review checklist, point by point.";
  const changed = await agent.call("update_prompt_template", { id: REVIEW.id, prompt: words });
  assert.equal(changed.isError, false, changed.text);
  assert.deepEqual(ws.sent.at(-1).body, { prompt: words });

  // Then reading the template shows the new prompt
  const { text } = await agent.call("get_prompt_template", { id: REVIEW.id });
  assert.ok(text.endsWith(`\`\`\`\n${words}\n\`\`\``), text);
  // And the answer to the change does not repeat the prompt
  assert.ok(!changed.text.includes(words), changed.text);
  await agent.close();
});

scenario("TPL-M-08", async () => {
  // Given the workspace has two Playwright setup templates without tags
  const ws = workspace([REVIEW, STRICT, RUNNER]);
  const agent = await session(ws);
  await agent.call("get_prompt_templates");

  // When an agent tags both of them "playwright-setup"
  for (const id of [STRICT.id, RUNNER.id]) {
    const tagged = await agent.call("update_prompt_template", { id, tags: ["playwright-setup"] });
    assert.equal(tagged.isError, false, tagged.text);
    assert.ok(tagged.text.endsWith("\nTags: playwright-setup"), tagged.text);
  }

  // Then listing the templates tagged "playwright-setup" lists both, and only them
  const { text } = await agent.call("get_prompt_templates", { tag: "playwright-setup" });
  assert.deepEqual(listed(text).map((r) => r.id), [STRICT.id, RUNNER.id]);
  await agent.close();
});

scenario("TPL-M-09", async () => {
  // Given the workspace has a review template whose prompt an agent rewrote
  const ws = workspace([REVIEW]);
  const agent = await session(ws);
  await agent.call("update_prompt_template", { id: REVIEW.id, prompt: "A rewrite nobody wanted." });

  // When an agent reads the version before the rewrite and saves its prompt again
  const current = await agent.call("get_prompt_template", { id: REVIEW.id });
  assert.ok(current.text.includes("- version: 2 (earlier versions kept: 1)\n"), current.text);
  const before = await agent.call("get_prompt_template", { id: REVIEW.id, version: 1 });
  assert.ok(
    before.text.includes("- version: 1 of 2 (an earlier version: save it again with update_prompt_template to undo a change)\n"),
    before.text
  );
  assert.deepEqual(ws.sent.at(-1), { method: "GET", path: `${LIST}/${REVIEW.id}?version=1`, body: undefined });
  const prompt = /```\n([\s\S]*)\n```$/.exec(before.text)[1];
  const undone = await agent.call("update_prompt_template", { id: REVIEW.id, prompt, expected_version: 2 });
  assert.equal(undone.isError, false, undone.text);

  // Then the template's prompt is the one from before the rewrite
  assert.equal(ws.held.get(REVIEW.id).prompt, REVIEW.prompt);
  const after = await agent.call("get_prompt_template", { id: REVIEW.id });
  assert.ok(after.text.endsWith(`\`\`\`\n${REVIEW.prompt}\n\`\`\``), after.text);
  await agent.close();
});

scenario("TPL-M-10", async () => {
  // Given an agent read a review template, and someone changed it after that
  const ws = workspace([REVIEW]);
  const agent = await session(ws);
  const read = await agent.call("get_prompt_template", { id: REVIEW.id });
  assert.ok(read.text.includes("- version: 1\n"), read.text);
  ws.changeBySomeoneElse(REVIEW.id, { description: "Someone else's words" });

  // When the agent changes the template, saying which version it read
  const answer = await agent.call("update_prompt_template", { id: REVIEW.id, description: "Mine", expected_version: 1 });

  // Then it is told the template changed since it was read, and which version it is at now
  assert.equal(answer.isError, true);
  assert.equal(
    answer.text,
    "Prompt template tpl_01JD6Q is at version 2, not 1: it changed since it was read. " +
      "Read it again with get_prompt_template, then retry with expected_version: 2."
  );
  assert.deepEqual(ws.sent.at(-1).body, { description: "Mine", expectedVersion: 1 });
  // And the template keeps the other change
  assert.equal(ws.held.get(REVIEW.id).description, "Someone else's words");
  assert.equal(ws.held.get(REVIEW.id).version, 2);
  await agent.close();
});

scenario("TPL-M-11", async () => {
  // Given the workspace has a review template that is no longer used
  const ws = workspace([REVIEW, STRICT]);
  const agent = await session(ws);
  await agent.call("get_prompt_templates");

  // When an agent deletes that template by its id
  const deleted = await agent.call("delete_prompt_template", { id: REVIEW.id });

  // Then it is told the name and the id of the template it deleted
  assert.equal(deleted.isError, false, deleted.text);
  assert.equal(deleted.text, "Prompt template deleted: **Review gate** (id: tpl_01JD6Q)");
  assert.deepEqual(ws.sent.at(-1), { method: "DELETE", path: `${LIST}/${REVIEW.id}`, body: undefined });

  // And no session sees that template any more, in the list or by its id
  const other = await session(ws);
  for (const reader of [agent, other]) {
    assert.deepEqual(listed((await reader.call("get_prompt_templates")).text).map((r) => r.id), [STRICT.id]);
    const gone = await reader.call("get_prompt_template", { id: REVIEW.id });
    assert.deepEqual(gone, { isError: true, text: "No prompt template tpl_01JD6Q in this workspace." });
  }
  await agent.close();
  await other.close();
});

scenario("TPL-M-12", async () => {
  const ws = workspace([REVIEW]);
  const before = structuredClone([...ws.held.values()]);
  const agent = await session(ws);

  // When an agent reads, changes or deletes a template the workspace does not have
  const answers = [
    await agent.call("get_prompt_template", { id: "tpl_unknown" }),
    await agent.call("update_prompt_template", { id: "tpl_unknown", name: "x" }),
    await agent.call("delete_prompt_template", { id: "tpl_unknown" }),
  ];

  // Then it is told there is no such template in this workspace
  for (const answer of answers) {
    assert.deepEqual(answer, { isError: true, text: "No prompt template tpl_unknown in this workspace." });
  }
  // (and an earlier version the template does not keep is named as such)
  const noVersion = await agent.call("get_prompt_template", { id: REVIEW.id, version: 7 });
  assert.deepEqual(noVersion, { isError: true, text: "Prompt template tpl_01JD6Q keeps no version 7." });

  // And no template changes
  assert.deepEqual([...ws.held.values()], before);
  await agent.close();
});

scenario("TPL-M-13", async () => {
  const ws = workspace([REVIEW]);
  const agent = await session(ws);

  // When an agent asks to change a template but gives no new name, description, prompt or tags
  const answer = await agent.call("update_prompt_template", { id: REVIEW.id, expected_version: 1 });

  // Then it is told what it can give
  assert.deepEqual(answer, {
    isError: true,
    text: "Give a new name, description, prompt or tags to change prompt template tpl_01JD6Q.",
  });
  // And nothing is sent to SystemDox
  assert.deepEqual(ws.sent, []);
  await agent.close();
});

scenario("TPL-M-14", async () => {
  const ws = workspace([REVIEW]);
  const agent = await session(ws);
  const tags = 'Tags are at most 10, each 1 to 40 lowercase letters, digits and hyphens: "Playwright".';

  // When an agent gives a template a blank name, a blank prompt, or a tag with capital letters
  const cases = [
    ["update_prompt_template", { id: REVIEW.id, name: "  " }, "A prompt template's name cannot be empty."],
    ["update_prompt_template", { id: REVIEW.id, prompt: "" }, "A prompt template's prompt cannot be empty."],
    ["update_prompt_template", { id: REVIEW.id, tags: ["Playwright"] }, tags],
    ["create_prompt_template", { name: "", prompt: "p" }, "A prompt template's name cannot be empty."],
    ["create_prompt_template", { name: "n", prompt: " " }, "A prompt template's prompt cannot be empty."],
    ["create_prompt_template", { name: "n", prompt: "p", tags: ["Playwright"] }, tags],
    [
      "update_prompt_template",
      { id: REVIEW.id, tags: Array.from({ length: 11 }, (_, i) => `t${i}`) },
      "Tags are at most 10, each 1 to 40 lowercase letters, digits and hyphens.",
    ],
  ];

  // Then each time it is told what is wrong
  for (const [tool, args, told] of cases) {
    assert.deepEqual(await agent.call(tool, args), { isError: true, text: told }, `${tool} ${JSON.stringify(args)}`);
  }
  // And nothing is sent to SystemDox
  assert.deepEqual(ws.sent, []);
  await agent.close();
});

scenario("TPL-M-15", async () => {
  // Given an agent connected with read access
  const ws = workspace([REVIEW]);
  const reader = await session(ws, "read");

  // When it looks at the tools it is offered
  const offered = await reader.tools();

  // Then it can list and read prompt templates
  assert.ok(offered.includes("get_prompt_templates") && offered.includes("get_prompt_template"), offered.join(", "));
  // And it is offered no tool that creates, changes or deletes one
  const writes = offered.filter((name) => /prompt_template/.test(name) && !name.startsWith("get_"));
  assert.deepEqual(writes, []);
  // (a connection with write access is offered all five)
  const writer = await session(ws, "write");
  assert.deepEqual(
    (await writer.tools()).filter((name) => /prompt_template/.test(name)).sort(),
    ["create_prompt_template", "delete_prompt_template", "get_prompt_template", "get_prompt_templates", "update_prompt_template"]
  );
  await reader.close();
  await writer.close();
});

// ── The contract's other lines (contract.md) ─────────────────────────────────

test("a template's id is sent as one path segment", async () => {
  const ws = workspace([]);
  const agent = await session(ws);
  await agent.call("delete_prompt_template", { id: "tpl 1/x" });
  assert.deepEqual(ws.sent.map((r) => r.path), [`${LIST}/tpl%201%2Fx`]);
  await agent.close();
});

test("the read tools are read-only, update writes and delete is marked destructive", async () => {
  const client = new SystemDoxApiClient({ apiKey: "sdx-test", apiUrl: API_URL, cacheTtlMs: 0, defaultOrg: undefined });
  const server = createServer(client);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), mcp.connect(b)]);
  const hints = Object.fromEntries((await mcp.listTools()).tools.map((t) => [t.name, t.annotations]));
  assert.deepEqual(hints.get_prompt_templates, { readOnlyHint: true });
  assert.deepEqual(hints.get_prompt_template, { readOnlyHint: true });
  assert.deepEqual(hints.update_prompt_template, { readOnlyHint: false });
  assert.deepEqual(hints.delete_prompt_template, { readOnlyHint: false, destructiveHint: true });
  await mcp.close();
});

test("a stale change without expected_version names the version the API read", async () => {
  const fetch = async () =>
    Response.json(
      { code: "SYD-K034", detail: "SYD-K034: prompt template tpl_x is at version 4, not 3", currentVersion: 4 },
      { status: 409 }
    );
  const agent = await session({ fetch });
  const answer = await agent.call("update_prompt_template", { id: "tpl_x", name: "n" });
  assert.deepEqual(answer, {
    isError: true,
    text:
      "Prompt template tpl_x is at version 4, not 3: it changed since it was read. " +
      "Read it again with get_prompt_template, then retry with expected_version: 4.",
  });
  await agent.close();
});

test("a create sends its tags, and a write drops the cached list", async () => {
  const ws = workspace([REVIEW]);
  const agent = await session(ws);
  await agent.call("get_prompt_templates"); // the list is now cached in this session
  const created = await agent.call("create_prompt_template", { name: "Runner setup", prompt: "p", tags: ["playwright-setup"] });
  assert.equal(created.text, "Prompt template created: **Runner setup** (id: tpl_new1)");
  assert.deepEqual(ws.sent.at(-1).body, { name: "Runner setup", description: "", prompt: "p", tags: ["playwright-setup"] });
  const { text } = await agent.call("get_prompt_templates", { tag: "playwright-setup" });
  assert.deepEqual(listed(text).map((r) => r.id), ["tpl_new1"]);
  await agent.close();
});

test("no templates at all still points at the console", async () => {
  const ws = workspace([]);
  const agent = await session(ws);
  const { text } = await agent.call("get_prompt_templates");
  assert.ok(text.startsWith("No prompt templates found. Add templates at "), text);
  await agent.close();
});

test("every scenario has one state tag and a unique id", async () => {
  assert.ok(SCENARIOS.length > 0, "no TPL-M scenario found");
  const ids = SCENARIOS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, `an id is used twice: ${ids.sort().join(", ")}`);
  const scenarioLines = (await readFile(FEATURE, "utf8")).match(/^\s*Scenario(?: Outline)?: /gm) ?? [];
  assert.equal(scenarioLines.length, ids.length, "a Scenario line without a TPL-M-nn id");
  for (const s of SCENARIOS) {
    const state = s.tags.filter((t) => t === "@proposed" || t === "@built");
    assert.equal(state.length, 1, `${s.id} needs exactly one of @proposed or @built, has ${s.tags.join(" ")}`);
  }
});

test("a @proposed scenario has no test yet, and a @built one has one", () => {
  for (const s of SCENARIOS) {
    if (s.tags.includes("@built")) assert.ok(bound.has(s.id), `${s.id} is @built but nothing binds it`);
    if (s.tags.includes("@proposed")) assert.ok(!bound.has(s.id), `${s.id} has a test: flip it to @built`);
  }
});
