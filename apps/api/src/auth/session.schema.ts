import { index, jsonb, pgTable, primaryKey, text, timestamp, unique } from "drizzle-orm/pg-core";
import { createdAt } from "../core/sql.ts";
import { appUser } from "./auth.schema.ts";

// Signing in through InconsisID (issue #361; ported from InconsisTable's sign-in, docs/backend.md). Like every other
// secret here, a handle or a session token is stored only as its SHA-256.

// A sign-in in flight, between POST /api/auth/login and the callback: single use (deleted on first read) and bound to
// the browser holding the handle cookie. `transaction` is the SDK's own document (state, nonce, PKCE verifier), read
// and written whole. Rows older than 10 minutes are dead and pruned at the next sign-in start.
export const oidcTx = pgTable("oidc_tx", {
  handleHash: text().primaryKey(),
  transaction: jsonb().notNull(),
  returnTo: text().notNull(),
  createdAt: createdAt(),
});

// An InconsisID account is one app_user, and an app_user holds at most one account per issuer. app_user.id stays the
// user's id from before (a Clerk `user_…` for an old user), so seats and library characters keep pointing at it.
export const identityLink = pgTable(
  "identity_link",
  {
    iss: text().notNull(),
    sub: text().notNull(),
    userId: text()
      .notNull()
      .references(() => appUser.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.iss, t.sub] }), unique().on(t.userId, t.iss)],
);

// An account that signed in without an invite and isn't linked to a user: the table is invite-only (CLAUDE.md, the
// copyright gate), so it gets no session. /admin links it to an old user or allows it as a new one.
export const pendingIdentity = pgTable(
  "pending_identity",
  {
    iss: text().notNull(),
    sub: text().notNull(),
    name: text().notNull(),
    createdAt: createdAt(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.iss, t.sub] })],
);

// The api's own session after a sign-in: 30 days idle (last_seen_at), 90 days at most (expires_at). `op_sid` is the
// identity provider's session, which a back-channel logout names.
export const apiSession = pgTable(
  "api_session",
  {
    tokenHash: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => appUser.id, { onDelete: "cascade" }),
    opSid: text().notNull(),
    createdAt: createdAt(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.opSid), index().on(t.userId)],
);

// Logout tokens already acted on, so a replayed one is refused (Back-Channel Logout 1.0 §2.6). Pruned past `exp`.
export const logoutJti = pgTable("logout_jti", {
  jti: text().primaryKey(),
  exp: timestamp({ withTimezone: true }).notNull(),
});

export const SESSION_IDLE_MS = 30 * 24 * 3600 * 1000;
export const SESSION_MAX_MS = 90 * 24 * 3600 * 1000;
