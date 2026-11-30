// Binds test/features/journey-map.feature (docs-company ADR-264, ids JBT-M-nn).
// The behaviour part of the brief (ADR-201 Amendment 2): every scenario is
// @proposed. node:test has no expected failure, so the state tag is held to
// the binding instead: a @proposed scenario must have no test here, and a
// @built one must have one. The pull request that builds a scenario (stories
// JBT-7 and JBT-8) adds `scenario(id, fn)` below, driving the real server over
// the SDK's in-memory transport as test/document-graph.test.mjs does, and
// flips its tag to @built in the same change, or this file fails.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const FEATURE = join(HERE, "features", "journey-map.feature");
const TEXT = await readFile(FEATURE, "utf8");

function readScenarios(text) {
  const found = [];
  let tags = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("@")) {
      tags.push(...line.split(/\s+/));
      continue;
    }
    const m = line.match(/^Scenario: (JBT-M-\d+) (.+)$/);
    if (m) found.push({ id: m[1], title: m[2].trim(), tags });
    if (line && !line.startsWith("#")) tags = [];
  }
  return found;
}

const SCENARIOS = readScenarios(TEXT);
const bound = new Set();
// eslint-disable-next-line no-unused-vars
function scenario(id, fn) {
  assert.ok(SCENARIOS.some((s) => s.id === id), `${id} is not a scenario in the feature file`);
  bound.add(id);
  test(`${id} ${SCENARIOS.find((s) => s.id === id).title}`, fn);
}

test("every scenario has one state tag and a unique id", () => {
  assert.ok(SCENARIOS.length > 0, "no JBT-M scenario found");
  const ids = SCENARIOS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, `an id is used twice: ${ids.sort().join(", ")}`);
  const scenarioLines = TEXT.match(/^\s*Scenario(?: Outline)?: /gm) ?? [];
  assert.equal(scenarioLines.length, ids.length, "a Scenario line without a JBT-M-nn id");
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
