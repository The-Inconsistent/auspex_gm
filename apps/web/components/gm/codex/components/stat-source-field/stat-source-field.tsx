"use client";
import { useState } from "react";

import {
  CUSTOM_PREFIX,
  CUSTOM_THREAT_CAP,
  QUICK_NPC,
  SKILLS,
  customThreatId,
  quickRow,
  type Skill,
  type StatSource,
  type Threat,
} from "@wg/shared";

import { useGm } from "@/components/gm/gm-app/gm-context";
import { ArchetypePick } from "@/components/ui/archetype-pick/archetype-pick";
import { NumberInput } from "@/components/ui/number-input/number-input";
import type { ThreatDraft } from "@/components/ui/threat-builder/constants";
import { ThreatPicker } from "@/components/ui/threat-picker/threat-picker";

type StatSourceFieldProps = {
  id: string; // the label's id, for the radio group
  value: StatSource;
  name: string; // the NPC's name so far: an Archetype's stat block takes it (§11.209)
  bestiary: Threat[];
  tier: number;
  onChange: (s: StatSource) => void;
};

const KINDS = [
  ["bestiary", "BESTIARY THREAT", "A threat from the books' stat blocks."],
  ["quick", "QUICK NPC", "Core p.326's row for a Tier."],
  ["archetype", "ARCHETYPE", "Core p.326: an Archetype's suggested build, saved as a custom threat."],
  ["none", "NONE", "Talk only."],
] as const;
const TIERS = Object.keys(QUICK_NPC).map(Number);

// Where an NPC's stats come from (issue #47). BESTIARY keeps the old source until a threat is picked, since a
// bestiary source without a threat can't be saved.
export function StatSourceField({ id, value, name, bestiary, tier, onChange }: StatSourceFieldProps) {
  const { campaignId, send } = useGm();
  // ARCHETYPE is a way to fill BESTIARY, not a stored kind: the pick becomes a custom threat (rules-flow §11.209).
  const [kind, setKind] = useState<StatSource["kind"] | "archetype">(value.kind);
  const [error, setError] = useState<string | null>(null);
  const full = bestiary.filter((t) => t.id.startsWith(CUSTOM_PREFIX)).length >= CUSTOM_THREAT_CAP;

  // The block is this NPC's own, so it takes the NPC's name when there is one. A refusal keeps the old source.
  const pickArchetype = async (draft: ThreatDraft) => {
    setError(null);
    const r = await send({ type: "threat.save", data: { ...draft, name: name.trim() || draft.name } });
    if (!r.ok) return setError(r.error);
    if (!r.slug) return setError("The threat was saved without a name to find it by.");
    onChange({ kind: "bestiary", threatId: customThreatId(r.slug) });
    setKind("bestiary");
  };

  const pickKind = (k: StatSource["kind"] | "archetype") => {
    setKind(k);
    setError(null);
    if (k === "none") onChange({ kind: "none" });
    // A new Quick NPC starts at the campaign's Tier, Tier 4 past the table's last row (rules-flow §11.86).
    if (k === "quick" && value.kind !== "quick") onChange({ kind: "quick", tier: quickRow(tier).tier });
  };

  // Specialty select: "" drops it; a new one starts at the row's Default Skills pool for the GM to tweak (p.326).
  const pickSkill = (q: Extract<StatSource, { kind: "quick" }>, skill: string) => {
    const { specialty, ...rest } = q;
    onChange(
      skill
        ? { ...rest, specialty: { skill: skill as Skill, dice: specialty?.dice ?? quickRow(q.tier).row.skills } }
        : rest,
    );
  };

  return (
    <div className="stack" role="radiogroup" aria-labelledby={id} style={{ gap: 8 }}>
      {KINDS.map(([k, label, hint]) => (
        <label key={k} className="check">
          <input type="radio" name={id} checked={kind === k} onChange={() => pickKind(k)} />
          <b>{label}</b> <span className="dim">{hint}</span>
        </label>
      ))}
      {kind === "bestiary" && value.kind !== "bestiary" && (
        <span className="dim">Pick a threat. Until then the NPC keeps its {value.kind.toUpperCase()} stat source.</span>
      )}
      {kind === "bestiary" && (
        <ThreatPicker
          bestiary={bestiary}
          tier={tier}
          value={value.kind === "bestiary" ? value.threatId : undefined}
          label="PICK A THREAT…"
          onPick={(t) => onChange({ kind: "bestiary", threatId: t.id })}
        />
      )}
      {kind === "archetype" &&
        (full ? (
          <span className="dim">Custom threats are full ({CUSTOM_THREAT_CAP}). Delete one to build another.</span>
        ) : (
          <>
            <ArchetypePick campaignId={campaignId} tier={tier} onPick={pickArchetype} />
            {error && <span className="red">! {error}</span>}
            {value.kind !== "bestiary" && (
              <span className="dim">
                Pick an Archetype. Until then the NPC keeps its {value.kind.toUpperCase()} stat source.
              </span>
            )}
          </>
        ))}
      {kind === "bestiary" && value.kind === "bestiary" && value.threatId.startsWith(CUSTOM_PREFIX) && (
        <span className="dim">Edit this stat block in CODEX › THREATS.</span>
      )}
      {kind === "quick" && value.kind === "quick" && (
        <div className="keys" style={{ alignItems: "center", paddingTop: 0 }}>
          <span className="label">TIER</span>
          {TIERS.map((t) => (
            <button
              key={t}
              className={`btn sm ${value.tier === t ? "primary" : ""}`}
              aria-pressed={value.tier === t}
              onClick={() => onChange({ ...value, tier: t })}
            >
              {t}
            </button>
          ))}
          <label className="label" htmlFor={`${id}-skill`}>
            SPECIALTY
          </label>
          <select
            id={`${id}-skill`}
            className="input"
            style={{ width: "auto" }}
            value={value.specialty?.skill ?? ""}
            onChange={(e) => pickSkill(value, e.target.value)}
          >
            <option value="">—</option>
            {Object.keys(SKILLS).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {value.specialty && (
            <NumberInput
              label="Specialty dice"
              max={20}
              value={value.specialty.dice}
              onChange={(n) => n && onChange({ ...value, specialty: { ...value.specialty!, dice: n } })}
            />
          )}
        </div>
      )}
    </div>
  );
}
