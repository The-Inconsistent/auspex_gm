"use client";
import type { AdminPending, AdminUser } from "@wg/shared";

import { ConfirmAction } from "@/components/ui/confirm-action/confirm-action";
import { linkPending, removeSeats, stamp } from "@/lib/admin/admin";

import type { useAdminCall } from "../../hooks/use-admin-call/use-admin-call";

type UsersTabProps = {
  selfId: string;
  users: AdminUser[];
  pending: AdminPending[];
  call: ReturnType<typeof useAdminCall>;
};

const ROLE_LABEL = { admin: "ADMIN", creator: "CREATOR" } as const;

// USERS: who has signed in, their role, and the seats they hold; above them, the InconsisID accounts waiting to be let
// in (issue #361). The table is invite-only, so an account that signed in without an invite waits here: LET IN… links it
// to an old user (one from Clerk, not linked yet, who keeps their seats) or lets it in as a new one.
export function UsersTab({ selfId, users, pending, call }: UsersTabProps) {
  const unlinked = users.filter((u) => !u.linked);
  const handleLink = (p: AdminPending, userId: string | null) =>
    call.run({
      key: `link:${p.sub}`,
      ok: `${p.name.toUpperCase()} LET IN`,
      work: () => linkPending({ iss: p.iss, sub: p.sub, userId }),
    });

  // REMOVE FROM ALL GAMES: one member.remove per seat, so the user is kicked from every table at once.
  const handleRemoveSeats = (u: AdminUser) =>
    call.run({ key: `seats:${u.id}`, ok: `${u.name.toUpperCase()} REMOVED`, work: () => removeSeats(u.id) });

  return (
    <>
      {pending.length > 0 && (
        <div className="list">
          <div className="label">WAITING TO BE LET IN</div>
          {pending.map((p) => (
            <div key={`${p.iss} ${p.sub}`} className="item">
              <div className="admin-row">
                <b className="admin-name">{p.name.toUpperCase()}</b>
                <span className="chip">INCONSISID</span>
              </div>
              <div className="dim">LAST TRIED {stamp(p.lastSeenAt)}</div>
              <div className="admin-row">
                <button
                  type="button"
                  className="btn sm"
                  popoverTarget={`let-in-${p.sub}`}
                  disabled={call.pending}
                  aria-busy={call.isBusy(`link:${p.sub}`)}
                >
                  LET IN…
                </button>
                <div id={`let-in-${p.sub}`} popover="auto" className="account-menu">
                  {unlinked.map((u) => (
                    <button key={u.id} type="button" className="btn sm" onClick={() => handleLink(p, u.id)}>
                      AS {u.name.toUpperCase()}
                    </button>
                  ))}
                  <button type="button" className="btn sm primary" onClick={() => handleLink(p, null)}>
                    AS A NEW USER
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="dim">
        Roles (creator, admin) stay as they are. InconsisID will set them per app once it can (InconsisID#58).
      </div>
      <div className="list">
        {users.length === 0 && <div className="dim">Nobody has signed in yet.</div>}
        {users.map((u) => (
          <div key={u.id} className="item">
            <div className="admin-row">
              <b className="admin-name">{u.name.toUpperCase()}</b>
              <span className={`chip ${u.role === "admin" ? "bad" : ""}`}>
                {u.role ? ROLE_LABEL[u.role] : "NO ROLE"}
              </span>
              {u.id === selfId && <span className="chip">YOU</span>}
              {!u.linked && <span className="chip">NOT LINKED</span>}
            </div>
            <div className="dim">LAST SEEN {stamp(u.lastSeenAt)}</div>
            <div className="admin-row">
              {u.seats.length === 0 && <span className="dim">NO GAMES</span>}
              {u.seats.map((s) => (
                <span key={s.campaignId} className="chip">
                  {s.campaignName.toUpperCase()} · {s.role === "gm" ? "GM" : "PLAYER"}
                </span>
              ))}
            </div>
            {u.seats.length > 0 && u.id !== selfId && (
              <div className="admin-row">
                <ConfirmAction
                  label="REMOVE FROM ALL GAMES"
                  prompt={`Remove ${u.name} from ${u.seats.length} ${u.seats.length === 1 ? "game" : "games"}?`}
                  busy={call.isBusy(`seats:${u.id}`)}
                  disabled={call.pending}
                  onConfirm={() => handleRemoveSeats(u)}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
