import assert from "node:assert/strict";
import { test } from "node:test";
import { archetypeThreatId, threatFromArchetype } from "@wg/shared";
import { creationCatalogue, threats, wargearList } from "../index.ts";
import { loadEngine } from "./engine.ts";
import { buildArchetypePack } from "./pack.ts";
import { buildRuleset } from "./ruleset.ts";

// An NPC from every Archetype (rules-flow §11.218), against this repo's threatFromArchetype (§11.209). Skipped when
// InconsisTable is not checked out beside this repo.
const engine = await loadEngine();
const skip = engine === null ? "InconsisTable is not checked out beside this repo" : false;
const S = engine as unknown as {
  planSpawn(a: object): { fields: Record<string, unknown> } | { code: string };
};
const { pack, leftOut } = buildArchetypePack();
const byKey = new Map(pack.entries.map((e) => [e.key, e]));
const c = creationCatalogue();
const catalogue = { species: c.species, talents: c.talents, powers: c.powers, wargear: wargearList() };

test(
  "the pack passes InconsisTable's validatePack against both rulesets; its one warning is a long list of names",
  { skip },
  () => {
    for (const r of [buildRuleset(), buildRuleset({ builder: "ledger" })]) {
      const compiled = engine!.compileRuleset(r);
      if (!compiled.ok) assert.fail(compiled.problems.map((p) => `${p.path}: ${p.message}`).join("\n"));
      const result = engine!.validatePack({ input: pack, ruleset: compiled.compiled.ruleset });
      if (!result.ok) assert.fail(result.problems.map((p) => `${p.path}: ${p.message}`).join("\n"));
      const warned = result.warnings.map((w) => pack.entries[Number(/^entries\[(\d+)\]/.exec(w.path)![1])]!);
      assert.equal(warned.length, 1);
      for (const e of warned)
        assert.deepEqual(
          (e.body.bonuses as string[]).filter((b) => b.length > 280).map((b) => b.split("\n")[0]),
          ["Wargear"],
        );
    }
  },
);

test("placed at any Tier, every Archetype has the numbers threatFromArchetype gives", { skip }, () => {
  const ruleset = buildRuleset();
  for (const a of c.archetypes) {
    const values = byKey.get(archetypeThreatId(a.id))!.body;
    for (const tier of [1, 2, 3, 4, 5]) {
      const want = threatFromArchetype(a, tier, catalogue);
      const room = { campaign: { tier }, characters: 4, seated: 4 };
      const plan = S.planSpawn({ ruleset, entity: "threat", values, options: [], room, mob: false });
      assert.ok("fields" in plan);
      const f = plan.fields;
      const got = ["wounds", "shock", "defence", "resilience", "resolve", "conviction", "speed"].map(
        (k) => f[`stat.${k}`],
      );
      assert.deepEqual(
        got,
        [want.wounds, want.shock, want.defence, want.resilience.value, want.resolve, want.conviction, want.speed],
        `${a.id} at Tier ${tier}`,
      );
      assert.equal(f[`class.t${tier}`], "adversary", a.id);
      assert.equal(Object.keys(f).filter((k) => k.startsWith("skill.")).length, 18, a.id);
      assert.equal((f.weapons as string[]).length, want.abilities[0]?.weapons.length ?? 0, a.id);
      for (const key of f.weapons as string[]) assert.equal(byKey.get(key)?.type, "weapon", key);
    }
  }
});

test("one NPC per Archetype, under a name no book Threat has", () => {
  const npcs = pack.entries.filter((e) => e.type === "threat");
  assert.equal(npcs.length, c.archetypes.length);
  assert.equal(byKey.size, pack.entries.length, "keys are unique");
  const names = new Set([...threats.values()].map((t) => t.name));
  for (const e of npcs) assert.ok(!names.has(e.name) && !threats.has(e.key), e.name);
});

test("no ability's or Talent's text goes out, and what is left to the GM is said", () => {
  const texts = new Set([
    ...c.archetypes.flatMap((a) => a.abilities.map((r) => r.text)),
    ...c.talents.map((t) => t.effect),
  ]);
  for (const a of c.archetypes) {
    const bonuses = byKey.get(archetypeThreatId(a.id))!.body.bonuses as string[];
    const lines = bonuses.map((b) => b.split("\n"));
    for (const [name, text] of lines) {
      assert.ok(text === undefined || !texts.has(text), `${a.id}: ${name}`);
      assert.ok(text === undefined || ["Psychic Powers", "Wargear", "Built from the Archetype"].includes(name!), name);
    }
    const note = lines.at(-1)![1]!;
    assert.equal(/prerequisites/.test(note), !a.suggested?.attributes, a.id);
    assert.equal(
      /left to the GM/.test(note),
      a.wargear.some((g) => "choose" in g || "pick" in g),
      a.id,
    );
  }
  // Nothing is lost: the weapons' ACTION has no name, and all 18 Skills are listed, so there is no default.
  assert.deepEqual([...new Set(leftOut.map((l) => l.reason))].sort(), [
    "ability without a name (text not copied)",
    "null value: skill.default",
  ]);
});
