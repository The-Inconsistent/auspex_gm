import { npcThreatId, type Codex } from "@wg/shared";

type Beat = Codex["adventures"][number]["beats"][number];
type Npc = Codex["npcs"][number];

// ADD TO SCENE (issue #47): the beat's `codex.save` data with an NPC that has a stat block (bestiary or Archetype) appended to its prepared encounter as one
// named combatant, and listed among the scene's NPCs. Null for an NPC with no threat, which can't be fielded
// (rules-flow §11.88).
export function addNpcToBeat({ id, order, ...beat }: Beat, npc: Npc) {
  const threatId = npcThreatId(npc.statSource);
  if (!threatId) return null;
  const entry = { threatId, count: 1, asMob: false, label: npc.name.slice(0, 100) };
  return {
    ...beat,
    encounter: [...beat.encounter, entry],
    npcIds: beat.npcIds.includes(npc.id) ? beat.npcIds : [...beat.npcIds, npc.id],
  };
}
