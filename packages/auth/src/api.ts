// Signing in through InconsisID (issue #361). The api runs the OIDC flow itself and issues its own opaque session
// token in SESSION_COOKIE; server-side Next forwards it as a Bearer header. The api looks the token up in its
// api_session table (apps/api/src/auth/auth.service.ts), so nothing here needs a network call or a provider SDK.

// `__Host-`: Secure, Path=/, no Domain, so a sibling subdomain can't set them. Browsers keep Secure cookies on
// http://localhost, so dev works there (and only there) over plain http.
export const SESSION_COOKIE = "__Host-wg_session";
// The handle of a sign-in in flight, between POST /api/auth/login and the callback.
export const OIDC_TX_COOKIE = "__Host-wg_oidc_tx";

// An admin is also a creator.
export type AuthUser = { userId: string; name: string; creator: boolean; admin: boolean };

type TestRole = "creator" | "member" | "admin";

// Test-only tokens `test.<secret>.<userId>.<creator|member|admin>` let the smoke test act as signed-in users without an
// identity provider. Never in production.
const TEST_SECRET = process.env.AUTH_TEST_SECRET;
if (TEST_SECRET && process.env.NODE_ENV === "production")
  throw new Error("AUTH_TEST_SECRET must not be set in production");

export const testSessionToken = ({
  secret,
  userId,
  role = "member",
}: {
  secret: string;
  userId: string;
  role?: TestRole;
}) => `test.${secret}.${userId}.${role}`;

// The user a test token names: null for anything else, and always null without AUTH_TEST_SECRET.
export function testUser(token: string | undefined): AuthUser | null {
  if (!TEST_SECRET || !token?.startsWith("test.")) return null;
  const [, secret, userId, role] = token.split(".");
  return secret === TEST_SECRET && userId
    ? { userId, name: userId, creator: role === "creator" || role === "admin", admin: role === "admin" }
    : null;
}

// The session token on a request: `Authorization: Bearer …` (server-side Next), else the session cookie (browser).
export const bearerOf = (authorization: string | undefined) =>
  authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : undefined;
