import assert from "node:assert/strict";
import { test } from "node:test";

import type { Archetype, Faction } from "@wg/shared";

import { archetypeOptions } from "./constants";

const base = { id: "a", name: "Ganger", source: "core", page: 1, factionId: "f", tier: 1, keywords: ["SCUM"] };
const faction = { id: "f", name: "Scum" } as Faction;

test("an Archetype without a printed build says so, one with it does not", () => {
  const withBuild = { ...base, suggested: { attributes: { S: 3 } } } as unknown as Archetype;
  const without = { ...base, id: "b" } as unknown as Archetype;
  const [a, b] = archetypeOptions([withBuild, without], [faction]);
  assert.ok(!a!.detail!.includes("no suggested build"));
  assert.ok(b!.detail!.includes("no suggested build"));
  assert.ok(a!.detail!.includes("Scum · Tier 1"));
  assert.ok(a!.also!.includes("SCUM"));
});
