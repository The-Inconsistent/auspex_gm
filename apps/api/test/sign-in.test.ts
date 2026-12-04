// Signing in through InconsisID (issue #361): the boot config and return_to rules, pure; and, against a real Postgres
// (DATABASE_URL, skipped without one), the invite-only identity link and the session lookup. The protocol itself is the
// SDK's, tested in the InconsisID repo.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { inviteCodeOf, loadSignInConfig, safeReturnTo } from "../src/auth/sign-in.rules.ts";

const dir = mkdtempSync(join(tmpdir(), "wg-signin-"));
const KEY = join(dir, "key.json");
writeFileSync(KEY, JSON.stringify({ kty: "EC", crv: "P-256", kid: "k1", x: "x", y: "y", d: "d", alg: "ES256" }));
const BAD_KEY = join(dir, "bad.json");
writeFileSync(BAD_KEY, JSON.stringify({ kty: "EC", crv: "P-256", kid: "k1", x: "x", y: "y" }));

const ON = {
  IDP_SIGN_IN: "1",
  IDP_ISSUER: "https://auth.example.test",
  IDP_CLIENT_ID: "auspex",
  IDP_REDIRECT_URI: "https://app.example.test/api/auth/callback",
  IDP_CLIENT_JWK_FILE: KEY,
};
const DEV = {
  ...ON,
  IDP_DEV_HTTP: "1",
  IDP_ISSUER: "http://localhost:4100",
  IDP_REDIRECT_URI: "http://localhost:3000/api/auth/callback",
};
const CODE = "a".repeat(32);

test("sign-in is off unless IDP_SIGN_IN is set, whatever else is there", () => {
  assert.equal(loadSignInConfig({}), null);
  assert.equal(loadSignInConfig({ ...ON, IDP_SIGN_IN: "0" }), null);
  assert.equal(loadSignInConfig({ ...ON, IDP_SIGN_IN: undefined }), null);
});

test("an https deployment loads, with the post-logout URI and web origin taken from the redirect URI", () => {
  const config = loadSignInConfig(ON);
  assert.ok(config);
  assert.equal(config.webOrigin, "https://app.example.test");
  assert.equal(config.postLogoutRedirectUri, "https://app.example.test/");
  assert.deepEqual(Object.keys(config.privateJwk).sort(), ["crv", "d", "kid", "kty", "x", "y"]);
});

test("once on, a missing value, a bad key file or a wrong callback path refuses to boot", () => {
  assert.throws(() => loadSignInConfig({ ...ON, IDP_ISSUER: undefined }), /needs IDP_ISSUER/);
  assert.throws(
    () => loadSignInConfig({ ...ON, IDP_CLIENT_JWK_FILE: join(dir, "missing.json") }),
    /missing or not JSON/,
  );
  assert.throws(() => loadSignInConfig({ ...ON, IDP_CLIENT_JWK_FILE: BAD_KEY }), /not a private ES256 JWK/);
  assert.throws(() => loadSignInConfig({ ...ON, IDP_REDIRECT_URI: "https://app.example.test/callback" }), /must be/);
});

test("plain http only for localhost, only with IDP_DEV_HTTP=1, never in production", () => {
  assert.equal(loadSignInConfig(DEV)?.webOrigin, "http://localhost:3000");
  assert.throws(() => loadSignInConfig({ ...DEV, IDP_DEV_HTTP: undefined }), /must be https/);
  assert.throws(() => loadSignInConfig({ ...DEV, NODE_ENV: "production" }), /must be https/);
  assert.throws(
    () => loadSignInConfig({ ...DEV, IDP_REDIRECT_URI: "http://192.168.1.86:3000/api/auth/callback" }),
    /must be https/,
    "a LAN address over http keeps sign-in off",
  );
  assert.throws(() => loadSignInConfig({ ...ON, IDP_ISSUER: "http://auth.example.test" }), /must be https/);
});

test("return_to is one of the web's own routes, else the lobby", () => {
  for (const ok of ["/", "/library", "/admin", "/c/new", "/c/0199f0c8-1d2e-7a3b-9c4d-5e6f7a8b9c0d", `/invite/${CODE}`])
    assert.equal(safeReturnTo(ok), ok);
  for (const bad of [
    "//evil.example",
    "/\\evil.example",
    "https://evil.example",
    "/library/../x",
    "",
    "/c/x",
    "/invite/short",
    `/invite/${CODE}/x`,
    7,
    null,
  ])
    assert.equal(safeReturnTo(bad), "/", String(bad));
});

test("only a sign-in started from an invite carries its code", () => {
  assert.equal(inviteCodeOf(`/invite/${CODE}`), CODE);
  assert.equal(inviteCodeOf("/"), null);
  assert.equal(inviteCodeOf("/library"), null);
});

async function reachable() {
  if (!process.env.DATABASE_URL) return false;
  const c = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 1500 });
  try {
    await c.connect();
    await c.end();
    return true;
  } catch {
    return false;
  }
}

describe("the invite-only link and the session", { skip: !(await reachable()) && "no database" }, async () => {
  const { and, eq, inArray } = await import("drizzle-orm");
  const { db, runMigrations } = await import("../src/core/db.ts");
  const { appUser, invite } = await import("../src/auth/auth.schema.ts");
  const { campaign } = await import("../src/campaign/campaign.schema.ts");
  const { apiSession, identityLink, pendingIdentity } = await import("../src/auth/session.schema.ts");
  const { hash, newSecret, signedInUser } = await import("../src/auth/auth.service.ts");
  const { issueSession, linkIdentity } = await import("../src/auth/sign-in.service.ts");
  await runMigrations();

  const ISS = "https://auth.example.test";
  const subs: string[] = [];
  const users: string[] = [];
  const campaigns: string[] = [];
  after(async () => {
    if (subs.length) await db.delete(pendingIdentity).where(inArray(pendingIdentity.sub, subs));
    const linked = subs.length
      ? await db.select({ userId: identityLink.userId }).from(identityLink).where(inArray(identityLink.sub, subs))
      : [];
    const ids = [...users, ...linked.map((l) => l.userId)];
    if (ids.length) await db.delete(appUser).where(inArray(appUser.id, ids)); // links and sessions cascade
    for (const id of campaigns) await db.delete(campaign).where(eq(campaign.id, id)); // invites cascade
  });
  const newSub = () => {
    const sub = `sub-${newSecret()}`;
    subs.push(sub);
    return sub;
  };
  const link = (sub: string, inviteCode: string | null, name: string | null = "Ana") =>
    db.transaction((tx) => linkIdentity(tx, { iss: ISS, sub, name, inviteCode }));
  const pending = (sub: string) =>
    db
      .select()
      .from(pendingIdentity)
      .where(and(eq(pendingIdentity.iss, ISS), eq(pendingIdentity.sub, sub)));
  async function liveInvite(opts: { expired?: boolean } = {}) {
    const [c] = await db.insert(campaign).values({ name: "Sign-in test", tier: 1 }).returning();
    campaigns.push(c!.id);
    const code = newSecret();
    await db.insert(invite).values({
      codeHash: hash(code),
      campaignId: c!.id,
      mode: "room",
      allowGuests: false,
      expiresAt: new Date(Date.now() + (opts.expired ? -1 : 1) * 3600_000),
    });
    return code;
  }

  test("an account without an invite gets no user: it waits in pending_identity", async () => {
    const sub = newSub();
    assert.equal(await link(sub, null), null);
    assert.equal(await link(sub, null, "Ana Again"), null, "a second try still waits");
    const [row] = await pending(sub);
    assert.equal(row?.name, "Ana Again");
  });

  test("a dead invite makes no user either", async () => {
    const sub = newSub();
    assert.equal(await link(sub, await liveInvite({ expired: true })), null);
    assert.equal((await pending(sub)).length, 1);
  });

  test("a live invite makes the user and the link, and clears the pending row", async () => {
    const sub = newSub();
    await link(sub, null);
    const userId = await link(sub, await liveInvite());
    assert.ok(userId);
    assert.equal((await pending(sub)).length, 0);
    const [u] = await db.select().from(appUser).where(eq(appUser.id, userId));
    assert.equal(u?.name, "Ana");
    assert.equal(u?.role, null, "no role from the provider until it grants them per app");
    assert.equal(await link(sub, null, "Ana B"), userId, "the next sign-in needs no invite");
    const [renamed] = await db.select().from(appUser).where(eq(appUser.id, userId));
    assert.equal(renamed?.name, "Ana B");
  });

  test("a linked old user keeps their id and their role", async () => {
    const userId = `user_${newSecret()}`; // a Clerk id from before
    users.push(userId);
    await db.insert(appUser).values({ id: userId, name: "Old GM", role: "creator" });
    const sub = newSub();
    await db.insert(identityLink).values({ iss: ISS, sub, userId });
    assert.equal(await link(sub, null, null), userId);
    const [u] = await db.select().from(appUser).where(eq(appUser.id, userId));
    assert.deepEqual([u?.name, u?.role], ["Old GM", "creator"], "no name from the provider keeps the old one");
  });

  test("an admin lets a waiting account in, as an old user or a new one, once", async () => {
    const { linkPending } = await import("../src/admin/admin.service.ts");
    const { adminEvent } = await import("../src/admin/admin.schema.ts");
    const old = `user_${newSecret()}`; // a Clerk user with seats from before
    users.push(old);
    await db.insert(appUser).values({ id: old, name: "Old Player" });
    const ana = newSub();
    await link(ana, null);
    assert.deepEqual(await linkPending({ adminId: "admin-test", iss: ISS, sub: ana, userId: old }), {
      ok: true,
      notices: ["Ana can sign in now"],
    });
    assert.equal((await pending(ana)).length, 0);
    assert.equal(await link(ana, null), old, "the next sign-in is the old user");
    const [logged] = await db.select().from(adminEvent).where(eq(adminEvent.targetUserId, old));
    assert.equal(logged?.action, "identity.link");
    await db.delete(adminEvent).where(eq(adminEvent.actorUserId, "admin-test"));

    const bea = newSub();
    await link(bea, null, "Bea");
    assert.equal(
      (await linkPending({ adminId: "admin-test", iss: ISS, sub: bea, userId: old })).ok,
      false,
      "old is taken",
    );
    assert.equal((await pending(bea)).length, 1, "a refusal leaves it waiting");
    assert.equal((await linkPending({ adminId: "admin-test", iss: ISS, sub: bea, userId: "nobody" })).ok, false);
    assert.equal((await linkPending({ adminId: "admin-test", iss: ISS, sub: bea, userId: null })).ok, true);
    const beaUser = await link(bea, null);
    assert.ok(beaUser && beaUser !== old);
    assert.equal((await linkPending({ adminId: "admin-test", iss: ISS, sub: bea, userId: null })).ok, false, "gone");
    await db.delete(adminEvent).where(eq(adminEvent.actorUserId, "admin-test"));
  });

  test("a session reads as its user with the user's role, and not once it has expired", async () => {
    const userId = `user_${newSecret()}`;
    users.push(userId);
    await db.insert(appUser).values({ id: userId, name: "Admin", role: "admin" });
    const token = await db.transaction((tx) => issueSession(tx, { userId, opSid: "sid-1" }));
    const cookie = `__Host-wg_session=${token}`;
    assert.deepEqual(await signedInUser({ cookie }), { userId, name: "Admin", creator: true, admin: true });
    assert.equal((await signedInUser({ authorization: `Bearer ${token}` }))?.userId, userId);
    await db
      .update(apiSession)
      .set({ expiresAt: new Date(Date.now() - 1) })
      .where(eq(apiSession.tokenHash, hash(token)));
    assert.equal(await signedInUser({ cookie }), null);
    assert.equal(await signedInUser({ cookie: "__Host-wg_session=not-a-session" }), null);
  });
});
