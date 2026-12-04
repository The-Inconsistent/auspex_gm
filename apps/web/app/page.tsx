import { redirect } from "next/navigation";

import { Lobby, Me } from "@wg/shared";

import { JOIN_ERRORS, type JoinError } from "@/app/constants";
import { apiGet, signedInUserId } from "@/app/server-api";
import { LobbyView } from "@/components/lobby/lobby-view/lobby-view";
import { SignInButton } from "@/components/ui/sign-in-button/sign-in-button";
import { StatusScreen } from "@/components/ui/status-screen/status-screen";

type HomeProps = { searchParams: Promise<{ join?: string | string[]; signin?: string | string[] }> };

const isJoinError = (v: unknown): v is JoinError => typeof v === "string" && Object.hasOwn(JOIN_ERRORS, v);

// What the api's sign-in callback came back with (?signin=, sign-in.controller.ts). The table is invite-only: an
// InconsisID account it doesn't know waits for the GM's invite or an admin's link.
const SIGN_IN_NOTES: Record<string, string> = {
  pending:
    "You're signed in to InconsisID, but this table doesn't know you yet. Open your GM's invite link, or ask an admin to link your account.",
  failed: "Sign-in didn't go through. Try again.",
};

// A returning guest's table (from their QR cookie), if they have one.
async function guestTable(): Promise<string | null> {
  try {
    const res = await apiGet("/api/guest");
    const parsed = Me.safeParse(res.ok ? await res.json() : null);
    return parsed.success ? parsed.data.campaignId : null;
  } catch {
    return null;
  }
}

// The lobby for signed-in users; guests go back to their table; everyone else is asked to sign in.
export default async function Home({ searchParams }: HomeProps) {
  const { join, signin } = await searchParams;
  const note = typeof signin === "string" ? SIGN_IN_NOTES[signin] : undefined;
  if (isJoinError(join)) return <StatusScreen text={JOIN_ERRORS[join]} />;

  const userId = await signedInUserId();
  if (!userId) {
    const table = await guestTable();
    if (table) redirect(`/c/${table}`);
    return (
      <main className="center">
        <div className="stack" style={{ alignItems: "center" }}>
          <p className="display" style={{ fontSize: 40, margin: 0 }}>
            AUSPEX
          </p>
          <p className="dim">Wrath &amp; Glory table companion</p>
          {note && <p style={{ maxWidth: 360, textAlign: "center" }}>{note}</p>}
          <SignInButton />
          <p className="dim" style={{ fontSize: 12 }}>
            Joining as a guest? Scan the QR code on the GM&apos;s tablet.
          </p>
        </div>
      </main>
    );
  }

  let lobby: Lobby;
  try {
    const res = await apiGet("/api/lobby");
    const parsed = Lobby.safeParse(res.ok ? await res.json() : null);
    if (!parsed.success) return <StatusScreen text={JOIN_ERRORS.nosignal} />;
    lobby = parsed.data;
  } catch {
    return <StatusScreen text={JOIN_ERRORS.nosignal} />;
  }
  return <LobbyView lobby={lobby} />;
}
