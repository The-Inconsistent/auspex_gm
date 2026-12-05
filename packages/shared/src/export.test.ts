import { test } from "node:test";
import assert from "node:assert/strict";
import { BeatExit, CampaignExport, freshStart, sliceAdventures } from "./index.ts";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const file = CampaignExport.parse({
  format: "auspex-campaign",
  version: 1,
  exportedAt: "2026-10-01T00:00:00.000Z",
  campaign: {
    name: "Test Campaign",
    tier: 4,
    glory: 3,
    ruin: 5,
    framework: "",
    frameworkBonus: "",
    patron: "",
    homebrew: false,
  },
  characters: [
    {
      id: ID(1),
      name: "Brother Kael",
      stats: {},
      overrides: {},
      build: null,
      builtAt: null,
      wounds: 4,
      shock: 2,
      wrath: 0,
      traumatic: 1,
      annihilated: false,
      xp: 30,
      conditions: ["Bleeding"],
      detail: {},
      objectives: [
        { text: "Recover the relic", done: true },
        { text: "Recite a litany", done: false, rolled: true },
      ],
    },
  ],
  codex: {
    factions: [],
    adventures: [
      {
        id: ID(2),
        title: "The Dig",
        status: "running",
        beats: [
          {
            id: ID(3),
            adventureId: ID(2),
            title: "Arrival",
            status: "done",
            outcome: "Went well",
            order: 0,
            locationId: ID(4),
            hazards: [{ id: ID(8), spotted: true }],
            itemIds: [ID(9)],
          },
        ],
      },
    ],
    locations: [
      {
        id: ID(4),
        name: "Site 7",
        revealed: true,
        hazardList: [{ id: ID(8), kind: "book", hazardId: "core-falling" }],
      },
    ],
    npcs: [{ id: ID(5), name: "Magos Tull", revealed: true }],
    handouts: [
      { id: ID(6), title: "Orders", revealed: true, revealedAt: "2026-09-01T00:00:00.000Z", audience: [ID(1)] },
    ],
    items: [
      { id: ID(9), name: "Bolt Pistol", wargearId: "bolt-pistol", locationId: ID(4), givenTo: null },
      { id: ID(10), name: "Magnocular Scope", givenTo: ID(1) },
    ],
    sessions: [{ id: ID(7), number: 1, startedAt: "2026-09-01T00:00:00.000Z", endedAt: null, recap: "", xp: 0 }],
  },
});

test("an export round-trips through its schema", () => {
  assert.deepEqual(CampaignExport.parse(JSON.parse(JSON.stringify(file))), file);
});

test("a file from before scene goals, exits and Tests still loads (issues #38, #39)", () => {
  const [b] = file.codex.adventures[0]!.beats;
  assert.deepEqual([b!.goal, b!.exits, b!.tests], ["", [], []]);
});

test("a file from before session titles loads them untitled (issue #175)", () => {
  assert.equal(file.codex.sessions[0]!.title, "");
});

test("a file from before the next session has none, and a fresh start drops it (issue #197)", () => {
  assert.deepEqual([file.campaign.nextSessionAt, file.campaign.nextSessionPlace], [null, ""]);
  const set = {
    ...file,
    campaign: { ...file.campaign, nextSessionAt: "2026-10-12T16:00:00.000Z", nextSessionPlace: "Hall" },
  };
  assert.equal(CampaignExport.parse(set).campaign.nextSessionAt, "2026-10-12T16:00:00.000Z");
  assert.equal(
    CampaignExport.parse({ ...set, campaign: { ...set.campaign, nextSessionAt: "soon" } }).campaign.nextSessionAt,
    null,
  );
  assert.deepEqual([freshStart(set).campaign.nextSessionAt, freshStart(set).campaign.nextSessionPlace], [null, ""]);
});

test("a file from before handout styles loads them plain, with no header (issue #204)", () => {
  const [h] = file.codex.handouts;
  assert.deepEqual([h!.style, h!.header], ["plain", ""]);
});

test("a file from before pictures loads with none, and a fresh start holds every picture back (issue #199)", () => {
  assert.deepEqual(file.images, []);
  assert.deepEqual([file.codex.npcs[0]!.imageId, file.codex.npcs[0]!.imageRevealed], [null, false]);
  const shown = structuredClone(file);
  shown.codex.npcs[0]!.imageRevealed = true;
  assert.equal(freshStart(shown).codex.npcs[0]!.imageRevealed, false);
});

test("a bad picture never refuses a file: it parses as none, for the importer to leave out (issue #199)", () => {
  const good = { id: "00000000-0000-4000-8000-0000000000aa", mime: "image/webp", base64: "UklGRg==" };
  const parsed = CampaignExport.parse({ ...file, images: [{ id: "x", mime: "image/png", base64: "" }, good] });
  assert.deepEqual(parsed.images, [null, good]);
  assert.deepEqual(CampaignExport.parse({ ...file, images: "not a list" }).images, []);
  const many = Array.from({ length: 250 }, (_, i) => ({
    ...good,
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  }));
  assert.equal(
    CampaignExport.parse({ ...file, images: many }).images.length,
    250,
    "past the cap: the store drops and counts",
  );
});

test("a file from before place hazards still loads (issue #49)", () => {
  const old = structuredClone(file) as unknown as {
    codex: { adventures: { beats: { hazards?: unknown }[] }[]; locations: { hazardList?: unknown }[] };
  };
  delete old.codex.adventures[0]!.beats[0]!.hazards;
  delete old.codex.locations[0]!.hazardList;
  const parsed = CampaignExport.parse(old).codex;
  assert.deepEqual([parsed.adventures[0]!.beats[0]!.hazards, parsed.locations[0]!.hazardList], [[], []]);
});

test("a file from before items still loads (issue #51)", () => {
  const old = structuredClone(file) as unknown as {
    codex: { adventures: { beats: { itemIds?: unknown }[] }[]; items?: unknown };
  };
  delete old.codex.adventures[0]!.beats[0]!.itemIds;
  delete old.codex.items;
  const parsed = CampaignExport.parse(old).codex;
  assert.deepEqual([parsed.adventures[0]!.beats[0]!.itemIds, parsed.items], [[], []]);
});

test("a file from before the kind of game and limits still loads (rules-flow §11.79)", () => {
  assert.deepEqual([file.campaign.kind, file.campaign.limits], [[], []]);
});

test("an exit is a bounded label, with no target unless the GM picks one", () => {
  assert.deepEqual(BeatExit.parse({ label: "If they run" }), { label: "If they run", beatId: null });
  assert.equal(BeatExit.safeParse({ label: "x".repeat(201) }).success, false);
});

test("a file from before XP awards loads with none; one with awards keeps them, and a fresh start drops them (§11.210)", () => {
  assert.deepEqual(file.characters[0]!.xpAwards, []);
  const award = { amount: 4, reason: "cracked the cipher", session: 1, at: "2026-09-01T20:00:00.000Z" };
  const withAward = CampaignExport.parse({
    ...file,
    characters: [{ ...file.characters[0]!, xpAwards: [award] }],
  });
  assert.deepEqual(withAward.characters[0]!.xpAwards, [award]);
  assert.deepEqual(freshStart(withAward).characters[0]!.xpAwards, []);
  assert.equal(freshStart(withAward).characters[0]!.xp, 30);
});

test("a file that isn't an export is refused", () => {
  assert.equal(CampaignExport.safeParse({ ...file, format: "pack" }).success, false);
  assert.equal(CampaignExport.safeParse({ ...file, characters: [{ ...file.characters[0], id: "x" }] }).success, false);
});

test("freshStart resets play, keeps the sheet and the XP", () => {
  const f = freshStart({ ...file, campaign: { ...file.campaign, kind: ["political"], limits: ["body horror"] } });
  const [c] = f.characters;
  assert.deepEqual([f.campaign.glory, f.campaign.ruin], [0, 0]);
  assert.deepEqual([f.campaign.kind, f.campaign.limits], [[], []], "a new table agrees its own (§11.79)");
  assert.deepEqual([c!.wounds, c!.shock, c!.wrath, c!.traumatic, c!.conditions], [0, 0, 2, 0, []]);
  assert.equal(c!.xp, 30);
  assert.deepEqual(
    c!.objectives,
    [{ text: "Recover the relic", done: false }],
    "the session's rolled one goes (§11.161)",
  );
  assert.equal(f.codex.adventures[0]!.status, "planned");
  assert.deepEqual(
    [f.codex.adventures[0]!.beats[0]!.status, f.codex.adventures[0]!.beats[0]!.outcome],
    ["planned", ""],
  );
  assert.equal(f.codex.locations[0]!.revealed, false);
  assert.deepEqual(
    f.codex.adventures[0]!.beats[0]!.hazards,
    [{ id: ID(8), spotted: false }],
    "spotted resets (§11.92)",
  );
  assert.equal(f.codex.locations[0]!.hazardList.length, 1, "the place keeps its list");
  assert.equal(f.codex.npcs[0]!.revealed, false);
  assert.deepEqual([f.codex.handouts[0]!.revealed, f.codex.handouts[0]!.revealedAt], [false, null]);
  assert.deepEqual(f.codex.handouts[0]!.audience, [ID(1)]);
  assert.equal(f.codex.sessions.length, 0);
  assert.deepEqual(
    f.codex.items.map((i) => i.givenTo),
    [null, ID(1)],
    "a given item stays given: the sheet keeps its line",
  );
});

test("sliceAdventures keeps the picked adventures and what their scenes link to", () => {
  const big = CampaignExport.parse({
    ...file,
    codex: {
      ...file.codex,
      factions: [
        { id: ID(20), name: "Mechanicus" },
        { id: ID(21), name: "Unrelated" },
      ],
      adventures: [
        {
          ...file.codex.adventures[0],
          premise: `Find @[npc:${ID(22)}]`,
          beats: [{ ...file.codex.adventures[0]!.beats[0], npcIds: [ID(5)], encounter: [{ threatId: "custom-grub" }] }],
        },
        {
          id: ID(23),
          title: "Other",
          beats: [{ id: ID(24), adventureId: ID(23), title: "Away", order: 0, npcIds: [ID(25)] }],
        },
      ],
      locations: [
        { ...file.codex.locations[0], parentId: ID(26) },
        { id: ID(26), name: "Hive Primus" },
      ],
      npcs: [
        { ...file.codex.npcs[0], factionId: ID(20) },
        { id: ID(22), name: "Mentioned" },
        { id: ID(25), name: "Elsewhere" },
      ],
      customThreats: [],
    },
  });
  const s = sliceAdventures(big, [ID(2)]);
  assert.deepEqual(
    s.codex.adventures.map((a) => a.id),
    [ID(2)],
  );
  assert.deepEqual(s.codex.locations.map((l) => l.id).sort(), [ID(4), ID(26)], "with the place it sits in");
  assert.deepEqual(s.codex.npcs.map((n) => n.id).sort(), [ID(5), ID(22)], "linked and mentioned, not the other's");
  assert.deepEqual(
    s.codex.factions.map((f) => f.id),
    [ID(20)],
  );
  assert.deepEqual(s.codex.handouts, [], "no scene links the handout");
  assert.deepEqual(s.characters, [], "no handout, so no audience to match");
  assert.deepEqual(
    s.codex.items.map((i) => [i.id, i.givenTo]),
    [[ID(9), null]],
  );
  assert.deepEqual(s.codex.sessions, []);
  assert.deepEqual(sliceAdventures(s, [ID(2)]), s, "slicing a slice gives it back");
});
