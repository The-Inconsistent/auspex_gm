import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  Action,
  CharacterDetail,
  CharacterStats,
  attributeTotals,
  effectiveStrength,
  skillTotal,
  Threat,
  threatCite,
  adjustAmmo,
  gearLine,
  requisitionOutcome,
  sheetWeapon,
  requisitionTest,
  requisitionYield,
  canAct,
  canSeize,
  ASCENSION_XP,
  MAX_TIER,
  ascensionGroup,
  xpNotices,
  callDn,
  reportProblem,
  testPool,
  type CalledTest,
  type TestCall,
  type Whisper,
  deriveStats,
  exhaustedShock,
  isExhausted,
  isOut,
  isTimed,
  pcHit,
  pcStatus,
  poolMax,
  roundEndReminders,
  turnMark,
  sideUpNext,
  sideOf,
  isRunBy,
  canGive,
  canBeEnemy,
  playerMayRun,
  threatStatus,
  toPlayerCodex,
  CodexInput,
  toPlayerView,
  UNSEEN_ID,
  type Character,
  type Codex,
  type Combatant,
  type Encounter,
  type LiveState,
  type ThreatCombatant,
} from "./index.ts";

const orkBoy = Threat.parse(
  JSON.parse(readFileSync(new URL("../../data/threats/ork-boy.json", import.meta.url), "utf8")),
);
const threat = (id: string, o: Partial<ThreatCombatant> = {}): ThreatCombatant => ({
  id,
  kind: "threat",
  acted: false,
  manifested: false,
  ambushed: false,
  held: false,
  threatId: "ork-boy",
  threatClass: "T",
  label: "Boyz",
  marker: "red",
  mobCount: null,
  mobStart: null,
  wounds: 0,
  shock: 0,
  personalRuin: 0,
  maxWounds: 6,
  maxShock: 2,
  conditions: ["Prone"],
  visibility: "bars",
  stats: orkBoy,
  ally: false,
  controllerId: null,
  npcId: null,
  ...o,
});
const pc = (id: string, o: Partial<Combatant> = {}): Combatant =>
  ({
    id,
    kind: "pc",
    characterId: `ch-${id}`,
    acted: false,
    ambushed: false,
    held: false,
    manifested: false,
    ...o,
  }) as Combatant;
const enc = (combatants: Combatant[], o: Partial<Encounter> = {}): Encounter => ({
  id: "e",
  round: 1,
  currentId: null,
  lastSide: null,
  seizedSide: null,
  combatants,
  back: null,
  ...o,
});
const noAccess: LiveState["access"] = { members: [], invites: [], guests: [] };
const char = (o: Partial<Character>): Character => ({
  id: "x",
  name: "x",
  stats: CharacterStats.parse({}),
  overrides: {},
  wounds: 0,
  shock: 0,
  wrath: 2,
  traumatic: 0,
  annihilated: false,
  xp: 0,
  xpSpent: 0,
  xpAtAscension: 0,
  ascensionPackageWaived: false,
  xpAwards: [],
  conditions: [],
  detail: CharacterDetail.parse({}),
  objectives: [],
  build: null,
  draft: null,
  builtAt: null,
  ownedUpgrades: [],
  ...o,
});
// A Tier 1 table around an encounter; the turn rules need the characters to know who's Dead.
const table = (e: Encounter, characters: Character[] = []): LiveState => ({
  campaign: {
    id: "c",
    name: "C",
    tier: 1,
    glory: 0,
    ruin: 0,
    framework: "",
    frameworkBonus: "",
    patron: "",
    kind: [],
    limits: [],
    homebrew: false,
    archived: false,
    nextSessionAt: null,
    nextSessionPlace: "",
  },
  characters,
  encounter: e,
  spendRequests: [],
  testCall: null,
  whispers: [],
  access: noAccess,
});

test("toPlayerView drops hidden threats, hides bars-only threat stats, keeps bars and conditions", () => {
  const s: LiveState = {
    campaign: {
      id: "c",
      name: "C",
      tier: 1,
      glory: 0,
      ruin: 0,
      framework: "",
      frameworkBonus: "",
      patron: "",
      kind: ["investigative"],
      limits: ["body horror"],
      homebrew: false,
      archived: false,
      nextSessionAt: null,
      nextSessionPlace: "",
    },
    characters: [],
    encounter: enc(
      [
        threat("a"),
        threat("b", { visibility: "stats" }),
        threat("h", { visibility: "hidden" }),
        pc("p", { acted: true }),
      ],
      { lastSide: "agents" },
    ),
    spendRequests: [],
    testCall: null,
    whispers: [],
    access: {
      members: [{ userId: "u1", name: "Ana", role: "player", characterId: null }],
      invites: [{ id: "i", mode: "room", characterId: null, allowGuests: true, expiresAt: "", uses: 0, maxUses: null }],
      guests: [],
    },
  };
  const [hidden, shown, p] = toPlayerView(s, null).encounter!.combatants as [
    ThreatCombatant,
    ThreatCombatant,
    Combatant,
  ];
  assert.equal(hidden.stats, null);
  assert.equal(hidden.maxWounds, 6);
  assert.deepEqual(hidden.conditions, ["Prone"]);
  assert.equal(shown.stats?.name, "Ork Boy");
  assert.deepEqual(p, pc("p", { acted: true }));
  assert.equal(toPlayerView(s, null).encounter!.combatants.length, 3, "the hidden threat isn't sent at all");
  assert.notEqual((s.encounter!.combatants[0] as ThreatCombatant).stats, null, "input not mutated");
  assert.deepEqual(
    toPlayerView(s, null).access,
    { members: s.access.members, invites: [], guests: [] },
    "players see who's seated, never the invite links",
  );
  // The table agreed on them together, so every phone shows them under MISSION (rules-flow §11.79).
  assert.deepEqual(toPlayerView(s, null).campaign.limits, ["body horror"]);
});

test("toPlayerView: each player gets only their own Agent's objectives", () => {
  const goal = [{ text: "Recover the relic", done: false }];
  const s = table(enc([]), [char({ id: "a", objectives: goal }), char({ id: "b", objectives: goal })]);
  const objectives = (viewer: string | null) => toPlayerView(s, viewer).characters.map((c) => c.objectives);
  assert.deepEqual(objectives("a"), [goal, []]);
  assert.deepEqual(objectives("b"), [[], goal]);
  assert.deepEqual(objectives(null), [[], []], "a player without a character sees none");
});

test("toPlayerView: a mission's STORY link stays on the GM's side (§11.163)", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const s = table(enc([]), [
    char({ id: "a", objectives: [{ text: "Find the seal", done: false, adventureId: id, beatId: id }] }),
  ]);
  assert.deepEqual(toPlayerView(s, "a").characters[0]!.objectives, [{ text: "Find the seal", done: false }]);
});

test("toPlayerView: each player sees only their own Agent's Corruption", () => {
  const stats = CharacterStats.parse({ corruption: 7 });
  const s = table(enc([]), [char({ id: "a", stats }), char({ id: "b", stats })]);
  const corruption = (viewer: string | null) => toPlayerView(s, viewer).characters.map((c) => c.stats.corruption);
  assert.deepEqual(corruption("a"), [7, 0]);
  assert.deepEqual(corruption(null), [0, 0], "a player without a character sees none");
});

test("toPlayerView: the GM's Ruin isn't sent", () => {
  const s = table(enc([]), []);
  s.campaign.ruin = 3;
  assert.equal(toPlayerView(s, null).campaign.ruin, 0);
});

test("toPlayerCodex: a handout with an audience reaches only those Agents", () => {
  const h = (id: string, o: Partial<Codex["handouts"][number]> = {}): Codex["handouts"][number] => ({
    id,
    title: id,
    body: "",
    style: "plain",
    header: "",
    revealed: true,
    audience: [],
    revealedAt: null,
    imageId: null,
    imageRevealed: false,
    ...o,
  });
  const codex: Codex = {
    customThreats: [],
    archetypeThreats: [],
    factions: [],
    adventures: [],
    locations: [],
    npcs: [],
    handouts: [h("public"), h("for-a", { audience: ["a", "c"] }), h("unrevealed", { revealed: false })],
    items: [],
    sessions: [],
  };
  const titles = (viewer: string | null) => toPlayerCodex(codex, viewer).handouts.map((x) => x.title);
  assert.deepEqual(titles("a"), ["public", "for-a"]);
  assert.deepEqual(titles("b"), ["public"]);
  assert.deepEqual(titles(null), ["public"]);
  assert.deepEqual(toPlayerCodex(codex, "a").handouts[1]!.audience, ["a"], "the rest of the audience isn't sent");
});

test("toPlayerCodex: an Agent gets only the items given to them, without GM notes (§11.166)", () => {
  const i = (id: string, givenTo: string | null): Codex["items"][number] => ({
    id,
    name: id,
    wargearId: null,
    description: "Under the altar",
    gmNotes: "Opening it wakes the Plasmacyte",
    locationId: givenTo ? null : "shrine",
    npcId: null,
    mods: [],
    givenTo,
  });
  const codex: Codex = {
    customThreats: [],
    archetypeThreats: [],
    factions: [],
    adventures: [],
    locations: [],
    npcs: [],
    handouts: [],
    items: [i("casket", "a"), i("slate", "b"), i("loose", null)],
    sessions: [],
  };
  assert.deepEqual(
    toPlayerCodex(codex, "a").items.map((x) => [x.name, x.description, x.gmNotes]),
    [["casket", "Under the altar", ""]],
  );
  assert.deepEqual(toPlayerCodex(codex, null).items, [], "a seatless view gets none");
});

test("toPlayerCodex: every session's recap, never the GM's notes (issue #195)", () => {
  const s = (n: number, recap: string): Codex["sessions"][number] => ({
    id: `s${n}`,
    number: n,
    title: "",
    startedAt: "2026-10-01T18:00:00Z",
    endedAt: "2026-10-01T22:00:00Z",
    recap,
    notes: "The Prior is the traitor",
    xp: 10,
  });
  const codex: Codex = {
    customThreats: [],
    archetypeThreats: [],
    factions: [],
    adventures: [],
    locations: [],
    npcs: [],
    handouts: [],
    items: [],
    sessions: [s(1, "Landfall"), s(2, "The vault")],
  };
  const sent = toPlayerCodex(codex, null).sessions;
  assert.deepEqual(
    sent.map((x) => [x.recap, x.notes]),
    [
      ["Landfall", ""],
      ["The vault", ""],
    ],
  );
});

test("toPlayerCodex: a shown mission without its premise or scenes, a hidden one not at all (issue #196)", () => {
  const a = (id: string, shown: boolean): Codex["adventures"][number] => ({
    id,
    title: id,
    premise: "The seals were sold by the Prior",
    status: "running",
    shown,
    brief: "Find who sold the seals",
    beats: [{ ...CodexInput.beat.parse({ adventureId: crypto.randomUUID(), title: "Vault" }), id: "b", order: 0 }],
  });
  const codex: Codex = {
    customThreats: [],
    archetypeThreats: [],
    factions: [],
    adventures: [a("shown", true), a("hidden", false)],
    locations: [],
    npcs: [],
    handouts: [],
    items: [],
    sessions: [],
  };
  assert.deepEqual(toPlayerCodex(codex, "a").adventures, [
    {
      id: "shown",
      title: "shown",
      premise: "",
      status: "running",
      shown: true,
      brief: "Find who sold the seals",
      beats: [],
    },
  ]);
});

test("the table screen's view (viewer null) carries no Agent's private data", () => {
  const goal = [{ text: "Recover the relic", done: false }];
  const s = table(enc([threat("h", { visibility: "hidden" }), threat("t"), pc("p")]), [
    char({ id: "a", objectives: goal }),
  ]);
  s.campaign.ruin = 3;
  const v = toPlayerView(s, null);
  assert.deepEqual(
    v.characters.map((c) => c.objectives),
    [[]],
  );
  assert.equal(v.campaign.ruin, 0);
  assert.equal(v.encounter!.combatants.length, 2, "the hidden threat isn't sent");
  const codex: Codex = {
    customThreats: [],
    archetypeThreats: [],
    factions: [],
    adventures: [],
    locations: [],
    npcs: [],
    handouts: [
      {
        id: "h",
        title: "private",
        body: "",
        style: "plain",
        header: "",
        revealed: true,
        audience: ["a"],
        revealedAt: null,
        imageId: null,
        imageRevealed: false,
      },
      {
        id: "p",
        title: "public",
        body: "",
        style: "vox",
        header: "",
        revealed: true,
        audience: [],
        revealedAt: null,
        imageId: null,
        imageRevealed: false,
      },
    ],
    items: [],
    sessions: [],
  };
  assert.deepEqual(
    toPlayerCodex(codex, null).handouts.map((h) => [h.title, h.style]),
    [["public", "vox"]], // the style is player-facing: the phone draws the prop (issue #204)
  );
});

test("toPlayerView: a hidden threat's Turn still shows as due", () => {
  const s = table(
    enc([threat("a", { acted: true }), threat("h", { visibility: "hidden" }), pc("p")], { lastSide: "agents" }),
  );
  const e = toPlayerView(s, null).encounter!;
  assert.equal(e.upNext, "threats");
  assert.equal(sideUpNext({ ...s, encounter: e }), "agents", "the filtered combatants alone would get it wrong");
  const acting = (currentId: string) =>
    toPlayerView({ ...s, encounter: { ...s.encounter!, currentId } }, null).encounter!;
  assert.equal(acting("h").currentId, UNSEEN_ID, "a hidden threat's real id never reaches the phones");
  assert.equal(acting("p").currentId, "p");
});

test("deriveStats: sheet formulas, additive mods, overrides, minimum 1", () => {
  const s = CharacterStats.parse({
    attributes: { S: 5, T: 6, A: 5, I: 5, Wil: 3, Int: 3, Fel: 1 },
    armour: { name: "Mk X Tacticus", ar: 5 },
    skills: { Awareness: 3 },
    mods: { maxWounds: 3, resolve: 1 }, // Primaris +3 Wounds, Honour the Chapter +1 Resolve
  });
  const d = deriveStats({ stats: s, overrides: {}, tier: 4 });
  assert.equal(d.maxWounds, 6 + 8 + 3);
  assert.equal(d.maxShock, 3 + 4);
  assert.equal(d.defence, 4);
  assert.equal(d.resilience, 6 + 1 + 5);
  assert.equal(d.resolve, 3);
  assert.equal(d.influence, 1, "Fel 1 − 1 = 0, clamped to 1 (p.36)");
  assert.equal(d.passiveAwareness, 3, "ceil((3 + Int 3) / 2)");
  assert.equal(d.maxTraumatic, 5);
  assert.equal(deriveStats({ stats: s, overrides: { maxWounds: 20 }, tier: 4 }).maxWounds, 20);
  const bonus = deriveStats({
    stats: { ...s, mods: { passiveAwareness: 2, maxTraumatic: 1 } },
    overrides: {},
    tier: 4,
  });
  assert.equal(bonus.passiveAwareness, 3 + 2, "Ever Vigilant, Core p.133");
  assert.equal(bonus.maxTraumatic, 5 + 1, "Ded 'Ard!, Apocrypha p.235");
  assert.equal(CharacterStats.parse({}).speed, 6, "empty stats parse with defaults");
});

test("Powered (X) adds to Strength's TOTAL, which Strength Skills and Tests roll (Core pp.40, 232; §11.160)", () => {
  const s = CharacterStats.parse({
    attributes: { S: 5, T: 5, A: 6, I: 5, Wil: 5, Int: 4, Fel: 1 },
    armour: { name: "Mk X Phobos", ar: 4, powered: 3 },
    skills: { Athletics: 4, "Ballistic Skill": 6 },
  });
  assert.equal(attributeTotals(s).S, 8);
  assert.equal(attributeTotals(s).A, 6, "only Strength takes the bonus");
  assert.equal(skillTotal(s, "Athletics"), 4 + 8);
  assert.equal(skillTotal(s, "Ballistic Skill"), 6 + 6);
  assert.equal(effectiveStrength(s), 8);
  const c = char({ stats: s });
  const called = (o: Partial<CalledTest>): CalledTest => ({ kind: "skill", skill: null, attribute: null, dn: 3, ...o });
  assert.equal(testPool({ character: c, test: called({ kind: "attribute", attribute: "S" }), tier: 1 }), 8);
  assert.equal(testPool({ character: c, test: called({ skill: "Athletics" }), tier: 1 }), 12);
});

test("pool caps", () => {
  assert.equal(poolMax("glory", 3), 6);
  assert.equal(poolMax("glory", 5), 7);
  assert.equal(poolMax("ruin", 5), 10);
});

test("sideUpNext alternates, skips ambushed in Round 1, falls back to the side with someone left", () => {
  assert.equal(sideUpNext(table(enc([pc("a"), threat("t")]))), "agents", "players choose first each round");
  assert.equal(
    sideUpNext(table(enc([pc("a", { acted: true }), pc("b"), threat("t")], { lastSide: "agents" }))),
    "threats",
  );
  assert.equal(
    sideUpNext(table(enc([pc("a", { acted: true }), pc("b"), threat("t", { acted: true })], { lastSide: "agents" }))),
    "agents",
  );
  assert.equal(
    sideUpNext(table(enc([pc("a", { ambushed: true }), threat("t")]))),
    "threats",
    "ambushed agent has no turn in round 1",
  );
  assert.equal(sideUpNext(table(enc([pc("a", { ambushed: true }), threat("t")], { round: 2 }))), "agents");
});

test("canSeize: same side once, GM-only at round start", () => {
  assert.equal(canSeize(table(enc([], { lastSide: "agents" })), "agents"), true);
  assert.equal(
    canSeize(table(enc([], { lastSide: "agents", seizedSide: "agents" })), "agents"),
    false,
    "once before the other side acts",
  );
  assert.equal(canSeize(table(enc([], { lastSide: "agents" })), "threats"), false, "threats act next anyway");
  assert.equal(canSeize(table(enc([])), "threats"), true, "GM seizes the first turn of a round (p.176)");
  assert.equal(canSeize(table(enc([])), "agents"), false);
  assert.equal(
    canSeize(table(enc([pc("a", { acted: true }), pc("b")], { lastSide: "agents" })), "agents"),
    false,
    "no Threat left to act: the Agents go again without paying",
  );
  assert.equal(canSeize(table(enc([], { round: 0 })), "threats"), false, "no Turns before Round 1 (§11.167)");
});

test("Slain threats and Dead characters are out: no Turns, and they don't hold up the Round", () => {
  const slain = threat("t", { shock: 3 }); // Troop over max Shock (p.324)
  assert.equal(isOut(table(enc([slain])), slain), true);
  assert.equal(
    sideUpNext(table(enc([pc("a", { acted: true }), slain], { lastSide: "agents" }))),
    null,
    "Round is over",
  );
  const dead = pc("a");
  const e = enc([dead, threat("t")]);
  assert.equal(
    isOut(table(e, [char({ id: "ch-a", traumatic: 3 })]), dead),
    true,
    "Tier 1: more than 2 Traumatic Injuries (p.193)",
  );
  assert.equal(canAct(table(e, [char({ id: "ch-a", traumatic: 3 })]), dead), false);
  assert.equal(sideUpNext(table(e, [char({ id: "ch-a", traumatic: 3 })])), "threats");
  assert.equal(
    isOut(table(e, [char({ id: "ch-a", wounds: 99 })]), dead),
    false,
    "Dying characters still take Turns (p.193)",
  );
});

test("threatStatus follows class rules (p.324)", () => {
  assert.deepEqual(threatStatus(threat("t", { shock: 3 })), ["Slain"], "Troop over max Shock dies");
  assert.deepEqual(threatStatus(threat("e", { threatClass: "E", shock: 3 })), ["Exhausted"]);
  assert.deepEqual(threatStatus(threat("a", { threatClass: "A", wounds: 7 })), ["Dying or dead (GM)"]);
  assert.deepEqual(threatStatus(threat("m", { threatClass: "M", wounds: 7 })), ["Slain"]);
  assert.deepEqual(
    threatStatus(threat("mob", { mobCount: 5, mobStart: 10 })),
    ["Resolve DN 3 at Round end"],
    "half slain",
  );
  assert.deepEqual(threatStatus(threat("mob", { mobCount: 0, mobStart: 10 })), ["Slain"]);
});

test("pcStatus: Dying above max Wounds, Dead above Tier + 1 Traumatic Injuries", () => {
  const d = deriveStats({
    stats: CharacterStats.parse({ attributes: { S: 4, T: 4, A: 4, I: 4, Wil: 3, Int: 3, Fel: 2 } }),
    overrides: {},
    tier: 1,
  });
  const c = char;
  assert.deepEqual(pcStatus(c({ wounds: 6 }), d), ["Wounded"], "equal to max is not Dying");
  assert.deepEqual(pcStatus(c({ wounds: 7 }), d), ["Dying"]);
  assert.deepEqual(pcStatus(c({ wounds: 7, traumatic: 3 }), d), ["Dead"]);
  assert.deepEqual(pcStatus(c({ shock: 5 }), d), ["Exhausted"]);
});

test("Enduring Life: never Dead, not by Traumatic Injuries nor by Annihilation (p.294, §11.185)", () => {
  const stats = CharacterStats.parse({
    attributes: { S: 4, T: 4, A: 4, I: 4, Wil: 3, Int: 3, Fel: 2 },
    mutations: [
      { id: "enduring-life", name: "Enduring Life", page: 294, mods: { attributes: {}, skills: {}, traits: {} } },
    ],
  });
  const d = deriveStats({ stats, overrides: {}, tier: 1 }); // Max Wounds 6, Max Traumatic 2
  const c = (o: Partial<Character>) => char({ stats, ...o });
  assert.deepEqual(pcStatus(c({ wounds: 7, traumatic: 3 }), d), ["Dying"], "over the limit is still Dying");
  assert.deepEqual(pcStatus(c({ wounds: 2, traumatic: 5, annihilated: true }), d), ["Wounded"]);
  assert.deepEqual(pcStatus(c({ traumatic: 3 }), d), []);
  assert.deepEqual(pcStatus(char({ wounds: 7, traumatic: 3 }), d), ["Dead"], "without it, Dead as before");
  assert.deepEqual(
    pcHit({ c: c({}), d, hit: { wounds: 13 } }),
    { wounds: 13, shock: 0, traumatic: 0, prone: true, annihilated: false },
    "more than double Max Wounds is an ordinary hit",
  );
  assert.equal(pcHit({ c: char({}), d, hit: { wounds: 13 } }).annihilated, true, "without it, Annihilation");
});

test("pcHit: Exhausted Shock → Mortal Wounds, Dying → Traumatic Injury, Annihilation (pp.193-199)", () => {
  // Tier 1, T 4, Wil 3: Max Wounds 6, Max Shock 4.
  const d = deriveStats({
    stats: CharacterStats.parse({ attributes: { S: 4, T: 4, A: 4, I: 4, Wil: 3, Int: 3, Fel: 2 } }),
    overrides: {},
    tier: 1,
  });
  const hit = (o: Partial<Character>, h: { wounds?: number; shock?: number }) => pcHit({ c: char(o), d, hit: h });
  assert.deepEqual(
    hit({ shock: 3 }, { shock: 2 }),
    { wounds: 0, shock: 5, traumatic: 0, prone: false, annihilated: false },
    "the Shock that Exhausts stays Shock (§11.12)",
  );
  assert.equal(hit({ shock: 5 }, { shock: 2 }).wounds, 2, "Exhausted: Shock → Mortal Wounds (p.199)");
  assert.equal(hit({ shock: 5 }, { shock: 2 }).shock, 5);
  assert.equal(
    hit({ conditions: ["Exhausted"] }, { shock: 1 }).wounds,
    1,
    "the Exhausted Condition from another source counts too",
  );
  assert.equal(hit({ shock: 5 }, { shock: -1 }).shock, 4, "recovering Shock is never converted");
  assert.deepEqual(
    hit({ wounds: 5 }, { wounds: 2 }),
    { wounds: 7, shock: 0, traumatic: 0, prone: true, annihilated: false },
    "becoming Dying: Prone",
  );
  assert.deepEqual(
    hit({ wounds: 7 }, { wounds: 4 }),
    { wounds: 7, shock: 0, traumatic: 1, prone: false, annihilated: false },
    "one Traumatic Injury per hit",
  );
  assert.equal(
    hit({ wounds: 7, shock: 5 }, { shock: 3 }).traumatic,
    1,
    "Mortal Wounds from Shock while Dying are a Traumatic Injury too",
  );
  assert.equal(hit({ wounds: 9 }, { wounds: -1 }).wounds, 6, "any healing ends Dying");
  assert.equal(hit({}, { wounds: 12 }).annihilated, false, "exactly double is not Annihilation");
  assert.deepEqual(
    hit({ wounds: 2 }, { wounds: 13 }),
    { wounds: 2, shock: 0, traumatic: 0, prone: false, annihilated: true },
    "more than double: dead (p.194)",
  );
  assert.deepEqual(pcStatus(char({ annihilated: true }), d), ["Dead"]);
});

test("Threats: Exhausted Shock, timed Conditions, Round-end Mob Resolve", () => {
  assert.equal(isExhausted(threat("e", { threatClass: "E", shock: 3 })), true);
  assert.deepEqual(exhaustedShock({ exhausted: true, wounds: 1, shock: 2 }), { wounds: 3, shock: 0 });
  assert.deepEqual(exhaustedShock({ exhausted: false, shock: 2 }), { wounds: 0, shock: 2 });
  assert.deepEqual(["Hindered", "Hindered (2)", "Vulnerable (1)", "Staggered", "Pinned", "Prone"].filter(isTimed), [
    "Hindered",
    "Hindered (2)",
    "Vulnerable (1)",
    "Staggered",
  ]);
  const e = enc([
    threat("m", { label: "Boyz ×10", mobCount: 5, mobStart: 10 }),
    threat("n", { mobCount: 6, mobStart: 10 }),
    threat("z", { mobCount: 0, mobStart: 10 }),
  ]);
  assert.deepEqual(
    roundEndReminders(e).map((r) => r.split(":")[0]),
    ["Boyz ×10"],
    "half or more slain; a wiped Mob has no one left to flee",
  );
});

test("codex.save validates per kind; player codex drops secrets and unrevealed entries", () => {
  assert.equal(Action.safeParse({ type: "codex.save", kind: "npc", data: { name: "Magos Vex" } }).success, true);
  assert.equal(Action.safeParse({ type: "codex.save", kind: "npc", data: {} }).success, false);
  const beat = (encounter: unknown[]) =>
    Action.safeParse({
      type: "codex.save",
      kind: "beat",
      data: { adventureId: crypto.randomUUID(), title: "Ambush", encounter },
    }).success;
  assert.equal(beat([{ threatId: "ork-boy", count: 61 }]), false, "too many individual combatants");
  assert.equal(beat([{ threatId: "ork-boy", count: 500, asMob: true }]), true, "a Mob is one row");
  const codex: Codex = {
    customThreats: [],
    archetypeThreats: [],
    factions: [{ id: "f", name: "Mechanicus", keywords: [], stance: "rival", notes: "", secrets: "wants the tomb" }],
    adventures: [],
    locations: [],
    npcs: [
      {
        id: "n1",
        name: "Magos",
        factionId: null,
        role: "",
        description: "",
        gmNotes: "lies",
        secrets: "x",
        attitude: "uncooperative",
        statSource: { kind: "quick", tier: 4 },
        fightsAs: "threat",
        revealed: true,
        imageId: null,
        imageRevealed: false,
        followsId: null,
        followerStats: null,
      },
      {
        id: "n2",
        name: "Hidden",
        factionId: null,
        role: "",
        description: "",
        gmNotes: "",
        secrets: "",
        attitude: "neutral",
        statSource: { kind: "none" },
        fightsAs: "threat",
        revealed: false,
        imageId: null,
        imageRevealed: false,
        followsId: null,
        followerStats: null,
      },
    ],
    handouts: [],
    items: [],
    sessions: [],
  };
  const p = toPlayerCodex(codex, null);
  assert.deepEqual(
    p.npcs.map((n) => n.name),
    ["Magos"],
  );
  assert.equal(p.npcs[0]!.gmNotes, "");
  assert.equal(p.npcs[0]!.secrets, "");
  assert.deepEqual(p.npcs[0]!.statSource, { kind: "none" });
  assert.equal(p.npcs[0]!.attitude, "uncooperative", "attitude reaches phones (rules-flow §11.89)");
  assert.equal(p.factions.length, 0);
});

test("a revealed place reaches phones without its hazards, notes or list (issue #49)", () => {
  const hazard = { id: "00000000-0000-4000-8000-000000000002", kind: "book", hazardId: "core-falling" };
  const place = {
    id: "00000000-0000-4000-8000-000000000001",
    ...CodexInput.location.parse({ name: "Shaft", revealed: true, hazards: "[notes]", hazardList: [hazard] }),
  };
  const [p] = toPlayerCodex(
    {
      factions: [],
      adventures: [],
      locations: [place],
      npcs: [],
      handouts: [],
      items: [],
      sessions: [],
      customThreats: [],
      archetypeThreats: [],
    },
    null,
  ).locations;
  assert.deepEqual([p!.name, p!.hazards, p!.hazardList], ["Shaft", "", []]);
});

test("a revealed entry's picture reaches phones only once it's shown too (issue #199)", () => {
  const imageId = "00000000-0000-4000-8000-0000000000aa";
  const npc = (imageRevealed: boolean) => ({
    id: "00000000-0000-4000-8000-000000000001",
    ...CodexInput.npc.parse({ name: "Magos", revealed: true, imageId, imageRevealed }),
    followsId: null,
    followerStats: null,
  });
  const handout = (imageRevealed: boolean) => ({
    id: "00000000-0000-4000-8000-000000000002",
    revealedAt: null,
    ...CodexInput.handout.parse({ title: "Pict", revealed: true, imageId, imageRevealed }),
  });
  const view = (shown: boolean) =>
    toPlayerCodex(
      {
        factions: [],
        adventures: [],
        locations: [],
        npcs: [npc(shown)],
        handouts: [handout(shown)],
        items: [],
        sessions: [],
        customThreats: [],
        archetypeThreats: [],
      },
      null,
    );
  assert.deepEqual([view(false).npcs[0]!.imageId, view(false).handouts[0]!.imageId], [null, null]);
  assert.deepEqual([view(true).npcs[0]!.imageId, view(true).handouts[0]!.imageId], [imageId, imageId]);
  assert.equal(CodexInput.location.parse({ name: "Shaft" }).imageId, null, "no picture by default");
});

test("adjustAmmo: per type, clamped at 0, −1 on an empty type removes it (p.229)", () => {
  assert.deepEqual(adjustAmmo({}, { kind: "Bolt", delta: 1 }), { Bolt: 1 });
  assert.deepEqual(adjustAmmo({ Bolt: 1, Las: 2 }, { kind: "Bolt", delta: -3 }), { Bolt: 0, Las: 2 });
  assert.deepEqual(adjustAmmo({ Bolt: 0, Las: 2 }, { kind: "Bolt", delta: -1 }), { Las: 2 });
});

test("requisitionTest: shared Keywords, bonus dice, [ANY], DN = Value + Rarity (pp.205-206)", () => {
  const gwyth = ["IMPERIUM", "ASTRA MILITARUM", "SCUM"];
  // The book's example: Hot-Shot Volley Gun, Value 6, Rare → DN 8, one extra matching Keyword → +1 die (p.205).
  const volley = requisitionTest({
    keywords: gwyth,
    itemKeywords: ["Imperium", "Astra Militarum"],
    value: 6,
    rarity: "Rare",
  });
  assert.deepEqual([volley.eligible, volley.dn, volley.bonusDice], [true, 8, 1]);
  assert.equal(
    requisitionTest({ keywords: gwyth, itemKeywords: ["AELDARI"], value: 6, rarity: "Rare" }).eligible,
    false,
  );
  // [ANY] is open to everyone, and counts as one more of their Keywords when one is left unmatched (§11.15).
  assert.equal(
    requisitionTest({ keywords: ["ORK"], itemKeywords: ["[ANY]"], value: 2, rarity: "Common" }).eligible,
    true,
  );
  assert.equal(
    requisitionTest({ keywords: gwyth, itemKeywords: ["IMPERIUM", "SCUM", "[ANY]"], value: 3, rarity: "Uncommon" })
      .bonusDice,
    2,
  );
  assert.equal(
    requisitionTest({ keywords: ["IMPERIUM"], itemKeywords: ["IMPERIUM", "[ANY]"], value: 3, rarity: "Common" })
      .bonusDice,
    0,
  );
});

test("requisitionOutcome and requisitionYield (p.205, p.229)", () => {
  // The example again: 7 Icons against DN 8, 1 Wealth spent → success.
  assert.deepEqual(requisitionOutcome({ dn: 8, icons: 7, spend: 1, complication: false, wealth: 3 }), {
    success: true,
    wealth: 2,
  });
  assert.deepEqual(requisitionOutcome({ dn: 8, icons: 5, spend: 0, complication: true, wealth: 0 }), {
    success: false,
    wealth: 0,
  });
  assert.equal(requisitionYield("ammo", "Uncommon"), 3);
  assert.equal(requisitionYield("grenade", "Very Rare"), 2); // Plasma Grenades example
});

test("sheetWeapon and gearLine: catalogue entries on a sheet (p.207)", () => {
  const knife = { name: "Knife", weapon: { addStrength: true, damage: 2, ed: 2, range: [1], thrown: 4, traits: [] } };
  assert.deepEqual(sheetWeapon(knife, 5), {
    name: "Knife",
    addStrength: true,
    damage: 2,
    ed: 2,
    range: [1],
    melee: true, // a reach and a throw: swung, it rolls Weapon Skill
    traits: ["Thrown (20 m)"],
  });
  const frag = {
    name: "Frag Grenade",
    weapon: { addStrength: false, damage: 10, ed: 4, thrown: 4, salvo: null, traits: ["Blast (6)"] },
  };
  assert.deepEqual(sheetWeapon(frag, 9).range, [36]);
  // A throw is not a reach: at Strength 1 the grenade's 4 m still rolls Ballistic Skill.
  assert.equal(sheetWeapon(frag, 1).melee, false);
  const gauss = { name: "Gauss Flayer", weapon: { addStrength: false, damage: 12, ed: 1, range: [48], traits: [] } };
  assert.equal(sheetWeapon(gauss, 5).melee, false); // one range, but a gun's
  const glaive = { name: "Ghostglaive", weapon: { addStrength: false, damage: 9, ed: 3, range: [2], traits: [] } };
  assert.equal(sheetWeapon(glaive, 5).melee, true);
  assert.equal(
    gearLine({
      name: "Tacticus Mk X",
      source: "core",
      page: 233,
      armour: { ar: 5, invulnerable: false, powered: 4, traits: [] },
    }),
    "Tacticus Mk X (AR 5, Powered (4); Core p.233)",
  );
});

test("threatCite uses the SOURCES cite, or the threat-only one", () => {
  assert.equal(threatCite({ source: "core", page: 339 }), "Core p.339");
  assert.equal(threatCite({ source: "vow-of-absolution", page: 43 }), "VoA p.43");
  assert.equal(threatCite({ source: "gutshivas-kommandos", page: 8 }), "GK p.8");
});

test("an item defaults to no Powers, and another Agent's phone doesn't get it (issue #51, §11.166)", () => {
  const item = {
    id: "00000000-0000-4000-8000-000000000003",
    givenTo: "a",
    ...CodexInput.item.parse({ name: "Auspex" }),
  };
  assert.deepEqual(item.mods, [], "an item defaults to no Powers");
  assert.equal(item.wargearId, null);
  const codex: Codex = {
    factions: [],
    adventures: [],
    locations: [],
    npcs: [],
    handouts: [],
    items: [item],
    sessions: [],
    customThreats: [],
    archetypeThreats: [],
  };
  assert.deepEqual(toPlayerCodex(codex, "b").items, []);
});

test("toPlayerView: every phone sees every pending spend request (rules-flow §11.123)", () => {
  const spendRequests = [
    {
      id: "r1",
      characterId: "a",
      kind: "reroll" as const,
      amount: 1,
      combatantId: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "r2",
      characterId: "b",
      kind: "gloryDice" as const,
      amount: 2,
      combatantId: null,
      createdAt: "2026-01-01T00:00:01.000Z",
    },
  ];
  const s = { ...table(enc([])), spendRequests };
  assert.deepEqual(toPlayerView(s, "a").spendRequests, spendRequests);
  assert.deepEqual(toPlayerView(s, null).spendRequests, spendRequests);
});

test("Chaos Spawn: an Agent at 26 Corruption is Lost, out of the fight and of the Ascension (Core p.286)", () => {
  const lost = char({ id: "lost", stats: CharacterStats.parse({ corruption: 26 }) });
  const fine = char({ id: "fine", stats: CharacterStats.parse({ corruption: 25 }) });
  const status = (c: Character) => pcStatus(c, deriveStats({ stats: c.stats, overrides: {}, tier: 1 }));
  assert.deepEqual(status(lost), ["Lost"]);
  assert.deepEqual(status(fine), []);
  assert.deepEqual(
    ascensionGroup([lost, fine], 1).group.map((c) => c.id),
    ["fine"],
  );
  // Another phone doesn't get the points, but sees who is Lost.
  const seen = toPlayerView({ ...table(null as never, [lost, fine]), encounter: null }, null).characters;
  assert.deepEqual(seen.map(status), [["Lost"], []]);
  assert.deepEqual(
    seen.map((c) => c.stats.corruption),
    [26, 0],
  );
});

// ── A called Test (issue #191) ──

test("a called Test's pool is the Agent's own: Skill + Attribute, an Attribute, or a trait (Core pp.158–170, 285)", () => {
  const a = char({
    stats: CharacterStats.parse({
      attributes: { S: 3, T: 3, A: 3, I: 3, Wil: 4, Int: 2, Fel: 3 },
      skills: { Awareness: 2 },
      corruption: 6,
    }),
  });
  const t = (o: Partial<CalledTest>): CalledTest => ({ kind: "skill", skill: null, attribute: null, dn: 3, ...o });
  assert.equal(testPool({ character: a, test: t({ skill: "Awareness" }), tier: 1 }), 4);
  assert.equal(testPool({ character: a, test: t({ kind: "attribute", attribute: "Wil" }), tier: 1 }), 4);
  assert.equal(testPool({ character: a, test: t({ kind: "resolve" }), tier: 1 }), 3, "Resolve = Willpower − 1");
  assert.equal(testPool({ character: a, test: t({ kind: "corruption" }), tier: 1 }), 4, "Conviction = Willpower");
  assert.equal(callDn(t({ kind: "corruption", dn: 3 }), a), 4, "Tarnished adds 1 (p.286)");
  assert.equal(callDn(t({ skill: "Awareness", dn: 3 }), a), 3);
  assert.equal(
    reportProblem(t({ skill: "Awareness" }), { passed: false, icons: 1 }),
    "Only a failed Corruption Test reports its roll",
  );
  assert.equal(reportProblem(t({ kind: "corruption" }), { passed: false, icons: 1, complication: true }), null);
  assert.ok(reportProblem(t({ kind: "corruption" }), { passed: true, icons: 3 }));
});

test("a phone sees the call only if its Agent is asked, with only its own result", () => {
  const call: TestCall = {
    id: "call",
    test: { kind: "skill", skill: "Awareness", attribute: null, dn: 3 },
    fear: false,
    hideDn: false,
    who: ["a", "b"],
    reports: { a: { passed: true }, b: { passed: false } },
    createdAt: "",
  };
  const s = {
    ...table(null as never, [char({ id: "a" }), char({ id: "b" }), char({ id: "c" })]),
    encounter: null,
    testCall: call,
  };
  assert.deepEqual(toPlayerView(s, "a").testCall?.reports, { a: { passed: true } });
  assert.equal(toPlayerView(s, "c").testCall, null, "an Agent not asked");
  assert.equal(toPlayerView(s, null).testCall, null, "the table screen");
  assert.equal(toPlayerView({ ...s, testCall: { ...call, hideDn: true } }, "a").testCall?.test.dn, null, "HIDE DN");
});

test("a phone gets only the whispers to its Agent, without the other recipients or their replies (§11.164)", () => {
  const at = "2026-10-30T00:00:00.000Z";
  const w: Whisper = {
    id: "w",
    to: ["a", "b"],
    text: "Your seal grows warm",
    replies: { b: { text: "!", at } },
    createdAt: at,
  };
  const s = { ...table(null as never, [char({ id: "a" }), char({ id: "b" }), char({ id: "c" })]), whispers: [w] };
  assert.deepEqual(toPlayerView(s, "a").whispers, [{ ...w, to: ["a"], replies: {} }]);
  assert.deepEqual(toPlayerView(s, "b").whispers[0]?.replies, { b: { text: "!", at } });
  assert.deepEqual(toPlayerView(s, "c").whispers, [], "an Agent not whispered to");
  assert.deepEqual(toPlayerView(s, null).whispers, [], "the table screen");
});

test("Round 0 is setup: nobody can act until Round 1 begins (p.176)", () => {
  const s = table(enc([pc("a"), threat("t")], { round: 0 }));
  assert.equal(canAct(s, pc("a")), false);
  assert.equal(canAct(table(enc([pc("a")], { round: 1 })), pc("a")), true);
});

test("turnMark: what the GM taps on a row", () => {
  const s = (o: Partial<Encounter> = {}) => table(enc([pc("a"), threat("t")], o));
  const mark = (c: Combatant, o: Partial<Encounter> = {}) => turnMark(s(o), c);
  assert.equal(mark(pc("a")), "ready");
  assert.equal(mark(pc("a", { acted: true })), "done");
  assert.equal(mark(pc("a", { acted: true, held: true })), "held");
  assert.equal(mark(pc("a"), { currentId: "a" }), "acting");
  assert.equal(mark(pc("a", { ambushed: true })), "ambushed");
  assert.equal(mark(pc("a", { ambushed: true }), { round: 0 }), "ambushed", "marked in setup, before Round 1");
  assert.equal(mark(pc("a", { ambushed: true }), { round: 2 }), "ready", "ambush ends with Round 1");
  assert.equal(turnMark(table(enc([threat("t", { wounds: 99, maxWounds: 6 })])), threat("t", { wounds: 99 })), "out");
});

test("roundEndReminders: held actions are lost and ambushes end (p.177)", () => {
  const e = enc([pc("h", { acted: true, held: true }), threat("t", { label: "Boyz", ambushed: true })]);
  assert.deepEqual(
    roundEndReminders(e, (c) => (c.kind === "pc" ? "Aurelian" : c.label)),
    ["Aurelian: the held action is lost (p.187)", "Boyz: no longer ambushed, acts in Round 2 (p.177)"],
  );
  assert.deepEqual(
    roundEndReminders({ ...e, round: 2 }, () => "x"),
    ["x: the held action is lost (p.187)"],
  );
});

test("toPlayerView: the undo trail stays off the phones", () => {
  const s = table(enc([pc("a")], { back: "Aurelian's Turn" }));
  assert.equal(toPlayerView(s, null).encounter!.back, null);
});

// Issue #350, rules-flow §11.208: allies sit on the Agents' side.
test("an ally is on the Agents' side: the players pick it, the Threats go after it", () => {
  const ally = threat("k", { ally: true, controllerId: "ch-a" });
  assert.equal(sideOf(ally), "agents");
  assert.equal(sideOf(threat("t")), "threats");
  // Every Agent acted; the ally still holds the Agents' side up, so the Threats wait their turn.
  const s = table(enc([pc("a", { acted: true }), ally, threat("t")], { lastSide: "threats" }));
  assert.equal(sideUpNext(s), "agents");
  const after = table(enc([pc("a", { acted: true }), { ...ally, acted: true }, threat("t")], { lastSide: "agents" }));
  assert.equal(sideUpNext(after), "threats");
  assert.equal(isRunBy(ally, "ch-a"), true);
  assert.equal(isRunBy(ally, "ch-b"), false);
  assert.equal(isRunBy({ ...ally, controllerId: null }, "ch-a"), false, "a GM-run ally is nobody's phone's");
});

test("toPlayerView: an ally is never hidden or cut to bars", () => {
  const ally = threat("k", { ally: true, visibility: "hidden" });
  const bars = threat("v", { ally: true, visibility: "bars" });
  const [k, v] = toPlayerView(table(enc([ally, bars])), "x").encounter!.combatants as ThreatCombatant[];
  assert.equal(k?.id, "k");
  assert.ok(k?.stats, "a hidden-marked ally still shows");
  assert.ok(v?.stats, "an ally's stat block reaches the phones");
});

test("toPlayerView: npcId reaches the phones on an ally only", () => {
  const rows = [
    threat("a", { ally: true, npcId: "n1" }),
    threat("t", { npcId: "n2" }),
    threat("b", { npcId: "n3", visibility: "bars" }),
  ];
  const out = toPlayerView(table(enc(rows)), "x").encounter!.combatants as ThreatCombatant[];
  assert.deepEqual(
    out.map((c) => c.npcId),
    ["n1", null, null],
  );
});

test("FIGHTS AS: what a Follower, an Ally and a Threat may do", () => {
  assert.deepEqual(
    (["follower", "ally", "threat"] as const).map((f) => [canGive(f), canBeEnemy(f), playerMayRun(f)]),
    [
      [true, false, true],
      [false, false, false],
      [true, true, true],
    ],
  );
});

test("toPlayerCodex: a given NPC reaches the phones with its stat block, FIGHTS AS stays the GM's", () => {
  const npc = (id: string, o: object) => ({
    id,
    ...CodexInput.npc.parse({ name: id, fightsAs: "follower", statSource: { kind: "bestiary", threatId: "ork-boy" } }),
    followsId: null,
    followerStats: null,
    ...o,
  });
  const codex: Codex = {
    factions: [],
    adventures: [],
    locations: [],
    npcs: [npc("given", { followsId: "ch-a", followerStats: orkBoy }), npc("unseen", { followerStats: orkBoy })],
    handouts: [],
    items: [],
    sessions: [],
    customThreats: [],
    archetypeThreats: [],
  };
  const out = toPlayerCodex(codex, "ch-b").npcs;
  assert.deepEqual(
    out.map((n) => n.id),
    ["given"],
    "a hidden NPC not given stays off the phones",
  );
  assert.equal(out[0]?.followsId, "ch-a");
  assert.equal(out[0]?.followerStats, null, "another Agent's phone doesn't get its stat block");
  assert.equal(out[0]?.fightsAs, "threat", "the category never leaves the GM");
  assert.equal(toPlayerCodex(codex, "ch-a").npcs[0]?.followerStats?.name, orkBoy.name, "the Agent it follows does");
  assert.equal(toPlayerCodex(codex, null).npcs[0]?.followerStats, null, "the table screen doesn't");
});

test("xpNotices: one Agent's award names their new Rank, and the last one to 100 XP opens the Ascension (Core pp.146–147)", () => {
  const a = char({ id: "a", name: "Kael", xp: 36 });
  const b = char({ id: "b", name: "Vex", xp: ASCENSION_XP });
  const toA = (n: number) => (c: Character) => (c.id === "a" ? n : 0);
  assert.deepEqual(xpNotices({ characters: [a, b], tier: 1, award: toA(0) }), []);
  assert.deepEqual(xpNotices({ characters: [a, b], tier: 1, award: toA(4) }), ["Kael reached Rank 2 (Core p.146)"]);
  assert.deepEqual(xpNotices({ characters: [a, b], tier: 1, award: toA(ASCENSION_XP - 36) }), [
    "Kael reached Rank 3 (Core p.146)",
    `Everyone has earned ${ASCENSION_XP} XP in Tier 1: the group may Ascend (Core p.147)`,
  ]);
  // No Tier above the last to Ascend to.
  assert.deepEqual(xpNotices({ characters: [b], tier: MAX_TIER, award: () => 1 }), []);
});
