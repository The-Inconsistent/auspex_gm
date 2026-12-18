// The Threat pack for InconsisTable (its P3): every transcribed stat block as a Threat entry, every printed weapon line
// as a Weapon entry, against the ruleset of ruleset.ts. Nothing is retyped: each value comes from packages/data/threats
// through the zod schema (`threats`). Written with `bun packages/data/port/write.ts <ruleset> <pack>`; the pack is
// private content and is never committed.
//
// What it leaves out on purpose (docs of the port, the product owner's decisions of 2026-11-20): the text of every
// Ability, Bonus, Option and Determination, and the transcription `note`. A Mob's abilities and options come by name
// and their weapons as entries, as a single Threat's do (#325, rules-flow §11.199). Anything the fields cannot hold
// comes back in `leftOut`, with its Threat id and why. A GM's own Threat (`buildCustomThreatPack`) also carries the
// GM's own text, never the book's (own-text.ts, rules-flow §11.217).
//
// `buildArchetypePack` is a Threat per Archetype, from its suggested build (Core p.326; rules-flow §11.209, §11.218).
// `buildCustomThreatPack` turns a campaign export's own Threats into a pack of the same shape (`--custom-threats`).
import {
  archetypeThreat,
  isMeleeProfile,
  SKILLS,
  sourceCite,
  threatCite,
  threatClassAt,
  type CampaignExport,
  type Skill,
  type Threat,
  type Weapon,
} from "@wg/shared";
import { creationCatalogue, threats, wargearList } from "../index.ts";
import { TRAIT_TEXT_MAX } from "./creation-packs.ts";
import { ownPart } from "./own-text.ts";
import { idOf, THREAT_CLASSES } from "./ruleset.ts";

export type FieldValue = number | string | boolean | string[];
export interface Entry {
  key: string;
  type: "threat" | "weapon";
  name: string;
  tags?: string[];
  /** Absent on the GM's own Threats: an `original` pack needs no printed page. */
  cite?: string;
  visibility: "gm";
  body: Record<string, FieldValue>;
}
export interface Pack<E = Entry> {
  id: string;
  /** What InconsisTable's screens show in place of the id, at most 80 characters (its house decision #239). */
  name: string;
  version: string;
  ruleset: { id: string; range: string };
  /** `private`: copied from a book; `original`: the owner's own writing (the pack analogue of a homebrew ruleset). */
  license: "private" | "original";
  /** A room may edit the pack and its entries need no cite (InconsisTable's house decision #241). */
  own?: true;
  entries: E[];
}
/** Something the pack does not carry: the Threat it belongs to and why (grouped by `reason` in the report). */
export interface LeftOut {
  reason: string;
  id: string;
}

// The Skill names the books misprint, mapped to the Skill they plainly mean (rules-flow: "Weapons Skill", "Psychic
// Master"). "Psyniscience" and "Agility" name no Skill and are not guessed.
export const SKILL_VARIANTS: Record<string, Skill> = {
  Intimidate: "Intimidation",
  Intimitation: "Intimidation",
  "Weapons Skill": "Weapon Skill",
  "Ballistics Skill": "Ballistic Skill",
  "Psychic Master": "Psychic Mastery",
};

// Keys are `<threat id>.<slug>`: a Pack key allows one separator between runs of letters and digits, so `--` is not one.
const MAX_KEY = 80;
const slugOf = (name: string, fallback = "weapon") =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}+/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || fallback;

// "Spend 1 Ruin to roll 3d6." and nothing else; the case and the closing full stop are not content.
const PLAIN_DETERMINATION = /^Spend (\d+) (Ruin|Glory) to roll (\d+)d6\.?$/i;
const ABILITY_NAME_MAX = 1000; // a list item (InconsisTable's `lines` list: a name, a newline, the writer's text)
const BODY_MAX = 16 * 1024;
const ITEM_NAME = "Ability";

/** A Threat as its entry and its weapons' entries, each with `cite` (none for the GM's own); the rest goes to `leftOut`. */
function threatEntries(
  t: Threat,
  cite: string | undefined,
  leftOut: LeftOut[],
  normalised: Record<string, number>,
  withText = false,
): Entry[] {
  const skip = (reason: string, id: string, n = 1) => {
    for (let i = 0; i < n; i++) leftOut.push({ reason, id });
  };
  const at = cite === undefined ? {} : { cite };
  const body: Record<string, FieldValue> = { faction: t.faction, size: idOf(t.size), keywords: t.keywords };
  const put = (field: string, value: number | null | undefined, why: string) => {
    if (value === null || value === undefined) skip(`null value: ${why}`, t.id);
    else body[field] = value;
  };

  // The class at every Tier, as this repo reads the printed row (threatClassAt): below its first printed Tier a
  // threat takes that Tier's class, and past its last column it keeps the last. So no column is ever missing.
  for (let tier = 1; tier <= 5; tier++) body[`class.t${tier}`] = THREAT_CLASSES[threatClassAt(t, tier)];
  for (const [a, v] of Object.entries(t.attributes)) put(`attr.${idOf(a)}`, v, `attr.${idOf(a)}`);
  body["stat.defence"] = t.defence;
  body["stat.resilience"] = t.resilience.value;
  body["stat.wounds"] = t.wounds;
  body["stat.speed"] = t.speed;
  put("stat.shock", t.shock, "stat.shock");
  put("stat.conviction", t.conviction, "stat.conviction");
  put("stat.resolve", t.resolve, "stat.resolve");
  if (t.personalRuin !== undefined) body["stat.personalRuin"] = t.personalRuin;
  if (t.resilience.note !== undefined) body["stat.armourNote"] = t.resilience.note;

  if (t.skills.default !== null) body["skill.default"] = t.skills.default;
  else skip("null value: skill.default", t.id);
  for (const s of t.skills.list) {
    const proper = s.name in SKILLS ? (s.name as Skill) : SKILL_VARIANTS[s.name];
    if (proper === undefined) {
      skip(`skill name not recognised: ${s.name}`, t.id);
      continue;
    }
    if (proper !== s.name) normalised[`${s.name} → ${proper}`] = (normalised[`${s.name} → ${proper}`] ?? 0) + 1;
    if (`skill.${idOf(proper)}` in body) skip(`Skill listed twice: ${proper}`, t.id);
    else body[`skill.${idOf(proper)}`] = s.dice;
    // A Skill's passive rating (the block's "Passive N") has no field of its own, except Awareness' own.
    if (s.passive !== undefined && proper === "Awareness") body["stat.passiveAwareness"] = s.passive;
    else if (s.passive !== undefined) skip(`passive rating of ${proper} (no field)`, t.id);
  }

  if (t.determination !== undefined) {
    const m = PLAIN_DETERMINATION.exec(t.determination);
    if (m === null) skip("Determination not the plain pattern", t.id);
    else {
      body["determination.cost"] = Number(m[1]);
      body["determination.pool"] = Number(m[3]);
      body["determination.currency"] = m[2]!.toLowerCase();
    }
  }

  // A book Threat's items are names only. A GM's own (`withText`) are `<name>\n<text>` with what the book does not hold.
  const texted = new Map<string, string[]>(); // field -> its items that carry text
  const item = (field: string, name: string, text: string | undefined, what: string) => {
    if (name.length > ABILITY_NAME_MAX) {
      skip(`${what} name over the list item limit`, t.id);
      return undefined;
    }
    if (!withText || text === undefined || text.trim() === "") return name;
    const own = ownPart(text);
    if (own.bookWhole) skip("text left out: it is the book's", t.id);
    else if (own.partly) skip("text left out in part: some sentences are the book's", t.id);
    let kept = own.text;
    if (kept === "") return name;
    const room = ABILITY_NAME_MAX - name.length - 1;
    if (kept.length > room) {
      skip("text cut to the list item limit (1,000 characters)", t.id);
      const cut = kept.slice(0, Math.max(0, room - 1));
      kept = room < 2 ? "" : `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : cut.length).trimEnd()}…`;
      if (kept === "…") kept = "";
    }
    if (kept === "") return name;
    const line = `${name}\n${kept}`;
    texted.set(field, [...(texted.get(field) ?? []), line]);
    return line;
  };
  const named = (field: string, list: typeof t.abilities, what = "ability") => {
    const items: string[] = [];
    for (const a of list) {
      const name = a.name ?? (withText && a.text?.trim() ? (a.type ?? ITEM_NAME) : undefined);
      if (name === undefined) skip(`${what} without a name (text not copied)`, t.id);
      else {
        const prefixed = a.type === undefined || a.name === undefined ? name : `${a.type}: ${a.name}`;
        const line = item(field, prefixed, a.text, what);
        if (line !== undefined) items.push(line);
      }
    }
    return items;
  };
  const listed = (field: string, list: { name: string; text: string }[], what: string) =>
    list.flatMap((x) => item(field, x.name, x.text, what) ?? []);
  body.abilities = named("abilities", t.abilities);
  body.bonuses = listed("bonuses", t.bonuses, "bonus");
  body.options = listed(
    "options",
    t.options.filter((o) => o.kind === "variant"),
    "option",
  );

  // Weapons: one entry per printed line, keys unique within the Threat.
  const used = new Set<string>();
  const weaponEntries: Entry[] = [];
  const addWeapon = (w: Weapon, fromOption?: string) => {
    const room = MAX_KEY - t.id.length - 1;
    let slug = slugOf(w.name);
    let n = 1;
    for (;;) {
      const suffix = n === 1 ? "" : `-${n}`;
      const candidate = `${slug.slice(0, Math.max(1, room - suffix.length)).replace(/-+$/, "")}${suffix}`;
      if (!used.has(candidate)) {
        slug = candidate;
        break;
      }
      n++;
    }
    used.add(slug);
    const key = `${t.id}.${slug}`;
    const wb: Record<string, FieldValue> = { damage: w.damage };
    if (typeof w.ed === "number") wb.ed = w.ed;
    else wb.edDice = w.ed;
    if (w.ap !== undefined) wb.ap = w.ap;
    (["s", "m", "l"] as const).forEach((r, i) => {
      if (w.range[i] !== undefined) wb[`range.${r}`] = w.range[i]!;
    });
    if (w.salvo !== null && w.salvo !== undefined) wb.salvo = w.salvo;
    if (w.count !== undefined) wb.count = w.count;
    wb.traits = w.traits;
    // What a strike reads (house decision #99): melee rolls Weapon Skill (threatAttackPool), the Traits as one text.
    wb.melee = w.melee ?? isMeleeProfile(w);
    const traitText = w.traits.join(", ");
    if (traitText.length > TRAIT_TEXT_MAX) skip("weapon Traits over a text's length", t.id);
    else if (traitText) wb.traitText = traitText;
    if (fromOption !== undefined) wb.fromOption = fromOption;
    weaponEntries.push({ key, type: "weapon", name: w.name, ...at, visibility: "gm", body: wb });
    return key;
  };
  body.weapons = t.abilities.flatMap((a) => a.weapons.map((w) => addWeapon(w)));
  body.variantWeapons = t.options
    .filter((o) => o.kind === "variant")
    .flatMap((o) => [...o.weapons, ...o.abilities.flatMap((a) => a.weapons)].map((w) => addWeapon(w, o.name)));

  // A Mob's own abilities and options (p.324), as a single Threat's: names, and their weapons as entries (#325).
  const mob = t.options.filter((o) => o.kind === "mob");
  body.mobAbilities = named("mobAbilities", t.mobAbilities, "Mob ability");
  body.mobOptions = listed("mobOptions", mob, "Mob option");
  body.mobWeapons = [
    ...t.mobAbilities.flatMap((a) => a.weapons.map((w) => addWeapon(w, "Mob"))),
    ...mob.flatMap((o) => [...o.weapons, ...o.abilities.flatMap((a) => a.weapons)].map((w) => addWeapon(w, o.name))),
  ];

  // An entry's body is at most 16 KB: the longest texts go first, their names stay.
  const size = () => Buffer.byteLength(JSON.stringify(body));
  while (size() > BODY_MAX) {
    let longest: { field: string; line: string } | undefined;
    for (const [field, lines] of texted)
      for (const line of lines) if (line.length > (longest?.line.length ?? 0)) longest = { field, line };
    if (longest === undefined) break;
    const list = body[longest.field] as string[];
    list[list.indexOf(longest.line)] = longest.line.slice(0, longest.line.indexOf("\n"));
    texted.set(
      longest.field,
      texted.get(longest.field)!.filter((l) => l !== longest.line),
    );
    skip("text dropped to fit the entry's 16 KB", t.id);
  }

  const tags =
    t.keywords.length <= 20 && t.keywords.every((k) => k.length >= 1 && k.length <= 40) ? t.keywords : undefined;
  if (tags === undefined) skip("keywords do not fit tags", t.id);
  return [
    { key: t.id, type: "threat", name: t.name, ...(tags && { tags }), ...at, visibility: "gm", body },
    ...weaponEntries,
  ];
}

// Both rulesets this repo generates: 0.1.x (copied in by hand) and 0.2.x (the ledger builder), from the versions whose
// Threat carries a Mob's abilities, options and weapons (0.1.16, 0.2.16).
const THREAT_RULESET = { id: "wrath-and-glory", range: "^0.1.16 || ^0.2.16" };

export function buildPack(): { pack: Pack; leftOut: LeftOut[]; normalised: Record<string, number> } {
  const leftOut: LeftOut[] = [];
  const normalised: Record<string, number> = {};
  const entries = [...threats.values()].flatMap((t) => threatEntries(t, threatCite(t), leftOut, normalised));
  const pack: Pack = {
    id: "wrath-and-glory-threats",
    name: "Wrath & Glory threats",
    // 0.1.2: a weapon's melee and Traits as text, which a strike reads (#325). 0.1.3: Mob content (#325).
    // 0.1.4: the pack's name.
    version: "0.1.4",
    ruleset: THREAT_RULESET,
    license: "private",
    entries,
  };
  return { pack, leftOut, normalised };
}

export const ARCHETYPE_PACK = {
  slug: "wrath-and-glory-archetype-npcs",
  name: "Wrath & Glory NPCs from Archetypes",
  version: "0.1.0",
} as const;

/**
 * An NPC from every Archetype (Core p.326), as `threatFromArchetype` builds it here: its numbers before any Tier, and
 * what a Tier adds apart (`stat.tierWounds`, `stat.tierShock`), which the ruleset adds when it is placed (rules-flow §11.218). Abilities and
 * Talents come by name; its Powers, its Wargear and what is left to the GM are lists of names and this repo's own words.
 * "(Archetype)" tells it from the book Threat of the same name, and finds them all in a search.
 */
export function buildArchetypePack(): { pack: Pack; leftOut: LeftOut[]; normalised: Record<string, number> } {
  const leftOut: LeftOut[] = [];
  const normalised: Record<string, number> = {};
  const c = creationCatalogue();
  const catalogue = { species: c.species, talents: c.talents, powers: c.powers, wargear: wargearList() };
  const entries = c.archetypes.flatMap((a) => {
    const none = archetypeThreat(a, 0, catalogue);
    const one = archetypeThreat(a, 1, catalogue);
    const cite = sourceCite(a);
    const [npc, ...weapons] = threatEntries(none, cite, leftOut, normalised);
    const body = npc!.body;
    const wounds = one.wounds - none.wounds;
    const shock = (one.shock ?? 0) - (none.shock ?? 0);
    if (wounds > 0) body["stat.tierWounds"] = wounds;
    if (shock > 0) body["stat.tierShock"] = shock;
    const names = new Map(
      none.bonuses.filter((b) => b.name === "Psychic Powers" || b.name === "Wargear").map((b) => [b.name, b.text]),
    );
    // The note's parts after "From the … Archetype (…), Tier 0": no build printed, and the choices left open.
    const left = (none.note ?? "").split("; ").slice(1);
    const tier = `Max Wounds count ${wounds}${shock > 0 ? ` and Max Shock ${shock}` : ""} for each Tier of the campaign; the editor shows that part apart`;
    body.bonuses = [
      ...(body.bonuses as string[]).map((name) => (names.has(name) ? `${name}\n${names.get(name)}` : name)),
      `Built from the Archetype\n${[tier, ...left].join("; ")}.`,
    ];
    return [{ ...npc!, name: `${a.name} (Archetype)` }, ...weapons];
  });
  const { slug, name, version } = ARCHETYPE_PACK;
  const ruleset = { id: "wrath-and-glory", range: "^0.1.28 || ^0.2.29" }; // the versions with those fields
  return { pack: { id: slug, name, version, ruleset, license: "private", entries }, leftOut, normalised };
}

// A pack id is kebab-case, at most 64 characters (InconsisTable's RulesetId).
const CUSTOM_SUFFIX = "-custom-threats";
const PACK_KEY = /^[a-z0-9]+([-_.][a-z0-9]+)*$/;

/**
 * The Threats a campaign's GM wrote (`codex.customThreats` of an export), as entries of the Threat pack's shape, keyed
 * by their `custom-<slug>` id so a scene's roster and an NPC's stat source still find them. They are the GM's own work,
 * so the pack is `original` and `own` and carries no cite. An ability, bonus or option is its name, then (after a
 * newline) the GM's own text; whatever of that text the book holds is left out and counted (own-text.ts).
 */
export function buildCustomThreatPack(exported: CampaignExport): {
  pack: Pack;
  leftOut: LeftOut[];
  normalised: Record<string, number>;
} {
  const leftOut: LeftOut[] = [];
  const normalised: Record<string, number> = {};
  const entries = exported.codex.customThreats.flatMap((t) => {
    if (t.id.length <= MAX_KEY && PACK_KEY.test(t.id)) return threatEntries(t, undefined, leftOut, normalised, true);
    leftOut.push({ reason: "id is not a pack entry key", id: t.id });
    return [];
  });
  const slug = slugOf(exported.campaign.name, "campaign")
    .slice(0, 64 - CUSTOM_SUFFIX.length)
    .replace(/-+$/, "");
  const pack: Pack = {
    id: `${slug}${CUSTOM_SUFFIX}`,
    name: `${exported.campaign.name.trim().slice(0, 64).trim() || "Campaign"}: own threats`,
    // 0.1.2: Mob content, as the Threat pack's (#325). 0.1.3: the pack's name. 0.1.4: `own`, and the GM's own text
    // (rules-flow §11.217; InconsisTable's house decisions #241, #242).
    version: "0.1.4",
    ruleset: THREAT_RULESET,
    license: "original",
    own: true,
    entries,
  };
  return { pack, leftOut, normalised };
}
