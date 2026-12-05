import { z } from "zod";
import {
  ASCENSION_XP,
  ATTRIBUTES,
  MAX_TIER,
  Mods,
  SKILLS,
  ascensionGroup,
  type Attribute,
  type Character,
  type Skill,
} from "./state.ts";
import { ThreatClass, ThreatSize, Weapon } from "./threat.ts";
import { Source } from "./source.ts";
import { WargearFilter, WeaponEffect } from "./weapon-effect.ts";
export * from "./weapon-effect.ts";

// The character-creation catalogue: every species, archetype, talent, package, power and table a character is built
// from, transcribed from the books (docs/data.md, "Creation catalogue"). Records cross-reference each other by id and
// packages/data/validate.ts resolves every reference. It holds book text, so it is served to seats only.

// Total XP to reach a rating from 1 (Attributes, Core p.24) or 0 (Skills, Core p.25), by rating.
export const ATTRIBUTE_XP = [0, 0, 4, 10, 20, 35, 55, 80, 110, 145, 185, 230, 280] as const;
export const SKILL_XP = [0, 2, 6, 12, 20, 30, 42, 56, 72] as const;
// A Species' printed XP is exactly the cost of the ratings it grants (Core p.29, FSPG pp.92–97), so validate checks it.
export const ratingsXp = (r: {
  attributes: Partial<Record<Attribute, number>>;
  skills: Partial<Record<Skill, number>>;
}) =>
  Object.values(r.attributes).reduce((n, v) => n + (ATTRIBUTE_XP[v] ?? 0), 0) +
  Object.values(r.skills).reduce((n, v) => n + (SKILL_XP[v] ?? 0), 0);

// An Archetype's printed XP is, for most entries in every book, its ratings plus (Tier − 1) × 10 for the Archetype
// Ability, so validate flags the others (a misprint, or a transcription error).
export const archetypeXp = (a: Parameters<typeof ratingsXp>[0] & { tier: number }) => ratingsXp(a) + (a.tier - 1) * 10;

// Starting XP (Core p.20). A custom Tier's budget ("75, or even 50 XP") is the GM's.
export const startingXp = (tier: number) => tier * 100;
// Rank from the XP earned in play: +1 per 40, never above 3 (Core pp.146–147). It stays the same after Ascending.
export const rankOf = (xpEarned: number) => Math.min(3, 1 + Math.floor(xpEarned / 40));
// What XP about to land tells the GM: who reaches a new Rank (Core p.146), and whether the whole group may now Ascend
// (Core p.147). `award` is each character's XP to come. Rank is nobody's decision, so the GM is only told; Ascending is
// the group's (rules-flow.md §11.66), so it's an offer, never automatic. session.end and character.awardXp share it.
export function xpNotices({
  characters,
  tier,
  award,
}: {
  characters: Character[];
  tier: number;
  award: (c: Character) => number;
}): string[] {
  const after = characters.map((c) => ({ ...c, xp: c.xp + award(c) }));
  const risen = after.filter((c, i) => rankOf(c.xp) > rankOf(characters[i]!.xp)); // same order, same length
  const { group, short } = ascensionGroup(after, tier);
  const ready = group.length > 0 && tier < MAX_TIER && !short.length;
  return [
    ...risen.map((c) => `${c.name} reached Rank ${rankOf(c.xp)} (Core p.146)`),
    ...(ready ? [`Everyone has earned ${ASCENSION_XP} XP in Tier ${tier}: the group may Ascend (Core p.147)`] : []),
  ];
}
// The Tree of Learning (Core p.26): raising a Skill to R with XP needs R Skills with points, that one included.
// Ratings an archetype or species grants are exempt (rules-flow.md §11.52).
export const treeOfLearning = (skills: Partial<Record<Skill, number>>, skill: Skill, to: number) =>
  Object.entries({ ...skills, [skill]: to }).filter(([, v]) => v > 0).length >= to;
// Starting Wealth = Tier; at creation up to 4 more at 1 XP each (Core p.38, rules-flow.md §11.51).
export const WEALTH_XP = 1;
export const MAX_BOUGHT_WEALTH = 4;
// Languages (Core p.31): Low Gothic for all, one free pick from those your keywords allow, the rest 1 XP each
// (rules-flow.md §11.48–50).
export const LANGUAGE_XP = 1;
// Advanced Character Creation (Core p.38): no Archetype Ability, so bonus XP of Tier × 10; buying one (GM agrees)
// costs its archetype's Tier × 10.
export const advancedBonusXp = (tier: number) => tier * 10;
export const archetypeAbilityXp = (archetypeTier: number) => archetypeTier * 10;

const id = z.string().regex(/^[a-z0-9-]+$/);
const ids = z.array(id).min(1);
const keyword = z.string().regex(/^(\[[A-Z0-9' -]+\]|[A-Z0-9' -]+)$/); // as printed: "ADEPTUS ASTARTES", "[CHAPTER]"
const attribute = z.enum(ATTRIBUTES as unknown as [Attribute, ...Attribute[]]);
const skill = z.enum(Object.keys(SKILLS) as [Skill, ...Skill[]]);
const rating = z.number().int().min(0).max(12);
const cap = z.number().int().min(1).max(20); // a Species maximum: Custodian S 14, Ghost Warrior S 16 (Apocrypha p.18)

// Every record: where it is printed. `note` holds print errors copied as printed, and the other books that print it.
const record = {
  id,
  name: z.string().min(1).max(100),
  source: Source,
  page: z.number().int().positive(), // printed page, or PDF page for a `pages: "pdf"` source
  note: z.string().max(1000).optional(),
};

// A background or table bonus: a Trait from `Mods`, Wealth (FSPG p.92), Passive Awareness (Apocrypha p.43) or
// Corruption (Core p.86).
export const Bonus = z.enum([...Mods.keyof().exclude(["maxTraumatic"]).options, "wealth", "corruption"]);
export type Bonus = z.infer<typeof Bonus>;

// A number that can scale: "per Tier Ascended" (Core p.151) or "1 + Rank" (Apocrypha p.99).
// `perTier`: per Tier Ascended (packages) or × the new Tier (XP); `timesTier`: × the character's Tier ("Conviction +
// Tier", Apocrypha p.215); `perRank`: × Rank ("+Rank Faith", FSPG p.104).
export const Scaled = z.union([
  z.number().int(),
  z.object({ perTier: z.number().int() }),
  z.object({ timesTier: z.number().int() }),
  z.object({ perRank: z.number().int(), plus: z.number().int().optional() }), // Devotees: "Double Rank +2" (Core p.132)
  z.object({ rankPlus: z.number().int() }),
]);
const dice = z.string().regex(/^\d*d\d+([+-]\d+)?$/); // "1d3", "d6+3"
// An amount that may be rolled: "1d3 Corruption per Tier ascended" (Apocrypha p.221)
// "1d3 × 3 Corruption" (Havoc, Apocrypha p.151) is { roll: "1d3", times: 3 }; "1d3 × Tier" is times { timesTier: 1 }.
export const Amount = z.union([Scaled, dice, z.object({ perTier: dice }), z.object({ roll: dice, times: Scaled })]);
export type Scaled = z.infer<typeof Scaled>;

// Which bestiary Threats a follower may be: its class at the character's Tier (threatClassAt), at most a Size, and
// any of the keywords. "not an Adversary at your Tier" (IoE p.60) lists the other classes.
export const ThreatFilter = z.object({
  classes: z.array(ThreatClass).min(1).optional(),
  maxSize: ThreatSize.optional(),
  keywords: z.array(keyword).min(1).optional(),
});
export type ThreatFilter = z.infer<typeof ThreatFilter>;

const requirements = [
  z.object({ kind: z.literal("attribute"), attribute, min: rating }),
  z.object({ kind: z.literal("skill"), skill, min: rating }),
  // the Attribute or Skill chosen for a bracketed Talent: "[Attribute] Rating 5+" (Transhuman, Core p.140)
  z.object({ kind: z.literal("chosenAttribute"), min: rating }),
  z.object({ kind: z.literal("chosenSkill"), min: rating }),
  z.object({ kind: z.literal("influence"), min: z.number().int() }),
  z.object({ kind: z.literal("keyword"), anyOf: z.array(keyword).min(1) }),
  z.object({ kind: z.literal("notKeyword"), anyOf: z.array(keyword).min(1) }),
  z.object({ kind: z.literal("species"), anyOf: ids }), // a Species' `countsAs` matches too
  z.object({ kind: z.literal("notSpecies"), anyOf: ids }),
  z.object({ kind: z.literal("archetype"), anyOf: ids }),
  z.object({ kind: z.literal("notArchetype"), anyOf: ids }), // the Black Carapace: not yet a Scout (VoA p.24)
  // "if you do not already have a Memorable Injury" (Stay the Course, Core p.154); `min` for one who has
  z
    .object({
      kind: z.literal("memorableInjuries"),
      min: z.number().int().min(1).optional(),
      max: z.number().int().min(0).optional(),
    })
    .refine((m) => m.min !== undefined || m.max !== undefined, "memorableInjuries needs min or max"),
  z.object({ kind: z.literal("subFaction"), anyOf: ids }), // a Successor matches its `successorOf` too
  z.object({ kind: z.literal("talent"), anyOf: ids }),
  z.object({ kind: z.literal("notTalent"), anyOf: ids }), // "can't be taken with" (Alpha-level Psyker, Apocrypha p.230)
  // "At least one Faith talent" (Apocrypha p.212)
  z.object({ kind: z.literal("talentCategory"), category: z.lazy(() => TalentCategory), min: z.number().int().min(1) }),
  // A choice from an OptionGroup: the Pariah template (Anathema, Apocrypha p.230).
  z.object({ kind: z.literal("option"), groupId: id, anyOf: z.array(z.string().min(1)).min(1) }),
  z.object({ kind: z.literal("power"), anyOf: ids }),
  // "at least 2 psychic powers from a single Discipline" (Discipline Savant, Core p.132)
  z.object({ kind: z.literal("powerCount"), min: z.number().int().min(1), sameDiscipline: z.boolean().default(false) }),
  z.object({ kind: z.literal("wargear"), anyOf: z.array(z.string().min(1)).min(1) }), // printed names, e.g. an augmetic
  z.object({ kind: z.literal("wargearKeyword"), anyOf: z.array(keyword).min(1) }), // "equipped with JUMP JETS"
  // "three or more augmetics" (Strength from Steel, VoA p.50)
  z.object({ kind: z.literal("wargearCount"), of: WargearFilter, min: z.number().int().min(1) }),
  z.object({ kind: z.literal("rank"), min: z.number().int().min(1) }),
  // "Tier 3+" is min; "Tier 2 or below" (FSPG p.65) is max
  z
    .object({
      kind: z.literal("tier"),
      min: z.number().int().min(1).max(5).optional(),
      max: z.number().int().min(1).max(5).optional(),
    })
    .refine((t) => t.min !== undefined || t.max !== undefined, "tier needs min or max"),
  // A story condition the GM judges: "entrusted with or discovered the secret of the Fallen" (VoA p.48).
  z.object({ kind: z.literal("gm"), text: z.string().min(1) }),
] as const;
export const RequirementOne = z.discriminatedUnion("kind", requirements);
// `all`: every one of `of`, as one option of an `either` ("any T'au character equipped with JUMP JETS").
const RequirementAll = z.object({ kind: z.literal("all"), of: z.array(RequirementOne).min(2) });
// `either`: any one of `of` will do ("Absolvers Chapter, or extensive Gilead experience", VoA p.47; "Rating 1+ in any
// of" seven Skills, Core p.135).
export const Requirement = z.discriminatedUnion("kind", [
  ...requirements,
  RequirementAll,
  z.object({ kind: z.literal("either"), of: z.array(z.union([RequirementOne, RequirementAll])).min(2) }),
]);
export type Requirement = z.infer<typeof Requirement>;

export const XpCost = z.union([
  z.number().int().min(0),
  z.object({ perTier: z.number().int().positive() }), // "10 × new Tier" (Core p.149)
  z.object({ base: z.number().int().min(0), plus: z.string().min(1) }), // "20, plus the augmetic's Value" (Core p.129)
  z.object({ atCreation: z.number().int().min(0), later: z.number().int().min(0) }), // Smite (Core p.272)
  // "10 or 20" by what is chosen (Companion: 20 for an Elite, Apocrypha p.233)
  z.object({ byChoice: z.array(z.object({ xp: z.number().int().min(0), when: z.string().min(1) })).min(2) }),
]);
export type XpCost = z.infer<typeof XpCost>;

// A catalogue item as printed; `wargearId` once the Wargear catalogue has it (validate counts the rest).
export const WargearItem = z.object({
  name: z.string().min(1).max(200),
  qty: z.union([z.number().int().positive(), z.string().regex(/^\d*d\d+([+-]\d+)?$/)]).default(1), // "1d3+1 knifes"
  wargearId: id.optional(),
  // A variant the books never print as its own item: the base `wargearId` plus fitted catalogue upgrades
  // ("Master-crafted Power Sword" = Power Sword + Mastercrafted, Core p.228) and gained weapon Traits, by rule id
  // ("Kustom Slugga" = Slugga + Kustom, Core p.209). rules-flow.md §11.42
  upgrades: ids.optional(),
  traitIds: ids.optional(),
  // A possession no armoury prints and no rule reads ("Bedroll", Core p.105): a sheet line, never a catalogue entry
  mundane: z.literal(true).optional(),
  scope: z.enum(["character", "group"]).default("character"), // "a servo-skull for the group" (FSPG p.68)
});

// Something a record gives. Every form is structured; `story` is a narrative benefit the GM runs.
const grantOne = z.union([
  z.object({ talent: id }),
  z.object({ keyword }),
  z.object({ keywords: z.array(keyword).min(2) }), // taken together: "ANHRATHE and [COTERIE]" (Core p.39)
  z.object({ power: id }),
  z.object({ wargear: WargearItem, requires: z.array(RequirementOne).optional() }), // "(TEMPESTUS SCION only)"
  z.object({ bundle: z.array(WargearItem).min(2) }), // items taken together: "a Bolt Pistol and a Chainsword" (Core p.99)
  // "any two augmetics" (Core p.109); `requires`: "If worn by a Librarian … a Force Weapon" (VoA p.43)
  z.object({ pick: Scaled, wargearOf: WargearFilter, requires: z.array(RequirementOne).optional() }),
  // An innate weapon profile: Baleblasts (IoE p.41); `addStrength` for melee "S + X" (Beastman Horns, Apocrypha p.14)
  z.object({ weapon: Weapon.extend({ addStrength: z.boolean().default(false) }) }),
  z.object({ weaponTrait: z.string().min(1) }), // "one weapon you possess gains the Blessed (1) trait" (Apocrypha p.210)
  z.object({ trinkets: Amount }), // "d6+3 Trinkets" (IoE p.56)
  z.object({ wealth: Amount }),
  z.object({ influence: Scaled }),
  z.object({ corruption: Amount }), // negative to lose it: "Lose 2 Corruption per Tier Ascended" (IoE p.59)
  z.object({ faith: Scaled }), // "You gain 1 Faith" (VoA p.31); "+Rank Faith" (FSPG p.104)
  // Extra languages of the player's pick: "Double Rank additional languages" (Apocrypha p.90); `skill`: "equal to your
  // Scholar rank" (Por, Apocrypha p.16); `xenos`: "one alien language" (Ordo Xenos, Core p.64)
  z.object({ languages: z.union([Scaled, z.object({ skill })]), xenos: z.literal(true).optional() }),
  z.object({ memorableInjuries: Amount }), // Agent of the Inquisition (Apocrypha p.211)
  z.object({ traumaticInjuries: Amount }), // "Roll on the Traumatic Injury (p.195) twice" (Back from the Brink, Core p.150)
  z.object({ mutations: Amount }), // rolls on the Mutation tables (Scavvy, Core p.105; Core p.287)
  z.object({ wrathPerSession: Scaled }), // "An extra Wrath Point … at the start of each future session" (IoE p.59)
  z.object({ wealthPerSession: Scaled }), // "+1 Wealth at the end of each session" (Bad Moons, Core p.82)
  z.object({ ammoPer: z.enum(["session", "mission"]), ammo: z.number().int().positive() }), // FSPG p.78
  // "+1 Conviction", "Conviction + Tier"; also Passive Awareness (Ever Vigilant, Core p.133) and the Traumatic Injuries
  // taken before dying (Ded 'Ard, Apocrypha p.235)
  z.object({
    mods: z.partialRecord(z.enum([...Mods.keyof().options, "armourRating"]), Scaled),
  }),
  // Attributes: `add` raises by N, `to` raises to at least N; `which` is the Attribute(s) or the player's pick
  z.object({
    attribute: z.union([attribute, z.array(attribute).min(2), z.enum(["any", "lowest"])]),
    add: z.number().int().optional(),
    to: rating.optional(),
  }),
  z.object({ chosenTrait: Scaled }), // to the Trait chosen for a bracketed Talent: Uncanny [Trait] (Core p.141)
  z.object({ skills: z.array(skill).min(1), add: z.number().int() }), // "+2 to Medicae, Scholar, Tech" (Apocrypha p.67)
  z.object({ optionAccess: id }), // may now take an OptionGroup's options: Asuryani Paths (Change of Kinship, IoE p.58)
  z.object({ neverKeyword: keyword }), // "can never have the PSYKER Keyword" (Ogryn, FSPG p.90)
  z.object({ never: z.enum(["faith", "corruption"]) }), // "never gain Faith" (Pariah, Apocrypha p.12)
  z.object({ gmRuin: Scaled }), // the GM's starting and maximum Ruin (Perpetual, Apocrypha p.13)
  z.object({ talentAccess: z.lazy(() => TalentCategory), asKeyword: keyword.optional() }), // Faith Talents (VoA p.31)
  z.object({ disciplineAccess: ids }), // "you may purchase powers from the Runes of Fate" (Apocrypha p.216)
  z.object({ loseKeyword: keyword }), // "[ANY]": one the player picks ("the Keyword you betrayed", Core p.152)
  z.object({ influenceAttribute: attribute }), // "You calculate Influence using Strength" (Ork, Core p.29)
  // A cheaper price: a Talent at a set XP (Rite of Fear, Core p.138), or a discipline's powers at a fraction
  // ("one Discipline of your choice at half cost", Tormented Manifestation, Apocrypha p.244; `discipline` omitted: chosen)
  z.object({
    xpDiscount: z.union([
      z.object({ talent: id, xp: z.number().int().min(0) }),
      z.object({ discipline: id.optional(), multiplier: z.number().positive().max(1) }),
    ]),
  }),
  // Followers: "a mob of Boyz equal to Rank × 3" (Ork Nob, Core p.115). `threatId` (and `variant`) is a fixed bestiary
  // stat block; `threatOf` is the player's pick ("a single Troop level Threat of Tiny or Small size", Apocrypha p.236).
  // `genericStats` is the printed stand-in: "Attributes … equal to 1 + Double Rank", capped at your own (Core p.132).
  z.object({
    followers: Scaled,
    kind: z.enum(["mob", "companion", "familiar", "devotees", "minion"]),
    threatId: id.optional(),
    variant: z.string().min(1).optional(),
    threatOf: ThreatFilter.optional(),
    genericStats: Scaled.optional(),
  }),
  // "+2 bonus dice to Corruption Tests" (Core p.64): the dice, and the Skills or situation they apply to
  z.object({ bonusDice: Scaled, skills: z.array(skill).optional(), when: z.string().min(1) }),
  // "one other Psychic Discipline of your choice"; `from` limits it ("must be Divination or Theosophamy", Apocrypha p.102)
  z.object({ chooseDisciplines: z.number().int().positive(), from: ids.optional() }),
  // Only these disciplines, until a Tier if given: "may only learn and use Navigator powers" (Apocrypha p.119); "no
  // Smite or discipline powers until Tier 2" (Wyrd, Apocrypha p.99)
  z.object({ onlyDisciplines: ids, untilTier: z.number().int().min(2).max(5).optional() }),
  z.object({ noArmour: z.literal(true) }), // "may not wear armour" (Wraith Construct, IoE p.10)
  // powers of the character's choice from these disciplines ("choose two powers from Divination, Phantasmancy or
  // Telepathy", IoE p.49); `random`: rolled, not chosen ("randomly determined Minor Psychic Powers", Apocrypha p.99)
  z.object({ choose: Scaled, fromDisciplines: ids, random: z.boolean().default(false) }),
  z.object({ story: z.string().min(1) }), // "Any limbs … you lose … are replaced" (FSPG p.73)
]);
// Several grants as one option of a choice: "+3 Corruption and +1 Conviction" (Core p.64).
// `requires`: the option only for some ("Tzeentch: PSYKER, or a Minor power if already PSYKER", Core p.136).
const grantAll = z.object({ all: z.array(grantOne).min(1), requires: z.array(RequirementOne).optional() });
export const Grant = z.union([
  grantOne,
  grantAll,
  // Skills of the character's choice raised to `rating`: "Increase any two Skills of your choice to 4" (Core p.116);
  // `skills` limits the choice ("Ballistic Skill 2 or Weapon Skill 2", Apocrypha p.79).
  z.object({
    choose: z.number().int().positive(),
    rating: z.number().int().min(1).max(8),
    skills: z.array(skill).min(2).optional(),
  }),
  // `optional`: the character may take none ("You may choose to take the PSYKER Keyword", Core p.29); `repeat`: an
  // option may be taken more than once ("up to two Drones (Gun Drone, Marker Drone, or Shield Drone)", Apocrypha p.99).
  z.object({
    choose: Scaled,
    from: z.array(z.union([grantOne, grantAll])).min(1),
    optional: z.boolean().default(false),
    repeat: z.boolean().default(false),
  }),
]);
export type Grant = z.infer<typeof Grant>;

// A named ability or trait, verbatim. `mods` only where the book prints a flat bonus (Honour the Chapter: +1 Resolve).
export const Rule = z.object({
  name: z.string().min(1).max(100),
  text: z.string().min(1).max(4000),
  page: z.number().int().positive().optional(), // when not the record's page
  // When not the record's book: a homebrew rule kept on the official record that lacks it (docs/data.md §9).
  source: Source.optional(),
  mods: Mods.optional(),
  grants: z.array(Grant).optional(),
  weapons: z.array(WeaponEffect).optional(), // standing changes to weapon profiles (rules-flow.md §11.68)
});
export type Rule = z.infer<typeof Rule>;

// What fills a [PLACEHOLDER] keyword ("[CHAPTER]" → a chapter). "any" is [ANY] (Core p.375); "mark" is
// [MARK OF CHAOS], filled by a Chaos God (Core p.377).
export const SubFactionType = z.enum([
  "chapter",
  "legion",
  "order",
  "forge-world",
  "regiment",
  "ordo",
  "dynasty",
  "craftworld",
  "coterie",
  "kabal",
  "wych-cult",
  "coven",
  "masque",
  "clan",
  "shield-host",
  "sept",
  "league",
  "house",
  "mark",
  "any",
]);
export type SubFactionType = z.infer<typeof SubFactionType>;

export const Keyword = z.object({
  ...record,
  name: keyword,
  text: z.string().default(""),
  placeholder: SubFactionType.optional(),
  writeIn: z.boolean().default(false), // the player may fill it with a name the books don't list (rules-flow.md §11.25)
  grants: z.array(Grant).default([]), // what having the keyword gives: PSYKER → the Universal Psyker Abilities (Core p.375)
});
export type Keyword = z.infer<typeof Keyword>;

// `rules`: rules every member gets (Assassinorum Conditioning, Apocrypha p.55; Coterie Wrath, IoE p.14).
export const Faction = z.object({
  ...record,
  keywords: z.array(keyword).default([]), // the Faction Keyword(s) it stands for (Core pp.375–378), for the codex's ADD FROM BOOK
  text: z.string().default(""),
  rules: z.array(Rule).default([]),
  backgroundsFrom: z.array(id).default([]), // whose Background its Agents take: Corsairs take their former faction's (IoE p.14)
});
export type Faction = z.infer<typeof Faction>;

export const SubFaction = z.object({
  ...record,
  type: SubFactionType,
  factionId: id,
  keyword, // "SPACE WOLVES", which fills the faction's placeholder
  requires: z.array(Requirement).default([]), // who may join: Black Templars can't be PSYKER (Apocrypha p.27)
  // A Successor Chapter's founding Chapter. One with no traits of its own takes its parent's (Absolvers → Blood Angels,
  // docs/rules-flow.md §11.23).
  successorOf: id.optional(),
  traits: z.array(Rule.extend({ geneSeed: z.boolean().default(false) })).default([]), // Primaris ignore gene-seed (Core p.71)
});
export type SubFaction = z.infer<typeof SubFaction>;

const attributes = z.partialRecord(attribute, rating);
const skills = z.partialRecord(skill, z.number().int().min(0).max(8));

export const Species = z.object({
  ...record,
  xp: z.number().int().min(0), // already inside every archetype's cost (Core p.29)
  speed: z.number().int().positive(),
  size: z.enum(["Tiny", "Small", "Average", "Large", "Huge", "Gargantuan"]).optional(), // not printed for every Species
  attributes, // the ratings the Species grants
  skills,
  max: z.object({ S: cap, T: cap, A: cap, I: cap, Wil: cap, Int: cap, Fel: cap, speed: cap }).optional(), // not printed for every Species (Necrontyr)
  keywords: z.array(keyword).default([]), // Species Keywords (Core p.38), for Advanced Creation
  abilities: z.array(Rule).default([]),
  grants: z.array(Grant).default([]), // e.g. "either IMPERIUM or CHAOS"
  // Species it also counts as for requirements: Primaris is Adeptus Astartes (docs/rules-flow.md §11.18).
  countsAs: z.array(id).default([]),
});
export type Species = z.infer<typeof Species>;

// Who a table or option group belongs to.
// `speciesIds`: one table for several species (Kin and Ironkin, Apocrypha p.10).
const Owner = z.union([
  z.object({ factionId: id }),
  z.object({ speciesId: id }),
  z.object({ speciesIds: ids }),
  z.object({ subFactionId: id }),
]);

// A row gives +1 to its `bonus`, or what its `grants` say ("Gain +1 [ANY] Keyword", Core p.67).
const backgroundRow = z.object({
  name: z.string().min(1),
  text: z.string().min(1),
  bonus: Bonus.optional(),
  grants: z.array(Grant).optional(),
  requires: z.array(Requirement).optional(), // who may take the row: a Navis Nobilite Origin matches the House (§11.26)
});
export const BackgroundTable = z.object({
  ...record,
  owner: Owner,
  // Some books print only some columns (IoE has no Origin tables; Anhrathe only Objectives, IoE p.14).
  origin: z.array(backgroundRow).default([]),
  accomplishment: z.array(backgroundRow).default([]),
  goal: z.array(backgroundRow).default([]),
  objectives: z.array(z.string().min(1)).default([]),
});
export type BackgroundTable = z.infer<typeof BackgroundTable>;

// Choices a Species or Faction offers, beyond Archetype and Talents: Kroot Mutations (FSPG p.98), Asuryani Paths
// (IoE p.10), Kin Cloneskein Traits, Apocrypha Homeworlds and templates.
export const OptionGroup = z.object({
  ...record,
  owner: Owner,
  text: z.string().default(""), // the group's own printed rule: how many, what it costs, what limits it
  pick: z.union([z.number().int().positive(), z.literal("tier"), z.literal("any")]), // "tier": as many as your Tier
  xp: z.array(z.number().int().min(0)).min(1).default([0]), // cost of the 1st, 2nd… option taken; the last repeats
  options: z
    .array(
      Rule.extend({
        requires: z.array(Requirement).default([]),
        notAtCreation: z.boolean().default(false),
      }),
    )
    .min(1),
});
export type OptionGroup = z.infer<typeof OptionGroup>;

export const Archetype = z.object({
  ...record,
  factionId: id,
  tier: z.number().int().min(1).max(5),
  speciesIds: ids,
  requires: z.array(Requirement).default([]), // beyond Species: a Pariah archetype needs the Pariah template
  xp: z.number().int().min(0),
  keywords: z.array(keyword).default([]),
  grants: z.array(Grant).default([]), // a keyword choice: "either ASTRA MILITARUM, [REGIMENT] or …" (Apocrypha p.109)
  attributes,
  skills,
  abilities: z.array(Rule).min(1),
  wargear: z.array(Grant).default([]),
  influence: z.number().int().optional(), // not printed on every entry (IoE, some FSPG)
  suggested: z
    .object({
      attributes: attributes.optional(),
      skills: skills.optional(),
      talentIds: z.array(id).default([]),
      powerIds: z.array(id).default([]),
      xp: z
        .object({ attributes: z.number().int().min(0), skills: z.number().int().min(0) })
        .partial()
        .optional(), // as printed
    })
    .optional(),
});
export type Archetype = z.infer<typeof Archetype>;

export const TalentCategory = z.enum(["talent", "faith", "exarch", "prayer", "vow"]);
export const Talent = z.object({
  ...record,
  category: TalentCategory.default("talent"),
  xp: XpCost,
  requires: z.array(Requirement).default([]),
  effect: z.string().min(1),
  // "perChoice": once for each choice of its bracket or option (Hatred [Any], Signature Saedath; rules-flow.md §11.29).
  repeatable: z.union([z.boolean(), z.literal("perChoice")]).default(false),
  // What its choice is one of, where the book lists them (Acute Sense's five senses, Core p.129); a grant asks for it.
  options: z.array(z.string().min(1).max(60)).min(2).optional(),
  mods: Mods.optional(),
  grants: z.array(Grant).optional(),
  weapons: z.array(WeaponEffect).optional(), // standing changes to weapon profiles (rules-flow.md §11.68)
});
export type Talent = z.infer<typeof Talent>;

export const Package = z.object({
  ...record,
  kind: z.enum(["ascension", "advancement"]),
  xp: XpCost,
  requires: z.array(Requirement).default([]),
  notAtCreation: z.boolean().default(false),
  // Lifts `notAtCreation` when the package's grants leave the character with this Keyword: Change of Kinship to join
  // the Ynnari (IoE p.20, rules-flow.md §11.61).
  atCreationWith: keyword.optional(),
  effect: z.string().min(1),
  // "+2 per Tier Ascended" (Dauntless Reputation, Core p.151) is { perTier: 2 }
  influence: z.union([z.number().int(), z.object({ perTier: z.number().int() })]).default(0),
  grants: z.array(Grant).default([]),
  weapons: z.array(WeaponEffect).optional(), // standing changes to weapon profiles (rules-flow.md §11.68)
  becomesArchetypeId: id.optional(), // an Advancement Package that turns one Archetype into another (VoA p.27)
});
export type Package = z.infer<typeof Package>;

export const Discipline = z.object({
  ...record,
  text: z.string().default(""),
  requires: z.array(Requirement).default([]),
});
export type Discipline = z.infer<typeof Discipline>;

export const PsychicPower = z.object({
  ...record,
  disciplineId: id,
  alsoIn: z.array(id).default([]), // other disciplines that list it (Miasma of Pestilence in Contagion, Apocrypha p.303)
  xp: XpCost,
  dn: z.union([z.number().int().positive(), z.string().min(1)]), // "Target's Defence"
  activation: z.string().min(1),
  duration: z.string().min(1),
  range: z.string().min(1),
  multiTarget: z.union([z.boolean(), z.string().min(1)]),
  tags: z.array(z.string().min(1)).default([]), // the power's Keywords (PSYCHIC…), not Faction Keywords
  effect: z.string().min(1),
  potency: z.array(z.string().min(1)).default([]), // "[3] +1 Mortal Wound", "*" kept as printed
  requires: z.array(Requirement).default([]),
  useRequires: z.array(Requirement).default([]), // to use it, not learn it: "Must be holding a Webway key" (Apocrypha p.309)
});
export type PsychicPower = z.infer<typeof PsychicPower>;

// A Framework as printed (Core pp.18–20): a patron's option, or one of its own. Limitations are shown, never checked
// (rules-flow §11.81); a Tier limit is a `tier` Requirement. `tier`, `characters` and `enemies` are Core p.20's
// Example Frameworks columns, where a Tier is a suggestion rather than a limit.
export const FrameworkBody = z.object({
  name: z.string().min(1).max(100),
  text: z.string().default(""), // the Framework's description and Example Missions
  limitations: z.array(Requirement).default([]),
  wargear: z.array(Grant).default([]),
  bonus: z.string().min(1).optional(), // Core p.20's examples print none
  grants: z.array(Grant).default([]), // what the Bonus gives outright: "gain the NAVIS NOBILITE Keyword"
  tier: z.number().int().min(1).max(5).optional(),
  characters: z.string().min(1).optional(), // "Any Imperial character." (Core p.20)
  enemies: z.string().min(1).optional(), // "Threats to the local area: Mutants, …" (Core p.20)
});
export type FrameworkBody = z.infer<typeof FrameworkBody>;

// A Patron's Framework options (Core pp.310–313, FSPG pp.64–89).
export const Patron = z.object({
  ...record,
  text: z.string().default(""),
  options: z.array(FrameworkBody).min(1),
});
export type Patron = z.infer<typeof Patron>;

// A Framework with no patron (Core p.20, Redacted Records pp.35–52). `factionId`: the Faction section it is printed in.
export const Framework = z.object({
  ...record,
  ...FrameworkBody.omit({ name: true }).shape,
  factionId: id.optional(),
});
export type Framework = z.infer<typeof Framework>;

// GET /api/campaigns/:id/frameworks: SETUP's Framework picker (issue #45); GET /api/frameworks for NEW CAMPAIGN. Book text, so GM only.
export const FrameworkCatalogue = z.object({ patrons: z.array(Patron), frameworks: z.array(Framework) });
export type FrameworkCatalogue = z.infer<typeof FrameworkCatalogue>;

// A language (Core p.31). Low Gothic, which everyone knows, has no record. `keywords`: having any of them allows the
// one free pick at creation (rules-flow.md §11.48–49); `xenos`: an alien tongue, for "one alien language" grants.
// Unlisted languages are GM-approved write-ins (§11.50).
export const Language = z.object({
  ...record,
  text: z.string().min(1),
  keywords: z.array(keyword).min(1),
  xenos: z.literal(true).optional(),
});
export type Language = z.infer<typeof Language>;

// Names and appearance: rolled tables with no rules effect.
export const FlavourTable = z.object({
  ...record,
  owner: Owner.optional(),
  columns: z.array(z.string().min(1)).min(1),
  rows: z.array(z.array(z.string())).min(1),
});
export type FlavourTable = z.infer<typeof FlavourTable>;

// packages/data/creation/<type>/<source>.json, one array each.
export const CREATION_TYPES = {
  keywords: Keyword,
  factions: Faction,
  "sub-factions": SubFaction,
  species: Species,
  backgrounds: BackgroundTable,
  "option-groups": OptionGroup,
  archetypes: Archetype,
  talents: Talent,
  packages: Package,
  disciplines: Discipline,
  powers: PsychicPower,
  patrons: Patron,
  frameworks: Framework,
  languages: Language,
  flavour: FlavourTable,
} as const;
export type CreationType = keyof typeof CREATION_TYPES;
export type Creation = { [K in CreationType]: z.infer<(typeof CREATION_TYPES)[K]>[] };
