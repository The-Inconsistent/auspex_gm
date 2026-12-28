import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  BLIGHTED_SOUL,
  CampaignExport,
  citeLine,
  CharacterStats,
  findMutation,
  sheetMutation,
  threatCite,
  type CharacterBuildInput,
} from "@wg/shared";
import { factionPresetList, hazards, mutationTables, npcPresetList, placeList, wargear } from "../index.ts";
import { remapApproval } from "./build-catalogue.ts";
import { buildParams } from "./build-params.ts";
import { buildCreationPacks, CATALOGUE_PACKS } from "./creation-packs.ts";
import { loadCoreSchema, loadEngine } from "./engine.ts";
import { buildCodexPack, testOf } from "./codex-packs.ts";
import { ARCHETYPE_PACK, buildArchetypePack, buildCustomThreatPack, buildPack } from "./pack.ts";
import { buildRoomDocument, CAPS, PortExport, Refusal, relicWords, RELIC_POWER_MAX } from "./room.ts";
import { buildRuleset } from "./ruleset.ts";
import { buildWorld, HANDOUT_DEFAULT_HEADER } from "./world.ts";

// The room converter on an export invented here: every name and text is made up; the sheets and builds are the repo's
// own pregens. Checked against InconsisTable's RoomDocument when its checkout has one, else those tests skip.
const core = await loadCoreSchema();
const engine = await loadEngine();
const noDocument =
  core === null
    ? "InconsisTable is not checked out beside this repo"
    : !core.RoomDocument && "this InconsisTable checkout has no room document yet";
// Session dates, a status, stacks and the Ascension bookkeeping came with InconsisTable's #232.
const noDates =
  noDocument || (!core!.RoomExportReport && "this InconsisTable checkout's room document has no dates yet");
// A GM approval moves with the creation pack's wording, which only the platform's ledger builder gives.
const reworded =
  engine?.BuildParams && engine.buildSchemas
    ? buildCreationPacks(engine.buildSchemas(engine.BuildParams.parse(buildParams()))).port.reworded
    : [];

const pregen = (file: string) =>
  JSON.parse(readFileSync(new URL(`../fixtures/pregens/${file}`, import.meta.url), "utf8")) as {
    build: CharacterBuildInput;
    stats: unknown;
  };
const [sergeant, marksman, disruptor] = [
  pregen("01-watch-sergeant.json"),
  pregen("04-marksman.json"),
  pregen("02-disruptor.json"),
];

// An approval of a requirement the creation pack rewords, which has to move to the port's path (when the platform's
// builder is here to say which are reworded).
const moved = reworded[0] ? [`archetype/requires/${reworded[0].auspex}`.slice(0, 200)] : [];

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;
const ID = {
  ash: id(1),
  bel: id(2),
  cog: id(3),
  choir: id(10),
  rell: id(11),
  quill: id(12),
  herald: id(13),
  hive: id(14),
  vault: id(15),
  notice: id(16),
  intercept: id(17),
  scrap: id(18),
  key: id(19),
  bell: id(20),
  adventure: id(21),
  bells: id(22),
  descent: id(23),
  wire: id(24),
  fall: id(25),
  picture: id(30),
  session: id(40),
  running: id(41),
  medic: id(42),
  nowhere: id(99),
} as const;
const threatPack = buildPack().pack;
const BOOK_THREAT = threatPack.entries.find((e) => e.type === "threat")!.key;
const BOOK_HAZARD = [...hazards.keys()][0]!;
const WARGEAR = [...wargear.keys()][0]!;
const LONG_PURPOSE = "Hear which of the bells is cracked before the choir notices the Agents in the gallery above";
const LONG_EXIT = "Back up the stairs to the bell gallery, if anyone is still standing after the vault gives way";

const character = (over: Record<string, unknown>) => ({
  builtAt: null,
  wounds: 0,
  shock: 0,
  wrath: 2,
  traumatic: 0,
  annihilated: false,
  xp: 0,
  conditions: [],
  detail: {},
  objectives: [],
  overrides: {},
  ...over,
});

// An upgrade that changes an armour's rating (Core pp.227-228).
const ARMOUR_UPGRADE = [...wargear.values()].find((w) => w.upgrade?.mods.some((m) => m.kind === "ar"))!.id;

const VISIONS = findMutation(mutationTables(), "visions")!;

const exported = PortExport.parse({
  format: "auspex-campaign",
  version: 1,
  exportedAt: "2026-01-08T00:00:00.000Z",
  campaign: {
    name: "The Silent Choir",
    tier: 3,
    glory: 2,
    ruin: 1,
    framework: "Hunt the choir",
    patron: "",
    kind: ["grim"],
    limits: ["No spiders"],
    homebrew: true,
    nextSessionAt: "2026-12-01T18:00:00.000Z",
    nextSessionPlace: "Upstairs",
  },
  characters: [
    character({
      id: ID.ash,
      name: "Ash Vey",
      build: sergeant.build,
      builtAt: 1,
      stats: {
        ...CharacterStats.parse(sergeant.stats),
        mutations: [
          sheetMutation(findMutation(mutationTables(), BLIGHTED_SOUL)!),
          // A row of a Mutation's own d6 table, held under its parent's id with both names (sheetMutation).
          sheetMutation(
            VISIONS,
            VISIONS.sub!.rows.find((r) => r.id === "visions-true-divination"),
          ),
        ],
        // An upgrade fitted in play to the armour the build gives.
        armour: { ...CharacterStats.parse(sergeant.stats).armour, fitted: [ARMOUR_UPGRADE] },
        wealth: 5,
        ammo: { Bolt: 2, "Kraken Bolt": 1 },
        requisitioned: { ammo: ID.session },
      },
      wounds: 3,
      shock: 1,
      wrath: 1,
      traumatic: 1,
      xp: 12,
      conditions: ["Bleeding", "Hindered (2)", "Pinned (2)", "Glowing"],
      // Awards to this Agent alone (§11.210): one in each session, and one made before the first.
      xpAwards: [
        { amount: 3, reason: "Held the stair", session: 1, at: "2026-01-01T21:00:00.000Z" },
        { amount: 1, session: 2, at: "2026-01-07T20:00:00.000Z" },
        { amount: 2, reason: "Read the oath", session: null, at: "2025-12-30T10:00:00.000Z" },
      ],
      // The file's Ascension bookkeeping, which CampaignExport does not parse.
      xpAtAscension: 8,
      ascensionPackageWaived: true,
      detail: { appearance: "Tall.", personality: "Grim.", portrait: "p1" },
      overrides: { defence: 3 },
      objectives: [
        { text: "Find the vox key", adventureId: ID.adventure, beatId: ID.bells },
        { text: "Keep the oath", done: true, rolled: true },
        { text: "Mind the stair", adventureId: ID.nowhere },
      ],
    }),
    character({
      id: ID.bel,
      name: "Bel Ostra",
      build: { ...marksman.build, gm: { ...marksman.build.gm, approved: [...marksman.build.gm!.approved!, ...moved] } },
      stats: { ...(marksman.stats as object), ammo: {} },
    }),
    character({
      id: ID.cog,
      name: "Cog",
      build: null,
      // A hand-made sheet's weapon with an upgrade fitted in play: no build line to fit it to.
      stats: (() => {
        const st = CharacterStats.parse(disruptor.stats);
        return {
          ...st,
          ammo: {},
          weapons: st.weapons.map((w, j) => (j === 0 ? { ...w, fitted: ["red-dot-sight"] } : w)),
        };
      })(),
      annihilated: true,
    }),
  ],
  codex: {
    factions: [
      {
        id: ID.choir,
        name: "The Brass Choir",
        keywords: ["CHOIR", "BRASS"],
        stance: "rival",
        notes: "Sings for @[npc:" + ID.rell + "].",
        secrets: "Owes @[location:" + ID.hive + "].",
      },
    ],
    locations: [
      {
        id: ID.hive,
        name: "Rust Hive",
        description: "Scrap and steam.",
        hazards: "Falling scrap",
        hazardList: [
          { id: ID.fall, kind: "book", hazardId: BOOK_HAZARD, variant: "Moderate" },
          {
            id: ID.wire,
            kind: "custom",
            name: "Live wire",
            effect: "It bites.",
            tests: [{ kind: "attribute", attribute: "A", dn: 3, purpose: "Step over it" }],
          },
        ],
        revealed: true,
      },
      {
        id: ID.vault,
        name: "Lower Vault",
        parentId: ID.hive,
        description: "Dark under @[location:" + ID.hive + "].",
        gmNotes: "See @[scene:" + ID.descent + "].",
      },
    ],
    npcs: [
      {
        id: ID.rell,
        name: "Deacon Rell",
        factionId: ID.choir,
        role: "Cantor",
        description: "Hums. Holds @[handout:" + ID.notice + "].",
        gmNotes: "Sworn to @[faction:" + ID.choir + "].",
        secrets: "He cracked the bell.",
        attitude: "hostile",
        statSource: { kind: "bestiary", threatId: BOOK_THREAT },
        revealed: true,
        imageId: ID.picture,
        imageRevealed: true,
        // Given to Ash (GIVE, §11.208).
        fightsAs: "follower",
        followsId: ID.ash,
      },
      {
        id: ID.quill,
        name: "Old Quill",
        statSource: { kind: "quick", tier: 2, specialty: { skill: "Awareness", dice: 6 } },
      },
      {
        id: ID.herald,
        name: "Scrap Herald",
        attitude: "friendly",
        factionId: ID.nowhere,
        statSource: { kind: "bestiary", threatId: "custom-scrap-thrall" },
        fightsAs: "ally",
      },
      // Built from an Archetype (§11.209), and given to an Agent the file does not hold.
      {
        id: ID.medic,
        name: "Field Medic",
        statSource: { kind: "archetype", archetypeId: "sister-hospitaller" },
        followsId: ID.nowhere,
      },
    ],
    handouts: [
      { id: ID.notice, title: "Notice", body: "Silence at dusk.", style: "decree", revealed: true, revealedAt: null },
      {
        id: ID.intercept,
        title: "Intercept",
        body: "Bring @[item:" + ID.key + "].",
        style: "vox",
        header: "INTERCEPT 7",
        revealed: true,
        audience: [ID.ash],
        revealedAt: "2026-01-02T00:00:00.000Z",
      },
      // Shown once and sealed again: its reveal time has no place.
      { id: ID.scrap, title: "Scrap note", style: "plain", revealedAt: "2026-01-01T00:00:00.000Z" },
    ],
    items: [
      {
        id: ID.key,
        name: "Rusted Key",
        wargearId: WARGEAR,
        description: "Cold iron.",
        locationId: ID.vault,
        mods: [{ kind: "damage", delta: 1 }],
        givenTo: null,
      },
      { id: ID.bell, name: "Choir Bell", npcId: ID.rell, givenTo: null },
      { id: id(26), name: "Spare Bell", description: "Small.", givenTo: ID.bel },
    ],
    adventures: [
      {
        id: ID.adventure,
        title: "The Silent Choir",
        premise: "Stop @[npc:" + ID.rell + "].",
        status: "running",
        shown: true,
        brief: "Stop the song.",
        beats: [
          {
            id: ID.descent,
            order: 1,
            adventureId: ID.adventure,
            title: "The Descent",
            type: "investigation",
            goal: "Find the key",
            outcome: "Found it",
            locationId: ID.vault,
            exits: [{ label: LONG_EXIT, beatId: ID.bells }],
            tests: [{ kind: "attribute", attribute: "Int", dn: 4, purpose: "Read the lock" }],
          },
          {
            id: ID.bells,
            order: 0,
            adventureId: ID.adventure,
            title: "The Bells",
            type: "combat",
            goal: "Outlast @[npc:" + ID.rell + "]",
            status: "active",
            readAloud: "Bells ring. @[item:" + ID.key + "] glints.",
            gmNotes: "Keep it short.",
            locationId: ID.hive,
            npcIds: [ID.rell],
            handoutIds: [ID.notice],
            itemIds: [ID.key],
            encounter: [
              {
                threatId: BOOK_THREAT,
                count: 3,
                marker: "red",
                label: "Choir Guards",
                visibility: "stats",
                scale: true,
                profiles: ["heretical-strength", "enemy-within"],
              },
              { threatId: "custom-scrap-thrall", count: 6, asMob: true },
            ],
            tests: [
              {
                kind: "skill",
                skill: "Awareness",
                dn: 3,
                who: "each",
                purpose: "Spot the bells",
                onSuccess: "They see it.",
                onFailure: "Ambushed.",
                shifts: ["One", "Two", "Three", "Four", "Five"],
              },
              { kind: "opposed", skill: "Deception", who: "one", purpose: "Out-sing the deacon" },
              { kind: "resolve", dn: 2, purpose: LONG_PURPOSE },
              { kind: "corruption", dn: 3, who: "each" },
            ],
            glory: [{ text: "A bold stand", amount: 2 }],
            ruin: [{ text: "A 6 on the Wrath Die", amount: 1 }],
            spends: [{ pool: "ruin", name: "Reinforcements", cost: 2, text: "Two more." }],
            exits: [
              { label: "Down to the vault", beatId: ID.descent },
              { label: "Run for it", beatId: null },
            ],
            hazards: [
              { id: ID.wire, spotted: true },
              { id: ID.nowhere, spotted: false },
            ],
            onEntry: [ID.rell, ID.notice, ID.vault],
          },
        ],
      },
    ],
    sessions: [
      {
        id: ID.session,
        number: 1,
        title: "First bell",
        startedAt: "2026-01-01T19:00:00.000Z",
        endedAt: "2026-01-01T23:00:00.000Z",
        recap: "Met @[npc:" + ID.rell + "] and @[npc:" + ID.nowhere + "].",
        notes: "Slow.",
        xp: 10,
      },
      // Still running at export.
      { id: ID.running, number: 2, startedAt: "2026-01-07T19:00:00.000Z", endedAt: null, recap: "", xp: 0 },
    ],
    customThreats: [
      {
        id: "custom-scrap-thrall",
        name: "Scrap Thrall",
        source: "custom",
        page: 1,
        faction: "heretic",
        keywords: ["HERETIC"],
        threat: ["T", "T", "T", "T"],
        attributes: { S: 3, T: 3, A: 3, I: 3, Wil: 2, Int: 1, Fel: 1 },
        resilience: { value: 4 },
        defence: 2,
        wounds: 1,
        shock: 2,
        skills: { default: 3, list: [] },
        conviction: 2,
        resolve: 1,
        speed: 6,
        size: "Avg",
      },
    ],
  },
  images: [
    { id: ID.picture, mime: "image/jpeg", base64: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("base64") },
    { broken: 1 },
  ],
});

const { document, report } = buildRoomDocument(exported, { reworded });
const entry = (entryId: string) => document.codex.find((e) => e.id === entryId)!;
const scene = entry(ID.bells);
const descent = entry(ID.descent);

test("the document passes InconsisTable's RoomDocument", { skip: noDates }, () => {
  const parsed = core!.RoomDocument!.safeParse(document);
  if (!parsed.success)
    assert.fail(parsed.error.issues.map((i) => `${i.path.map(String).join(".")}: ${i.message}`).join("\n"));
});

test("the converter's caps are the platform's", { skip: noDocument }, () => {
  const limits = core!.ROOM_LIMITS!;
  assert.equal(CAPS.imageBase64, limits.imageBase64);
  assert.equal(CAPS.images, limits.images);
  assert.equal(CAPS.lines, core!.MAX_PREP_LINES);
  assert.equal(CAPS.outcomes, core!.MAX_TEST_OUTCOMES);
});

test("every reference in the document names something in it", () => {
  const entries = new Set(document.codex.map((e) => e.id));
  const actors = new Set(document.actors.map((a) => a.id));
  const images = new Set(document.images.map((p) => p.id));
  const linkFields = ["faction", "location", "holder"];
  for (const e of document.codex) {
    const named = [
      e.parentId,
      ...(e.links ?? []),
      ...(e.prep?.exits.map((l) => l.sceneId as string) ?? []),
      ...(e.prep?.reveals.map((l) => l.entryId as string) ?? []),
      ...[e.body, e.gmNotes].flatMap((t) => [...(t ?? "").matchAll(/@\[[^\]\n]*\]\(([^)\s]+)\)/g)].map((m) => m[1])),
      ...linkFields.map((f) => e.fields?.[f] as string | undefined),
    ];
    for (const n of named) if (n !== undefined) assert.ok(entries.has(n), `${e.title}: ${n}`);
    for (const a of e.audience ?? []) assert.ok(actors.has(a), `${e.title}: reader ${a}`);
    if (e.imageId) assert.ok(images.has(e.imageId), e.title);
  }
  for (const s of document.sessions)
    for (const m of (s.recap ?? "").matchAll(/@\[[^\]\n]*\]\(([^)\s]+)\)/g)) assert.ok(entries.has(m[1]!));
});

test("the room: name, next session, Tier, pools, and the versions it expects", () => {
  assert.deepEqual(document.room, {
    name: "The Silent Choir",
    nextSessionAt: "2026-12-01T18:00:00.000Z",
    nextSessionPlace: "Upstairs",
    // What to leave out is the room's safety lines (the owner's decision 2 of 2026-11-26); the X-Card stays on, as a
    // new room's is.
    safety: { lines: ["No spiders"], veils: [], xCard: true },
  });
  // The premise is a lore entry every seat reads, with the kind of game and the Framework.
  const premise = document.codex.find((e) => e.kind === "lore")!;
  assert.deepEqual(
    [premise.title, premise.visibility, premise.fields],
    ["Premise", "party", { kindOfGame: ["grim"], framework: "Hunt the choir" }],
  );
  assert.deepEqual(document.campaignFields, { tier: 3, homebrew: true });
  assert.deepEqual(document.pools, { glory: 2, ruin: 1 });
  const ledger = buildRuleset({ builder: "ledger" });
  const world = buildWorld();
  assert.deepEqual(document.expects, {
    ruleset: { slug: "wrath-and-glory", version: ledger.version },
    packs: [
      CATALOGUE_PACKS.creation,
      CATALOGUE_PACKS.wargear,
      CATALOGUE_PACKS.homebrew,
      { slug: threatPack.id, version: threatPack.version },
      ARCHETYPE_PACK,
      { slug: "wrath-and-glory-mutations", version: "0.1.1" },
      { slug: "wrath-and-glory-codex", version: "0.1.4" },
      { slug: buildCustomThreatPack(exported).pack.id, version: "0.1.4" },
    ].map(({ slug, version }) => ({ slug, version })),
    world: { slug: world.id, version: world.version },
  });
  // A campaign allowing no homebrew expects the official packs alone (#325, rules-flow §11.198).
  const official = buildRoomDocument(
    { ...exported, campaign: { ...exported.campaign, homebrew: false } },
    { reworded },
  );
  assert.ok(!official.document.expects.packs.some((p) => p.slug === CATALOGUE_PACKS.homebrew.slug));
  assert.equal(official.document.campaignFields.homebrew, false); // and the builder keeps to the official books (§11.221)
  // Each session with its dates and award (InconsisTable's house decision #181); one still running at export comes
  // back ended then, with no award (#182), and none is abandoned (rules-flow §11.202).
  assert.deepEqual(document.sessions, [
    {
      title: "First bell",
      recap: `Met @[Deacon Rell](${ID.rell}) and @[npc:${ID.nowhere}].`,
      notes: "Slow.",
      startedAt: "2026-01-01T19:00:00.000Z",
      endedAt: "2026-01-01T23:00:00.000Z",
      award: 10,
    },
    { startedAt: "2026-01-07T19:00:00.000Z", endedAt: "2026-01-08T00:00:00.000Z" },
  ]);
  assert.deepEqual(
    document.images.map((p) => p.id),
    [ID.picture],
  );
});

test("characters: a build with the fields it does not write, a hand-made sheet, resources and Conditions", () => {
  const [ash, bel, cog] = document.actors;
  assert.equal(ash!.entityType, undefined);
  assert.deepEqual(JSON.parse(ash!.build!).archetypeId, sergeant.build.archetypeId);
  assert.deepEqual(ash!.fields, {
    name: "Ash Vey",
    xp: 12,
    "detail.appearance": "Tall.",
    "detail.personality": "Grim.",
    traumatic: 1,
    // The GM's override of Defence, in its override field (house decision #96).
    "override.defence": 3,
    mutations: [BLIGHTED_SOUL, "visions-true-divination"],
  });
  assert.deepEqual(ash!.resources, { wrath: 1, wealth: 5, corruption: 0, wounds: 3, shock: 1, ammoBolt: 2 });
  // A rated Condition with its stacks (house decision #181); Pinned does not stack, so its count is reported.
  assert.deepEqual(ash!.conditions, ["bleeding", { id: "hindered", stacks: 2 }, "pinned"]);
  assert.deepEqual([ash!.xpAtAscension, ash!.packageWaived], [8, true]);
  // The defaults are left out, and no status is written: Annihilated is the field, not the platform's `dead` (§11.202).
  assert.deepEqual([bel!.xpAtAscension, bel!.packageWaived, "status" in bel!], [undefined, undefined, false]);
  // The marksman's GM approval stays; one of a reworded requirement moves to the port's wording.
  const approved = (JSON.parse(bel!.build!) as { gm: { approved: string[] } }).gm.approved;
  assert.deepEqual(approved, [
    ...marksman.build.gm!.approved!,
    ...(reworded[0] ? [`archetype/requires/${reworded[0].port}`.slice(0, 200)] : []),
  ]);
  const stats = CharacterStats.parse(disruptor.stats);
  assert.equal(cog!.build, undefined);
  assert.equal(cog!.entityType, "agent");
  assert.equal(cog!.fields!["attr.wil"], stats.attributes.Wil);
  assert.equal(cog!.fields!.species, stats.species);
  assert.equal(cog!.fields!.annihilated, true);
  assert.ok(!("status" in cog!));
});

test("objectives: one quest each, read by that character alone, its story as a mention in the GM notes", () => {
  const quests = document.codex.filter((e) => e.kind === "quest");
  assert.deepEqual(
    quests.map((q) => [q.title, q.status, q.visibility, q.audienceMode, q.audience]),
    [
      ["Find the vox key", "open", "party", "listed", [ID.ash]],
      ["Keep the oath", "done", "party", "listed", [ID.ash]],
      ["Mind the stair", "open", "party", "listed", [ID.ash]],
    ],
  );
  assert.equal(quests[0]!.gmNotes, `Story: @[The Bells](${ID.bells})`);
  assert.equal(quests[1]!.gmNotes, "Rolled for the session on the Faction's table");
  assert.equal(new Set(quests.map((q) => q.id)).size, 3);
  assert.equal(buildRoomDocument(exported, { reworded }).document.codex.at(-1)!.id, quests[2]!.id, "the same ids");
});

test("an objective longer than a title is cut at a word there, and its whole text is the quest's body", () => {
  const long = structuredClone(exported);
  const text = `${"Hold the line at the stair ".repeat(9)}until dawn.`.trim();
  long.characters[0]!.objectives[2]!.text = text;
  const out = buildRoomDocument(long, { reworded });
  const quest = out.document.codex.filter((e) => e.kind === "quest")[2]!;
  assert.ok(quest.title.length <= CAPS.title, `${quest.title.length} characters`);
  assert.ok(text.startsWith(quest.title.slice(0, -1)), "cut at a word, not inside one");
  assert.equal(text[quest.title.length - 1], " ", "the cut falls on a space");
  assert.equal(quest.body, text);
  assert.ok(out.report.some((r) => r.path === "characters.0.objectives.2.text" && r.to === "as written"));
});

test("factions, NPCs, places, handouts and items", () => {
  assert.deepEqual(entry(ID.choir), {
    id: ID.choir,
    kind: "faction",
    title: "The Brass Choir",
    body: `Sings for @[Deacon Rell](${ID.rell}).`,
    gmNotes: `Owes @[Rust Hive](${ID.hive}).`,
    fields: { stance: "rival", keywords: ["CHOIR", "BRASS"] },
  });
  const rell = entry(ID.rell);
  assert.deepEqual(rell.fields, {
    attitude: "hostile",
    fightsAs: "follower",
    role: "Cantor",
    stats: BOOK_THREAT,
    faction: ID.choir,
  });
  assert.equal(rell.follows, ID.ash);
  assert.equal(rell.gmNotes, `Sworn to @[The Brass Choir](${ID.choir}).\n\nSecrets: He cracked the bell.`);
  assert.deepEqual([rell.visibility, rell.imageId, rell.imageRevealed], ["party", ID.picture, true]);
  // A Quick NPC names its Tier's row, with the specialty (p.326, §11.197); neutral is left unset.
  const quill = entry(ID.quill);
  assert.deepEqual(quill.fields, { quick: "quick.t2", specialty: "awareness", specialtyDice: 6 });
  assert.equal(quill.gmNotes, undefined);
  assert.equal(quill.visibility, undefined);
  assert.deepEqual(entry(ID.herald).fields, { attitude: "friendly", fightsAs: "ally", stats: "custom-scrap-thrall" });
  // A Threat by default writes no FIGHTS AS; an Archetype's is its NPC of the Archetype pack (§11.218); a GIVE to an Agent the
  // file lacks is reported.
  const medic = entry(ID.medic);
  assert.deepEqual([medic.fields, medic.follows], [{ stats: "archetype-sister-hospitaller" }, undefined]);
  assert.equal(medic.gmNotes, undefined);
  assert.ok(buildArchetypePack().pack.entries.some((e) => e.key === medic.fields!.stats));
  assert.equal(entry(ID.quill).follows, undefined);

  const hive = entry(ID.hive);
  // The place's hazards as rows (house decision #89): a book one from its hazard entry, a hand-made one by its words.
  const book = buildCodexPack().entries.find((e) => e.key === BOOK_HAZARD)!;
  const first = hazards.get(BOOK_HAZARD)!.tests[0];
  const bookTest =
    first && testOf({ kind: first.kind, skill: first.skills[0], attribute: first.attribute, dn: first.dn });
  assert.deepEqual(hive.fields, {
    hazards: "Falling scrap",
    hazardRows: [
      {
        id: ID.fall,
        from: { entity: "hazard", key: BOOK_HAZARD, cite: book.cite },
        values: {
          name: `${hazards.get(BOOK_HAZARD)!.name} (Moderate)`,
          ...(bookTest && { test: bookTest }),
          ...(book.body.summary && { effect: book.body.summary }),
        },
      },
      {
        id: ID.wire,
        values: {
          name: "Live wire",
          test: { testId: "attribute", inputs: { attribute: "a", dn: 3 } },
          effect: "It bites.",
        },
      },
    ],
  });
  assert.equal(hive.visibility, "party");
  assert.equal(hive.gmNotes, undefined);
  const vault = entry(ID.vault);
  assert.equal(vault.parentId, ID.hive);
  assert.equal(vault.gmNotes, `See @[The Descent](${ID.descent}).`);

  const notice = entry(ID.notice);
  assert.deepEqual(
    [notice.layout, notice.header, notice.visibility, notice.audienceMode],
    ["proclamation", HANDOUT_DEFAULT_HEADER.decree, "party", undefined],
  );
  const intercept = entry(ID.intercept);
  assert.deepEqual(
    [intercept.layout, intercept.header, intercept.audienceMode, intercept.audience],
    ["transcript", "INTERCEPT 7", "listed", [ID.ash]],
  );
  // The reveal time travels with a shown handout (house decision #86); a handout shown with no time has none.
  assert.equal(intercept.revealedAt, "2026-01-02T00:00:00.000Z");
  assert.equal(notice.revealedAt, undefined);
  const scrap = entry(ID.scrap);
  assert.deepEqual(
    [scrap.layout, scrap.header, scrap.visibility, scrap.revealedAt],
    ["plain", undefined, undefined, undefined],
  );

  // The catalogue entry is the ref GIVE reads (house decision #95); a relic's Powers in a few words (§11.116).
  const key = entry(ID.key);
  assert.deepEqual(key.fields, { location: ID.vault, wargear: WARGEAR, relicPower: "Damage +1" });
  assert.equal(key.gmNotes, undefined);
  assert.deepEqual(entry(ID.bell).fields, { holder: ID.rell });
  // A given item is the holder's item row, not a listing (house decision #95).
  const given = entry(id(26));
  assert.deepEqual([given.visibility, given.audienceMode, given.audience], [undefined, undefined, undefined]);
  const [ash, bel, cog] = document.actors;
  assert.deepEqual(
    bel!.items!.map(({ id: _, ...it }) => it),
    [{ kind: "gear", name: "Spare Bell", source: "give", entryId: id(26) }],
  );
  // A write-in ammo type is a counted item by its name; the seven fixed types stay resources.
  assert.deepEqual(
    ash!.items!.map(({ id: _, ...it }) => it),
    [
      {
        kind: "upgrade",
        entry: ARMOUR_UPGRADE,
        fittedLine: `armour/${CharacterStats.parse(sergeant.stats).armour.name}`,
      },
      { kind: "ammo", name: "Kraken Bolt", quantity: 1, source: "hand" },
    ],
  );
  // A hand-made sheet's armour, weapons and gear are carried by name; a line longer than a name stays in the report.
  const disruptorStats = CharacterStats.parse(disruptor.stats);
  assert.deepEqual(
    cog!.items!.map((it) => [it.kind, it.name]),
    [
      ["armour", disruptorStats.armour.name],
      ...disruptorStats.weapons.map((w) => ["weapon", w.name]),
      ...disruptorStats.gear.filter((g) => g.length <= CAPS.itemName).map((g) => ["gear", g]),
    ],
  );
});

test("the adventure and its scenes, in order, with their fields, links and status", () => {
  assert.deepEqual(entry(ID.adventure), {
    id: ID.adventure,
    kind: "adventure",
    title: "The Silent Choir",
    gmNotes: `Stop @[Deacon Rell](${ID.rell}).`,
    fields: { status: "running", brief: "Stop the song." },
    visibility: "party",
  });
  assert.deepEqual(
    [scene, descent].map((s) => [s.parentId, s.position, s.status, s.visibility]),
    [
      [ID.adventure, 0, "active", undefined],
      [ID.adventure, 1, "planned", undefined],
    ],
  );
  assert.deepEqual(scene.fields, { type: "combat", goal: "Outlast Deacon Rell" });
  assert.deepEqual(descent.fields, { type: "investigation", goal: "Find the key", outcome: "Found it" });
  assert.equal(scene.body, `Bells ring. @[Rusted Key](${ID.key}) glints.`);
  assert.deepEqual(scene.links, [ID.hive, ID.rell, ID.notice, ID.key]);
  assert.equal(scene.gmNotes, ["Keep it short.", "Exit: Run for it"].join("\n\n"));
});

test("a scene's prepared lines: roster, Tests, pools, exits and reveals", () => {
  const prep = scene.prep!;
  assert.deepEqual(prep.roster, [
    {
      id: "roster-0",
      label: "Choir Guards",
      pack: threatPack.id,
      key: BOOK_THREAT,
      count: 3,
      visibility: "full",
      marker: "red",
      // The Threat Profiles and Scaling as the ruleset's spawn options (house decision #92).
      options: ["hereticalStrength", "enemyWithin", "scaled"],
    },
    {
      id: "roster-1",
      pack: buildCustomThreatPack(exported).pack.id,
      key: "custom-scrap-thrall",
      count: 1,
      mob: 6,
      visibility: "bar",
    },
  ]);
  // The place's hazards that apply here, a pick of its rows with Spotted on (house decision #89).
  assert.deepEqual(prep.picks, [
    { id: "pick-0", entryId: ID.hive, field: "hazardRows", rows: [{ rowId: ID.wire, on: true }] },
  ]);
  const [skill, opposed, resolve, corruption] = prep.tests;
  assert.deepEqual(skill, {
    id: "test-0",
    label: "Spot the bells",
    note: "Shift 5: Five",
    testId: "skill",
    inputs: { skill: "awareness", dn: 3, bonus: 0 },
    takers: "party",
    outcomes: [
      { label: "On success", text: "They see it." },
      { label: "On failure", text: "Ambushed." },
      { label: "Shift 1", text: "One" },
      { label: "Shift 2", text: "Two" },
      { label: "Shift 3", text: "Three" },
      { label: "Shift 4", text: "Four" },
    ],
  });
  // An Opposed Test is reported, with what both sides roll and no DN (p.170).
  assert.deepEqual(opposed, {
    id: "test-1",
    label: "Out-sing the deacon",
    testId: "opposed",
    inputs: { roll: "deception" },
    takers: "pick",
    outcomes: [],
  });
  assert.deepEqual(resolve, {
    id: "test-2",
    note: LONG_PURPOSE,
    testId: "trait",
    inputs: { trait: "resolve", dn: 2, bonus: 0 },
    takers: "pick",
    outcomes: [],
  });
  assert.deepEqual(
    [corruption!.testId, corruption!.inputs, corruption!.takers],
    ["corruption", { dn: 3, bonus: 0 }, "party"],
  );
  assert.deepEqual(
    descent.prep!.tests.map((t) => [t.testId, t.inputs, t.takers]),
    [["attribute", { attribute: "int", dn: 4, bonus: 0 }, "pick"]],
  );
  assert.deepEqual(prep.pools, [
    { id: "pool-0", pool: "glory", amount: 2, text: "A bold stand" },
    { id: "pool-1", pool: "ruin", amount: 1, text: "A 6 on the Wrath Die" },
    { id: "pool-2", label: "Reinforcements", pool: "ruin", amount: -2, text: "Two more." },
  ]);
  assert.deepEqual(prep.exits, [{ id: "exit-0", label: "Down to the vault", sceneId: ID.descent }]);
  assert.deepEqual(descent.prep!.exits, [{ id: "exit-0", label: "The Bells", note: LONG_EXIT, sceneId: ID.bells }]);
  assert.deepEqual(prep.reveals, [
    { id: "reveal-0", entryId: ID.rell },
    { id: "reveal-1", entryId: ID.notice },
  ]);
});

// A called Test is refused without every input its Test declares, a switch included. The DN is the one a scene may
// leave open: the table asks for it when the line is sent.
test("every prepared Test line carries what its Test asks for, but a DN the scene left open", () => {
  const tests = buildRuleset().tests as Record<string, { inputs: Record<string, string> }>;
  const lines = document.codex.flatMap((e) => e.prep?.tests ?? []) as {
    id: string;
    testId: string;
    inputs: Record<string, unknown>;
  }[];
  assert.ok(lines.length >= 4);
  for (const line of lines) {
    const asked = Object.entries(tests[line.testId]!.inputs).filter(([id]) => id !== "dn");
    for (const [id] of asked) assert.ok(id in line.inputs, `${line.id} (${line.testId}) lacks "${id}"`);
  }
});

test("the report counts exactly what the file has that the document holds no structure for", () => {
  const stats = CharacterStats.parse(disruptor.stats);
  // A hand-made sheet's weapons, armour and gear are carried as items; the rest has no place.
  const handMade =
    stats.talents.length +
    stats.abilities.length +
    (stats.powers?.length ?? 0) +
    (stats.weaponEffects?.length ?? 0) +
    stats.armour.traits.length +
    (stats.armour.invulnerable ? 1 : 0);
  const got = new Map<string, number>();
  for (const n of report) got.set(`${n.to}: ${n.reason}`, (got.get(`${n.to}: ${n.reason}`) ?? 0) + 1);
  const kinds = [...got.keys()].filter((k) => k.startsWith("left out: a hand-made sheet's"));
  assert.equal(
    kinds.reduce((n, k) => n + got.get(k)!, 0),
    handMade,
  );
  for (const k of kinds) got.delete(k);
  assert.deepEqual(Object.fromEntries([...got].sort()), {
    "as text: a mention outside a body or GM notes, written as its title": 1,
    "as written: a mention of an entry not in the file": 1,
    "gm notes: a Test's outcome past the platform's six": 1,
    "gm notes: an NPC's secrets": 1,
    "gm notes: an exit to no scene": 1,
    "gm notes: an exit's words over 80 characters, as its note": 1,
    "gm notes: an objective rolled for the session": 1,
    "gm notes: an objective's story link": 1,
    "left out: a Condition the ruleset does not have": 1,
    "left out: a stack count on a Condition that does not stack": 1,
    "left out: a Mutation's printed row: its key is kept": 2,
    "left out: a hand-made line longer than an item's name": stats.gear.filter((g) => g.length > CAPS.itemName).length,
    "left out: a hand-made weapon's profile: its name is carried": stats.weapons.length,
    "left out: a hazard Test's purpose": 1,
    "left out: a hazard its place no longer lists": 1,
    "left out: a link to an entry not in the file": 3,
    "left out: a picture the file could not read": 1,
    "left out: a portrait bundled with this app": 1,
    "left out: a requisition this session": 1,
    "left out: an on-entry pick the scene no longer links": 1,
    "left out: an upgrade fitted in play to a line the build does not give": 1,
    "left out: the time it was revealed": 1,
    "left out: the time the build was made": 1,
  });
});

// Every leaf of the file that says something (a non-empty text, a number other than 0, a true) is in the document or
// the custom Threat pack, or its path (or one above it) is in the report.
test("nothing of the file is lost without being in the document or the report", () => {
  const leaves: { path: string; value: string | number | true }[] = [];
  const walk = (x: unknown, path: string) => {
    if (typeof x === "string" ? x !== "" : typeof x === "number" ? x !== 0 : x === true)
      leaves.push({ path, value: x as string | number | true });
    else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) walk(v, path ? `${path}.${k}` : k);
  };
  walk(exported, "");
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const haystack = squash(JSON.stringify([document, buildCustomThreatPack(exported).pack]));
  // The words this app stores that the document says in the platform's.
  const SAID: Record<string, string> = {
    bars: "bar",
    stats: "full",
    each: "party",
    one: "pick",
    decree: "proclamation",
    vox: "transcript",
  };
  const built = new Set(exported.characters.flatMap((ch, i) => (ch.build ? [`characters.${i}.stats.`] : [])));
  const reported = (path: string) => report.some((n) => path === n.path || path.startsWith(`${n.path}.`));
  const TRUE: [RegExp, (path: string) => boolean][] = [
    [/\.(revealed|shown)$/, (p) => document.codex.some((e) => e.visibility === "party" && p.includes("codex."))],
    [/\.imageRevealed$/, () => document.codex.some((e) => e.imageRevealed)],
    [/\.asMob$/, () => scene.prep!.roster.some((l) => l.mob)],
    [/\.done$/, () => document.codex.some((e) => e.kind === "quest" && e.status === "done")],
    [/\.annihilated$/, () => document.actors.some((a) => a.fields?.annihilated === true)],
    [/\.ascensionPackageWaived$/, () => document.actors.some((a) => a.packageWaived)],
    // The homebrew books' pack is expected (#325).
    [/^campaign\.homebrew$/, () => document.expects.packs.some((p) => p.slug === CATALOGUE_PACKS.homebrew.slug)],
    [
      /\.spotted$/,
      () => (scene.prep!.picks as unknown as { rows: { on: boolean }[] }[]).some((l) => l.rows.some((r) => r.on)),
    ],
    [
      /\.encounter\.\d+\.scale$/,
      () => scene.prep!.roster.some((l) => (l.options as string[] | undefined)?.includes("scaled")),
    ],
  ];
  // What the document's shape says: the file's own format, which kind of stat source, Neutral as no attitude, and a
  // session's id (a room's sessions are in order and have none).
  const SHAPE = [/^(format|version)$/, /\.statSource\.kind$/, /\.hazardList\.\d+\.kind$/, /^codex\.sessions\.\d+\.id$/];
  const carried = (path: string, value: string | number | true) => {
    if (SHAPE.some((re) => re.test(path)) || (path.endsWith(".attitude") && value === "neutral")) return true;
    // A built character's sheet is the build's: the build carries it, all but what changes in play.
    const live = /\.stats\.(ammo|wealth|corruption|mutations|requisitioned|armour\.fitted)/.test(path);
    if ([...built].some((b) => path.startsWith(b)) && !live) return true;
    if (value === true) return TRUE.some(([re, f]) => re.test(path) && f(path));
    if (typeof value === "number") return haystack.includes(String(value));
    if (/\.build\.gm\.approved\.\d+$/.test(path)) value = remapApproval(value, reworded, "auspex", "port");
    // A rated Condition is said as its id and its stacks.
    if (/\.conditions\.\d+$/.test(path)) value = value.replace(/ \((\d+)\)$/, " stacks $1");
    // A mention is said in the platform's form, so each part of the text around it is looked for.
    return value
      .split(/@\[[a-z]+:[0-9a-f-]{36}\]/)
      .map((part) => squash(SAID[part] ?? part))
      .every((part) => haystack.includes(part));
  };
  const lost = leaves.filter((l) => !reported(l.path) && !carried(l.path, l.value));
  assert.deepEqual(lost, []);
  assert.ok(leaves.length > 300, `${leaves.length} leaves`);
});

test("a text over the platform's cap refuses the document, with the export path", () => {
  const long = structuredClone(exported);
  long.codex.npcs[0]!.role = "x".repeat(10);
  long.codex.handouts[0]!.title = "t".repeat(CAPS.title + 1);
  assert.throws(
    () => buildRoomDocument(long, { reworded }),
    (e) => e instanceof Refusal && e.path === "codex.handouts.0.title",
  );
});

test("a scene's GM notes past this app's 5,000 come whole, and a line's words past the platform's 80 are its note", () => {
  const raw = structuredClone(exported);
  const notes = "Keep the stair. ".repeat(400).trim(); // 6,399 characters
  raw.codex.adventures[0]!.beats[1]!.gmNotes = notes;
  assert.equal(CampaignExport.safeParse(raw).success, false, "this app's own schema refuses them");
  const long = PortExport.parse(raw);
  const scene = long.codex.adventures[0]!.beats[1]!;
  const label = `${"Choir Guards on the stair ".repeat(4)}`.trim();
  const name = `${"Reinforcements from the nave ".repeat(3)}`.trim();
  scene.encounter[0]!.label = label;
  scene.spends[0]!.name = name;
  const out = buildRoomDocument(long, { reworded });
  const e = out.document.codex.find((x) => x.id === scene.id)!;
  assert.ok(e.gmNotes!.startsWith(notes), "the notes whole");
  assert.equal(e.prep!.roster[0]!.label, undefined);
  assert.equal(e.prep!.roster[0]!.note, label);
  const pool = e.prep!.pools.find((x) => x.pool === "ruin" && x.amount === -2)!;
  assert.equal(pool.label, undefined);
  assert.equal(pool.note, name);
  for (const path of ["codex.adventures.0.beats.1.encounter.0.label", "codex.adventures.0.beats.1.spends.0.name"])
    assert.ok(
      out.report.some((r) => r.path === path && r.to === "gm notes"),
      path,
    );
});

test("XP awards to one Agent travel as its records, each with the session it counts toward", () => {
  // §11.210 and InconsisTable's house decision #233: `session` is an index into the document's sessions, and one made
  // before the first counts toward none.
  assert.deepEqual(document.actors[0]!.xpAwards, [
    { amount: 3, reason: "Held the stair", session: 0, at: "2026-01-01T21:00:00.000Z" },
    { amount: 1, session: 1, at: "2026-01-07T20:00:00.000Z" },
    { amount: 2, reason: "Read the oath", at: "2025-12-30T10:00:00.000Z" },
  ]);
  assert.equal(document.actors[1]!.xpAwards, undefined);
  // An award to a session the file lacks keeps its XP record without the link; past the platform's 500 the oldest go.
  const more = structuredClone(exported);
  const award = { amount: 1, reason: "", session: 9, at: "2026-01-09T20:00:00.000Z" };
  more.characters[0]!.xpAwards = Array.from({ length: CAPS.xpAwards + 1 }, () => award);
  const out = buildRoomDocument(more, { reworded });
  assert.equal(out.document.actors[0]!.xpAwards!.length, CAPS.xpAwards);
  assert.deepEqual(out.document.actors[0]!.xpAwards![0], { amount: 1, at: award.at });
  const reported = out.report.filter((r) => r.path.startsWith("characters.0.xpAwards."));
  assert.equal(reported.filter((r) => r.reason === "an XP award past the platform's 500").length, 1);
  assert.equal(reported.filter((r) => r.reason === "an XP award's session not in the file").length, CAPS.xpAwards);
});

test("a relic's Powers in a few words, or the GM's notes when one is the GM's own or they run long", () => {
  assert.equal(
    relicWords([
      { kind: "damage", delta: 1 },
      { kind: "ap", delta: -1 },
      { kind: "range", bands: [3, 6, 9] },
      { kind: "removeTrait", traitId: "heavy" },
    ]),
    "Damage +1; AP -1; Range +3/+6/+9; no Heavy",
  );
  assert.equal(relicWords([{ kind: "gm", what: "Whatever the GM says" }]), null);
  assert.equal(relicWords([{ kind: "bonusDice", dice: 2, when: "on a charge" }]), null);
  assert.equal(
    relicWords(Array.from({ length: 12 }, () => ({ kind: "damage", delta: 1 }))),
    null,
    `over ${RELIC_POWER_MAX}`,
  );
  assert.equal(relicWords([]), null);
});

test("an entry copied from a book names the codex pack entry it was made from (#327)", () => {
  const [npc, faction, place] = [npcPresetList()[0]!, factionPresetList()[0]!, placeList()[0]!];
  const raw = JSON.parse(JSON.stringify(exported));
  raw.codex.npcs.push({ id: id(50), name: npc.name, gmNotes: `${citeLine(npc)}\n\nCopied.` });
  raw.codex.factions.push({ id: id(51), name: faction.name, notes: threatCite(faction) });
  raw.codex.locations.push({ id: id(52), name: place.name, gmNotes: threatCite(place) });
  const { document } = buildRoomDocument(PortExport.parse(raw), { reworded });
  const source = (entryId: string) => document.codex.find((e) => e.id === entryId)!.source;
  assert.deepEqual(source(id(50)), { entity: "npcPreset", key: npc.id });
  assert.deepEqual(source(id(51)), { entity: "factionPreset", key: faction.id });
  assert.deepEqual(source(id(52)), { entity: "place", key: place.id });
  // Each names an entry the codex pack the document expects serves; a hand-made one names none.
  const served = new Set(buildCodexPack().entries.map((e) => `${e.type}/${e.key}`));
  for (const e of document.codex) if (e.source) assert.ok(served.has(`${e.source.entity}/${e.source.key}`), e.id);
  assert.equal(source(ID.rell), undefined);
  assert.equal(source(ID.choir), undefined);
});
