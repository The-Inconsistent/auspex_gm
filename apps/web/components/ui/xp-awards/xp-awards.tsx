import type { XpAward } from "@wg/shared";

type XpAwardsProps = { awards: XpAward[] };

// The XP the GM gave this Agent alone (rules-flow.md §11.210), newest first: GM PARTY's ADVANCE and the player's DOSSIER.
export function XpAwards({ awards }: XpAwardsProps) {
  if (!awards.length) return null;
  return (
    <div className="stack" style={{ gap: 2 }}>
      <span className="label">AWARDED</span>
      {awards.toReversed().map((w) => (
        <div key={w.at} className="dim">
          +{w.amount} XP{w.reason && ` · ${w.reason}`}
          {w.session !== null && ` · SESSION ${w.session}`}
        </div>
      ))}
    </div>
  );
}
