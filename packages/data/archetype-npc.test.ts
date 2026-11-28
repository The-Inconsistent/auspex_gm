import assert from "node:assert/strict";
import { test } from "node:test";
import { archetypeThreat, CustomThreatData, npcThreatId, Threat, threatFromArchetype } from "@wg/shared";
import { creationCatalogue, wargearList } from "./index.ts";

// Issue #356: an NPC from an Archetype (Core p.326), with the house rulings of rules-flow §11.209.
const c = creationCatalogue();
const catalogue = { species: c.species, talents: c.talents, powers: c.powers, wargear: wargearList() };
const archetype = (id: string) => c.archetypes.find((a) => a.id === id)!;

// The parse holds the custom-threat size cap too, which the bonus text must fit under (`threatFromArchetype`).
test("every Archetype makes a stat block threat.save accepts, at every Tier", () => {
  for (const a of c.archetypes)
    for (const tier of [1, 2, 3, 4, 5]) {
      const r = CustomThreatData.safeParse(threatFromArchetype(a, tier, catalogue));
      assert.ok(r.success, `${a.id} at Tier ${tier}: ${r.error?.message}`);
    }
});

test("the suggested build, with the Agent formulas at the campaign's Tier (Sister Hospitaller, Core p.91)", () => {
  const t = threatFromArchetype(archetype("sister-hospitaller"), 2, catalogue);
  const ar = wargearList().find((w) => w.id === "sororitas-power-armour")!.armour!;
  assert.deepEqual(t.threat, ["A", "A", "A", "A"]);
  assert.equal(t.attributes.Wil, 3);
  assert.equal(t.attributes.S, 2 + ar.powered, "Strength counts Powered (X), as the sheet's total");
  assert.equal(t.wounds, 2 + 2 * 2); // T + 2 × Tier
  assert.equal(t.shock, 3 + 2); // Wil + Tier
  assert.equal(t.defence, 2 - 1); // I − 1
  assert.equal(t.resilience.value, 2 + 1 + ar.ar); // T + 1 + AR
  assert.equal(t.resolve, 3 - 1);
  assert.equal(t.conviction, 3);
  assert.equal(t.skills.list.length, 18, "all 18 Skills");
  assert.equal(t.skills.list.find((s) => s.name === "Medicae")?.dice, 3 + 3); // rank + Int
  assert.equal(t.skills.list.find((s) => s.name === "Pilot")?.dice, 2, "untrained: the Attribute alone");
  assert.ok(t.bonuses.some((b) => b.name === "Loyal Compassion"));
  assert.ok(t.abilities[0]?.weapons.some((w) => w.name === "Laspistol"));
  assert.match(t.note ?? "", /Sister Hospitaller Archetype \(Core p\.91\), Tier 2/);
});

test("no suggested build printed: the prerequisites, and the note says so (§11.209)", () => {
  const a = c.archetypes.find((x) => !x.suggested?.attributes)!;
  const t = threatFromArchetype(a, 3, catalogue);
  for (const [k, v] of Object.entries(a.attributes)) assert.ok(t.attributes[k as "T"]! >= v!, k);
  assert.match(t.note ?? "", /prerequisites/);
});

test("fixed weapons alone, in a bundle or innate; a choice is counted for the GM (review of #356)", () => {
  const weapons = (id: string) => threatFromArchetype(archetype(id), 3, catalogue).abilities[0]?.weapons ?? [];
  assert.ok(
    weapons("eversor-assassin").some((w) => w.name === "Executioner Pistol (Bolt)"),
    "a bundle",
  );
  assert.ok(
    weapons("mandrake").some((w) => w.name === "Baleblast"),
    "an innate weapon (Inheritance of Embers p.41)",
  );
  assert.match(threatFromArchetype(archetype("wraithblade"), 3, catalogue).note ?? "", /1 Wargear choice left/);
  const counted = c.archetypes.flatMap((a) => threatFromArchetype(a, 3, catalogue).abilities[0]?.weapons ?? []);
  assert.ok(
    counted.some((w) => (w.count ?? 1) > 1),
    "an item's printed quantity",
  );
});

test("bonuses held in a rule's grants count: Wraithbone Form's +5 AR (Wraithblade, Apocrypha p.208)", () => {
  const t = threatFromArchetype(archetype("wraithblade"), 3, catalogue);
  assert.equal(t.resilience.value, 7 + 1 + 5); // T + 1 + AR, with no armour worn
});

test("an NPC's ARCHETYPE stat source answers to one threat id, as a book block cited to the Archetype's page", () => {
  const a = archetype("sister-hospitaller");
  const t = archetypeThreat(a, 2, catalogue);
  assert.equal(npcThreatId({ kind: "archetype", archetypeId: a.id }), t.id);
  assert.equal(npcThreatId({ kind: "bestiary", threatId: "ork-boy" }), "ork-boy");
  assert.equal(npcThreatId({ kind: "none" }), null);
  assert.deepEqual([t.source, t.page], ["core", 91]);
  assert.ok(Threat.safeParse(t).success);
});
