// The Wrath & Glory ruleset for InconsisTable (its P3, stage 1: the rules a sheet, the pools and a called Test need).
// Built from this repo's own constants and rules data, so no number or page is retyped from memory. The output is
// private content: write it with `bun packages/data/port/write.ts <file>` and import it through InconsisTable's
// /library; never commit it to the InconsisTable repo (its ADR 0001).
//
// What the manifest cannot say yet is listed in InconsisTable's docs/p3-plan.md; here it is simply left out.
import {
  AMMO_TYPES,
  ASCENSION_XP,
  MAX_TIER,
  Attitude,
  ATTITUDE_DN,
  ATTRIBUTE_NAMES,
  AdventureStatus,
  BLIGHTED_SOUL,
  BeatType,
  ATTRIBUTES,
  CONDITIONS,
  corruptionLevel,
  CHAOS_SPAWN_AT,
  CodexInput,
  ENDURING_LIFE,
  FactionStance,
  FightsAs,
  canBeEnemy,
  canGive,
  playerMayRun,
  MAX_FACTION_KEYWORDS,
  MAX_HAZARDS,
  MAX_TABLE_LINES,
  CampaignSetup,
  MAX_PENDING_SPENDS,
  MAX_SPEND_AMOUNT,
  MAX_UPGRADES,
  Overrides,
  QUICK_NPC,
  RARITY_DN,
  MAX_MUTATIONS,
  MOB_MIN,
  MONSTROUS_IMMUNE,
  THREAT_PROFILES,
  SEVERITIES,
  SKILLS,
  Threat,
  ThreatSize,
  TIMED_CONDITIONS,
  UPGRADE_SLOTS,
  type Attribute,
  type Skill,
} from "@wg/shared";
import { ADVENTURE_STATUS } from "../../../apps/web/components/gm/prep/constants.ts";
import { COMBAT_OPTION_GROUPS } from "../../../apps/web/lib/combat-options/combat-options.ts";
import { rulesList } from "../index.ts";
import { buildParams } from "./build-params.ts";
import { withVietnamese } from "./labels-vi.ts";
import { withMeanings } from "./meanings.ts";
import { prepTables } from "./generators.ts";
import { bookTables, TABLES } from "./tables.ts";

/** The most words of this repo's own a codex pack entry's summary or a hazard row's effect holds. */
export const SUMMARY_MAX = 200;

/** "Ballistic Skill" → "ballisticSkill": the camelCase ids the manifest asks for. */
export const idOf = (name: string) =>
  name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w, i) => (i === 0 ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1).toLowerCase()))
    .join("");

const attrPath = (a: Attribute) => `attr.${idOf(a)}`;
// The derived ids of an Attribute's total and bonus on the sheet: `strengthTotal` is the one Skills already read.
const attrTotalId = (a: Attribute) => `${idOf(ATTRIBUTE_NAMES[a])}Total`;
const attrBonus = (a: Attribute) => `${idOf(ATTRIBUTE_NAMES[a])}Bonus`;
// Skills and Attribute Tests roll the Attribute's total: Powered (X) armour adds X to Strength (p.232, rules-flow
// §11.160). No Trait reads Strength, so the Traits keep the rating.
const attrTotal = (a: Attribute) => (a === "S" ? "derived.strengthTotal" : attrPath(a));
// An unset value reads as 0: a sheet typed by hand rarely fills every Skill and bonus.
const opt = (path: string) => `(has(${path}) ? ${path} : 0)`;
// The additive bonuses of `Mods` (state.ts): the GM types them until entries can carry effects.
const MODS = {
  maxWounds: "Max Wounds",
  maxShock: "Max Shock",
  defence: "Defence",
  resilience: "Resilience",
  resolve: "Resolve",
  conviction: "Conviction",
  influence: "Influence",
  speed: "Speed",
  determination: "Determination",
  passiveAwareness: "Passive Awareness",
  maxTraumatic: "Max Traumatic Injuries",
} as const;
const mod = (k: keyof typeof MODS) => opt(`mod.${k}`);

// The three parts of CharacterDetail as the sheet labels them (apps/web/components/ui/character-detail), and their cap.
const DETAIL = [
  ["appearance", "Appearance"],
  ["past", "Your past"],
  ["personality", "Your personality"],
] as const;
const DETAIL_MAX = 4000;

// Traits, pp.36-37 and the sheet (deriveStats, state.ts). All have a minimum of 1 (p.36), except the last two rows.
const TRAITS: { id: string; label: string; expr: string; cite: string }[] = [
  {
    id: "maxWounds",
    label: "Max Wounds",
    expr: `max(1, attr.t + 2 * campaign.tier + ${mod("maxWounds")})`,
    cite: "Core pp.36-37",
  },
  {
    id: "maxShock",
    label: "Max Shock",
    expr: `max(1, attr.wil + campaign.tier + ${mod("maxShock")})`,
    cite: "Core pp.36-37",
  },
  { id: "defence", label: "Defence", expr: `max(1, attr.i - 1 + ${mod("defence")})`, cite: "Core pp.36-37" },
  {
    id: "resilience",
    label: "Resilience",
    expr: `max(1, attr.t + 1 + ${opt("armour.ar")} + ${mod("resilience")})`,
    cite: "Core pp.36-37",
  },
  { id: "resolve", label: "Resolve", expr: `max(1, attr.wil - 1 + ${mod("resolve")})`, cite: "Core p.37" },
  { id: "conviction", label: "Conviction", expr: `max(1, attr.wil + ${mod("conviction")})`, cite: "Core pp.36-37" },
  { id: "influence", label: "Influence", expr: `max(1, attr.fel - 1 + ${mod("influence")})`, cite: "Core p.37" },
  { id: "speed", label: "Speed", expr: `max(1, baseSpeed + ${mod("speed")})`, cite: "Core p.29" },
  {
    id: "determination",
    label: "Determination",
    expr: `max(1, attr.t + ${mod("determination")})`,
    cite: "Core pp.36-37",
  },
  {
    // Half the Awareness total, rounded up (rules-flow §11.6: Awareness, not Stealth).
    id: "passiveAwareness",
    label: "Passive Awareness",
    expr: `max(1, (derived.awareness + 1) / 2 + ${mod("passiveAwareness")})`,
    cite: "Core p.37",
  },
  {
    id: "maxTraumatic",
    label: "Max Traumatic Injuries",
    expr: `campaign.tier + 1 + ${mod("maxTraumatic")}`,
    cite: "Core pp.193-194",
  },
  { id: "rank", label: "Rank", expr: `min(3, 1 + ${opt("xp")} / 40)`, cite: "Core pp.146-147" },
];

// The Traits the GM may override (Overrides, state.ts): all but Passive Awareness and Max Traumatic Injuries.
const OVERRIDDEN: ReadonlySet<string> = new Set(Object.keys(Overrides.shape));

// The DN modifier of the Agent's Corruption level (Core p.286), as one expression over the points.
const corruptionModifier = () => {
  const steps: { from: number; modifier: number }[] = [];
  for (let p = 0; p <= CHAOS_SPAWN_AT; p++) {
    const { modifier } = corruptionLevel(p);
    if (steps.at(-1)?.modifier !== modifier) steps.push({ from: p, modifier });
  }
  // Built from the lowest level up, so the highest threshold is tested first.
  return steps
    .slice(1)
    .reduce((rest, s) => `${opt("res.corruption")} >= ${s.from} ? ${s.modifier} : (${rest})`, `${steps[0]!.modifier}`);
};

const rules = new Map(rulesList().map((r) => [`${r.kind}/${r.name}`, r]));
const conditionCite = (name: string) => {
  const r = rules.get(`condition/${name}`);
  if (!r) throw new Error(`no rules entry for the Condition ${name}`);
  return `Core p.${r.page}`;
};

// The printed page of a stat block term (rules/stat-block.json), cited like the Conditions are.
const statCite = (name: string) => {
  const r = rules.get(`stat/${name}`);
  if (!r) throw new Error(`no rules entry for the stat block term ${name}`);
  return `Core p.${r.page}`;
};

// The Threat classes (threat.ts ThreatClass), by their code on a stat block.
export const THREAT_CLASSES = { T: "troop", E: "elite", A: "adversary", M: "monstrous" } as const;

// A single Threat's state, as threatStatus (state.ts) gives it: past Max Wounds an Adversary is the GM's call and any
// other class is Slain; past Max Shock a Troop is Slain and any other class Exhausted (p.324, rules-flow §11.10).
const OVER_WOUNDS = "res.wounds > derived.maxWounds";
const OVER_SHOCK = "(has(stat.shock) && res.shock > stat.shock)";
// The Threat's class follows the campaign's Tier live (its column for that Tier, p.323), where this repo fixes it when
// the Threat joins the fight (addThreat in apps/api/src/encounter/encounter.actions.ts). The pack writes all five
// columns for every Threat, so the column always exists.
const CLASS = "at(class, campaign.tier)";
// A Mob is a Threat that carries the members resource: the platform creates it only once the start field is set,
// which spawning a pack entry with a member count does (addThreat, encounter.actions.ts:137-138). threatStatus reads a
// Mob by its members alone (p.325): Slain at none, the Resolve reminder while half or more are slain (rules-flow
// §11.13), and none of a single Threat's states.
const MOB = "has(res.members)";
const SINGLE = `!${MOB}`;
const THREAT_STATES = [
  {
    id: "slain",
    label: "Slain",
    when: `(${MOB} && res.members == 0) || (${SINGLE} && ((${OVER_WOUNDS} && ${CLASS} != "adversary") || (!(${OVER_WOUNDS}) && ${OVER_SHOCK} && ${CLASS} == "troop")))`,
  },
  {
    id: "halfSlain",
    label: "Resolve DN 3 at Round end",
    when: `${MOB} && res.members > 0 && res.members * 2 <= mob.start`,
  },
  {
    id: "dyingOrDead",
    label: "Dying or dead (GM)",
    when: `${SINGLE} && ${OVER_WOUNDS} && ${CLASS} == "adversary"`,
  },
  {
    id: "threatExhausted",
    label: "Exhausted",
    when: `${SINGLE} && !(${OVER_WOUNDS}) && ${OVER_SHOCK} && ${CLASS} != "troop"`,
  },
  { id: "threatWounded", label: "Wounded", when: `${SINGLE} && !(${OVER_WOUNDS}) && !${OVER_SHOCK} && res.wounds > 0` },
].map((s) => ({ ...s, entities: ["threat"] }));

// An Agent's states as pcStatus gives them (pp.193-196): Dead is an Annihilated Agent (p.194) or one past its Traumatic
// Injuries, and a Dead Agent is neither Dying nor Wounded.
// The Mutations whose printed effect changes a rule the ruleset runs, read from the Agent's held keys (the book row's id,
// as `hasMutation` reads a sheet's `mutations`; Core pp.289, 294).
const holds = (id: string) => `(has(mutations) && contains(mutations, "${id}"))`;
const ENDURING = holds(ENDURING_LIFE);
// With Enduring Life the Agent is never Dead, whether from Traumatic Injuries or Annihilation (p.294, rules-flow §11.185).
const DEAD = `!${ENDURING} && ((has(annihilated) && annihilated) || ${opt("traumatic")} > derived.maxTraumatic)`;
const DYING = `!(${DEAD}) && res.wounds > derived.maxWounds`;

// What one hit does (the platform's `health.harm`): pcHit for an Agent, combatant.adjust for a Threat (state.ts,
// apps/api/src/encounter/encounter.actions.ts:550-577). Every expression reads the actor before the hit.
const HARM = {
  cite: "Core pp.193-199, pp.324-325",
  wounds: "wounds",
  shock: "shock",
  // Every member has 1 Wound: Wounds remove members, healing restores them up to the starting size, and one hit of
  // Shock over the members' Max Shock removes one (p.325, rules-flow §11.9).
  mob: { members: "members", start: "mob.start" },
  profiles: [
    {
      entities: ["agent"],
      // Exhausted: past Max Shock, or the Condition from another source (isExhausted, p.199, rules-flow §11.12).
      spent: { when: "res.shock > derived.maxShock", conditions: ["exhausted"] },
      // Dying (pcStatus): a Wound is one Traumatic Injury per hit (rules-flow §11.11), any healing ends it, and
      // becoming Dying adds Prone (p.193).
      felled: { when: DYING, injuries: "traumatic", condition: "prone", healTo: "derived.maxWounds" },
      // One hit over twice Max Wounds, counted after Resilience (p.194, rules-flow §11.7).
      // Enduring Life makes it an ordinary hit and sets no flag (§11.185).
      // ponytail: Enduring Life puts `over` past any hit (the op takes 100 at most); a `destroyed.when` would say it plainly.
      destroyed: { over: `${ENDURING} ? 1000 : 2 * derived.maxWounds`, field: "annihilated" },
      // Determination turns Wounds into Shock (p.196); the op refuses an Exhausted Agent (p.199, rules-flow §11.172).
      convert: true,
    },
    {
      entities: ["threat"],
      // A Threat printed with "–" never suffers Shock (p.324).
      shockless: "!has(stat.shock)",
      spent: { when: OVER_SHOCK, conditions: ["exhausted"] },
      // No Dying, Traumatic Injury or Annihilation: an Adversary past Max Wounds is the GM's call (rules-flow §11.10).
    },
  ],
};

// A Wounded Agent has +1 DN on every Test (p.193). The GM says so on the call with a mark, off until ticked, as this repo
// leaves it to the GM (callDn adds only the Corruption modifier; rules-flow §11.212).
const WOUNDED = "(ctx.wounded ? 1 : 0)";
const WOUNDED_MARK = { wounded: { label: "Wounded (+1 DN)", cite: "Core p.193" } };
// Where the call form starts (InconsisTable's house decision #236): DN 3 is the table's own ruling (rules-flow §11.212).
const CALL_DEFAULTS = { dn: 3, bonus: 0 } as const;
// A psyker sustaining powers has +2 DN to every Test per power (p.265, sustainPenalty, rules-flow §11.180): the powers
// are a list field shown as chips, the GM's to add and end, and the DN reads their count.
const SUSTAIN = "derived.sustainDn";
const sustaining = {
  type: "list",
  label: "Sustaining",
  chips: true,
  visibility: "party",
  cite: "Core p.265",
} as const;
const SUSTAIN_DN = {
  id: "sustainDn",
  label: "Sustaining: DN",
  expr: "has(sustaining) ? 2 * count(sustaining) : 0",
  visibility: "party",
  cite: "Core p.265",
} as const;
// Who manifests a power (the tracker's PSYCHIC POWERS panel, §11.180): Psychic Mastery rated, or the PSYKER Keyword.
const PSYKER = `${opt("skill.psychicMastery")} > 0 || (has(keywords) && contains(keywords, "PSYKER"))`;

// What the call form and a called Test's card call each Test and input (InconsisTable's house decision #77), in the
// words of this repo's call form (TEST_KIND_LABELS, test-call.ts). The options are the printed Skill and Attribute names.
const INPUT_WORDS = { dn: "DN", bonus: "Bonus dice" } as const;
const SKILL_WORDS = () => Object.fromEntries((Object.keys(SKILLS) as Skill[]).map((s) => [idOf(s), s]));
// A Threat's choices in words, where the sheet and InconsisTable's creature editor name them (rules-flow §11.217).
const firstCapital = (values: readonly string[]) =>
  Object.fromEntries(values.map((v) => [v, v[0]!.toUpperCase() + v.slice(1)]));
const FACTION_WORDS = {
  ...firstCapital(Threat.shape.faction.options.map(idOf)),
  imperial: "Imperium",
  tau: "T'au",
};
const SIZE_WORDS = { ...firstCapital(ThreatSize.options.map(idOf)), avg: "Average" };
const ATTRIBUTE_WORDS = () => Object.fromEntries(ATTRIBUTES.map((a) => [idOf(a), ATTRIBUTE_NAMES[a]]));

// What a player may ask the GM to spend, or the GM does in one tap (InconsisTable's house decision #84): this repo's
// spend kinds (spendCost, spend.ts; spend.actions.ts), each with its cost and what it runs. The dice stay physical.
const LOST = `${opt("res.corruption")} >= ${CHAOS_SPAWN_AT}`;
// The spends asked of a running fight: Seize, Aware, Determination and Manifest.
const FIGHT_ONLY: ReadonlySet<string> = new Set([
  "seize",
  "aware",
  "determination",
  "manifest",
  "allyDamage",
  "allyDetermination",
]);
// An ally (a Threat on the Agents' side, rules-flow §11.208) rolls Determination as its Toughness dice free, or its stat
// block's printed roll for 1 Glory instead of the Ruin it names, offered only when that beats Toughness (allyDetermination,
// threat.ts). The pack carries the printed roll only when the block prints the plain "Spend N Ruin to roll Nd6".
const ALLY_PAID_ROLL = `${opt("determination.cost")} == 1 && ${opt("determination.pool")} > ${opt("attr.t")}`;
const spends = ({ ledger }: { ledger: boolean }) =>
  [
    // Wrath: Reroll Failures (p.164). The reroll is at the table: the app takes the Wrath.
    { id: "reroll", label: "Reroll failures", cost: [{ resource: "wrath", amount: "1" }], cite: "Core p.164" },
    {
      // Wrath: Restore Shock, Rank + Tier (restoreShockAmount), only while conscious and with Shock to restore (p.196).
      id: "restoreShock",
      label: "Restore Shock",
      cost: [{ resource: "wrath", amount: "1" }],
      if: `res.shock > 0 && !(${DEAD}) && !(${DYING})${ledger ? ` && !(${LOST})` : ""}`,
      run: [
        {
          primitive: "health.harm",
          op: "hit",
          input: { actorId: "ctx.self", shock: "-(derived.rank + campaign.tier)" },
        },
      ],
      cite: "Core p.164, p.196",
    },
    // Glory: one per extra die or point of damage (p.165), up to 10 a request (MAX_SPEND_AMOUNT) and to the pool.
    ...(["dice", "damage"] as const).map((what) => ({
      id: what === "dice" ? "gloryDice" : "gloryDamage",
      label: what === "dice" ? "Glory dice" : "Glory damage",
      cost: [{ pool: "glory", amount: `ctx.${what}` }],
      inputs: { [what]: { label: what === "dice" ? "Dice" : "Damage", min: 1, max: String(MAX_SPEND_AMOUNT) } },
      cite: "Core p.165",
    })),
    {
      // Seize the Initiative: the run op takes its own Glory and checks the Seize limit (p.177, rules-flow §11.1).
      id: "seize",
      label: "Seize the Initiative",
      cost: [{ pool: "glory", amount: "1", byRun: true }],
      // An Agent is always on the party side; an ally is a Threat there (InconsisTable's house decision #228, §11.208).
      if: "ctx.fight.in && ctx.fight.party",
      run: [{ primitive: "initiative.sides", op: "seize", input: { id: "ctx.self" } }],
      entities: ["agent", "threat"],
      cite: "Core p.177",
    },
    {
      // Aware of the ambush: 1 Glory to act in Round 1 (p.177, rules-flow §11.177).
      id: "aware",
      label: "Aware of the ambush",
      cost: [{ pool: "glory", amount: "1", byRun: true }],
      if: "ctx.fight.barred && ctx.fight.party",
      run: [{ primitive: "initiative.sides", op: "lift", input: { id: "ctx.self" } }],
      entities: ["agent", "threat"],
      cite: "Core p.177",
    },
    {
      // Determination: the Icons rolled turn as many Wounds into Shock, free, never while Exhausted (pp.196, 199;
      // rules-flow §11.172). Mortal Wounds cannot be turned: the GM judges before accepting.
      id: "determination",
      label: "Determination",
      cost: [],
      if: "res.wounds > 0",
      inputs: { icons: { label: "Icons rolled", min: 1, max: "max(1, res.wounds)" } },
      run: [{ primitive: "health.harm", op: "convert", input: { actorId: "ctx.self", amount: "ctx.icons" } }],
      cite: "Core p.196, p.199",
    },
    {
      // Glory for an ally's damage, as an Agent's (p.165, ALLY_SPEND_KINDS, §11.208).
      id: "allyDamage",
      label: "Glory damage",
      cost: [{ pool: "glory", amount: "ctx.damage" }],
      if: "ctx.fight.party",
      inputs: { damage: { label: "Damage", min: 1, max: String(MAX_SPEND_AMOUNT) } },
      entities: ["threat"],
      cite: "Core p.165",
    },
    {
      // An ally's printed Determination roll for 1 Glory (ALLY_PAID_ROLL). The roll is at the table and the GM turns
      // the Icons into Shock: this ruleset's Threat harm profile declares no convert (rules-flow §11.211).
      id: "allyDetermination",
      label: "Paid Determination",
      cost: [{ pool: "glory", amount: "1" }],
      if: `ctx.fight.party && res.wounds > 0 && ${ALLY_PAID_ROLL}`,
      entities: ["threat"],
      cite: "Core p.196, p.323",
    },
    {
      // Manifest a psychic power: once a Round in a fight, whether or not it succeeds (p.259, rules-flow §11.181); only
      // with a Wrath Die showing 1 is Perils of the Warp offered, with the extra ones (pp.263-264; InconsisTable's house
      // decision #169, rules-flow §11.214).
      id: "manifest",
      label: "Manifest a power",
      cost: [],
      if: PSYKER,
      inputs: { ones: { label: "Wrath Dice showing 1", min: 0, max: "10" } },
      limit: { per: "round", max: 1 },
      then: { table: TABLES.perils, inputs: { ones: "ones" }, if: "ctx.ones >= 1" },
      entities: ["agent", "threat"],
      cite: "Core p.259, p.263",
    },
  ].map((x) => ({
    entities: ["agent"],
    ...x,
    // An ask made against the old pools is cleared when a session starts or ends (p.162, p.164, rules-flow §11.124);
    // one tied to the fight, when it ends (§11.122).
    clearOn: ["sessionStart", "sessionEnd", ...(FIGHT_ONLY.has(x.id) ? ["encounterEnd"] : [])],
  }));

// The items an Agent carries (InconsisTable's house decision #95), by the wargear entry's kind, which the wargear pack
// writes as a tag (creation-packs.ts): weapons and armour drawn as the build's cards, upgrades fitted to them (three at
// most, one per slot; Matched Pair by the GM only, pp.227-228, Apocrypha p.388, rules-flow §11.63-§11.64), counted
// ammunition and grenades the holder spends (p.229), and the rest as gear (pp.211-247).
const ITEM_KINDS = [
  { id: "weapon", label: "Weapons", tag: "weapon", card: "weapons", cite: "Core pp.211-226" },
  { id: "armour", label: "Armour", tag: "armour", card: "armour", cite: "Core pp.230-233" },
  {
    id: "upgrade",
    label: "Upgrades",
    tag: "upgrade",
    fits: { to: ["weapon", "armour"], max: MAX_UPGRADES, slot: "slot", gmTag: "pair" },
    cite: "Core pp.227-229",
  },
  { id: "ammo", label: "Ammunition", tag: "ammo", stacks: true, spend: true, cite: "Core p.229" },
  { id: "grenade", label: "Grenades and missiles", tag: "grenade", stacks: true, spend: true, cite: "Core p.229" },
  { id: "gear", label: "Gear", card: "gear", cite: "Core pp.229-247" },
].map((k) => ({ ...k, entry: "wargear", entities: ["agent"] }));
/** The item kind a wargear entry of this catalogue kind is carried as: the first that takes its tag, else gear. */
export const itemKindOf = (wargearKind: string) => ITEM_KINDS.find((k) => k.tag === wargearKind)?.id ?? "gear";
/** The item kinds that are counted, never given or fitted (p.229). */
export const COUNTED_KINDS: ReadonlySet<string> = new Set(ITEM_KINDS.filter((k) => k.stacks).map((k) => k.id));
// Requisition (pp.205-206, requisitionTest): DN Value + the Rarity's penalty, an Influence Test, open to an Agent with a
// Keyword in common, each one past the first a bonus die; [ANY] stands for one more of the Agent's Keywords not
// already matched (rules-flow §11.15).
const RARITY = Object.entries(RARITY_DN).reduceRight(
  (rest, [r, dn]) => `item.rarity == "${idOf(r)}" ? ${dn} : (${rest})`,
  "0",
);
const SHARED = "overlap(item.keywords, keywords)";
const MATCHES = `(${SHARED} + (contains(item.keywords, "[ANY]") && count(keywords) > ${SHARED} ? 1 : 0))`;
const ACQUIRE = {
  test: "requisition",
  inputs: {
    dn: [
      { label: "Value", value: opt("item.value") },
      { label: "Rarity", value: `has(item.rarity) ? (${RARITY}) : 0` },
    ],
    bonus: [{ label: "Keywords past the first", value: `max(0, ${MATCHES} - 1)` }],
  },
  if: `has(keywords) && has(item.value) && ${MATCHES} > 0`,
  // One Wargear Test and one Ammo Test a session; Grenades and Missiles are got as Ammo (p.205, p.229).
  limits: [
    { kinds: ["weapon", "armour", "upgrade", "gear"], max: 1 },
    { kinds: ["ammo", "grenade"], max: 1 },
  ],
  // A failed Test may buy Icons with Wealth, 1 each (p.205).
  topUp: { resource: "wealth" },
  // 3 Ammo, or 5 Grenades or Missiles less the Rarity penalty (p.229, requisitionYield).
  quantity: `contains(item.tags, "grenade") ? 5 - (has(item.rarity) ? (${RARITY}) : 0) : 3`,
  cite: "Core pp.205-206, p.229",
};
const requisition = () => ({
  kind: "poolSuccesses",
  ...POOL,
  entities: ["agent"],
  pool: "derived.influence",
  // Every input is the acquisition's, so the Wounded +1 DN (p.193) has no mark here and reads the Wounds.
  target: `ctx.dn + (has(res.wounds) && res.wounds > 0 ? 1 : 0) + ${SUSTAIN}`,
  inputs: { dn: "int", bonus: "int" },
  inputDefaults: CALL_DEFAULTS,
  label: "Requisition Test",
  inputLabels: { dn: INPUT_WORDS.dn, bonus: INPUT_WORDS.bonus },
  offers: WRATH_OFFERS,
  cite: "Core pp.205-206",
});

// What a called Test's result offers the GM, one tap each (InconsisTable's house decision #80). A Wrath Critical earns
// the party 1 Glory, and the GM may take 1 Ruin for a Complication in place of narrating it (pp.163-164, p.320).
const WRATH_OFFERS = [
  {
    id: "wrathCritical",
    label: "Wrath Critical",
    when: "result.flags.critical",
    changes: [{ pool: "glory", by: "1" }],
    cite: "Core pp.163-164",
  },
  {
    id: "complicationRuin",
    label: "Complication",
    when: "result.flags.complication",
    changes: [{ pool: "ruin", by: "1" }],
    cite: "Core p.163, p.320",
  },
];
// A failed Corruption Test gains DN − Icons, doubled on a Complication, and earns the GM 1 Ruin, in one tap as
// character.corrupt (pp.286, 320; corruptionGain, rules-flow §11.134). The DN is the one the Agent rolled against.
const CORRUPTION_OFFER = {
  id: "corruptionGain",
  label: "Gain the Corruption",
  when: "!result.passed",
  changes: [
    { resource: "corruption", by: "max(0, result.target - result.total) * (result.flags.complication ? 2 : 1)" },
    { pool: "ruin", by: "1" },
  ],
  cite: "Core p.286, p.320",
};
// A failed Fear Test earns the GM 1 Ruin (p.320); the GM marks a Resolve Test as one against Fear (p.199).
const FEAR = { fear: { label: "Fear", cite: "Core p.199" } };
const FEAR_OFFER = {
  id: "fearRuin",
  label: "Failed Fear",
  when: 'ctx.fear && ctx.trait == "resolve" && !result.passed',
  changes: [{ pool: "ruin", by: "1" }],
  cite: "Core p.199, p.320",
};

// The Conditions the book prints with a rating that stacks: Hindered (2) and Bleeding (3) (p.197), Vulnerable (2) (the
// Critical Hit table, p.198). The rest are held or not (addCondition, lookups.ts; rules-flow §11.188).
export const RATED = new Set(["Hindered", "Bleeding", "Vulnerable"]);
// A line for the side running the fight while a combatant holds the Condition (TURN_START_REMINDERS and
// TURN_END_REMINDERS, state.ts; pp.198-200), in this ruleset's words.
const CONDITION_LINES: Record<string, { at: "turnStart" | "turnEnd"; text: string }> = {
  "On Fire": {
    at: "turnStart",
    text: "On Fire: 1d3 Mortal Wounds; an Action and Prone with DN 3 Athletics puts it out",
  },
  Poisoned: { at: "turnStart", text: "Poisoned: a Toughness Test to shake it off" },
  Frenzied: { at: "turnStart", text: "Frenzied: DN 3 Willpower Test to resist" },
  Bleeding: { at: "turnEnd", text: "Bleeding: 1 Mortal Wound per stack; DN 4 Toughness stops it" },
};

// The Round's end (roundEndReminders, state.ts): a held action is lost (p.187), and the ambushed act normally from
// Round 2 (p.177). A Mob with half or more slain (p.325) is the Threat's `halfSlain` state: a reminder is read on every
// actor type and an Agent has no members to read (rules-flow §11.188).
const REMINDERS = [
  { id: "heldLost", at: "roundEnd", text: "The held action is lost", if: "held", cite: "Core p.187" },
  {
    id: "ambushOver",
    at: "roundEnd",
    text: "No longer ambushed: acts in Round 2",
    if: "round == 1 && barred",
    cite: "Core p.177",
  },
  // The sustaining psyker's +DN, at the start of each of its Turns (sustainTurnReminder, psychic.ts).
  {
    id: "sustaining",
    at: "turnStart",
    text: "Sustaining powers: +2 DN to every Test per power",
    if: "has(sustaining) && count(sustaining) > 0",
    cite: "Core p.265",
  },
];

// Enduring Life: 1d6 Corruption for each Traumatic Wound taken (p.294, §11.185). A notice holds once per Injury reached,
// so each added Injury tells the GM one roll, as character.adjust does.
// ponytail: up to 10 Traumatic Injuries, far past any Max (Tier + 1); more rules if a table goes past it.
const ENDURING_NOTICES = Array.from({ length: 10 }, (_, i) => ({
  id: `enduringLife${i + 1}`,
  when: "crossed",
  entities: ["agent"],
  if: `${ENDURING} && ${opt("traumatic")} >= ${i + 1}`,
  text: "{name}: Enduring Life, roll 1d6 Corruption",
  cite: "Core p.294",
}));

// A hit on a psyker sustaining powers calls for a Willpower Test or every sustained power ends (p.265): DN the Wounds and
// Shock that hit did, plus the sustaining penalty (sustainHitReminder, psychic.ts; rules-flow §11.182, §11.215).
const SUSTAIN_HIT = {
  id: "sustainHit",
  when: "crossed",
  entities: ["agent", "threat"],
  if: "has(sustaining) && count(sustaining) > 0",
  rises: `${opt("res.wounds")} + ${opt("res.shock")}`,
  params: { dn: `ctx.rose + ${SUSTAIN}` },
  text: "{name} was hit while sustaining: Willpower Test DN {dn}, or all sustained powers end",
  cite: "Core p.265",
};

// Rank rises by 1 per 40 XP earned, to 3 (Core p.146): one notice per Rank reached, as session.end names it.
const RANKS = [2, 3] as const;
// The Corruption levels a gain enters (corruptionLevel, Core p.286): each but Chaos Spawn calls for a Mutation Test at
// DN 3 plus the level's modifier (p.287, mutationDns, rules-flow §11.135), and Chaos Spawn gives the Agent to the GM.
const corruptionSteps = () => {
  const steps: { from: number; name: string; modifier: number; chaosSpawn: boolean }[] = [];
  for (let p = 1; p <= CHAOS_SPAWN_AT; p++) {
    const l = corruptionLevel(p);
    if (l.level !== corruptionLevel(p - 1).level) steps.push({ from: p, ...l });
  }
  return steps;
};

const POOL = {
  die: 6,
  // 4 or 5 is an Icon, 6 an Exalted Icon worth two (p.159); a surplus Exalted Icon may be Shifted (p.165).
  bands: [
    { id: "exalted", from: 6, to: 6, worth: 2 },
    { id: "icon", from: 4, to: 5, worth: 1 },
  ],
  // One die of every pool is the Wrath Die (p.159): 6 is a Wrath Critical, 1 a Complication (p.163).
  special: { label: "Wrath Die", count: 1, flags: { critical: { from: 6, to: 6 }, complication: { from: 1, to: 1 } } },
  shift: "exalted",
  modifier: "ctx.bonus",
} as const;

// The entity type each catalogue kind of the ledger builder is held in, by the keys of the builder's `Creation` type
// and `wargear` (InconsisTable's ADR 0011). A pack entry of one of these types carries the builder's record.
export const CATALOGUE_KINDS = {
  keywords: "keyword",
  factions: "faction",
  "sub-factions": "subFaction",
  species: "species",
  backgrounds: "background",
  "option-groups": "optionGroup",
  archetypes: "archetype",
  talents: "talent",
  packages: "package",
  disciplines: "discipline",
  powers: "power",
  languages: "language",
  wargear: "wargear",
} as const;
export type CatalogueKind = keyof typeof CATALOGUE_KINDS;

// The catalogue's entity types. None is built or fought, so none is an actor; wargear is an `item`, every other kind an
// `ability` (the platform's other non-actor bases, `condition` among them, fit none better). The fields repeat a few of
// the record's numbers to browse and filter by; the record itself is the entry's `record`.
function catalogueEntities(params: ReturnType<typeof buildParams>) {
  const party = { visibility: "party" } as const;
  const xp = { xp: { type: "int", label: "XP", min: 0, ...party } };
  const fields: Partial<Record<(typeof CATALOGUE_KINDS)[CatalogueKind], Record<string, unknown>>> = {
    archetype: {
      tier: {
        type: "int",
        label: "Tier",
        min: params.tiers.min,
        max: params.tiers.max,
        ...party,
        cite: params.cites.archetypeTier,
      },
      ...xp,
    },
    species: { ...xp, speed: { type: "int", label: "Speed", min: 0, ...party, cite: "Core p.29" } },
    talent: xp,
    package: xp,
    power: xp,
    wargear: {
      kind: { type: "enum", label: "Kind", values: params.vocabulary.wargearKinds, ...party },
      value: { type: "int", label: "Value", min: 0, max: 30, ...party },
      rarity: { type: "enum", label: "Rarity", values: params.rarity.order.map(idOf), ...party },
      // What a requisition reads (p.205) and the slot an upgrade takes on its host (pp.227-228, rules-flow §11.64).
      keywords: { type: "list", label: "Keywords", ...party, cite: "Core p.205" },
      slot: { type: "enum", label: "Upgrade slot", values: [...UPGRADE_SLOTS], ...party, cite: "Core p.227" },
      // A weapon's numbers, which a strike reads (house decision #99), cited as the stat block terms are.
      damage: { type: "int", label: "Damage", min: 0, ...party, cite: statCite("Damage and Extra Damage Dice") },
      ed: { type: "int", label: "Extra Damage Dice", min: 0, ...party, cite: statCite("Damage and Extra Damage Dice") },
      ap: { type: "int", label: "AP", max: 0, ...party, cite: statCite("Armour Penetration") },
      salvo: { type: "int", label: "Salvo", min: 0, ...party, cite: statCite("Salvo") },
      melee: { type: "bool", label: "Melee", ...party, cite: statCite("Range") },
      addStrength: { type: "bool", label: "Adds Strength", ...party, cite: "Core pp.211-213" },
      traits: { type: "text", label: "Traits", maxLength: 200, ...party, cite: "Core p.208" },
    },
  };
  const labels: Record<CatalogueKind, string> = {
    keywords: "Keyword",
    factions: "Faction",
    "sub-factions": "Sub-faction",
    species: "Species",
    backgrounds: "Background table",
    "option-groups": "Option group",
    archetypes: "Archetype",
    talents: "Talent",
    packages: "Package",
    disciplines: "Psychic discipline",
    powers: "Psychic power",
    languages: "Language",
    wargear: "Wargear",
  };
  return (Object.entries(CATALOGUE_KINDS) as [CatalogueKind, (typeof CATALOGUE_KINDS)[CatalogueKind]][]).map(
    ([kind, id]) => ({
      id,
      label: labels[kind],
      base: kind === "wargear" ? "item" : "ability",
      fields: fields[id] ?? {},
    }),
  );
}

// What this repo's codex holds beside an entry's name and texts (CodexInput, packages/shared/src/codex.ts), so a
// campaign moved over keeps it (InconsisTable's house decision #71). A field's visibility is what toPlayerCodex sends: a
// value it sends once the entry is revealed is `party`, the entry's own visibility hiding it until then; one it blanks
// is `gm`. Enum words are the editor's (codex-editor.tsx, beat-editor.tsx: the value in capitals). A link to another
// entry (`entry`, house decision #76) is one of this repo's foreign keys between codex rows.
const capOf = (s: { unwrap(): { maxLength: number | null } }) => s.unwrap().maxLength!;
const capitals = (values: readonly string[]) => Object.fromEntries(values.map((v) => [v, v.toUpperCase()]));
/** How a faction's Keywords join into its one text field (the codex has no list): as its card shows them. */
export const KEYWORD_JOIN = " · ";
export const CODEX = {
  kinds: {
    npc: {
      fields: {
        // Players see it (rules-flow §11.89). Neutral changes nothing and draws no chip (attitude-chip.tsx): the
        // converter leaves the field unset for it, and the GM may still pick it.
        attitude: {
          type: "enum",
          label: "Attitude",
          values: [...Attitude.options],
          labels: capitals(Attitude.options),
          // The modifier on a social Test's DN, worded as attitudeLabel words it (attitude-chip.tsx), none for 0.
          notes: Object.fromEntries(
            Attitude.options
              .filter((a) => ATTITUDE_DN[a] !== 0)
              .map((a) => [a, `${ATTITUDE_DN[a] < 0 ? "−" : "+"}${Math.abs(ATTITUDE_DN[a])} DN`]),
          ),
          // The chip draws a harder DN as a warning and has no positive colour (attitude-chip.tsx).
          tones: Object.fromEntries(Attitude.options.filter((a) => ATTITUDE_DN[a] > 0).map((a) => [a, "bad"])),
          visibility: "party",
          cite: "Core p.168",
        },
        role: { type: "text", label: "Role", maxLength: capOf(CodexInput.npc.shape.role), visibility: "party" },
        // The bestiary Threat it uses (StatSource `bestiary`), a pack entry's key; or the `quick` source, a Tier row of
        // the Quick NPC table (p.326) as a codex pack entry, with the one Skill the GM tweaks up (a house field the
        // table prints no column for, rules-flow §11.87).
        stats: { type: "ref", label: "Stat block", entity: "threat", visibility: "gm" },
        quick: { type: "ref", label: "Quick NPC stats", entity: "quickNpc", visibility: "gm", cite: "Core p.326" },
        specialty: {
          type: "enum",
          label: "Specialty Skill",
          values: Object.keys(SKILLS).map(idOf),
          labels: SKILL_WORDS(),
          visibility: "gm",
          cite: "Core p.326",
        },
        specialtyDice: { type: "int", label: "Specialty dice", min: 1, max: 20, visibility: "gm", cite: "Core p.326" },
        // `factionId`: players never receive it (toPlayerCodex).
        faction: { type: "entry", label: "Faction", kind: "faction", visibility: "gm" },
        // FIGHTS AS (FightsAs, codex.ts; rules-flow §11.208): players never see it. No value is a Threat, the default.
        fightsAs: {
          type: "enum",
          label: "Fights as",
          values: [...FightsAs.options],
          labels: capitals(FightsAs.options),
          visibility: "gm",
        },
      },
      // GIVE and TAKE BACK (§11.208; InconsisTable's house decisions #229, #231): the stat block is what a follower
      // fields as. A Follower can be given and fights only beside the Agents; an Ally is never given and only the GM runs
      // it; a Threat may be anything (canGive, canBeEnemy, playerMayRun).
      follow: {
        label: "Follows",
        stats: "stats",
        category: {
          field: "fightsAs",
          give: FightsAs.options.filter(canGive),
          foe: FightsAs.options.filter(canBeEnemy),
          playerRuns: FightsAs.options.filter(playerMayRun),
        },
      },
      // A printed NPC (#325, house decision #97): its name, role and stat block; its faction is the GM's to link, and
      // its printed notes stay in the book (§11.80).
      from: [{ entity: "npcPreset", values: { role: "role", stats: "stats", quick: "quick" } }],
    },
    // Players receive no faction. The card's ally hint (mixingHint, Core p.317) is computed from stance and Keywords,
    // which no field can say: it is not ported.
    faction: {
      fields: {
        stance: {
          type: "enum",
          label: "Stance",
          values: [...FactionStance.options],
          labels: capitals(FactionStance.options),
          visibility: "gm",
        },
        // The faction's Keywords as words, any written in (house decision #89); the ledger ruleset suggests the
        // Keyword entries' names (MAX_FACTION_KEYWORDS, MAX_KEYWORD_LENGTH; codex.ts).
        keywords: {
          type: "tags",
          label: "Keywords",
          maxItems: MAX_FACTION_KEYWORDS,
          writeIn: true,
          visibility: "gm",
          cite: "Core pp.375-378",
        },
      },
      // A printed faction by name (#325): a list cannot fill a tags field, so its Keywords are the GM's to write in.
      from: [{ entity: "factionPreset" }],
    },
    // Players receive no scene.
    scene: {
      fields: {
        type: {
          type: "enum",
          label: "Type",
          values: [...BeatType.options],
          labels: capitals(BeatType.options),
          visibility: "gm",
        },
        goal: { type: "text", label: "Goal", maxLength: capOf(CodexInput.beat.shape.goal), visibility: "gm" },
        outcome: { type: "text", label: "Outcome", maxLength: capOf(CodexInput.beat.shape.outcome), visibility: "gm" },
      },
      // A scene from a book event (house decision #97): its type, and its first printed Test as a prepared line.
      from: [
        {
          entity: "sceneEvent",
          values: { type: "type" },
          tests: {
            field: "tests",
            inputs: { skill: "skill", attribute: "attribute", trait: "trait", roll: "roll", dn: "dn" },
          },
        },
      ],
    },
    // The premise stays the entry's own text; the brief and the status are what a shown mission's phones read.
    adventure: {
      fields: {
        status: {
          type: "enum",
          label: "Status",
          values: [...AdventureStatus.options],
          labels: { ...ADVENTURE_STATUS },
          visibility: "party",
        },
        brief: {
          type: "text",
          label: "Brief",
          maxLength: capOf(CodexInput.adventure.shape.brief),
          visibility: "party",
        },
      },
    },
    // The GM's free-text hazards beside the list of the place's hazards (`hazardList`, issue #49): each a row filled
    // from a book hazard or written by hand, with its Test and what it does; a scene picks the ones that apply, each
    // spotted or not (house decision #89, rules-flow §11.92-§11.95). A place of the books comes with the places inside
    // it (house decision #97, §11.96-§11.100); a hulk's origin, occupants and objective are its generator's rolls.
    location: {
      fields: {
        hazards: {
          type: "text",
          label: "Hazards",
          maxLength: capOf(CodexInput.location.shape.hazards),
          visibility: "gm",
        },
        hazardRows: {
          type: "rows",
          label: "Hazard list",
          columns: [
            { id: "name", label: "Hazard", type: "text", maxLength: 200 },
            { id: "test", label: "Test", type: "test" },
            { id: "effect", label: "What it does", type: "text", maxLength: SUMMARY_MAX },
          ],
          maxRows: MAX_HAZARDS,
          from: [{ entity: "hazard", name: "name", values: { effect: "summary" } }],
          pick: { label: "Spotted" },
          visibility: "gm",
          cite: "Core pp.201-202",
        },
        ...Object.fromEntries(
          (["origin", "occupants", "objective"] as const).map((k) => [
            k,
            { type: "text", label: `Hulk: ${k}`, maxLength: 80, visibility: "gm", cite: "Redacted Records pp.6-11" },
          ]),
        ),
      },
      from: [{ entity: "place", children: "parent" }],
    },
    // The campaign's premise (the owner's decision 2 of 2026-11-26): a lore entry every seat reads, holding the kind of
    // game, the Framework with its bonus and the Patron (Core pp.18-20, 310-313, 316); what to leave out is the room's
    // safety lines. A printed Framework or Patron fills its name only, never its prose or Tier (rules-flow §11.80).
    lore: {
      fields: {
        kindOfGame: {
          type: "tags",
          label: "Kind of game",
          maxItems: MAX_TABLE_LINES,
          writeIn: true,
          visibility: "party",
          cite: "Core p.316",
        },
        framework: {
          type: "text",
          label: "Framework",
          maxLength: CampaignSetup.shape.framework.maxLength!,
          visibility: "party",
          cite: "Core pp.18-20",
        },
        frameworkBonus: {
          type: "text",
          label: "Framework bonus",
          maxLength: CampaignSetup.shape.frameworkBonus.maxLength!,
          visibility: "party",
          cite: "Core p.20",
        },
        patron: {
          type: "text",
          label: "Patron",
          maxLength: CampaignSetup.shape.patron.maxLength!,
          visibility: "party",
          cite: "Core pp.310-313",
        },
      },
      from: [
        { entity: "framework", name: "framework" },
        { entity: "patron", name: "patron" },
      ],
    },
    // A player reads only a given item's name and description, the entry's own title and text: where it lay and who
    // carried it (`locationId`, `npcId`, worded as holder-field.tsx asks) stay the GM's.
    item: {
      fields: {
        location: { type: "entry", label: "Where it lies", kind: "location", visibility: "gm" },
        holder: { type: "entry", label: "Who carries it", kind: "npc", visibility: "gm" },
        // What a loot generator rolled beside the row (a count printed in dice, a fault), and a Holy Relic's parts
        // (house decision #98; Core pp.247-251, Redacted Records pp.17-22, Redacted Records 2 pp.12-19).
        found: { type: "text", label: "How many", maxLength: 80, visibility: "gm", cite: "Core p.247" },
        found2: { type: "text", label: "How many (second count)", maxLength: 80, visibility: "gm", cite: "Core p.247" },
        fault: { type: "text", label: "Fault", maxLength: 80, visibility: "gm", cite: "Redacted Records p.22" },
        ...Object.fromEntries(
          (
            [
              ["relicPower", "Relic: Power"],
              ["relicOwner", "Relic: original owner"],
              ["relicAnointment", "Relic: anointment"],
              ["relicOddity", "Relic: oddity"],
              ["relicEnemy", "Relic: enemy Keyword"],
            ] as const
          ).map(([k, l]) => [
            k,
            { type: "text", label: l, maxLength: 80, visibility: "gm", cite: "Redacted Records 2 pp.12-19" },
          ]),
        ),
      },
    },
  },
} as const;

// What a Threat may take when it joins a fight (InconsisTable's house decision #92), as prepareThreat does (threat-scale.ts).
// The Threat Profiles (VoA p.126), additive, on any Threat at any Tier (rules-flow §11.103, §11.108): an Attribute,
// Resilience or Resolve printed "–" stays "–" (an add skips an unset field), and an unlisted Skill lands on the
// block's Default pool plus the bonus (p.323, §11.105), none without a Default.
const PROFILE_SKILL: Record<string, string> = {
  "Weapon Skill": "skill.weaponSkill",
  "Ballistic Skill": "skill.ballisticSkill",
};
const profileEffects = (mods: (typeof THREAT_PROFILES)[number]["mods"]) => [
  ...Object.entries(mods.attributes ?? {}).map(([a, d]) => ({
    path: attrPath(a as Attribute),
    mode: "add",
    value: String(d),
  })),
  ...Object.entries(mods.skills ?? {}).flatMap(([name, d]) => {
    const path = PROFILE_SKILL[name]!;
    return [
      { path, mode: "add", value: String(d) },
      { path, mode: "override", value: `skill.default + ${d}`, when: `!has(${path}) && has(skill.default)` },
    ];
  }),
  ...(mods.resilience ? [{ path: "stat.resilience", mode: "add", value: String(mods.resilience) }] : []),
  ...(mods.resolve ? [{ path: "stat.resolve", mode: "add", value: String(mods.resolve) }] : []),
];
// The Agents scaling and the budget count: those a member's seat holds, or the whole roster while nobody holds one, as a
// table of guest phones has it (agentCount, encounter.actions.ts; InconsisTable's house decision #193).
const AGENTS = "(party.seated > 0 ? party.seated : party.characters)";
// Scaling Threats (p.326, scaleBy): an Elite takes the Tier in Wounds and Shock, an Adversary or a Monstrous Creature
// the Agents seated plus the Tier, a Troop or a Mob nothing (a Mob's members have 1 Wound each, p.325, §11.107); a Shock
// printed "–" stays "–". Fixed at spawn on the class of the campaign's Tier.
const SCALE_BY = `${CLASS} == "elite" ? campaign.tier : (${CLASS} == "troop" ? 0 : ${AGENTS} + campaign.tier)`;
// Building Encounters (Threat Assessment p.8, encounterBudget, rules-flow §11.82): two Troops per Agent, half of them in
// Mobs, one Elite or Adversary, at most 10 enemies tracked (a Mob is one); a fortified position doubles each.
const TROOP = `${CLASS} == "troop"`;
export const SPAWN = {
  options: [
    ...THREAT_PROFILES.map((p) => ({
      id: idOf(p.id),
      label: p.name,
      entities: ["threat"],
      // Read by the party, as Auspex's FULL sends a block with its profiles applied (rules-flow §11.220).
      visibility: "party",
      effects: profileEffects(p.mods),
      cite: p.cite,
    })),
    // Only a switch: what it adds is the adjustment below.
    {
      id: "scaled",
      label: "Scaling Threats",
      entities: ["threat"],
      visibility: "party",
      effects: [],
      cite: "Core p.326",
    },
  ],
  adjust: [
    {
      option: "scaled",
      entities: ["threat"],
      when: "!ctx.mob",
      add: { "stat.wounds": SCALE_BY, "stat.shock": SCALE_BY },
      cite: "Core p.326",
    },
    // An NPC from an Archetype has an Agent's Wounds and Shock, which grow with the Tier (rules-flow §11.209, §11.218).
    {
      entities: ["threat"],
      add: {
        "stat.wounds": `${opt("stat.tierWounds")} * campaign.tier`,
        "stat.shock": `${opt("stat.tierShock")} * campaign.tier`,
      },
      cite: "Core p.36",
    },
  ],
  budget: {
    cite: "Threat Assessment p.8",
    lines: [
      { id: "troops", label: "Troops", cost: `${TROOP} ? ctx.count : 0`, budget: `2 * ${AGENTS}` },
      {
        id: "inMobs",
        label: "Of those, in Mobs",
        cost: `${TROOP} && ctx.mob && ctx.count >= ${MOB_MIN} ? ctx.count : 0`,
        budget: AGENTS,
      },
      {
        id: "elites",
        label: "Elite or Adversary",
        cost: `${CLASS} == "elite" || ${CLASS} == "adversary" ? ctx.count : 0`,
        budget: "1",
      },
      {
        id: "enemies",
        label: "Enemies tracked",
        cost: `ctx.mob && ctx.count >= ${MOB_MIN} ? 1 : ctx.count`,
        budget: "10",
      },
    ],
    switches: [{ id: "fortified", label: "Fortified position", by: "ctx.budget * 2" }],
  },
};

// The sheet as the book prints it (pp.40-41, the sheet p.372) through InconsisTable's widgets (house decision #83): the
// name bar, the Attributes in columns and the Skills in pairs, the Traits framed, Resilience as base plus armour, the
// tracks, Corruption as pips in its levels (pp.285-286), the build's cards and folds (the ledger ruleset only, as they
// read the saved build), the held Mutations and Who You Are (pp.32-36). `glance` is a section's place on the phone's AT A
// GLANCE: the Traits, the weapons, the Skills, as glance.tsx has them (rules-flow §11.222).
const SHEET_TRAITS = ["defence", "resolve", "conviction", "influence", "passiveAwareness", "speed", "determination"];
const corruptionPips = () => {
  const steps: { label: string; size: number }[] = [];
  for (let p = 1; p <= CHAOS_SPAWN_AT; p++) {
    const { name } = corruptionLevel(p);
    if (steps.at(-1)?.label === name) steps.at(-1)!.size++;
    else steps.push({ label: name, size: 1 });
  }
  return steps;
};
// A Threat's value as its profiles leave it: a spawn option changes what derived values read, not the stored field a
// seat is sent (rules-flow §11.220).
const PROFILED_ATTRS: Attribute[] = ["S", "Int", "Wil"];
const threatAttr = (a: Attribute) => (PROFILED_ATTRS.includes(a) ? `derived.${idOf(ATTRIBUTE_NAMES[a])}` : attrPath(a));
const threatSkill = (s: Skill) => (s in PROFILE_SKILL ? `derived.${idOf(s)}` : `skill.${idOf(s)}`);
// The dice a Threat's attack counts: the Skill, else the block's Default pool (p.323).
const skillOrDefault = (s: Skill) => `has(skill.${idOf(s)}) ? skill.${idOf(s)} : (${opt("skill.default")})`;

function layoutOf({ ledger }: { ledger: boolean }) {
  const skills = Object.keys(SKILLS) as Skill[];
  return {
    // The tracker row of a Threat: its personal Ruin, spent and gained there (p.325). Its class has no tag: the row draws
    // an enum field as one, and the class is the column of the campaign's Tier (rules-flow §11.193).
    // An ally's rows on the phone of the player who runs it (InconsisTable's house decision #232, rules-flow §11.211):
    // INCOMING on a foe's Turn, AMBUSHED, the attack guide (back since InconsisTable's house decision #245, rules-flow
    // §11.220) and its asks.
    // Its sheet is its printed stat block, in the book's order, with the GM's own text under an ability's name
    // (rules-flow §11.217); its weapons are in the strike guide. A phone has it for a Threat shown in full (§11.56).
    threat: {
      sections: [
        { id: "who", label: "Threat", show: ["faction", "size", "keywords"] },
        {
          id: "attributes",
          label: "Attributes",
          show: [{ widget: "grid", variant: "columns", bind: { ratings: ATTRIBUTES.map(threatAttr) } }],
        },
        {
          id: "traits",
          label: "Traits",
          show: [
            {
              widget: "frames",
              bind: {
                values: [
                  "stat.speed",
                  "derived.defence",
                  "derived.resilience",
                  "stat.conviction",
                  "derived.resolve",
                  "stat.personalRuin",
                  "stat.passiveAwareness",
                ],
              },
            },
            "stat.armourNote",
          ],
        },
        {
          id: "skills",
          label: "Skills",
          show: [
            {
              widget: "grid",
              variant: "pairs",
              bind: { ratings: [...skills.map(threatSkill), "skill.default"] },
            },
          ],
        },
        {
          id: "pools",
          label: "In play",
          show: [
            { widget: "track", label: "Wounds", bind: { value: "res.wounds", max: "derived.maxWounds" } },
            { widget: "track", label: "Shock", bind: { value: "res.shock", max: "derived.maxShock" } },
            "res.members",
          ],
        },
        {
          id: "determination",
          label: "Determination",
          show: ["determination.cost", "determination.currency", "determination.pool"],
        },
        {
          id: "abilities",
          label: "Abilities",
          show: ["abilities", "bonuses", "options", "mobAbilities", "mobOptions"],
        },
      ],
      trackerRow: ["res.personalRuin"],
      phoneTurn: [
        ...PANELS.filter((p) => p.entities.includes("threat")).map((p) => ({ widget: "panel", variant: p.id })),
        { widget: "strike", variant: "threatAttack" },
        { widget: "spends" },
      ],
    },
    agent: {
      sections: [
        {
          id: "who",
          label: "Agent",
          show: [
            {
              widget: "strip",
              bind: {
                title: "name",
                values: ["derived.tier", "species", "xp", "derived.rank", "archetype", "keywords"],
              },
            },
          ],
        },
        {
          id: "attributes",
          label: "Attributes",
          show: [
            {
              widget: "grid",
              variant: "columns",
              bind: {
                ratings: ATTRIBUTES.map(attrPath),
                bonus: ATTRIBUTES.map((a) => `derived.${attrBonus(a)}`),
                total: ATTRIBUTES.map((a) => `derived.${a === "S" ? "strengthTotal" : attrTotalId(a)}`),
              },
            },
          ],
        },
        {
          id: "skills",
          label: "Skills",
          glance: 3,
          show: [
            {
              widget: "grid",
              variant: "pairs",
              bind: {
                ratings: skills.map((s) => `skill.${idOf(s)}`),
                total: skills.map((s) => `derived.${idOf(s)}`),
                link: skills.map((s) => attrPath(SKILLS[s])),
              },
            },
          ],
        },
        {
          id: "traits",
          label: "Traits",
          glance: 1,
          show: [
            { widget: "frames", bind: { values: SHEET_TRAITS.map((t) => `derived.${t}`) } },
            {
              widget: "sum",
              label: "Resilience",
              bind: { parts: ["derived.resilienceBase", "armour.ar"], total: "derived.resilience" },
            },
          ],
        },
        {
          id: "pools",
          label: "In play",
          show: [
            { widget: "track", label: "Wounds", bind: { value: "res.wounds", max: "derived.maxWounds" } },
            { widget: "track", label: "Shock", bind: { value: "res.shock", max: "derived.maxShock" } },
            {
              widget: "track",
              label: "Traumatic Injuries",
              bind: { value: "traumatic", max: "derived.maxTraumatic" },
            },
            "res.wrath",
            "res.wealth",
            { widget: "pips", label: "Corruption", bind: { value: "res.corruption" }, steps: corruptionPips() },
          ],
        },
        ...(ledger
          ? [
              {
                id: "wargear",
                label: "Wargear",
                glance: 2,
                show: (["weapons", "armour", "gear", "powers"] as const).map((v) => ({ widget: "cards", variant: v })),
              },
              { id: "abilities", label: "Talents and Abilities", show: [{ widget: "folds", variant: "both" }] },
            ]
          : []),
        { id: "mutations", label: "Mutations", show: [{ widget: "held" }] },
        {
          id: "detail",
          label: "Who you are",
          show: [{ widget: "notes", bind: { fields: DETAIL.map(([id]) => `detail.${id}`) } }],
        },
      ],
      // The vitals strip on every tab (vitals-strip.tsx): Wounds and Shock against their max, then the numbers line of
      // PARTY's card in its order (agent-card.tsx): Wrath, Corruption and Wealth (rules-flow §11.207).
      phoneStrip: [
        { widget: "track", label: "Wounds", bind: { value: "res.wounds", max: "derived.maxWounds" } },
        { widget: "track", label: "Shock", bind: { value: "res.shock", max: "derived.maxShock" } },
        "res.wrath",
        "res.corruption",
        "res.wealth",
      ],
      // The phone's Fight tab on the Agent's Turn (fight.tsx): the panels, the attack and the power (the ledger's, which
      // read the saved build), then the asks.
      phoneTurn: [
        ...PANELS.filter((p) => p.entities.includes("agent")).map((p) => ({ widget: "panel", variant: p.id })),
        ...(ledger
          ? [
              { widget: "strike", variant: "agentAttackTold" },
              { widget: "strike", variant: "power" },
            ]
          : []),
        { widget: "spends" },
      ],
    },
  };
}

// The phone's fight panels (InconsisTable's house decision #114), Auspex's phone Fight tab in the ruleset's own words:
// INCOMING on a foe's Turn (incoming.tsx, rules-flow §11.175), YOU'RE HIT when Wounds rise (hit-sheet.tsx, §11.172),
// AMBUSHED (ambushed.tsx, §11.177), DYING (dying.tsx) and the combat options on the Agent's Turn (combat-options.tsx).
// Each reads only what a player reads of their own Agent, and INCOMING the acting Threat's class when the GM shows it in
// full (InconsisTable's house decision #180): a phone is sent no class for one shown by its bars or hidden. Exhausted is read from Shock alone: a panel reads no Condition (§11.201).
const EXHAUSTED = "res.shock > derived.maxShock";
const PANELS = [
  {
    id: "ambushed",
    label: "Ambushed",
    cite: "Core pp.176-177",
    // An ally too: the party's Glory makes it aware (§11.208).
    entities: ["agent", "threat"],
    when: "ctx.fight.barred",
    lines: [
      { text: "No Turn in Round 1, unless the party pays 1 Glory to make you aware", cite: "Core p.177" },
      {
        text: "The GM sets the scene before Round 1: say where you stand",
        when: "ctx.fight.round == 0",
        cite: "Core p.176",
      },
      { text: "Everyone not ambushed takes a Turn; you act from Round 2", cite: "Core p.177" },
    ],
    spends: ["aware"],
  },
  {
    id: "incoming",
    label: "Incoming",
    cite: "Core pp.182-183, p.192",
    entities: ["agent"],
    foe: "threat",
    when: "ctx.fight.foeActing",
    lines: [
      { text: "It needs Icons up to your Defence to hit you, before the cover the GM calls", cite: "Core p.182" },
      { text: "Its damage over your Resilience, after its AP, is Wounds; equal is 1 Shock", cite: "Core p.192" },
      {
        text: "If it hits, roll Determination: each Icon turns 1 Wound into Shock",
        when: `!(${EXHAUSTED})`,
        cite: "Core p.196",
      },
      { text: "You're Exhausted: you can't roll Determination", when: EXHAUSTED, cite: "Core p.199" },
      {
        text: "It's a Troop: it can't land a Critical Hit on you",
        when: 'at(ctx.foe.class, campaign.tier) == "troop"',
        cite: "Core p.323",
      },
      {
        text: "You hold your action: to cut into this Turn, say so for an opposed Initiative Test",
        when: "ctx.fight.held",
        cite: "Core pp.177-178, p.187",
      },
    ],
    figures: [
      { label: "Defence", expr: "derived.defence", cite: "Core p.182" },
      { label: "Resilience", expr: "derived.resilience", cite: "Core p.192" },
      { label: "Determination dice", expr: "derived.determination", cite: "Core p.196" },
    ],
  },
  {
    // INCOMING on an ally its player runs (incoming.tsx's follower tiles, §11.208): its own Defence and Resilience, and
    // its Determination, which that player rolls for it.
    id: "allyIncoming",
    label: "Incoming",
    cite: "Core pp.182-183, p.192, p.196",
    entities: ["threat"],
    when: "ctx.fight.foeActing",
    lines: [
      { text: "It needs Icons up to its Defence to hit, before the cover the GM calls", cite: "Core p.182" },
      { text: "Damage over its Resilience, after AP, is Wounds; equal is 1 Shock", cite: "Core p.192" },
      {
        text: "If it takes Wounds, you roll its Toughness free: tell the GM the Icons, each turns 1 Wound into Shock",
        cite: "Core p.196",
      },
      {
        text: "Or spend 1 Glory for its stat block's own roll: ask the GM first",
        when: ALLY_PAID_ROLL,
        cite: "Core p.323",
      },
    ],
    figures: [
      { label: "Defence", expr: "derived.defence", cite: "Core p.182" },
      { label: "Resilience", expr: "derived.resilience", cite: "Core p.192" },
      { label: "Determination dice", expr: opt("attr.t"), cite: "Core p.196" },
    ],
    spends: ["allyDetermination"],
  },
  {
    id: "hit",
    label: "You're hit",
    cite: "Core p.193, p.196",
    entities: ["agent"],
    opensOn: { rises: "wounds" },
    lines: [
      { text: "Roll Determination: each Icon turns 1 Wound into 1 Shock", when: `!(${EXHAUSTED})`, cite: "Core p.196" },
      { text: "Not against Mortal Wounds", cite: "Core p.193" },
      { text: "You're Exhausted: you can't roll Determination", when: EXHAUSTED, cite: "Core p.199" },
      { text: "Wounded: +1 DN to all your Tests", cite: "Core p.193" },
    ],
    figures: [{ label: "Determination dice", expr: "derived.determination", cite: "Core p.196" }],
    spends: ["determination"],
  },
  {
    id: "dying",
    label: "Dying",
    cite: "Core p.193",
    entities: ["agent"],
    holds: "dying",
    lines: [
      {
        text: "Your Turn: Crawl, a basic Combat Action with no options, or Fall Back; you can't stand",
        cite: "Core p.193",
      },
      { text: "You are Wounded: +1 DN to every Test", cite: "Core p.193" },
      { text: "A Wound now is a Traumatic Injury: past your max, you die", cite: "Core p.193" },
      { text: "Determination that takes the damage to 0 saves you the Injury", cite: "Core p.193" },
      { text: "It ends when you recover any Wounds: a Medicae Test or Resting", cite: "Core p.124, p.196" },
      { text: "An ally can drag you with a Combat Action", cite: "Core p.193" },
    ],
    figures: [
      { label: "Traumatic Injuries", expr: "(has(traumatic) ? traumatic : 0)", cite: "Core p.193" },
      { label: "Most you survive", expr: "derived.maxTraumatic", cite: "Core p.193" },
    ],
  },
  {
    // The combat actions in Auspex's groups (combat-options.ts); what one needs of the Agent's weapons is said in its
    // line, as no expression reads the weapons the Agent carries, so none sinks.
    id: "combatOptions",
    label: "Combat options",
    cite: "Core pp.177-190",
    entities: ["agent"],
    when: "ctx.fight.acting",
    unless: "dying",
    options: { entry: "combatAction", group: "group" },
  },
];
/** Auspex's groups of the combat actions (combat-options.ts), as an enum: each its id, its heading the label. */
export const COMBAT_GROUPS = COMBAT_OPTION_GROUPS.map((g) => ({ id: idOf(g.title), label: g.title, ids: g.ids }));

// The attack guide (attack.ts, the tracker's ATTACK and the phone's STRIKE; InconsisTable's house decision #99). The dice
// stay physical: the GM types the damage total and the guide applies what woundsFromDamage gives (pp.182-183, 192).
// The DN to hit is the target's Defence, +1 while the attacker is Wounded (p.193) and +2 per power it sustains (p.265,
// hitDn); the soak is Resilience less AP, never below 0 (Invulnerable armour's immunity to AP, p.232, is the GM's,
// as in this repo). Over the soak is Wounds by the difference, equal is 1 Shock, none for a Threat printed "–" (p.324).
const WOUNDED_ATTACKER = {
  label: "Attacker Wounded",
  by: "1",
  // A Mob is never Wounded (threatStatus).
  when: "ctx.attackerMob == 0 && res.wounds > 0 && res.wounds <= derived.maxWounds",
  cite: "Core p.193",
};
const SUSTAINING = { label: "Sustaining powers", by: SUSTAIN, cite: "Core p.265" };
const OUTCOMES = [
  {
    id: "wounds",
    label: "Wounds",
    when: "ctx.total > ctx.soak",
    wounds: "ctx.total - ctx.soak",
    cite: "Core p.192",
  },
  {
    id: "shock",
    label: "1 Shock",
    when: "ctx.total == ctx.soak",
    shock: "ctx.target.derived.maxShock > 0 ? 1 : 0",
    cite: "Core p.192, p.324",
  },
  { id: "none", label: "No harm", when: "ctx.total < ctx.soak", cite: "Core p.192" },
];
const SOAK = (resilience: string) => ({
  label: "Resilience less AP",
  expr: `max(0, ${resilience} + ctx.means.ap)`,
  cite: `${statCite("Armour Penetration")}, p.232`,
});
const WEAPON_VALUES = {
  damage: { key: "damage", type: "int" },
  ed: { key: "ed", type: "int" },
  ap: { key: "ap", type: "int" },
  melee: { key: "melee", type: "bool" },
  addStrength: { key: "addStrength", type: "bool" },
} as const;
const ATTACK_NOTES = [
  { text: "A 6 on the Wrath Die: a Critical Hit, and +1 Glory", cite: "Core p.198" },
  { text: "The target may roll Determination against the Wounds", when: 'ctx.outcome == "wounds"', cite: "Core p.196" },
];
function strikesOf({ ledger }: { ledger: boolean }) {
  // A Threat's attack: Weapon Skill for a swung weapon, else Ballistic Skill, else its Default pool (threatAttackPool,
  // p.323), and a Mob's bonus dice (p.324). Its printed Damage is final.
  const threat = {
    id: "threatAttack",
    label: "Threat attack",
    cite: "Core pp.182-183, p.323",
    entities: ["threat"],
    means: [
      { from: "list", field: "weapons", entry: "weapon" },
      { from: "list", field: "variantWeapons", entry: "weapon" },
      { from: "list", field: "mobWeapons", entry: "weapon" },
    ],
    values: {
      damage: { key: "damage", type: "int" },
      ed: { key: "ed", type: "int" },
      ap: { key: "ap", type: "int" },
      melee: { key: "melee", type: "bool" },
      traits: { key: "traitText", type: "text" },
    },
    pool: {
      label: "Skill dice",
      expr: "ctx.means.melee ? derived.weaponSkill : derived.ballisticSkill",
      cite: "Core p.323",
      adds: [{ label: "Mob", by: "derived.mobBonusDice", when: "ctx.attackerMob > 0", cite: "Core p.324" }],
    },
    beat: {
      label: "Defence",
      expr: "ctx.target.derived.defence",
      cite: "Core pp.182-183",
      adds: [WOUNDED_ATTACKER, SUSTAINING],
    },
    soak: SOAK("ctx.target.derived.resilience"),
    shows: [
      { id: "damage", label: "Damage", expr: "ctx.means.damage", cite: "Core pp.182-183" },
      { id: "ed", label: "Extra Damage Dice", expr: "ctx.means.ed", cite: "Core pp.182-183" },
    ],
    outcomes: OUTCOMES,
    notes: ATTACK_NOTES,
    then: { table: TABLES.criticalHits },
  };
  if (!ledger) return [threat];
  // An Agent's weapon, from the saved build's lines or an item carried: Weapon Skill to swing it (Strength + X
  // damage, pp.211-213), Ballistic Skill to shoot (p.182).
  const means = [
    { from: "ledger", lines: "weapons" },
    { from: "items", kind: "weapon" },
  ];
  const agentPool = {
    label: "Skill total",
    expr: "ctx.means.melee ? derived.weaponSkill : derived.ballisticSkill",
    cite: "Core pp.182-183",
  };
  const damage = [
    {
      id: "damage",
      label: "Damage",
      expr: "ctx.means.damage",
      cite: "Core pp.182-183",
      adds: [
        { label: "Strength", by: "derived.strengthTotal", when: "ctx.means.addStrength", cite: "Core pp.211-213" },
      ],
    },
    { id: "ed", label: "Extra Damage Dice", expr: "ctx.means.ed", cite: "Core pp.182-183" },
  ];
  const agent = {
    id: "agentAttack",
    label: "Weapon attack",
    cite: "Core pp.182-183",
    entities: ["agent"],
    means,
    values: WEAPON_VALUES,
    pool: agentPool,
    beat: {
      label: "Defence",
      expr: "ctx.target.derived.defence",
      cite: "Core pp.182-183",
      adds: [WOUNDED_ATTACKER, SUSTAINING],
    },
    soak: SOAK("ctx.target.derived.resilience"),
    shows: damage,
    outcomes: OUTCOMES,
    notes: ATTACK_NOTES,
    then: { table: TABLES.criticalHits },
  };
  // The phone's own guide reads only what the player may read (InconsisTable's house decisions #101, #112): a Threat's
  // Defence and Resilience are the GM's, so the player types the DN and the Resilience the GM gives, and the phone
  // says the outcome for the GM to apply (rules-flow §11.173, §11.194).
  const phone = {
    ...agent,
    id: "agentAttackTold",
    label: "Weapon attack (numbers from the GM)",
    inputs: [
      { id: "dn", label: "Defence the GM gives", type: "int", min: 0, max: 30, cite: "Core pp.182-183" },
      { id: "resilience", label: "Resilience the GM gives", type: "int", min: 0, max: 40, cite: "Core p.192" },
    ],
    beat: { label: "Defence", expr: "ctx.dn", cite: "Core pp.182-183", adds: [WOUNDED_ATTACKER, SUSTAINING] },
    soak: SOAK("ctx.resilience"),
    outcomes: OUTCOMES.map((o) => (o.id === "shock" ? { ...o, shock: "1" } : o)),
  };
  // A psychic power (pp.259-260): a Psychic Mastery Test at the power's DN, with the Power Level's extra Wrath Dice;
  // Transcendent adds Rank or Tier, whichever is higher, plus one, and costs as much Shock (powerLevelDice).
  const LEVEL = "(ctx.level == 2 ? max(derived.rank, campaign.tier) + 1 : ctx.level)";
  const power = {
    id: "power",
    label: "Psychic power",
    cite: "Core pp.259-260",
    entities: ["agent"],
    targets: ["agent", "threat"],
    means: [{ from: "ledger", lines: "powers" }],
    values: { dn: { key: "dn", type: "int" } },
    inputs: [
      {
        id: "level",
        label: "Power Level",
        type: "choice",
        options: [
          { label: "Bound", value: 0 },
          { label: "Unbound", value: 1 },
          { label: "Transcendent", value: 2 },
        ],
        cite: "Core p.260",
      },
    ],
    pool: {
      label: "Psychic Mastery",
      expr: "derived.psychicMastery",
      cite: "Core p.259",
      adds: [{ label: "Power Level", by: LEVEL, cite: "Core p.260" }],
    },
    beat: { label: "The power's DN", expr: "ctx.means.dn", cite: "Core p.259", adds: [WOUNDED_ATTACKER, SUSTAINING] },
    shows: [
      {
        id: "wrath",
        label: "Wrath Dice",
        expr: "1",
        cite: "Core p.260",
        adds: [{ label: "Power Level", by: LEVEL, cite: "Core p.260" }],
      },
      { id: "shock", label: "Shock to pay", expr: `ctx.level == 2 ? 1 + ${LEVEL} : 0`, cite: "Core p.260" },
    ],
    outcomes: [
      { id: "manifested", label: "Manifested", when: "ctx.total >= ctx.beat", cite: "Core p.259" },
      { id: "failed", label: "Not manifested", when: "ctx.total < ctx.beat", cite: "Core p.259" },
    ],
    notes: [
      { text: "A Wrath Die showing 1: Perils of the Warp", cite: "Core p.263" },
      { text: "A DN the power prints in words is the GM's", when: "ctx.means.dn == 0", cite: "Core p.259" },
    ],
    then: { table: TABLES.perils },
  };
  return [threat, agent, phone, power];
}

// The campaign's set-up in the book's order (Auspex's SETUP_STEPS, apps/web/lib/setup/constants.ts; InconsisTable's
// house decision #90), each with its cite and this repo's hint. Kind of game, Framework and Patron read the premise's
// lore entry (the owner's decision 2); the Tier is the campaign field, set at creation.
export const CHECKLIST = [
  {
    id: "kind",
    label: "Kind of game",
    cite: "Core p.316",
    done: { count: "entries", kind: "lore", field: "kindOfGame" },
    goto: { tab: "codex", kind: "lore" },
    note: "Agree the kind of game and what to leave out (the safety lines).",
  },
  {
    id: "framework",
    label: "Framework",
    cite: "Core pp.18-20, 316-317, 374",
    done: { count: "entries", kind: "lore", field: "framework" },
    goto: { tab: "codex", kind: "lore" },
    note: "Who the Agents are, what they want, their shared goal.",
  },
  {
    id: "tier",
    label: "Tier",
    cite: "Core pp.19-20, 160",
    done: { count: "campaignField", field: "tier" },
    goto: { tab: "party" },
    note: "Set when the room is made; ascending raises it.",
  },
  {
    id: "setting",
    label: "Setting",
    cite: "Core pp.296-309, 320",
    done: { count: "entries", kind: "location" },
    goto: { tab: "codex", kind: "location" },
    note: "Keep the adventures to one limited area.",
  },
  {
    id: "patron",
    label: "Patron",
    cite: "Core pp.310-313, FSPG pp.64-89",
    done: { count: "entries", kind: "lore", field: "patron" },
    goto: { tab: "codex", kind: "lore" },
    note: "Each patron offers two Frameworks.",
    optional: true,
  },
  {
    id: "factions",
    label: "Factions and Keywords",
    cite: "Core pp.42-87, 167, 317, 375-378",
    done: { count: "entries", kind: "faction" },
    goto: { tab: "codex", kind: "faction" },
    note: "Who can work together, and who needs a reason.",
  },
  {
    id: "characters",
    label: "Characters",
    cite: "Core p.17",
    done: { count: "actors", entity: "agent" },
    goto: { tab: "party" },
    note: "Build the Agents, or bring them from your library.",
  },
  {
    id: "npcs",
    label: "NPCs and locations",
    cite: "Core pp.315, 317, 168, 326",
    done: { count: "entries", kind: "npc" },
    goto: { tab: "codex", kind: "npc" },
    note: "A few vivid features for each person and place.",
  },
  {
    id: "scenes",
    label: "Scenes",
    cite: "Core pp.317-319, 160-161, 165-166",
    done: { count: "entries", kind: "scene" },
    goto: { tab: "prep" },
    note: "Set the scene, ask, listen, show consequences.",
  },
  {
    id: "combat",
    label: "Combat",
    cite: "Core p.176, Threat Assessment p.8",
    done: { count: "entries", kind: "scene", prep: "roster" },
    goto: { tab: "prep" },
    note: "Two Troops per Agent, half in a Mob, one Elite or Adversary.",
  },
  {
    id: "session",
    label: "Session",
    cite: "Core pp.30, 43, 162, 317, 320-321",
    done: { count: "sessions" },
    goto: { tab: "track" },
    note: "Starting resets the pools; ending awards 8, 10 or 12 XP.",
  },
];

/** The ledger ruleset without what reads the saved build (its layout's cards and folds, its strikes' ledger means, its
 * checklist's built Agents), as
 * a probe of whether the platform checks the `build` block sends it with no build. */
export const withoutBuildReaders = <R extends object>(r: R) => ({
  ...r,
  layout: {},
  strikes: undefined,
  checklist: undefined,
  notices: undefined,
  // Without the build the Agent would be read as spawned, and the encounter budget reads a Threat's class (§11.216).
  spawn: undefined,
});

// What only a saved build can tell (InconsisTable's house decision #168, rules-flow §11.214): who has XP to spend when a
// session starts (pp.146, 148), one line each as a rule names one Agent, and that the group may Ascend (p.147), once
// every Agent still in play has earned ASCENSION_XP in the Tier (`ascensionGroup`: the Dead and the Lost don't count).
const LEDGER_NOTICES = [
  {
    id: "unspentXp",
    when: "sessionStart",
    entities: ["agent"],
    if: `${opt("xp")} > build.xpSpent`,
    params: { left: `${opt("xp")} - build.xpSpent` },
    text: "{name} has {left} XP to spend",
    cite: "Core p.146, p.148",
  },
  {
    id: "groupAscend",
    when: "crossed",
    entities: ["agent"],
    group: "every",
    if: `campaign.tier < ${MAX_TIER} && (${DEAD} || ${opt("res.corruption")} >= ${CHAOS_SPAWN_AT} || ${opt("xp")} - build.xpAtAscension >= ${ASCENSION_XP})`,
    text: "Everyone has earned enough XP in this Tier: the group may Ascend",
    cite: "Core p.147",
  },
];

/**
 * The ruleset. By default (0.1.x) a character is copied in by hand through the `creation` steps. With
 * `builder: "ledger"` (0.2.x) the Agent is bought with XP by InconsisTable's ledger builder instead: the `build` block
 * and the catalogue's entity types, and no `creation` steps (the platform refuses both on one actor type).
 */
export function buildRuleset(opts: { builder?: "ledger" } = {}) {
  return withVietnamese(withMeanings(englishRuleset(opts)));
}

function englishRuleset({ builder }: { builder?: "ledger" } = {}) {
  const skills = Object.keys(SKILLS) as Skill[];
  const party = { visibility: "party" } as const;

  const attributes = Object.fromEntries(
    ATTRIBUTES.map((a) => [attrPath(a), { type: "int", label: ATTRIBUTE_NAMES[a], min: 1, max: 12, ...party }]),
  );
  const agentFields = {
    name: { type: "text", label: "Name", visibility: "public" },
    species: { type: "text", label: "Species", ...party },
    archetype: { type: "text", label: "Archetype", ...party },
    keywords: { type: "list", label: "Keywords", ...party },
    xp: { type: "int", label: "XP earned", min: 0, visibility: "owner", cite: "Core pp.146-147" },
    ...attributes,
    ...Object.fromEntries(skills.map((s) => [`skill.${idOf(s)}`, { type: "int", label: s, min: 0, max: 8, ...party }])),
    "armour.ar": { type: "int", label: "Armour Rating", min: 0, ...party },
    "armour.powered": { type: "int", label: "Powered (X)", min: 0, ...party, cite: "Core p.232" },
    baseSpeed: { type: "int", label: "Speed (Species)", min: 0, ...party, cite: "Core p.29" },
    ...Object.fromEntries(
      Object.entries(MODS).map(([k, label]) => [`mod.${k}`, { type: "int", label: `Bonus: ${label}`, ...party }]),
    ),
    traumatic: { type: "int", label: "Traumatic Injuries", min: 0, ...party, cite: "Core pp.193-194" },
    // The GM's override of a Trait (Overrides, state.ts; InconsisTable's house decision #96): set, it is the Trait, at
    // least 1 as deriveStats clamps it (p.36); cleared, the Trait is worked out again.
    ...Object.fromEntries(
      TRAITS.filter((t) => OVERRIDDEN.has(t.id)).map((t) => [
        `override.${t.id}`,
        { type: "int", label: `GM override: ${t.label}`, min: 1, ...party },
      ]),
    ),
    annihilated: { type: "bool", label: "Annihilated", ...party, cite: "Core p.194" },
    // The Mutations the Agent holds, by the book row's id (the sheet's `mutations`, Core pp.287-295). Other players read
    // the effect on the numbers, not the names ("Unseen", state.ts).
    mutations: { type: "list", label: "Mutations", visibility: "owner", cite: "Core pp.287-295" },
    sustaining,
    // Who the Agent is, in the player's own words (CharacterDetail, state.ts; Core pp.32-36), on the sheet's WHO YOU
    // ARE. Text only, in no formula. The portrait (`detail.portrait`) is not ported: it names an image bundled with this
    // repo's web app, which InconsisTable does not have.
    ...Object.fromEntries(
      DETAIL.map(([id, label]) => [
        `detail.${id}`,
        { type: "text", label, maxLength: DETAIL_MAX, ...party, editableBy: "owner" },
      ]),
    ),
  };

  const prep = prepTables();
  const ruleset = {
    id: "wrath-and-glory",
    // 0.1.18: the labels a player reads in English and Vietnamese (`labels-vi.ts`, rules-flow §11.205). 0.1.19: the
    // sheet's meanings on tap (`meanings.ts`, §11.206) and the GM's codex, tables and generators in Vietnamese too.
    // 0.1.20: Corruption and Wealth on the strip, as PARTY's card shows them (§11.207). 0.1.21: allies and followers
    // (the party side, FIGHTS AS, GIVE, an ally's asks and its phone; §11.208, §11.211). 0.1.22: Wounded as the GM's
    // mark, and the call form's DN 3 and no bonus (§11.212). 0.1.24: Perils only on a 1, Glory within the pool, the Tier
    // and Keywords on the sheet (§11.214). 0.1.25: a Monstrous Creature's immunities, the Willpower Test after a hit and
    // a Troop's note on INCOMING (§11.215). 0.1.26: scaling and the budget count the whole roster while nobody holds a
    // seat (§11.216). 0.1.27: a Threat's weapons are its own parts, and its abilities, bonuses and options lines of a
    // name and the GM's own text (§11.217). 0.1.28: what each Tier adds to an NPC from an Archetype (§11.218). 0.1.29:
    // Threat Profiles are the party's, and an ally has its attack guide (§11.220). 0.1.30: the phone's sheet at a glance
    // (§11.222).
    version: "0.1.30",
    // The language a label falls back to where a viewer's has none (InconsisTable's house decision #211).
    language: "en",
    // InconsisTable's engine reports no core version yet: the range its samples declare (rules-flow §11.186).
    core: "^0.1.0",
    // The default is the lowest valid Tier: the platform needs a value before the owner sets one, and this repo has
    // none to give (a campaign's Tier is chosen when it is created).
    campaignFields: { tier: { type: "int", label: "Tier", min: 1, max: 5, default: 1, cite: "Core p.20" } },
    // Core rulebook: PDF page = printed + 1 (CLAUDE.md).
    sources: [{ id: "core", title: "Wrath & Glory Core Rulebook", license: "private", pageOffset: 1 }],
    entities: [
      {
        id: "agent",
        label: "Agent",
        base: "actor",
        fields: agentFields,
        derived: [
          // Skill Rating + the linked Attribute (p.40; the links are printed on the sheet, p.372).
          ...skills.map((s) => ({
            id: idOf(s),
            label: s,
            expr: `${opt(`skill.${idOf(s)}`)} + ${attrTotal(SKILLS[s])}`,
            ...party,
            cite: "Core p.40, p.372",
          })),
          // The campaign's Tier, on the sheet's head beside the Species (sheet-head.tsx; p.40).
          { id: "tier", label: "Tier", expr: "campaign.tier", ...party, cite: "Core p.20" },
          {
            id: "strengthTotal",
            label: "Strength (with Powered)",
            expr: `attr.s + ${opt("armour.powered")}`,
            ...party,
            cite: "Core p.232",
          },
          // Each Attribute's bonus and total as the sheet prints them (attributeTotals, p.40, sheet p.372): Powered (X)
          // armour is Strength's bonus (p.232); a Mutation's change is on the rating itself (rules-flow §11.193).
          ...ATTRIBUTES.flatMap((a) => [
            {
              id: attrBonus(a),
              label: `${ATTRIBUTE_NAMES[a]}: bonus`,
              expr: a === "S" ? opt("armour.powered") : "0",
              ...party,
              cite: a === "S" ? "Core p.232" : "Core p.40",
            },
            ...(a === "S"
              ? []
              : [
                  {
                    id: attrTotalId(a),
                    label: `${ATTRIBUTE_NAMES[a]}: total`,
                    expr: attrPath(a),
                    ...party,
                    cite: "Core p.40",
                  },
                ]),
          ]),
          // Resilience before armour (p.36), the sheet's sum of base and Armour Rating.
          {
            id: "resilienceBase",
            label: "Resilience before armour",
            expr: `attr.t + 1 + ${mod("resilience")}`,
            ...party,
            cite: "Core pp.36-37",
          },
          // Rank reads the XP earned, which only its owner sees.
          ...TRAITS.map((t) => ({
            ...t,
            visibility: t.id === "rank" ? "owner" : "party",
            ...(OVERRIDDEN.has(t.id) && { override: `override.${t.id}` }),
          })),
          {
            id: "corruptionMod",
            label: "Corruption DN modifier",
            expr: corruptionModifier(),
            visibility: "owner",
            cite: "Core p.286",
          },
          SUSTAIN_DN,
        ],
      },
      {
        // A Threat as its stat block prints it: the Traits are numbers, not formulas (p.323). A Mob is one Threat with a
        // member count (`mob.start`, `members`).
        // The fields below `name` are what the Threat pack fills (packages/data/port/pack.ts); an unset one is
        // a printed "–" (or a column the block does not print).
        id: "threat",
        label: "Threat",
        base: "actor",
        // A Threat's printed stat block is the party's: it reaches a phone only for a combatant the GM shows in full, as
        // Auspex's FULL does (rules-flow §11.56, §11.211, §11.220).
        fields: Object.fromEntries(
          Object.entries({
            name: { type: "text", label: "Name", visibility: "public" },
            faction: {
              type: "enum",
              label: "Faction",
              values: Threat.shape.faction.options.map(idOf),
              labels: FACTION_WORDS,
            },
            size: {
              type: "enum",
              label: "Size",
              values: ThreatSize.options.map(idOf),
              labels: SIZE_WORDS,
              cite: statCite("Size"),
            },
            // The class printed for each Tier, as the book prints it (p.323); the class in play is the column of the
            // campaign's Tier.
            ...Object.fromEntries(
              [1, 2, 3, 4, 5].map((n) => [
                `class.t${n}`,
                {
                  type: "enum",
                  label: `Class at Tier ${n}`,
                  values: Object.values(THREAT_CLASSES),
                  labels: firstCapital(Object.values(THREAT_CLASSES)),
                  cite: statCite("Tier and Threat"),
                },
              ]),
            ),
            keywords: { type: "list", label: "Keywords", cite: statCite("Keywords") },
            ...Object.fromEntries(
              ATTRIBUTES.map((a) => [
                attrPath(a),
                { type: "int", label: ATTRIBUTE_NAMES[a], min: 0, cite: statCite(ATTRIBUTE_NAMES[a]) },
              ]),
            ),
            // A printed 0 is real (a Defence of 0 on one block), so no minimum of 1 here.
            "stat.defence": { type: "int", label: "Defence", min: 0, cite: statCite("Defence") },
            "stat.resilience": { type: "int", label: "Resilience", min: 1, cite: statCite("Resilience") },
            "stat.wounds": { type: "int", label: "Max Wounds", min: 1, cite: statCite("Wounds") },
            // Left unset for a Threat printed with "–": it never takes Shock (p.324).
            "stat.shock": { type: "int", label: "Max Shock", min: 1, cite: statCite("Shock") },
            // What each Tier of the campaign adds to the two above when it is placed: an NPC from an Archetype (§11.218).
            "stat.tierWounds": { type: "int", label: "Wounds from each Tier", min: 1, cite: "Core p.36" },
            "stat.tierShock": { type: "int", label: "Shock from each Tier", min: 1, cite: "Core p.36" },
            "stat.speed": { type: "int", label: "Speed", min: 0, cite: statCite("Speed") },
            "stat.conviction": { type: "int", label: "Conviction", min: 0, cite: statCite("Conviction") },
            "stat.resolve": { type: "int", label: "Resolve", min: 0, cite: statCite("Resolve") },
            "stat.personalRuin": { type: "int", label: "Personal Ruin", min: 1, cite: statCite("Personal Ruin") },
            "stat.passiveAwareness": { type: "int", label: "Passive Awareness", min: 0, cite: "Core p.37" },
            // The block's short note on its armour (a few words), not rules text.
            "stat.armourNote": { type: "text", label: "Armour note", maxLength: 120, cite: statCite("Resilience") },
            // The Skill ratings as dice; `skill.default` is the block's "all other Skills" rating.
            "skill.default": { type: "int", label: "Other Skills", min: 0, cite: statCite("Skills") },
            ...Object.fromEntries(
              skills.map((s) => [`skill.${idOf(s)}`, { type: "int", label: s, min: 0, cite: statCite("Skills") }]),
            ),
            // "Spend N Ruin or Glory to roll Nd6" (p.323), when the block prints exactly that.
            "determination.cost": {
              type: "int",
              label: "Determination: cost",
              min: 1,
              cite: statCite("Determination"),
            },
            "determination.pool": {
              type: "int",
              label: "Determination: dice",
              min: 1,
              cite: statCite("Determination"),
            },
            "determination.currency": {
              type: "enum",
              label: "Determination: paid in",
              values: ["ruin", "glory"],
              labels: firstCapital(["ruin", "glory"]),
              cite: statCite("Determination"),
            },
            // The book packs carry names only (the book's text for each stays in the book); a GM's own Threat may carry
            // the GM's own text after each name, as a line's second line (house decisions #241, #242; rules-flow §11.217).
            abilities: { type: "list", label: "Abilities", lines: true, cite: statCite("Action") },
            bonuses: { type: "list", label: "Bonuses", lines: true, cite: statCite("Bonuses") },
            options: { type: "list", label: "Options", lines: true, cite: "Core p.323" },
            // The keys of this Threat's weapon entries: from its abilities, and from its options. They are its own parts.
            weapons: { type: "list", label: "Weapons", parts: "weapon", cite: "Core p.323" },
            variantWeapons: { type: "list", label: "Option weapons", parts: "weapon", cite: "Core p.323" },
            // A Mob's own abilities and options, and the keys of their weapons (p.324, #325).
            mobAbilities: { type: "list", label: "Mob abilities", lines: true, cite: "Core p.324" },
            mobOptions: { type: "list", label: "Mob options", lines: true, cite: "Core p.324" },
            mobWeapons: { type: "list", label: "Mob weapons", parts: "weapon", cite: "Core p.324" },
            sustaining,
            // A Mob's starting size (combatant.mobStart): two Troops or more (p.324, MOB_MIN); at most the 500 a Mob is
            // added with (combatant.addThreat, an app limit of this repo, not a rule). Unset for a single Threat.
            "mob.start": {
              type: "int",
              label: "Mob: starting size",
              min: MOB_MIN,
              max: 500,
              ...party,
              cite: "Core p.324",
            },
          }).map(([k, d]) => [k, { visibility: "party", ...d }]),
        ),
        derived: [
          { id: "maxWounds", label: "Max Wounds", expr: "stat.wounds", cite: "Core p.323" },
          { id: "maxShock", label: "Max Shock", expr: opt("stat.shock"), cite: "Core p.324" },
          // The numbers a strike reads of its target under the Agent's names (attack.ts): the stat block's, 0 unprinted.
          { id: "defence", label: "Defence", expr: opt("stat.defence"), cite: statCite("Defence") },
          { id: "resilience", label: "Resilience", expr: opt("stat.resilience"), cite: statCite("Resilience") },
          // The numbers a Threat Profile changes, as its effects leave them (§11.220): 0 where the block prints "–".
          ...PROFILED_ATTRS.map((a) => ({
            id: idOf(ATTRIBUTE_NAMES[a]),
            label: ATTRIBUTE_NAMES[a],
            expr: opt(attrPath(a)),
            cite: statCite(ATTRIBUTE_NAMES[a]),
          })),
          { id: "resolve", label: "Resolve", expr: opt("stat.resolve"), cite: statCite("Resolve") },
          ...(Object.keys(PROFILE_SKILL) as Skill[]).map((s) => ({
            id: idOf(s),
            label: s,
            expr: skillOrDefault(s),
            cite: statCite("Skills"),
          })),
          // +1 bonus die per Troop, at most half of them, rounded up (mobBonusDice, attack.ts; rules-flow §11.173).
          {
            id: "mobBonusDice",
            label: "Mob bonus dice",
            expr: `${MOB} ? (res.members + 1) / 2 : 0`,
            cite: "Core p.324",
          },
          SUSTAIN_DN,
        ].map((d) => ({ visibility: "party", ...d })),
      },
      {
        // One printed weapon line of a Threat (its own entry, so the cite is exact). The profile is numbers only.
        id: "weapon",
        label: "Weapon",
        base: "item",
        fields: {
          damage: { type: "int", label: "Damage", min: 0, cite: statCite("Damage and Extra Damage Dice") },
          ed: { type: "int", label: "Extra Damage Dice", min: 0, cite: statCite("Damage and Extra Damage Dice") },
          // A few blocks print the dice, such as 1d3.
          edDice: {
            type: "text",
            label: "Extra Damage Dice (dice)",
            maxLength: 20,
            cite: statCite("Damage and Extra Damage Dice"),
          },
          ap: { type: "int", label: "AP", max: 0, cite: statCite("Armour Penetration") },
          "range.s": { type: "int", label: "Range: short", min: 1, cite: statCite("Range") },
          "range.m": { type: "int", label: "Range: medium", min: 1, cite: statCite("Range") },
          "range.l": { type: "int", label: "Range: long", min: 1, cite: statCite("Range") },
          salvo: { type: "int", label: "Salvo", min: 0, cite: statCite("Salvo") },
          count: { type: "int", label: "Count", min: 1 },
          traits: { type: "list", label: "Traits", cite: "Core p.208" },
          fromOption: { type: "text", label: "From the option", maxLength: 120 },
          // What a strike reads (house decision #99): whether it is swung, for Weapon Skill (threatAttackPool), and the
          // Traits as one text, as a list cannot be a strike value.
          melee: { type: "bool", label: "Melee", cite: statCite("Range") },
          traitText: { type: "text", label: "Traits (text)", maxLength: 200, cite: "Core p.208" },
        },
      },
      {
        // A printed Mutation, or a row of a Mutation's own d6 table (pp.287-295), which an Agent holds by key. Its
        // effects are its mods; its summary says what the GM adds by hand (a weapon, gear, a Keyword).
        id: "mutation",
        label: "Mutation",
        base: "ability",
        fields: {
          severity: { type: "enum", label: "Severity", values: [...SEVERITIES], cite: "Core p.287" },
          summary: { type: "text", label: "Summary", maxLength: 200 },
        },
      },
      // What the codex pack's entries carry (codex-packs.ts, #325): a book hazard's summary in this repo's words and its
      // DN; a place of the books and the place it sits in; a book event's scene type and first Test.
      {
        id: "hazard",
        label: "Hazard",
        base: "ability",
        fields: {
          summary: { type: "text", label: "Summary", maxLength: SUMMARY_MAX },
          dn: { type: "int", label: "DN", min: 1, max: 20 },
        },
      },
      {
        id: "place",
        label: "Place",
        base: "ability",
        fields: { parent: { type: "ref", label: "Inside", entity: "place" } },
      },
      // A printed Framework and a Patron, by name, with the Tier it suits and the Patron that offers it (#325).
      {
        id: "framework",
        label: "Framework",
        base: "ability",
        fields: {
          tier: { type: "int", label: "Tier", min: 1, max: 5, cite: "Core p.20" },
          patron: { type: "ref", label: "Patron", entity: "patron" },
        },
      },
      { id: "patron", label: "Patron", base: "ability", fields: {} },
      // A combat action the phone's Combat options panel lists (#324, house decision #114): its group, a line in this
      // repo's words (the rules reference's gist) and what it needs of a weapon.
      {
        id: "combatAction",
        label: "Combat action",
        base: "ability",
        fields: {
          group: {
            type: "enum",
            label: "Group",
            values: COMBAT_GROUPS.map((g) => g.id),
            labels: Object.fromEntries(COMBAT_GROUPS.map((g) => [g.id, g.label])),
            ...party,
          },
          summary: { type: "text", label: "Summary", maxLength: SUMMARY_MAX, ...party },
        },
      },
      // A printed NPC and a printed faction (#325, house decision #97): names, a role, the stat block, the Keywords.
      {
        id: "npcPreset",
        label: "NPC of the books",
        base: "ability",
        fields: {
          role: { type: "text", label: "Role", maxLength: 200 },
          stats: { type: "ref", label: "Stat block", entity: "threat" },
          quick: { type: "ref", label: "Quick NPC stats", entity: "quickNpc" },
        },
      },
      {
        id: "factionPreset",
        label: "Faction of the books",
        base: "ability",
        fields: { keywords: { type: "list", label: "Keywords", maxItems: MAX_FACTION_KEYWORDS } },
      },
      // A Tier row of the Quick NPC table (p.326): the numbers a Quick NPC reads; a Tier 5 game reads Tier 4 (§11.86).
      {
        id: "quickNpc",
        label: "Quick NPC stats",
        base: "ability",
        fields: Object.fromEntries(
          (["tier", ...Object.keys(QUICK_NPC[1])] as const).map((k) => [
            k,
            {
              type: "int",
              label: k === "tier" ? "Tier" : k[0]!.toUpperCase() + k.slice(1),
              min: 0,
              cite: "Core p.326",
            },
          ]),
        ),
      },
      {
        id: "sceneEvent",
        label: "Scene event",
        base: "ability",
        fields: {
          type: { type: "enum", label: "Type", values: [...BeatType.options] },
          tests: { type: "list", label: "Tests", maxItems: 1 },
          skill: { type: "text", label: "Skill", maxLength: 40 },
          attribute: { type: "text", label: "Attribute", maxLength: 40 },
          trait: { type: "text", label: "Trait", maxLength: 40 },
          roll: { type: "text", label: "Opposed: rolls", maxLength: 40 },
          dn: { type: "int", label: "DN", min: 1, max: 20 },
        },
      },
    ],
    resources: [
      // Wounds and Shock count up from 0 and may pass their maximum (Dying, Exhausted): they start at their minimum
      // and neither is capped.
      {
        id: "wounds",
        label: "Wounds",
        scope: "entity",
        max: "derived.maxWounds",
        capped: false,
        start: "min",
        // A Respite clears both and sets Wrath to 2 (pp.196-197): the engine's long rest.
        resetOn: [{ event: "longRest", to: "min" }],
        ...party,
        cite: "Core p.193",
      },
      {
        id: "shock",
        label: "Shock",
        scope: "entity",
        max: "derived.maxShock",
        capped: false,
        start: "min",
        resetOn: [{ event: "longRest", to: "min" }],
        ...party,
        cite: "Core p.196",
      },
      {
        id: "wrath",
        label: "Wrath",
        scope: "entity",
        entities: ["agent"],
        resetOn: [
          { event: "sessionStart", to: "2" },
          { event: "longRest", to: "2" },
        ],
        ...party,
        cite: "Core p.164",
      },
      {
        id: "glory",
        label: "Glory",
        scope: "party",
        max: "max(6, party.characters + 2)",
        resetOn: [{ event: "sessionStart", to: "0" }],
        ...party,
        cite: "Core p.164",
      },
      {
        // GM-only by rules-flow §11.58, although p.320 has it in view of the players.
        id: "ruin",
        label: "Ruin",
        scope: "gm",
        max: "max(1, 2 * party.characters)",
        resetOn: [{ event: "sessionStart", to: "party.characters" }],
        cite: "Core p.320",
      },
      {
        // A Mob's members standing (combatant.mobCount): full when it is made, never past its starting size (p.325).
        // Its bounds read `mob.start`, so a single Threat, which has none, never carries it.
        id: "members",
        label: "Mob members",
        scope: "entity",
        entities: ["threat"],
        max: "mob.start",
        start: "max",
        ...party,
        cite: "Core pp.324-325",
      },
      {
        // A Champion's own Ruin, seeded from its stat block when it joins (combatant.personalRuin, p.325).
        id: "personalRuin",
        label: "Personal Ruin",
        scope: "entity",
        entities: ["threat"],
        start: "has(stat.personalRuin) ? stat.personalRuin : 0",
        cite: "Core p.323, p.325",
      },
      { id: "wealth", label: "Wealth", scope: "entity", entities: ["agent"], ...party, cite: "Core p.38" },
      {
        id: "corruption",
        label: "Corruption",
        scope: "entity",
        entities: ["agent"],
        visibility: "owner",
        cite: "Core p.285",
      },
      ...AMMO_TYPES.map((a) => ({
        id: `ammo${a}`,
        label: `${a} ammo`,
        scope: "entity",
        entities: ["agent"],
        visibility: "owner",
        editableBy: "ownerSpendOnly",
        cite: "Core p.229",
      })),
    ],
    conditions: CONDITIONS.map((name) => ({
      id: idOf(name),
      label: name,
      cite: conditionCite(name),
      // "Until the end of your next Turn" is counted in the holder's own Turns, so one given in the holder's own Turn
      // lasts through the next one too (rules-flow §11.8).
      ...((TIMED_CONDITIONS as readonly string[]).includes(name)
        ? { duration: "ownTurnEnd", from: "nextOwnTurn" }
        : { duration: "manual" }),
      ...(RATED.has(name) && { stacking: "stack" }),
      // A Monstrous Creature never takes it (p.323); the platform refuses it, and a table's line leaves it out.
      ...((MONSTROUS_IMMUNE as readonly string[]).includes(name) && {
        immune: { if: `${CLASS} == "monstrous"`, entities: ["threat"] },
      }),
      ...CONDITION_LINES[name],
      ...party,
    })),
    reminders: REMINDERS,
    tests: {
      skill: {
        kind: "poolSuccesses",
        ...POOL,
        entities: ["agent"],
        pool: "derived[ctx.skill]",
        target: `ctx.dn + ${WOUNDED} + ${SUSTAIN}`,
        inputs: { skill: "text", dn: "int", bonus: "int" },
        inputDefaults: CALL_DEFAULTS,
        inputOptions: { skill: skills.map(idOf) },
        label: "Skill Test",
        inputLabels: { skill: "Skill", ...INPUT_WORDS },
        inputOptionLabels: { skill: SKILL_WORDS() },
        marks: WOUNDED_MARK,
        offers: WRATH_OFFERS,
        cite: "Core p.158",
      },
      attribute: {
        kind: "poolSuccesses",
        ...POOL,
        entities: ["agent"],
        pool: 'ctx.attribute == "s" ? derived.strengthTotal : attr[ctx.attribute]',
        target: `ctx.dn + ${WOUNDED} + ${SUSTAIN}`,
        inputs: { attribute: "text", dn: "int", bonus: "int" },
        inputDefaults: CALL_DEFAULTS,
        inputOptions: { attribute: ATTRIBUTES.map(idOf) },
        label: "Attribute Test",
        inputLabels: { attribute: "Attribute", ...INPUT_WORDS },
        inputOptionLabels: { attribute: ATTRIBUTE_WORDS() },
        marks: WOUNDED_MARK,
        offers: WRATH_OFFERS,
        cite: "Core p.158",
      },
      trait: {
        kind: "poolSuccesses",
        ...POOL,
        entities: ["agent"],
        pool: "derived[ctx.trait]",
        target: `ctx.dn + ${WOUNDED} + ${SUSTAIN}`,
        inputs: { trait: "text", dn: "int", bonus: "int" },
        inputDefaults: CALL_DEFAULTS,
        inputOptions: { trait: ["influence", "resolve"] },
        label: "Influence or Resolve Test",
        inputLabels: { trait: "Trait", ...INPUT_WORDS },
        inputOptionLabels: { trait: { influence: "Influence", resolve: "Resolve (Fear, Terror)" } },
        marks: { ...FEAR, ...WOUNDED_MARK },
        offers: [FEAR_OFFER, ...WRATH_OFFERS],
        cite: "Core pp.169-170",
      },
      corruption: {
        kind: "poolSuccesses",
        ...POOL,
        entities: ["agent"],
        pool: "derived.conviction",
        // The source's DN plus the modifier of the Agent's Corruption level (p.286).
        // Blighted Soul: +1 DN on the holder's own Corruption Tests (p.289, rules-flow §11.184).
        target: `ctx.dn + derived.corruptionMod + (${holds(BLIGHTED_SOUL)} ? 1 : 0) + ${WOUNDED} + ${SUSTAIN}`,
        inputs: { dn: "int", bonus: "int" },
        inputDefaults: CALL_DEFAULTS,
        label: "Corruption Test",
        inputLabels: INPUT_WORDS,
        marks: WOUNDED_MARK,
        offers: [CORRUPTION_OFFER, ...WRATH_OFFERS],
        cite: "Core p.285",
      },
      // An Opposed Test has no DN: most Icons wins (p.170), which both sides roll and compare at the table, so the app
      // records who won (TEST_KINDS `opposed`, state.ts). It rolls a Skill or an Attribute, as this repo's call does.
      opposed: {
        kind: "reported",
        entities: ["agent"],
        outcomes: [
          { id: "won", label: "Won", cite: "Core p.170" },
          { id: "beaten", label: "Lost", cite: "Core p.170" },
        ],
        inputs: { roll: "text" },
        inputOptions: { roll: [...skills.map(idOf), ...ATTRIBUTES.map(idOf)] },
        label: "Opposed Test",
        inputLabels: { roll: "Skill or Attribute" },
        inputOptionLabels: { roll: { ...SKILL_WORDS(), ...ATTRIBUTE_WORDS() } },
        cite: "Core p.170",
      },
    },
    // Alternating Turns (pp.176-177): after an Agent a Threat acts and the other way round, the side whose pick it is
    // chooses who goes, and the players pick first each Round. sideUpNext, canSeize and canAct (state.ts) are the
    // reference; the port's turns test compares the two over generated fights.
    initiative: {
      strategy: "sides",
      // An Agent is on the Agents' side and a Threat on the Threats' (sideOfKind, state.ts).
      sides: [
        // The party side: a Threat on it is an ally, and its spends are paid in Glory (house decision #228, §11.208).
        { id: "agents", label: "Agents", entities: ["agent"], party: true },
        { id: "threats", label: "Threats", entities: ["threat"] },
      ],
      // Dead Agents and Slain Threats take no Turns and do not hold up the Round (isOut, state.ts; pp.193, 324). An
      // Adversary past Max Wounds stays in the order until the GM removes it (rules-flow §11.10).
      unableStates: ["dead", "slain"],
      firstSide: "fixed",
      // The GM taps BEGIN ROUND N: a Round never ends by itself (rules-flow §11.169).
      roundEnd: "manual",
      // Round 0: Determine Ambushes and Set the Scene, before Round 1 (p.176 Steps 1 and 2, rules-flow §11.167).
      setup: { note: "Round 0: mark who is ambushed and set the scene, then begin Round 1", cite: "Core p.176" },
      // Seize the Initiative: 1 Glory for an Agent, 1 Ruin for a Threat (p.177, p.320).
      outOfTurn: {
        cost: { agents: { pool: "glory", amount: 1 }, threats: { pool: "ruin", amount: 1 } },
        cite: "Core p.177, p.320",
      },
      hold: { cite: "Core p.177, p.187" },
      // Ambushed: no Turn in Round 1; 1 Glory or 1 Ruin makes a character act normally (p.177).
      barred: {
        throughRound: 1,
        liftCost: { agents: { pool: "glory", amount: 1 }, threats: { pool: "ruin", amount: 1 } },
        cite: "Core p.177",
      },
      cite: "Core pp.176-177",
    },
    health: {
      states: [
        { id: "dead", label: "Dead", when: DEAD, entities: ["agent"] },
        { id: "dying", label: "Dying", when: DYING, entities: ["agent"] },
        {
          id: "wounded",
          label: "Wounded",
          when: `!(${DEAD}) && res.wounds > 0 && res.wounds <= derived.maxWounds`,
          entities: ["agent"],
        },
        { id: "exhausted", label: "Exhausted", when: "res.shock > derived.maxShock", entities: ["agent"] },
        ...THREAT_STATES,
      ],
      harm: HARM,
      // A state carries no cite of its own on the platform: Dead, Dying and Wounded pp.193-194, Exhausted p.199.
      cite: "Core pp.193-199, pp.324-325",
    },
    // No Respite while Dying or Dead (character.respite; pp.196-197).
    rests: [{ event: "longRest", refusedIn: ["dying", "dead"], cite: "Core pp.196-197" }],
    decisions: [
      {
        id: "ruinHidden",
        text: "The GM's Ruin is shown to the GM only, although the book has it in view of the players.",
        cite: "Core p.320",
      },
      {
        id: "passiveAwareness",
        text: "Passive Awareness is half the Awareness total, rounded up; the sheet's mention of Stealth is not used.",
        cite: "Core p.37",
      },
      {
        id: "timedConditions",
        text: "Hindered, Staggered and Vulnerable end at the end of the affected character's own next Turn.",
        cite: "Core pp.199-200",
      },
      {
        id: "woundedDn",
        text: "A Wounded Agent has +1 DN on every Test. The GM ticks Wounded when calling one. Only an attack and a Requisition Test count the Wounds by themselves.",
        cite: "Core p.193",
      },
      {
        id: "seizeOnce",
        text: "After a Seize the other side must act next: a side cannot Seize again until then, and the GM's Seize at the start of a Round follows the same limit.",
        cite: "Core p.177, p.320",
      },
      {
        id: "orderIsASuggestion",
        text: "The app says which side picks next but lets the GM start any ready combatant for free, to fix a slip at the table.",
        cite: "Core p.177",
      },
      {
        id: "roundEndsOnTheGm",
        text: "A Round ends when the GM begins the next one, so a late arrival or an extra Turn can still go first.",
        cite: "Core p.176",
      },
      {
        id: "contaminatedAt11",
        text: "11 Corruption is Contaminated: the book prints 11 in two rows.",
        cite: "Core p.285",
      },
      {
        id: "threatClassAtTier",
        text: "A Threat below its first printed Tier takes that Tier's class, and past its last printed column keeps the last.",
        cite: "Core p.323",
      },
      // What the notices below cannot say (rules-flow §11.187).
      {
        id: "unspentXpUntold",
        text: "Session start does not name who has XP left to spend: a character copied in by hand keeps no record of what it spent.",
        cite: "Core p.146, p.148",
      },
      // The ledger ruleset says both (LEDGER_NOTICES): only a saved build knows what was spent and when it Ascended.
      {
        id: "groupAscendUntold",
        text: "Session end does not say the group may Ascend: a character copied in by hand keeps no record of when it Ascended. The GM checks PARTY.",
        cite: "Core p.147",
      },
      // What a called Test's offers cannot say (rules-flow §11.188).
      {
        id: "corruptionDnByHand",
        text: "A Wrath Critical (DN -2) or a spent Wrath (DN -1, not below 1) on a Corruption Test is applied by the GM: a report carries dice, not that choice.",
        cite: "Core p.286",
      },
      // How a spend ask differs from this repo's (rules-flow §11.189).
      {
        id: "spendAsks",
        text: "A player may have 3 asks pending, counted per player, one per spend and Agent; an ask is shown to whoever sees the pool it costs. Asks clear when a session starts or ends.",
        cite: "Core p.162, p.164, p.165",
      },
      // What the items and requisition cannot say (rules-flow §11.190).
      {
        id: "upgradeLimitsByHand",
        text: "Distinction counts toward an item's three upgrades, a support system takes its slot, and an upgrade's own copy limit (3 Chains, Blades and Hooks) is the GM's.",
        cite: "Core p.228",
      },
      {
        id: "upgradeHostByHand",
        text: "Which weapons or armour an upgrade may be fitted to (a sight to a ranged weapon, say) is the GM's: the app fits any upgrade to any weapon or armour. The Anti-Gravitic Suspensor Crystal takes its weapon slot on armour too.",
        cite: "Core pp.227-228",
      },
      {
        id: "requisitionByHand",
        text: "A requisition's Complication costs 1 Wealth, which the GM takes by hand; acquired ammunition is a counted item beside the seven ammo counters.",
        cite: "Core p.205, p.229",
      },
      {
        id: "enduringLifeOnGain",
        text: "Gaining Enduring Life with Traumatic Injuries already taken tells a 1d6 Corruption roll for each: the GM ignores those.",
        cite: "Core p.294",
      },
      // What the lookups and the Mutations cannot say (rules-flow §11.191).
      {
        id: "mortalAsWounds",
        text: "A table's Mortal Wounds are applied as Wounds: they ignore Resilience, and a table's Wounds are counted after it.",
        cite: "Core p.193",
      },
      {
        id: "tableDiceTyped",
        text: "A row's dice (1d3, 1d6+1 and the like) are rolled at the table and their total typed into the table's input before APPLY.",
        cite: "Core p.198, p.264",
      },
      {
        id: "perilsThreatCorruption",
        text: "A Threat carries no Corruption: on Perils of the Warp the GM leaves the Corruption dice at 0 for one.",
        cite: "Core p.264",
      },
      {
        id: "mutationVariantAgain",
        text: "Landing again on Visions, Extra Appendages or Aberration with another d6 result grants the second one; the book says roll again, which the GM does.",
        cite: "Core p.287",
      },
      {
        id: "mutationGrantsByHand",
        text: "A Mutation's weapon, gear or Keyword (Horn, Spike or Claw; Corrosive Bile; Aquatic's apparatus; Wyrdling's PSYKER) is the GM's to add: a held record moves numbers only. Its summary says so.",
        cite: "Core pp.288-295",
      },
      {
        id: "sustainHitAnyRise",
        text: "The Willpower Test line follows any rise in a sustaining psyker's Wounds and Shock: the GM ignores it for Perils of the Warp and the psyker's own costs, and calls the Test for a Dying psyker, whose hits are Injuries, or a Mob, whose hits are members.",
        cite: "Core p.265",
      },
      {
        id: "manifestWho",
        text: "Manifest is offered to an Agent with Psychic Mastery or the PSYKER Keyword, and to a Threat with either; a power on a ledger sheet alone does not open it.",
        cite: "Core p.259",
      },
      // What spawning cannot say (rules-flow §11.192).
      {
        id: "scaleBySeated",
        text: "Scaling Threats counts the Agents whose players hold a seat, or every Agent while nobody does, where this app counted the Agents in the fight.",
        cite: "Core p.326",
      },
      {
        id: "monstrousBudgetUncounted",
        text: "The encounter budget has no line for Monstrous Creatures: the book names a target for Troops, Mobs, Elites and Adversaries only.",
        cite: "Threat Assessment p.8",
      },
      // What the sheet, the overrides and keepSheet say (rules-flow §11.193).
      {
        id: "traitOverride",
        text: "The GM may override a Trait (Max Wounds to Determination, not Passive Awareness or Max Traumatic Injuries); it is at least 1, and clearing it works the Trait out again.",
        cite: "Core p.36",
      },
      {
        id: "keepSheetArmourWealth",
        text: "A build saved over a sheet made by hand keeps the sheet's Armour Rating, Powered rating and Wealth.",
        cite: "Core p.38",
      },
      {
        id: "mutationOnRating",
        text: "A Mutation's change to an Attribute shows in its rating on the sheet; the bonus column holds Powered (X) only.",
        cite: "Core p.40",
      },
      {
        id: "threatClassNoTag",
        text: "A Threat's row on the tracker shows no class tag: the class is the stat block's column for the campaign's Tier.",
        cite: "Core p.323",
      },
      // What the attack guide cannot say (rules-flow §11.194).
      {
        id: "strikeInvulnerableByHand",
        text: "Invulnerable armour ignores AP: the guide takes AP off every Resilience, and the GM reads the outcome again for an Invulnerable target.",
        cite: "Core p.232",
      },
      {
        id: "strikeToldByGm",
        text: "A player's own attack guide reads no Threat number: the player types the Defence and Resilience the GM gives, and tells the GM the outcome.",
        cite: "Core pp.182-183",
      },
      {
        id: "strikeExtrasByHand",
        text: "Cover, range, Aim, Called Shots, Salvo and a weapon's Traits are the GM's; ED printed as dice or as Rank, and a power's DN printed in words, read as 0.",
        cite: "Core pp.182-190",
      },
      // What the codex rows, the codex pack and the generators cannot say (rules-flow §11.195).
      {
        id: "hazardRowOneTest",
        text: "A hazard row holds one Test, its first; a scene made from a book event takes the event's first Test with its first Skill. The GM adds the others.",
        cite: "Core pp.201-202",
      },
      {
        id: "lootByName",
        text: "A loot generator makes the item by the row's name; its catalogue entry, ammunition and Wealth are the GM's to give, which the line's note names. Of Industrial Works' two counts, How many takes the 1d3.",
        cite: "Core pp.247-251",
      },
      {
        id: "hulkRollAgain",
        text: "A Space Hulk Objective the book prints no row for (14-16, 46) is rolled again, and a Mixed Origin's further rolls are the GM's.",
        cite: "Redacted Records p.7",
      },
      {
        id: "relicFormByHand",
        text: "A Holy Relic is made by the name the GM gives; its Form, read on the roll's trail, names the catalogue item the GM picks.",
        cite: "Redacted Records 2 p.13",
      },
      {
        id: "presetsByHand",
        text: "NPC and faction presets and the NPC name and look rolls are not in the codex pack: the GM writes them.",
        cite: "Core p.315",
      },
      // Where the premise lives (rules-flow §11.196).
      {
        id: "premiseAsLore",
        text: "The campaign's premise (kind of game, Framework and its bonus, Patron) is a lore entry every seat reads; what to leave out is the room's safety lines.",
        cite: "Core p.316",
      },
      {
        id: "stacksUncapped",
        text: "Hindered, Bleeding and Vulnerable stack with no cap; the other Conditions are held or not.",
        cite: "Core pp.197-198",
      },
    ],
    // What the GM is told after an action (InconsisTable's house decision #79), in this ruleset's own words; the pool-full
    // line (p.320) is the platform's own. One notice per Rank reached and per Corruption level entered, as
    // session.end and character.corrupt tell them (rules-flow §11.135, §11.187).
    notices: [
      ...RANKS.map((rank) => ({
        id: `rank${rank}`,
        when: "crossed",
        entities: ["agent"],
        if: `derived.rank >= ${rank}`,
        text: `{name} reached Rank ${rank}`,
        cite: "Core p.146",
      })),
      ...corruptionSteps().map((l) => ({
        id: `corruption${l.from}`,
        when: "crossed",
        entities: ["agent"],
        if: `${opt("res.corruption")} >= ${l.from}`,
        text: l.chaosSpawn
          ? "{name} is Chaos Spawn: the GM takes the Agent over"
          : `{name} is ${l.name}: Mutation Test, DN ${3 + l.modifier}`,
        cite: l.chaosSpawn ? "Core p.286" : "Core pp.286-287",
      })),
      ...ENDURING_NOTICES,
      SUSTAIN_HIT,
    ],
    // Until the creation catalogue and the XP ledger are ported, a character is copied in from a finished sheet:
    // free input, nothing priced, each value checked only against its field's own range. Only the Attributes are
    // asked of everyone; a skipped step leaves its values at nothing (no Skill ratings, no armour, no bonuses).
    creation: [
      { id: "who", label: "Who", fields: ["species", "archetype", "keywords"], optional: true, cite: "Core p.21" },
      { id: "attributes", label: "Attributes", fields: [...ATTRIBUTES.map(attrPath), "baseSpeed"], cite: "Core p.24" },
      {
        id: "skills",
        label: "Skill ratings",
        fields: skills.map((s) => `skill.${idOf(s)}`),
        optional: true,
        cite: "Core p.25",
      },
      {
        id: "armour",
        label: "Armour",
        fields: ["armour.ar", "armour.powered"],
        optional: true,
        cite: "Core pp.36-37, p.232",
      },
      {
        id: "bonuses",
        label: "Trait bonuses",
        fields: Object.keys(MODS).map((k) => `mod.${k}`),
        optional: true,
        cite: "Core p.30",
      },
      // Rank reads the XP earned in play (pp.146-147): nothing for a new character.
      { id: "experience", label: "XP earned in play", fields: ["xp"], optional: true, cite: "Core pp.146-147" },
    ].map((step) => ({ ...step, actor: "agent", kind: "fields" })),
    layout: layoutOf({ ledger: false }),
    codex: CODEX,
    checklist: CHECKLIST,
    // Critical Hits, Perils of the Warp and the Mutation tables, the book's rows as lookups (tables.ts; the owner's
    // decision 1 of 2026-11-26, rules-flow §11.191).
    tables: { ...bookTables(), ...prep.tables },
    // Loot, the Space Hulk and the Holy Relic (generators.ts; the owner's decisions 1 and 3, rules-flow §11.195).
    generators: prep.generators,
    // The Mutations an Agent holds, by key: their mods move its numbers, and other players read "Unseen" in place of the
    // name (state.ts; Core pp.287-295). Granted by a Mutation table's line.
    held: {
      mutations: {
        label: "Mutations",
        entry: "mutation",
        field: "mutations",
        entities: ["agent"],
        unseen: "Unseen",
        max: MAX_MUTATIONS,
        cite: "Core pp.287-295",
      },
    },
    spawn: SPAWN,
    strikes: strikesOf({ ledger: false }),
    spends: spends({ ledger: false }),
    panels: PANELS,
    // Three pending asks at once (MAX_PENDING_SPENDS), counted per user on the platform (rules-flow §11.189).
    requests: { max: MAX_PENDING_SPENDS },
  };
  if (builder !== "ledger") return ruleset;

  const params = buildParams();
  return {
    ...ruleset,
    // 0.2.27: the encounter budget, as the by-hand ruleset has it (§11.216). 0.2.28: the Threat's parts and lines, as
    // the by-hand ruleset's 0.1.27 (§11.217). 0.2.29: as its 0.1.28 (§11.218). 0.2.30: a room's custom starting XP
    // (§11.219). 0.2.31: as the by-hand ruleset's 0.1.29 (§11.220). 0.2.32: the homebrew switch
    // (§11.221). 0.2.33: as the by-hand ruleset's 0.1.30 (§11.222).
    version: "0.2.33",
    // A custom starting XP the GM gives every new character, a total in place of Tier × 100 ("75, or even 50 XP",
    // Core p.20). 0 is none: a room's field cannot be cleared (InconsisTable's house decision #244, rules-flow §11.219).
    campaignFields: {
      ...ruleset.campaignFields,
      startingXp: { type: "int", label: "Starting XP (0: by Tier)", min: 0, max: 1000, default: 0, cite: "Core p.20" },
      // This app's homebrew switch. On until the GM says no, so a room moving to this version keeps its characters; the
      // converter writes a campaign's own. No book prints it, so the cite is the ruling (InconsisTable's house decision
      // #246).
      homebrew: { type: "bool", label: "Homebrew books", default: true, cite: "rules-flow §11.221" },
    },
    // Chaos Spawn: the character is lost and the GM takes it over (Core p.286, `pcStatus`). The default ruleset has no
    // such state; the ledger's `build.gone` names this one beside Dead.
    health: {
      ...ruleset.health,
      states: [
        ...ruleset.health.states,
        {
          id: "lost",
          label: { en: "Lost", vi: "Sa ngã" },
          when: `${opt("res.corruption")} >= ${CHAOS_SPAWN_AT}`,
          entities: ["agent"],
        },
      ],
      cite: "Core pp.193-199, p.286, pp.324-325",
    },
    // A Lost Agent is out of the turn order as a Dead one is (isOut reads isGone, state.ts).
    initiative: { ...ruleset.initiative, unableStates: ["dead", "lost", "slain"] },
    rests: [{ ...ruleset.rests[0]!, refusedIn: ["dying", "dead", "lost"] }],
    spends: spends({ ledger: true }),
    // An Agent counts once its build is saved (house decision #90).
    checklist: CHECKLIST.map((c) => (c.id === "characters" ? { ...c, done: { ...c.done, built: true } } : c)),
    layout: layoutOf({ ledger: true }),
    strikes: strikesOf({ ledger: true }),
    notices: [...ruleset.notices, ...LEDGER_NOTICES],
    decisions: ruleset.decisions.filter((d) => d.id !== "unspentXpUntold" && d.id !== "groupAscendUntold"),
    tests: { ...ruleset.tests, requisition: requisition() },
    // GIVE reads the codex item's catalogue entry; an item with none is given as gear by its name (p.205, §11.112).
    items: { kinds: ITEM_KINDS, give: { ref: "wargear", loose: "gear" }, acquire: ACQUIRE },
    codex: {
      kinds: {
        ...CODEX.kinds,
        faction: {
          ...CODEX.kinds.faction,
          fields: {
            ...CODEX.kinds.faction.fields,
            keywords: { ...CODEX.kinds.faction.fields.keywords, entities: ["keyword"] },
          },
        },
        item: {
          fields: {
            ...CODEX.kinds.item.fields,
            // The catalogue entry it is (`wargearId`), which GIVE puts on the sheet (rules-flow §11.112).
            wargear: { type: "ref", label: "Catalogue entry", entity: "wargear", visibility: "gm" },
          },
        },
      },
    },
    // The quick picks of what an Agent sustains are the psychic powers the packs serve (house decision #91).
    entities: [
      ...ruleset.entities.map((e) =>
        e.id === "agent"
          ? { ...e, fields: { ...e.fields, sustaining: { ...sustaining, picks: { entity: "power" } } } }
          : e,
      ),
      ...catalogueEntities(params),
    ],
    creation: [],
    build: {
      strategy: "ledger",
      actor: "agent",
      params,
      kinds: CATALOGUE_KINDS,
      // Where the resolved sheet lands: the Agent's own fields and resources, the ones the by-hand steps fill.
      sheet: {
        attributes: Object.fromEntries(params.vocabulary.attributes.map((a) => [a.id, attrPath(a.id as Attribute)])),
        skills: Object.fromEntries(params.vocabulary.skills.map((s) => [s.name, `skill.${idOf(s.name)}`])),
        mods: Object.fromEntries(params.vocabulary.mods.map((m) => [m.key, `mod.${m.key}`])),
        armourRating: "armour.ar",
        powered: "armour.powered",
        speed: "baseSpeed",
        species: "species",
        archetype: "archetype",
        keywords: "keywords",
        wealth: "wealth",
        corruption: "corruption",
      },
      tier: "tier",
      budget: "startingXp",
      homebrew: "homebrew",
      xp: "xp",
      cite: params.startingXp.cite,
      // After the character is made. The group Ascends once every character it still counts has earned this much XP
      // in the Tier (Core pp.147-148, rules-flow §11.66, `ASCENSION_XP`); a Milestone Ascension awards the same.
      ascension: { xp: ASCENSION_XP, cite: "Core pp.147-148" },
      // Out of the game for good, so out of the count (`isGone`): Dead, or Lost to Chaos (p.286).
      gone: ["dead", "lost"],
      // A session's end may award up to 100 XP (the `session.end` action), and the GM's band offers 8, 10 and 12
      // (Core p.321, apps/web/components/gm/party/constants.ts `XP_AWARDS`).
      award: { max: 100, suggested: [8, 10, 12], cite: "Core p.321" },
      // A build saved over a sheet made by hand keeps its armour and Wealth (keepSheet, build.ts): the GM's ruling, no
      // printed page (rules-flow §11.193).
      keep: { fields: ["armour.ar", "armour.powered"], resources: ["wealth"] },
      // A finished character's library card names its archetype, as this app's does (lobby-view.tsx; InconsisTable's
      // house decision #187).
      libraryLine: "archetypes",
    },
  };
}
