import type { Archetype, Grant, PsychicPower, Rule, Scaled, Species, Talent } from "./creation.ts";
import { archetypeThreatId } from "./codex.ts";
import { sourceCite } from "./source.ts";
import { ATTRIBUTES, SKILLS, type Attribute, type Skill } from "./state.ts";
import type { Threat } from "./threat.ts";
import { threatWeapon, type Wargear } from "./wargear.ts";

// A stat block as `threat.save` takes it: the server sets the id, source and page.
export type ArchetypeThreat = Omit<Threat, "id" | "source" | "page">;

// What the Archetype's own lists point into, by id.
export type ArchetypeCatalogue = {
  species: Species[];
  talents: Talent[];
  powers: PsychicPower[];
  wargear: Wargear[];
};

// The stat block's faction (a picker group) for an Archetype's faction. Scum and the other Imperial-adjacent outfits
// have no group of their own, so they sit under imperial; the GM changes it in the form.
const FACTION: Record<string, Threat["faction"]> = {
  "adeptus-mechanicus": "mechanicus",
  aeldari: "aeldari",
  anhrathe: "aeldari",
  asuryani: "aeldari",
  harlequins: "aeldari",
  drukhari: "drukhari",
  chaos: "heretic",
  necrons: "necron",
  orks: "ork",
  "tau-empire": "tau",
  "leagues-of-votann": "votann",
};

const SIZE: Record<NonNullable<Species["size"]>, Threat["size"]> = {
  Tiny: "Tiny",
  Small: "Small",
  Average: "Avg",
  Large: "Large",
  Huge: "Huge",
  Gargantuan: "Gargantuan",
};

// A scaled bonus for an NPC: it has ascended no Tiers, and counts Rank 1, a new Agent's (Core p.37, rules-flow §11.209).
const RANK = 1;
const flat = (v: Scaled, tier: number) => {
  if (typeof v === "number") return v;
  if ("timesTier" in v) return v.timesTier * tier;
  if ("perRank" in v) return v.perRank * RANK + (v.plus ?? 0);
  if ("rankPlus" in v) return RANK + v.rankPlus;
  return 0; // perTier: Tiers ascended
};

// The grants it always has: an `all` is several at once; a choice ("a Lasgun or an Autogun", "any two augmetics") is
// the GM's to make.
const fixedGrants = (gs: Grant[] = []) =>
  gs.flatMap((g) => ("all" in g ? g.all : "choose" in g || "pick" in g ? [] : [g]));

// Core p.326: "use the recommended Skills, Attributes, and Talents for the Archetypes in Chapter 4 to make NPCs and
// Threats on the fly". The Traits follow the Agent formulas (Core pp.36-37, as `deriveStats`) at the campaign's Tier;
// the house rulings are rules-flow §11.209 (Adversary at every Tier, all 18 Skills, prerequisites when no suggested
// build is printed).
export function threatFromArchetype(a: Archetype, tier: number, c: ArchetypeCatalogue): ArchetypeThreat {
  const species = c.species.find((s) => s.id === a.speciesIds[0]);
  const s = a.suggested;
  const floor = !s?.attributes; // no printed build: the prerequisites are a floor (§11.209)

  const attr = Object.fromEntries(
    ATTRIBUTES.map((k) => [k, Math.max(s?.attributes?.[k] ?? 0, a.attributes[k] ?? 0, species?.attributes[k] ?? 0, 1)]),
  ) as Record<Attribute, number>;
  const rank = (k: Skill) => Math.max(s?.skills?.[k] ?? 0, a.skills[k] ?? 0, species?.skills[k] ?? 0);

  const talents = (s?.talentIds ?? []).flatMap((id) => c.talents.filter((t) => t.id === id).slice(0, 1));
  const powers = (s?.powerIds ?? []).flatMap((id) => c.powers.filter((p) => p.id === id).slice(0, 1));

  // Trait bonuses printed on what it has, on the rule or in its grants: Honour the Chapter's +1 Resolve, Wraithbone
  // Form's +5 AR (armourRating, as the builder's).
  const mods: Record<string, number> = {};
  const rules: Pick<Rule, "mods" | "grants">[] = [...a.abilities, ...(species?.abilities ?? []), ...talents];
  for (const r of rules) {
    const held = [r.mods ?? {}, ...fixedGrants(r.grants).flatMap((g) => ("mods" in g ? [g.mods] : []))];
    for (const ms of held) for (const [k, v] of Object.entries(ms)) mods[k] = (mods[k] ?? 0) + flat(v!, tier);
  }
  const m = (k: string) => mods[k] ?? 0;

  // Its fixed Wargear: items alone or in a bundle, and innate weapons. A choice stays the GM's, counted in the note.
  const fixed = fixedGrants(a.wargear);
  const items = fixed.flatMap((g) => ("bundle" in g ? g.bundle : "wargear" in g ? [g.wargear] : []));
  const choices = a.wargear.filter((g) => "choose" in g || "pick" in g).length;
  const gear = items.flatMap((i) => {
    const w = i.wargearId ? c.wargear.find((x) => x.id === i.wargearId) : undefined;
    return w ? [{ item: i, w }] : [];
  });
  const armour = gear.reduce(
    (best, { w }) => (w.armour && w.armour.ar > (best?.ar ?? -1) ? w.armour : best),
    undefined as Wargear["armour"] | undefined,
  );
  // The sheet's Strength total counts Powered (X) armour (Core pp.40, 232), and so does the stat block's.
  const S = attr.S + (armour?.powered ?? 0);
  // The item's printed name ("Master-crafted Power Sword") on the catalogue profile; an upgrade is the GM's to apply.
  const weapons = [
    ...gear.flatMap(({ item, w }) =>
      w.weapon
        ? [
            {
              ...threatWeapon({ name: item.name, weapon: w.weapon }, S),
              ...(typeof item.qty === "number" && item.qty > 1 ? { count: item.qty } : {}),
            },
          ]
        : [],
    ),
    ...fixed.flatMap((g) => ("weapon" in g ? [threatWeapon({ name: g.weapon.name, weapon: g.weapon }, S)] : [])),
  ];

  const total = (k: Skill) => rank(k) + (k === "Athletics" ? S : attr[SKILLS[k]]);
  const skills = (Object.keys(SKILLS) as Skill[]).map((name) =>
    name === "Awareness"
      ? { name, dice: total(name), passive: Math.max(1, Math.ceil(total(name) / 2) + m("passiveAwareness")) }
      : { name, dice: total(name) },
  );

  const atLeast1 = (n: number) => Math.max(1, n);
  const cite = (r: { source: Archetype["source"]; page: number }) => sourceCite(r);
  // With their text: the largest block, with every Talent, is under a third of the custom-threat cap (the test holds it).
  const bonuses = [
    ...a.abilities.map((r) => ({ name: r.name, text: r.text })),
    ...talents.map((t) => ({ name: t.name, text: t.effect })),
    ...(powers.length
      ? [{ name: "Psychic Powers", text: powers.map((p) => `${p.name} (${cite(p)})`).join(", ") }]
      : []),
    ...(items.length ? [{ name: "Wargear", text: items.map((i) => i.name).join(", ") }] : []),
  ];
  const note = [
    `From the ${a.name} Archetype (${cite(a)}), Tier ${tier}`,
    floor ? "no suggested build is printed, so its prerequisites" : "",
    choices ? `${choices} Wargear choice${choices > 1 ? "s" : ""} left to the GM` : "",
  ]
    .filter(Boolean)
    .join("; ");

  const block: ArchetypeThreat = {
    name: a.name,
    faction: FACTION[a.factionId] ?? "imperial",
    threat: ["A", "A", "A", "A"], // §11.209
    keywords: a.keywords.length ? a.keywords : [a.name.toUpperCase()],
    attributes: { ...attr, S },
    resilience: { value: atLeast1(attr.T + 1 + (armour?.ar ?? 0) + m("armourRating") + m("resilience")) },
    defence: atLeast1(attr.I - 1 + m("defence")),
    wounds: atLeast1(attr.T + 2 * tier + m("maxWounds")),
    shock: atLeast1(attr.Wil + tier + m("maxShock")),
    skills: { default: null, list: skills },
    bonuses,
    abilities: weapons.length ? [{ type: "ACTION", weapons }] : [],
    conviction: atLeast1(attr.Wil + m("conviction")),
    resolve: atLeast1(attr.Wil - 1 + m("resolve")),
    speed: atLeast1((species?.speed ?? 6) + m("speed")),
    size: species?.size ? SIZE[species.size] : "Avg",
    options: [],
    mobAbilities: [],
    note: note.slice(0, 500),
  };
  return block;
}

// The same block as an NPC's stat source resolves it (§11.209): its id answers to `archetypeThreatId`, and it cites the
// Archetype's page.
export const archetypeThreat = (a: Archetype, tier: number, c: ArchetypeCatalogue): Threat => ({
  ...threatFromArchetype(a, tier, c),
  id: archetypeThreatId(a.id),
  source: a.source,
  page: a.page,
});
