import { test } from "node:test";
import assert from "node:assert/strict";

// api.ts reads AUTH_TEST_SECRET at load, so set it before the import.
process.env.AUTH_TEST_SECRET = "s3cret";
const { bearerOf, testSessionToken, testUser } = await import("./api.ts");

test("bearerOf takes only a Bearer header", () => {
  assert.equal(bearerOf("Bearer abc"), "abc");
  assert.equal(bearerOf("Basic abc"), undefined);
  assert.equal(bearerOf(undefined), undefined);
});

test("a test token names its user and role, and only with the right secret", () => {
  assert.deepEqual(testUser(testSessionToken({ secret: "s3cret", userId: "gm", role: "creator" })), {
    userId: "gm",
    name: "gm",
    creator: true,
    admin: false,
  });
  assert.equal(testUser(testSessionToken({ secret: "s3cret", userId: "ana" }))?.creator, false);
  const admin = testUser(testSessionToken({ secret: "s3cret", userId: "root", role: "admin" }));
  assert.equal(admin?.admin && admin.creator, true);
  assert.equal(testUser(testSessionToken({ secret: "wrong", userId: "gm", role: "creator" })), null);
});

test("anything that isn't a test token is no test user", () => {
  assert.equal(testUser(undefined), null);
  assert.equal(testUser(""), null);
  assert.equal(testUser("test."), null);
  assert.equal(testUser("an-opaque-session-token"), null);
});
