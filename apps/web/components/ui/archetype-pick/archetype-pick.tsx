"use client";
import { useEffect, useMemo, useState } from "react";

import { CreationPayload, threatFromArchetype, type Archetype } from "@wg/shared";

import { FindField } from "@/components/ui/find-field/find-field";
import type { ThreatDraft } from "@/components/ui/threat-builder/constants";

import { archetypeOptions } from "./constants";

type ArchetypePickProps = {
  campaignId: string;
  tier: number;
  onPick: (draft: ThreatDraft, archetype: Archetype) => void;
};

// FROM AN ARCHETYPE (Core p.326, rules-flow §11.209): find a Chapter 4 Archetype and get a stat block built from it.
// The GM's tablet doesn't hold the creation catalogue (it is big, and the tablet never builds characters), so it is
// fetched here, once, when the picker opens. GM-gated like the rest of the book data: the GM's session rides along.
export function ArchetypePick({ campaignId, tier, onPick }: ArchetypePickProps) {
  const [payload, setPayload] = useState<CreationPayload | null>(null);
  const [failed, setFailed] = useState(false);

  // External system: the api's creation catalogue, read once on mount.
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/campaigns/${campaignId}/creation`);
        const parsed = CreationPayload.safeParse(res.ok ? await res.json() : null);
        if (!live) return;
        if (parsed.success) setPayload(parsed.data);
        else setFailed(true);
      } catch {
        if (live) setFailed(true); // offline, or an answer that isn't JSON
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [campaignId]);

  const options = useMemo(
    () => (payload ? archetypeOptions(payload.creation.archetypes, payload.creation.factions) : []),
    [payload],
  );

  // Archetype pick: builds the stat block at this Tier from the catalogue the api served.
  const handlePick = (id: string) => {
    const a = payload?.creation.archetypes.find((x) => x.id === id);
    if (!payload || !a) return;
    const { creation, wargear } = payload;
    onPick(
      threatFromArchetype(a, tier, {
        species: creation.species,
        talents: creation.talents,
        powers: creation.powers,
        wargear,
      }),
      a,
    );
  };

  if (failed) return <span className="dim">Could not load the Archetypes. Check the signal and try again.</span>;
  if (!payload) return <span className="dim">LOADING ARCHETYPES…</span>;
  return <FindField label="Find an Archetype to build from" options={options} onPick={handlePick} />;
}
