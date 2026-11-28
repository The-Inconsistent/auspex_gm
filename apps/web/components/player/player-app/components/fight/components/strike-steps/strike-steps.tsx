"use client";
import { useState, type ChangeEvent } from "react";

import { hitDn, woundsFromDamage, type ThreatCombatant, type Weapon } from "@wg/shared";

import { RuleIdLink, RuleLink } from "@/components/ui/rule-link/rule-link";
import { useRules } from "@/components/ui/rules-provider/rules-provider";
import { Term } from "@/components/ui/term/term";

import type { StrikeBy } from "./constants";

type StrikeStepsProps = {
  pool: number; // the dice to roll: an Agent's Skill total, or a follower's Skill from its stat block (+ its Mob's bonus)
  strength: number; // melee "S + X" (p.183); a follower's weapon Damage already counts it, so it adds nothing
  weapon: Weapon & { addStrength?: boolean }; // an Agent's, or a follower's from its stat block
  wounded: boolean;
  sustain: number; // +2 DN per power the Agent sustains (sustainPenalty, Core p.265)
  by?: StrikeBy; // who swings: an Agent (default), or a follower by its class (Core p.323)
  target: ThreatCombatant | null; // the threat picked in 2 · PICK A TARGET; its stats are null while the GM shows bars (§11.56)
};

// THEN, WITH YOUR DICE: what to roll and say for the chosen weapon, the Attack's steps (Core pp.182–184). The dice stay on
// the table; the phone only reads the numbers back, so the player doesn't work them out. With a target whose stat block
// is shown, the DN and Resilience are its own, and the damage total typed here reads as Wounds (§11.173); the GM applies.
export function StrikeSteps({ pool, strength, weapon: w, wounded, sustain, target, by = "agent" }: StrikeStepsProps) {
  const { find } = useRules();
  const [total, setTotal] = useState("");
  // Digits only, three at most: a damage total, never a sign or a decimal.
  const handleTotalChange = (e: ChangeEvent<HTMLInputElement>) =>
    setTotal(e.target.value.replace(/\D/g, "").slice(0, 3));
  const damage = "addStrength" in w && w.addStrength ? strength + w.damage : w.damage; // melee S + X (p.183)
  // An ED-changing trait's own table, from the rules data the phone already holds (Brutal: weapon-traits).
  const brutal = w.traits.some((t) => t.toLowerCase() === "brutal")
    ? (find("Brutal")[0]
        ?.text.split("\n")
        .filter((l) => l.startsWith("•")) ?? [])
    : [];
  const t = target?.stats ?? null;
  const name = target?.label.toUpperCase() ?? "";
  const mob = target?.mobCount != null;
  const takesShock = target?.maxShock !== null;
  const resilience = t ? Math.max(0, t.resilience.value + (w.ap ?? 0)) : 0; // AP is negative in the data
  const out =
    t && total
      ? woundsFromDamage({ damage: Number(total), resilience: t.resilience.value, ap: w.ap ?? 0, takesShock })
      : null;
  return (
    <ol className="pf-steps" aria-label={`Attack with ${w.name}`}>
      <li>
        <b>ROLL {pool} DICE</b>
        <span>
          <RuleIdLink id="test-shifting">One is the Wrath Die. 4–5 = 1 Icon, 6 = 2 Icons.</RuleIdLink>
        </span>
      </li>
      <li>
        {t ? (
          <b>
            HIT: {hitDn({ defence: t.defence, attackerWounded: wounded, sustain })}+ ICONS ON {name}
          </b>
        ) : (
          <b>HIT: ICONS ≥ {target ? `${name}'S` : "THE TARGET'S"} DEFENCE</b>
        )}
        <span>
          {t && `Defence ${t.defence}. `}
          {wounded && "+1: you're Wounded (p.193). "}
          {sustain > 0 && `+${sustain}: the powers you sustain (p.265). `}A 6 you can spare with the DN still met Shifts
          for +1 ED (pp.165, 183).
          {!target && " Pick a target above for its numbers."}
          {target && !t && " Its stat block isn't shown to you."}
        </span>
      </li>
      <li>
        <b>
          DAMAGE: {damage} + {w.ed} ED
        </b>
        <span>
          Roll the {w.ed} ED; each Icon adds 1 (p.183).
          {brutal.length > 0 && (
            <>
              {" "}
              <RuleLink name="Brutal">BRUTAL ED:</RuleLink> {brutal.map((l) => l.replace(/^•\s*/, "")).join(" · ")}
            </>
          )}
        </span>
      </li>
      <li>
        <b>SAY THE TOTAL{w.ap ? ` · AP ${w.ap}` : ""}</b>
        <span>
          {!t
            ? "Over the threat's Resilience, after AP: Wounds. Equal: 1 Shock (p.192). "
            : mob
              ? `Over ${resilience} (Resilience ${t.resilience.value}${w.ap ? `, AP ${w.ap}` : ""}): one of the Mob falls, one more per Icon over its Defence (p.325). `
              : `Over ${resilience} (Resilience ${t.resilience.value}${w.ap ? `, AP ${w.ap}` : ""}): Wounds. Equal: ${takesShock ? "1 Shock (p.192)" : "nothing, it takes no Shock (p.324)"}. `}
          {by === "troop" ? (
            // The GM's attack guide says the same for a Troop attacker.
            "A Troop: no Critical Hits or Complications unless its stat block gives it a Wrath or Complication ability (p.323)."
          ) : (
            // The Agent or an ally it runs: either Critical earns the party Glory (§11.208).
            <>
              Wrath Die 6 on a hit: a <Term k="critical">Critical Hit</Term>, +1 Glory (pp.183, 197).
            </>
          )}
        </span>
        {t && !mob && (
          <label className="pf-total">
            <span className="label">DAMAGE TOTAL</span>
            <input className="pf-total-in mono" inputMode="numeric" value={total} onChange={handleTotalChange} />
          </label>
        )}
        {t && !mob && (
          // Outside the label (it would join the input's name) and always mounted, so the reading is announced.
          <b className="mono pf-total-out" role="status" aria-live="polite">
            {out
              ? `= ${out.wounds ? `${out.wounds} WOUND${out.wounds === 1 ? "" : "S"}` : out.shock ? "1 SHOCK" : "NOTHING"}`
              : ""}
          </b>
        )}
      </li>
    </ol>
  );
}
