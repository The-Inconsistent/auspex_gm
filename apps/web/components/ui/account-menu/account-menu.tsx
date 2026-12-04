"use client";

import { useId } from "react";

import { UserRound } from "lucide-react";

// The signed-in user's menu, in place of Clerk's UserButton (issue #361): their InconsisID account page (passkeys, name,
// recovery codes live there, not here) and SIGN OUT. Both go through the api: /api/auth/account redirects to the
// provider, and the logout POST ends the session before the provider asks to end its own.
export function AccountMenu() {
  const id = useId();
  return (
    <>
      <button type="button" className="btn sm" popoverTarget={id} aria-label="Account">
        <UserRound size={16} aria-hidden />
      </button>
      <div id={id} popover="auto" className="account-menu">
        <a className="btn sm" href="/api/auth/account">
          MANAGE ACCOUNT
        </a>
        <form method="post" action="/api/auth/logout">
          <button type="submit" className="btn sm">
            SIGN OUT
          </button>
        </form>
      </div>
    </>
  );
}
