"use client";
import { useState } from "react";

import { MAX_XP_AWARD, MAX_XP_REASON, type ActionResult, type Character } from "@wg/shared";

import { NumberInput } from "@/components/ui/number-input/number-input";
import type { Send } from "@/hooks/use-table/use-table";

type AwardXpProps = {
  character: Character;
  send: Send;
  onResult: (r: ActionResult, ok: string) => void;
};

// AWARD XP: XP to this Agent alone, any time (Core p.321, rules-flow.md §11.210). 1–100, never negative; a slip is
// undone from the history. The reason is optional and only this Agent's phone shows it. No presets: the book gives them
// only for the end-of-session award (8/10/12, which END SESSION offers).
export function AwardXp({ character: c, send, onResult }: AwardXpProps) {
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false); // AWARD in flight: a second tap would award twice

  // AWARD: the server adds the XP and its record, and its notices name a new Rank or an open Ascension.
  const handleAward = async () => {
    if (amount === null) return;
    setBusy(true);
    const r = await send({ type: "character.awardXp", id: c.id, amount, reason });
    setBusy(false);
    onResult(r, `+${amount} XP · ${c.name.toUpperCase()}`);
    if (!r.ok) return;
    setAmount(null);
    setReason("");
  };

  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="keys" style={{ alignItems: "center" }}>
        <NumberInput value={amount} label={`XP to award ${c.name}`} max={MAX_XP_AWARD} onChange={setAmount} />
        <input
          className="input"
          style={{ flex: 1, minWidth: 160 }}
          aria-label="Reason (optional, shown to this Agent's player)"
          placeholder="WHY (OPTIONAL)"
          maxLength={MAX_XP_REASON}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <button className="btn primary" disabled={amount === null || busy} onClick={handleAward}>
          AWARD{amount ? ` +${amount} XP` : ""}
        </button>
      </div>
      <div className="dim">Core p.321: XP whenever you want. Only {c.name}&apos;s phone sees why.</div>
    </div>
  );
}
