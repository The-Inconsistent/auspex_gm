"use client";
import { useState } from "react";

import type { XpAward } from "@wg/shared";

import { useStoredSet } from "@/hooks/use-stored-set/use-stored-set";

type XpNoticeProps = { characterId: string; awards: XpAward[] };

// XP the GM just gave this Agent (rules-flow.md §11.210), as a bottom sheet over any tab: the newest award this phone
// hasn't shown. CLOSE marks every award so far as shown, so a new phone gets one sheet, not the whole history. The DOSSIER
// keeps the list to reread.
export function XpNotice({ characterId, awards }: XpNoticeProps) {
  const [seen, save] = useStoredSet(`wg:xp-awards:${characterId}`);
  // Also kept in memory, so CLOSE still works where storage is blocked.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const current = awards.findLast((w) => !seen?.has(w.at) && !closed.has(w.at));
  if (!current) return null;

  const close = () => {
    const all = awards.map((w) => w.at);
    setClosed(new Set(all));
    save(all);
  };

  return (
    <section className="pt-sheet" aria-label="XP from the GM">
      <div className="pt-head slate-card">
        <div className="pt-head-row">
          <span className="xmit">+++ XP FROM THE GM +++</span>
          <button className="pt-hide mono" onClick={close}>
            CLOSE
          </button>
        </div>
      </div>
      <div className="pt-body">
        <p className="wh-text">
          +{current.amount} XP{current.reason && ` · ${current.reason}`}
        </p>
      </div>
    </section>
  );
}
