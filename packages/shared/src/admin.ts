import { z } from "zod";
import { Action, type ActionInput } from "./actions.ts";
import { Role, Tier } from "./state.ts";

// REST shapes of the admin page (/api/admin). An admin is a user whose app_user.role is "admin"; the same field marks a
// "creator", and an admin is one too (docs/architecture.md, "Access"). The roles were copied from Clerk and stay until
// InconsisID grants them per app (issue #361, InconsisID#58).

export const AppRole = z.enum(["creator", "admin"]);
export type AppRole = z.infer<typeof AppRole>;

export const AdminUser = z.object({
  id: z.string(),
  name: z.string(),
  role: AppRole.nullable(),
  linked: z.boolean(), // an InconsisID account signs in as this user; false for an old Clerk user not linked yet
  lastSeenAt: z.string(), // ISO, refreshed at most hourly
  seats: z.array(z.object({ campaignId: z.string(), campaignName: z.string(), role: Role })),
});
export type AdminUser = z.infer<typeof AdminUser>;

// An InconsisID account that signed in without an invite and isn't linked to a user (issue #361): the table is
// invite-only, so it waits for an admin.
export const AdminPending = z.object({
  iss: z.string(),
  sub: z.string(),
  name: z.string(), // the account's display name at InconsisID
  createdAt: z.string(),
  lastSeenAt: z.string(),
});
export type AdminPending = z.infer<typeof AdminPending>;

// POST /api/admin/pending/link: the account becomes that user (an old Clerk user, keeping their seats), or a new user
// when userId is null.
export const LinkPending = z.object({
  iss: z.string().min(1).max(500),
  sub: z.string().min(1).max(500),
  userId: z.string().min(1).max(100).nullable(),
});
export type LinkPending = z.infer<typeof LinkPending>;

export const AdminCampaign = z.object({
  id: z.string(),
  name: z.string(),
  tier: Tier,
  gms: z.array(z.string()), // GM names
  players: z.number().int(), // characters
  session: z.object({ number: z.number().int(), startedAt: z.string() }).nullable(), // the one in progress
  archivedAt: z.string().nullable(),
  lastActivity: z.string(), // latest of the game's creation and any session start or end, ISO
});
export type AdminCampaign = z.infer<typeof AdminCampaign>;

export const AdminEvent = z.object({
  id: z.string(),
  actorUserId: z.string(),
  action: z.string(), // the Action type
  campaignId: z.string().nullable(),
  campaignName: z.string().nullable(), // copied, so the log still names a deleted game
  targetUserId: z.string().nullable(),
  detail: z.string(),
  createdAt: z.string(),
});
export type AdminEvent = z.infer<typeof AdminEvent>;

// What DELETE /api/admin/users/:id/seats did: each seat goes on its own, so some may stay (with the reason).
export const RemovedSeats = z.object({
  removed: z.number().int(),
  failed: z.array(z.object({ campaignName: z.string(), error: z.string() })),
});
export type RemovedSeats = z.infer<typeof RemovedSeats>;

// The actions POST /api/admin/campaigns/:id/action accepts: the housekeeping an admin does from outside a table. They
// are also the only ones the admin log records (applyAction).
export const ADMIN_ACTIONS: ReadonlySet<Action["type"]> = new Set([
  "session.abandon",
  "session.delete",
  "member.seat",
  "member.remove",
  "campaign.archive",
  "campaign.unarchive",
  "campaign.delete",
]);
export type AdminActionInput = Extract<
  ActionInput,
  {
    type:
      | "session.abandon"
      | "session.delete"
      | "member.seat"
      | "member.remove"
      | "campaign.archive"
      | "campaign.unarchive"
      | "campaign.delete";
  }
>;
