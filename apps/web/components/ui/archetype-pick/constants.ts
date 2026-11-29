import { sourceCite, type Archetype, type Faction } from "@wg/shared";

import type { FindOption } from "@/components/ui/find-field/find-field";

// The picker's rows. Found by faction, book or keyword too ("Astra Militarum", "Core", "Imperium"). An Archetype with no
// printed suggested build is offered all the same, built from its prerequisites (rules-flow §11.209), and says so.
export function archetypeOptions(archetypes: Archetype[], factions: Faction[]): FindOption[] {
  const factionName = new Map(factions.map((f) => [f.id, f.name]));
  return archetypes.map((a) => {
    const faction = factionName.get(a.factionId) ?? a.factionId;
    const cite = sourceCite(a);
    return {
      id: a.id,
      name: a.name,
      detail: [cite, faction, `Tier ${a.tier}`, a.suggested?.attributes ? null : "no suggested build"]
        .filter(Boolean)
        .join(" · "),
      also: `${faction} ${cite} ${a.keywords.join(" ")}`,
    };
  });
}
