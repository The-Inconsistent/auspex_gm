import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { SESSION_COOKIE, bearerOf, testUser, type AuthUser } from "@wg/auth/api";
import type { Role } from "@wg/shared";
import { db, type Tx } from "../core/db.ts";
import { campaign } from "../campaign/campaign.schema.ts";
import { accessToken, appUser, membership } from "./auth.schema.ts";
import { SESSION_IDLE_MS, apiSession } from "./session.schema.ts";

// Guest login cookie (a player QR token). Signed-in users hold the api's own session in SESSION_COOKIE instead.
export const COOKIE = "wg_token";

// Who is acting at one table. userId is the signed-in user; null for a guest. `admin` marks an admin acting as GM
// without a seat: their actions are logged (admin_event). False for members, guests and the ADMIN_KEY scripts.
export type Ctx = {
  campaignId: string;
  role: Role;
  characterId: string | null;
  userId: string | null;
  admin: boolean;
};

export const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export const newSecret = () => randomBytes(24).toString("base64url");
// What a newSecret() can look like (base64url, 32 to 200 characters): anything else is never looked up.
export const isSecret = (s: string | undefined): s is string => !!s && /^[A-Za-z0-9_-]{32,200}$/.test(s);

// Guest player token for one character (the per-character QR).
export async function issueToken(tx: Tx, { campaignId, characterId }: { campaignId: string; characterId: string }) {
  const token = newSecret();
  await tx.insert(accessToken).values({ tokenHash: hash(token), campaignId, role: "player", characterId });
  return token;
}

// Guest screen token for the table's TV: no character, and the seat is read-only (table.dispatch authorize).
// ponytail: every SCREEN QR tap mints a token that lives until REVOKE SCREENS; reuse or expire them if TVs multiply.
export async function issueScreenToken(tx: Tx, { campaignId }: { campaignId: string }) {
  const token = newSecret();
  await tx.insert(accessToken).values({ tokenHash: hash(token), campaignId, role: "screen", characterId: null });
  return token;
}

export async function resolveGuest(token: string | undefined): Promise<Ctx | null> {
  if (!token) return null;
  const [row] = await db
    .select({ campaignId: accessToken.campaignId, role: accessToken.role, characterId: accessToken.characterId })
    .from(accessToken)
    .where(and(eq(accessToken.tokenHash, hash(token)), isNull(accessToken.revokedAt)));
  return row ? { ...row, userId: null, admin: false } : null;
}

// Header is attacker-controlled: a malformed escape (`wg_token=%`) reads as no value instead of throwing, which in the
// socket middleware would be an unhandled rejection and take the process down.
export function readCookie(header: string | undefined, name = COOKIE): string | undefined {
  for (const part of header?.split(";") ?? []) {
    const [k, ...v] = part.trim().split("=");
    if (k !== name) continue;
    try {
      return decodeURIComponent(v.join("="));
    } catch {
      return undefined;
    }
  }
}

// The session token on a request: a Bearer header from server-side Next, else the browser's cookie.
export const sessionTokenOf = (headers: { authorization?: string; cookie?: string }) =>
  bearerOf(headers.authorization) ?? readCookie(headers.cookie, SESSION_COOKIE);

// Last-seen stamps are rewritten at most hourly: the library builder autosaves every couple of seconds, and a write per
// request would churn a row version per save for nothing.
const SEEN_EVERY_MS = 3600_000;

// The smoke test's users (AUTH_TEST_SECRET, dev only) have no sign-in behind them, so their row is made here.
async function testSignedIn(user: AuthUser) {
  const role = user.admin ? "admin" : user.creator ? "creator" : null;
  await db
    .insert(appUser)
    .values({ id: user.userId, name: user.name, role })
    .onConflictDoUpdate({
      target: appUser.id,
      set: { name: user.name, role, lastSeenAt: new Date(), updatedAt: new Date() },
      setWhere: sql`${appUser.name} is distinct from ${user.name} or ${appUser.role} is distinct from ${role}`,
    });
  return user;
}

// The signed-in user on a request, if any: the session row and its user. The role is app_user's, kept from Clerk until
// InconsisID grants roles per app (issue #361, InconsisID#58).
export async function signedInUser(headers: { authorization?: string; cookie?: string }): Promise<AuthUser | null> {
  const token = sessionTokenOf(headers);
  const test = testUser(token);
  if (test) return testSignedIn(test);
  if (!isSecret(token)) return null;
  const now = Date.now();
  const tokenHash = hash(token);
  const [row] = await db
    .select({ userId: appUser.id, name: appUser.name, role: appUser.role, lastSeenAt: apiSession.lastSeenAt })
    .from(apiSession)
    .innerJoin(appUser, eq(appUser.id, apiSession.userId))
    .where(
      and(
        eq(apiSession.tokenHash, tokenHash),
        gt(apiSession.expiresAt, new Date(now)),
        gt(apiSession.lastSeenAt, new Date(now - SESSION_IDLE_MS)),
      ),
    );
  if (!row) return null;
  if (row.lastSeenAt.getTime() < now - SEEN_EVERY_MS) {
    const seen = new Date(now);
    await db.update(apiSession).set({ lastSeenAt: seen }).where(eq(apiSession.tokenHash, tokenHash));
    await db.update(appUser).set({ lastSeenAt: seen }).where(eq(appUser.id, row.userId));
  }
  return {
    userId: row.userId,
    name: row.name,
    creator: row.role === "creator" || row.role === "admin",
    admin: row.role === "admin",
  };
}

// The caller at `campaignId`: a signed-in member first, else a guest token for that same campaign.
export async function resolveCtx({
  campaignId,
  headers,
}: {
  campaignId: string;
  headers: { authorization?: string; cookie?: string };
}): Promise<Ctx | null> {
  const user = await signedInUser(headers);
  if (user) {
    const [m] = await db
      .select({ role: membership.role, characterId: membership.characterId })
      .from(membership)
      .where(and(eq(membership.campaignId, campaignId), eq(membership.userId, user.userId)));
    if (m) return { campaignId, ...m, userId: user.userId, admin: false };
    // An admin without a seat acts as GM, so they see everything a GM does and PARTY doesn't list them.
    if (user.admin) {
      const [c] = await db.select({ id: campaign.id }).from(campaign).where(eq(campaign.id, campaignId));
      if (c) return { campaignId, role: "gm", characterId: null, userId: user.userId, admin: true };
    }
  }
  const guest = await resolveGuest(readCookie(headers.cookie));
  return guest?.campaignId === campaignId ? guest : null;
}
