import assert from "node:assert/strict";
import { test } from "node:test";
import { CampaignExport, threatCite, threatFromArchetype } from "@wg/shared";
import { creationCatalogue, threats, wargearList } from "../index.ts";
import { loadEngine } from "./engine.ts";
import { buildCustomThreatPack, buildPack } from "./pack.ts";
import { buildRuleset } from "./ruleset.ts";

// The draft helper lives in the web app; this repo's test reads it from there.
import { cloneDraft, draftOf } from "../../../apps/web/components/ui/threat-builder/constants.ts";

// The pack of a campaign's own Threats, from an export invented here: no name, number or text is from a real table.
const engine = await loadEngine();
const skip = engine === null ? "InconsisTable is not checked out beside this repo" : false;

const block = {
  source: "custom",
  page: 1,
  faction: "heretic",
  keywords: ["HERETIC", "SCRAPWORKS"],
  attributes: { S: 3, T: 3, A: 3, I: 3, Wil: 2, Int: 1, Fel: 1 },
  resilience: { value: 4 },
  defence: 2,
  wounds: 1,
  shock: 2,
  skills: { default: 3, list: [{ name: "Awareness", dice: 4, passive: 2 }] },
  conviction: 2,
  resolve: 1,
  speed: 6,
  size: "Avg",
};
const exportOf = (customThreats: object[]) =>
  CampaignExport.parse({
    format: "auspex-campaign",
    version: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    campaign: {
      name: "The Rusted Choir!",
      tier: 2,
      glory: 0,
      ruin: 0,
      framework: "",
      patron: "",
      homebrew: false,
      nextSessionAt: null,
    },
    characters: [],
    codex: { factions: [], adventures: [], locations: [], npcs: [], handouts: [], sessions: [], customThreats },
    images: [],
  });
const exported = exportOf([
  {
    ...block,
    id: "custom-scrap-thrall",
    name: "Scrap Thrall",
    threat: ["T", "T", "T", "T"],
    options: [{ kind: "mob", name: "Thrall Gang", text: "Invented.", weapons: [], abilities: [] }],
  },
  {
    ...block,
    id: "custom-choir-warden",
    name: "Choir Warden",
    threat: ["E", "E", "T", "T"],
    determination: "Spend 1 Ruin to roll 2d6.",
    abilities: [
      {
        type: "ACTION",
        name: "Rust Hook",
        text: "Invented.",
        weapons: [{ name: "Rust Hook", damage: 6, ed: 1, ap: -1, range: [1], traits: ["Brutal"] }],
      },
    ],
  },
  { ...block, id: "custom-hollow-cantor", name: "Hollow Cantor", threat: ["A", "A", "E", "E"], shock: null },
]);
const { pack, leftOut } = buildCustomThreatPack(exported);
const keys = pack.entries.map((e) => e.key);

test("the pack of a campaign's own Threats passes InconsisTable's validatePack", { skip }, () => {
  const compiled = engine!.compileRuleset(buildRuleset());
  if (!compiled.ok) assert.fail(compiled.problems.map((p) => `${p.path}: ${p.message}`).join("\n"));
  for (const input of [pack, buildCustomThreatPack(exportOf([])).pack]) {
    const result = engine!.validatePack({ input, ruleset: compiled.compiled.ruleset });
    if (!result.ok) assert.fail(result.problems.map((p) => `${p.path}: ${p.message}`).join("\n"));
    assert.deepEqual(result.warnings, []);
  }
});

test("it is the GM's own: original, uncited, named after the campaign, for the Threat pack's rulesets", () => {
  assert.equal(pack.id, "the-rusted-choir-custom-threats");
  assert.equal(pack.version, "0.1.4");
  assert.ok(pack.name.endsWith(": own threats") && pack.name.length <= 80);
  assert.equal(pack.license, "original");
  assert.deepEqual(pack.ruleset, buildPack().pack.ruleset);
  for (const e of pack.entries) assert.equal(e.cite, undefined, e.key);
  assert.equal(
    buildCustomThreatPack({ ...exported, campaign: { ...exported.campaign, name: "x".repeat(100) } }).pack.id.length,
    64,
  );
});

test("every custom id is an entry key, its weapon keyed under it, and nothing else comes in", () => {
  assert.deepEqual(keys, [
    "custom-scrap-thrall",
    "custom-choir-warden",
    "custom-choir-warden.rust-hook",
    "custom-hollow-cantor",
  ]);
  for (const k of keys) assert.ok(!threats.has(k.split(".")[0]!), `${k} is not a book Threat`);
  const warden = pack.entries.find((e) => e.key === "custom-choir-warden")!;
  assert.deepEqual(warden.body.weapons, ["custom-choir-warden.rust-hook"]);
  assert.equal(warden.body["determination.pool"], 2);
  assert.deepEqual(warden.body.abilities, ["ACTION: Rust Hook\nInvented."]);
  const thrall = pack.entries.find((e) => e.key === "custom-scrap-thrall")!;
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((n) => thrall.body[`class.t${n}`]),
    ["troop", "troop", "troop", "troop", "troop"],
  );
  assert.ok(!("stat.shock" in pack.entries.find((e) => e.key === "custom-hollow-cantor")!.body));
  assert.deepEqual(
    leftOut.map((l) => `${l.id}: ${l.reason}`),
    ["custom-hollow-cantor: null value: stat.shock"],
  );
  // A Mob option comes by name, and the GM's text after it (#325).
  assert.deepEqual(thrall.body.mobOptions, ["Thrall Gang\nInvented."]);
});

// ── the GM's own text (rules-flow §11.217) ──

const rulesets = [buildRuleset(), buildRuleset({ builder: "ledger" })];
const textOf = (text: string, extra: object = {}) => {
  const out = buildCustomThreatPack(
    exportOf([
      {
        ...block,
        id: "custom-text",
        name: "Text",
        threat: ["A", "A", "A", "A"],
        bonuses: [{ name: "Own", text }],
        ...extra,
      },
    ]),
  );
  return { ...out, bonuses: out.pack.entries[0]!.body.bonuses as string[] };
};

test("both rulesets carry the parts and lines options, and the custom pack validates with `own`", { skip }, () => {
  for (const manifest of rulesets) {
    const compiled = engine!.compileRuleset(manifest);
    if (!compiled.ok) assert.fail(compiled.problems.map((p) => `${p.path}: ${p.message}`).join("\n"));
    const fields = manifest.entities.find((e) => e.id === "threat")!.fields as Record<string, Record<string, unknown>>;
    for (const f of ["weapons", "variantWeapons", "mobWeapons"]) assert.equal(fields[f]!.parts, "weapon", f);
    for (const f of ["abilities", "bonuses", "options", "mobAbilities", "mobOptions"])
      assert.equal(fields[f]!.lines, true, f);
    // What a Threat can do is read on its sheet in a fight, text and all.
    const threat = manifest.layout.threat as { sections: { id: string; show: unknown[] }[] };
    assert.deepEqual(
      threat.sections.find((x) => x.id === "abilities")?.show,
      Object.keys(fields).filter((f) => fields[f]!.lines === true),
    );
    assert.equal(pack.own, true);
    const result = engine!.validatePack({ input: pack, ruleset: compiled.compiled.ruleset });
    if (!result.ok) assert.fail(result.problems.map((p) => `${p.path}: ${p.message}`).join("\n"));
  }
  assert.deepEqual([rulesets[0]!.version, rulesets[1]!.version], ["0.1.28", "0.2.29"]);
  assert.equal(buildPack().pack.own, undefined);
});

test("a GM's text survives as name and text; an unnamed ability takes its type or Ability", () => {
  assert.deepEqual(textOf("Hums a tune only rust can hear.\nIt never stops.").bonuses, [
    "Own\nHums a tune only rust can hear.\nIt never stops.",
  ]);
  const { pack: p } = textOf("x", {
    abilities: [
      { type: "REACTION", text: "Blinks twice in the dark.", weapons: [] },
      { text: "Mutters a lullaby to the gears.", weapons: [] },
    ],
  });
  assert.deepEqual(p.entries[0]!.body.abilities, [
    "REACTION\nBlinks twice in the dark.",
    "Ability\nMutters a lullaby to the gears.",
  ]);
});

// A text of this repo's data is never carried, so a clone of any Threat comes by names alone.
test("a clone of every book Threat carries no text at all", () => {
  let items = 0;
  let left = 0;
  for (const t of threats.values()) {
    const draft = cloneDraft(t, threatCite(t));
    assert.equal(draftOf(t).name, t.name);
    const { pack: p, leftOut: lo } = buildCustomThreatPack(
      exportOf([{ ...draft, id: "custom-clone", source: "custom", page: 1 }]),
    );
    const body = p.entries[0]!.body;
    for (const f of ["abilities", "bonuses", "options", "mobAbilities", "mobOptions"])
      for (const line of body[f] as string[]) {
        items++;
        assert.ok(!line.includes("\n"), `${t.id} ${f}: ${line.slice(0, 20)}`);
      }
    left += lo.filter((l) => l.reason.startsWith("text left out")).length;
  }
  assert.ok(items > 1000 && left > 1000, `${items} items, ${left} texts left out`);
  console.log(JSON.stringify({ cloned: threats.size, items, textsLeftOut: left }));
});

test("a Threat made from every Archetype carries no text of the book's", () => {
  const catalogue = { ...creationCatalogue(), wargear: wargearList() };
  let n = 0;
  for (const a of catalogue.archetypes) {
    const draft = threatFromArchetype(a, 2, catalogue);
    const { pack: p } = buildCustomThreatPack(exportOf([{ ...draft, id: "custom-arch", source: "custom", page: 1 }]));
    for (const line of p.entries[0]!.body.bonuses as string[])
      assert.ok(!line.includes("\n"), `${a.id}: ${line.slice(0, 20)}`);
    n++;
  }
  assert.ok(n > 50);
  console.log(JSON.stringify({ archetypes: n }));
});

test("a text partly the book's keeps only the GM's sentences, counted without printing the text", () => {
  const book = [...threats.values()]
    .flatMap((t) => t.bonuses.map((b) => b.text))
    .find((x) => x.trim().split(/\s+/).length >= 6)!;
  const mine = "My own sentence about brass teeth.";
  const { bonuses, leftOut: lo } = textOf(`${book} ${mine}`);
  assert.deepEqual(bonuses, [`Own\n${mine}`]);
  assert.deepEqual(
    lo.map((l) => l.reason),
    ["text left out in part: some sentences are the book's"],
  );
  assert.ok(!JSON.stringify(lo).includes(mine));
});

test("an over-long text is cut at a word and counted; a body over 16 KB drops the longest texts", () => {
  const long = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
  const cut = textOf(long);
  const line = cut.bonuses[0]!;
  assert.ok(line.length <= 1000 && line.endsWith("…") && line.startsWith("Own\nword0 word1"));
  assert.ok(!line.slice(0, -1).endsWith("wor"), "cut at a word");
  assert.ok(cut.leftOut.some((l) => l.reason.startsWith("text cut")));
  // Multi-byte text: the export's own cap counts characters, the body's counts bytes.
  const many = {
    bonuses: Array.from({ length: 15 }, (_, i) => ({ name: `Own ${i}`, text: `${"語語語 ".repeat(200)}${i}` })),
  };
  const { pack: p, leftOut: lo } = textOf("x", many);
  const body = p.entries[0]!.body;
  assert.ok(Buffer.byteLength(JSON.stringify(body)) <= 16 * 1024);
  assert.ok((body.bonuses as string[]).every((l) => l.startsWith("Own ")));
  assert.ok(
    (body.bonuses as string[]).some((l) => !l.includes("\n")),
    "a name stands alone",
  );
  assert.ok(lo.some((l) => l.reason === "text dropped to fit the entry's 16 KB"));
});
