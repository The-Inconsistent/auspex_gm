# Development

Setup, day-to-day commands, testing and the gotchas that have already bitten. For how the system fits together, see
[architecture.md](architecture.md).

## Prerequisites

| Tool | Notes |
| --- | --- |
| [Bun](https://bun.sh) 1.3+ | Package manager, runtime and test runner. **Don't use npm or pnpm** |
| Docker or Podman | Runs Postgres 17 (`docker-compose.yml`), which `dev:db`, `dev`, `test:smoke` and [Aspire](#aspire) all need. Podman works: install `podman-docker` (or Podman Desktop) for the `docker` shim, or use `podman compose` |
| [Aspire](https://aspire.dev) CLI | Optional. A dashboard with per-resource logs and traces, and health-gated startup ([Aspire](#aspire)) |
| TypeScript **5.9** | Pinned. TS 7 breaks the Next and Nest toolchains |
| poppler (`pdftotext`, `pdftoppm`) | Only needed to transcribe from the books ([data.md](data.md)) |
| An InconsisID dev server | Sign-in. Optional: without it only guests and test tokens work ([Sign-in](#sign-in)) |

## First run

```bash
bun install
cp apps/api/.env.example apps/api/.env      # then set ADMIN_KEY (and the IDP_* vars for sign-in)
cp apps/web/.env.example apps/web/.env.local  # optional: only DEV_ORIGINS / NEXT_PUBLIC_DEV_HOST for the LAN
bun run dev                                 # everything, via Turborepo (below)
# or one piece at a time:
bun run dev:db                              # Postgres on 127.0.0.1:5434, waits until healthy
bun run dev:api                             # :4000, bun --watch; runs migrations on startup
bun run dev:web                             # :3000, proxies /api and /socket.io to :4000

cd apps/api && bun run seed <pack> --owner <your app_user id>   # see Sign-in; prints /c/<campaignId>
```

Or sign in at `http://localhost:3000` as a creator and start one with **CREATE NEW CAMPAIGN** in the lobby.

## Aspire

Optional alternative to `bun run dev`, for a dashboard with per-resource logs, OTel traces and metrics, health-gated
startup and container lifecycle. The AppHost is TypeScript (`aspire-apphost/apphost.mts`) — no C#, no .NET SDK.
Turborepo still owns `build`, and deploy is unchanged.

```bash
curl -sSL https://aspire.dev/install.sh | bash   # or install.ps1 on Windows; adds ~/.aspire/bin to PATH
aspire certs trust                               # once; opens an OS dialog, so run it in your own terminal
aspire run                                       # Postgres → api → web, in order
```

The installer edits your user PATH, so **an already-open shell won't see `aspire`** — open a new one, or
`export PATH="$HOME/.aspire/bin:$PATH"`.

It orchestrates the same three things `bun run dev` does:

| Resource | How |
| --- | --- |
| `postgres` | Its own container, `17-alpine`, host port 5434, user/password/db all `wg` — matching `docker-compose.yml`, so `apps/api/.env` and drizzle-kit keep working. The volume is **separate from compose's**, so the two hold different data |
| `api` | `bun run dev` in `apps/api`, port 4000. Only `DATABASE_URL` is injected, from `db.uriExpression()` (`postgresql://…`); everything else still comes from `apps/api/.env` — the `IDP_*` vars, `WEB_ORIGIN`, `ADMIN_KEY`. Delete that file and sign-in silently stays off. Waits for Postgres |
| `web` | `next dev` in `apps/web`, port 3000, unproxied so it binds every interface (phones at the table reach it by LAN address). Waits for the api. Sign-in needs nothing in `.env.local`: the api runs it ([Sign-in](#sign-in)) |

Ports are pinned deliberately: 4000 and 3000 are what Next's rewrites, `WEB_ORIGIN` and the registered sign-in
callback assume. Both JS resources set `withBun({ install: false })` — an installer running inside `apps/*` hangs, because
`workspace:*` deps only resolve from a root `bun install`.

**Stop the compose Postgres first.** It holds the same port 5434 with the same credentials, and `bun run dev` leaves
it running after Ctrl-C. Otherwise Aspire's container can't bind and the api hangs on `waitFor(db)` — or worse, you
connect to whichever won the port and campaigns appear to vanish, because the two containers have separate volumes.

```bash
docker compose stop postgres
```

**Podman** needs `DOTNET_ASPIRE_CONTAINER_RUNTIME=podman`, since Aspire defaults to Docker.

## Sign-in

Accounts come from InconsisID, the organisation's own OpenID Connect provider (`https://auth.inconsistable.app` in
production; repo `The-Inconsistent/InconsisID`, contract in its `docs/client-contract.md`). Guests with a QR token don't
need an account, but the GM does. The api is the OIDC client (`apps/api/src/auth/`), through the private SDK
`@the-inconsistent/inconsisid`; the web app only posts to `/api/auth/login`. After sign-in the api issues its own session
cookie, `__Host-wg_session`.

**Without `IDP_SIGN_IN`, sign-in is off.** The api still starts, guests on a QR token still play, and test tokens work
(below). That is all most work needs. To sign in for real:

1. **Installing needs a token.** The SDK is on GitHub Packages (root `.npmrc`), so `bun install` wants a token with
   `read:packages`: `NODE_AUTH_TOKEN=$(gh auth token) bun install`.
2. **Run an InconsisID dev server**, from its own repo: `bun run dev:db`, `bun run keys:dev`, `bun run dev`
   (http://localhost:4100).
3. **Make a client key pair** with jose (the SDK README, "Secrets"). The api holds the *private* ES256 JWK in a file;
   keep it out of the repo.
4. **Register a dev client** there with the public JWK: `bun run admin apps add auspex-dev '<json>'`, with redirect
   `http://localhost:3000/api/auth/callback`.
5. **Set the api's vars** in `apps/api/.env` (`.env.example` has them): `IDP_SIGN_IN=1`, `IDP_DEV_HTTP=1` (plain http, only
   accepted for localhost, never in production), `IDP_ISSUER=http://localhost:4100`, `IDP_CLIENT_ID=auspex-dev`,
   `IDP_REDIRECT_URI`, and `IDP_CLIENT_JWK_FILE` pointing at the private key.

Signing in is **invite-only** on our side, and this is load-bearing: InconsisID has open sign-up, and `/api/creation` and
`/api/rules` serve book content to any signed-in user (`docs/backend.md` §3.1). An account nobody has let in gets no
session: it waits in `pending_identity`, and the lobby says so (`/?signin=pending`). Someone gets in by signing in from a
live invite (`/invite/<code>`), or an admin lets them in on `/admin` (USERS › WAITING TO BE LET IN).

**Your own first account** has no admin to let it in, so do it in SQL (`docker compose exec postgres psql -U wg wg`).
Sign in once, then:

```sql
insert into app_user (id, name, role) values (gen_random_uuid()::text, 'Me', 'admin') returning id;
insert into identity_link (iss, sub, user_id) select iss, sub, '<that id>' from pending_identity where name = '<your InconsisID name>';
delete from pending_identity where name = '<your InconsisID name>';
```

`app_user.id` is what `seed --owner` takes. Roles are not read from InconsisID: it gives every account `creator`, so
Auspex ignores that until it grants roles per app (InconsisID#58). `app_user.role` (`creator` lets someone start games in
the lobby, `admin` also reaches `/admin` and acts as GM at every game) is set by hand, as above. Old accounts keep their
Clerk-era `user_…` ids.

**Signing out elsewhere:** InconsisID tells the api through a back-channel call (`POST /api/auth/backchannel-logout`),
which can't reach localhost. To test it, run `bun run logout-token <client> <sub> <sid>` in the InconsisID repo and POST
the token by hand.

`AUTH_TEST_SECRET` in `apps/api/.env` is **dev/test only**: it lets the smoke test act as signed-in users with fake
tokens (`test.<secret>.<userId>.<creator|member|admin>`, over the socket as `auth: { sessionToken }`), and the api
refuses to start with it when `NODE_ENV=production`. It needs no InconsisID.

## Environment

`apps/api/.env`, which Bun loads automatically:

| Var | Purpose | Dev value |
| --- | --- | --- |
| `DATABASE_URL` | Postgres connection | `postgres://wg:wg@localhost:5434/wg` |
| `ADMIN_KEY` | Scripts only: `POST /api/campaigns` (`x-admin-key`, with `ownerUserId`) and an admin socket (`auth: { adminKey, campaignId }`). Used by `seed` and the smoke test | anything private |
| `WEB_ORIGIN` | The web origins, comma separated: Socket.IO CORS and the host `seed` prints (the first entry). The sign-in POST is checked against the origin of `IDP_REDIRECT_URI` instead | `http://localhost:3000` |
| `IDP_SIGN_IN` | Turns sign-in on. Unset: guests and test tokens only ([Sign-in](#sign-in)) | `1`, with a dev server |
| `IDP_ISSUER`, `IDP_CLIENT_ID`, `IDP_REDIRECT_URI` | The InconsisID server, this app's client id there, and its callback | `http://localhost:4100`, `auspex-dev`, `http://localhost:3000/api/auth/callback` |
| `IDP_CLIENT_JWK_FILE` | Path to the client's private ES256 JWK | a file outside the repo |
| `IDP_DEV_HTTP` | **Dev only.** Allows plain http for localhost. Never in production | `1` |
| `AUTH_TEST_SECRET` | **Dev/test only.** Lets the smoke test sign in as fake users. The api refuses to start with it when `NODE_ENV=production` | any string, in dev |
| `COOKIE_SECURE` | `true` behind HTTPS. Keep it `false` on plain http, or the browser drops the cookie | `false` |
| `PORT` | api port | `4000` |

`apps/web/.env.local` needs nothing for sign-in (see `apps/web/.env.example`). Optional: `API_ORIGIN` is where Next reaches the api server-side, for the rewrites and the server-side reads
(`app/server-api.ts`). The default is `http://localhost:4000`.

**Playing over the LAN:** open the web app at the machine's LAN address (`http://192.168.x.y:3000`). Two settings are
needed, one per app:

- `WEB_ORIGIN` in `apps/api/.env`, next to localhost (`http://localhost:3000,http://192.168.x.y:3000`), then restart
  the api. Otherwise the api refuses the sign-in form post (it checks the origin) and the socket's CORS check. The IdP redirect still
  goes to `IDP_REDIRECT_URI`, so sign in at the address that registered, or register a second client for the LAN.
- `NEXT_PUBLIC_DEV_HOST` in `apps/web/.env.local` (`192.168.x.y`, one host, no scheme or port) if the GM works at
  localhost: the QR codes and invite links on PARTY are built for the *phone*, and `http://localhost:3000/...` is
  unscannable because the phone resolves localhost to itself. `shareOrigin` (`apps/web/lib/share-origin`) swaps the
  host in for loopback origins only, keeping the port, so the LAN and production are untouched. Unset it in production.
  A value that can't go in a URL (a scheme, a port, a path, an unbracketed IPv6 address) stops `next dev` and
  `next build` with the reason: the value is only ever seen inside a QR code, so the mistake would otherwise surface as
  a player's phone refusing to open it.
- `DEV_ORIGINS` in `apps/web/.env.local` (`192.168.x.y`, no scheme or port), which feeds `allowedDevOrigins` in
  `next.config.ts`. **In dev only, and easy to miss:** without it the page still renders, so it looks like it works,
  but Turbopack's HMR websocket is refused with a 403 and React never hydrates. Nothing runs on the device — the table
  sits on `SYNCING…` and a sign-in page comes up blank. Script tags themselves are fine, because they send no `Origin`
  header, which makes this look like anything but a CORS problem.

QR codes and invite links use the address the GM's browser is on, so open the table at the LAN address before showing
them — or set `NEXT_PUBLIC_DEV_HOST` and they carry that address even from localhost.

## Commands

Run these from the repo root unless noted.

| Command | What it does |
| --- | --- |
| `bun run typecheck` | `tsc` for shared, api and web. Must pass before a commit |
| `bun run test` | Unit tests (`bun test packages apps/web`): rules functions, command parser, libs |
| `bun run validate` | Every threat and pack against its schema, plus bestiary progress |
| `bun run test:smoke` | End-to-end GM, player, guest and invite sessions over Socket.IO. Needs `dev:db`, and `dev:api` running with `AUTH_TEST_SECRET` set |
| `bun run dev` | The whole stack: Turborepo runs the root `dev:db` task (Postgres, waits until healthy), then every workspace's `dev` in parallel (api and web). Ctrl-C stops the api and web; Postgres keeps running |
| `bun run build` | `turbo run build`: today that's the web production build. Catches what `tsc` doesn't, such as Server/Client boundaries |
| `aspire run` | The whole stack with a dashboard, as an alternative to `bun run dev` ([Aspire](#aspire)). Ctrl-C stops everything, Postgres included |
| `bun run aspire:build` | `tsc` for the AppHost. `aspire:dev` is the same in watch mode — neither one runs the stack |
| `cd apps/api && bun run seed <pack> --owner <app_user id>` | New campaign from `packages/data/packs/<pack>`, with that user as GM. Prints `/c/<campaignId>` |
| `cd apps/api && bun run db:generate` | Migration from the `src/**/*.schema.ts` files |

## Database and migrations

- The tables live next to their feature (`<feature>/<feature>.schema.ts`). `drizzle.config.ts` globs them, and
  `core/db.ts` imports each one for the query builder. **A new feature schema file must be added to `core/db.ts` too.**
- Migrations in `apps/api/drizzle/` are applied automatically when the api starts.
- `0001` added accounts (`app_user`, `membership`, `invite`) without touching existing tables. Old GM tokens are still
  rows in `access_token`, but they no longer open anything.
- **Pre-release:** the migrations may still be regenerated:

  ```bash
  rm -rf apps/api/drizzle && (cd apps/api && bun run db:generate)
  docker compose down -v && bun run dev:db        # wipes all data
  ```

  **Once there is real campaign data, add migrations instead, and never rewrite them.**
- Inspect the data with `docker compose exec postgres psql -U wg wg`.

## Testing

| Layer | Where | What goes there |
| --- | --- | --- |
| Rules | `packages/shared/src/*.test.ts` | Every pure rules function, with page cites in the assertion messages |
| Web libs | `apps/web/lib/<name>/<name>.test.ts` | Parsers and formatters (command line, blocks, weapon line) |
| End-to-end | `apps/api/test/smoke.test.ts` | Every action and rule, **including its refusal cases**, against a real api and DB |
| Data | `bun run validate` | Every threat, pack reference and prepared-encounter threat resolves |

Tests use `node:test` and `node:assert`, run by `bun test`. Take test values from the same constants the code uses
(`poolMax`, `MAX_ENCOUNTER_ROWS`) rather than copying numbers.

## Standards and review

These are binding:

- [`.claude/backend-code-style.md`](../.claude/backend-code-style.md)
- [`.claude/frontend-code-style.md`](../.claude/frontend-code-style.md)
- [`.claude/code-review.md`](../.claude/code-review.md)

`/review` in Claude Code runs the review procedure: parallel reviewers, then confidence scoring. It reviews the PR, or
the local diff when there's no PR.

## Gotchas

| Symptom | Cause / fix |
| --- | --- |
| Socket connects then 308s, or `/socket.io/` 404s in dev | Next strips the trailing slash. `next.config` needs `skipTrailingSlashRedirect: true` **and** the explicit `/socket.io/` rewrite |
| `EADDRINUSE :4000` or changes not showing | A stale api process. `lsof -nP -iTCP:4000 -sTCP:LISTEN`, then kill it |
| Postgres port clash | 5432 and 5433 are taken on the main dev machine, hence 5434 |
| Sign-in works on localhost but not the LAN | By design: the session cookie is `__Host-` (Secure), which browsers keep over plain http only on localhost, and the login POST must come from `IDP_REDIRECT_URI`'s origin. Phones on the LAN join as guests; a guest QR that fails there is `COOKIE_SECURE=true` on plain http, or the LAN address missing from `WEB_ORIGIN` |
| SIGN IN fails straight away | `IDP_SIGN_IN` isn't set in `apps/api/.env` (or the file is gone), so sign-in is off ([Sign-in](#sign-in)) |
| Signing in lands on "not invited yet" (`/?signin=pending`) | Intended: the account isn't linked to a user. Sign in from an invite, or link it on `/admin` ([Sign-in](#sign-in)) |
| Signed in, but no CREATE NEW CAMPAIGN in the lobby | `app_user.role` isn't `creator` or `admin`. It's set by hand, not read from InconsisID ([Sign-in](#sign-in)) |
| Sign-in fails, or a signed-in player can't reload or reconnect, when the venue's internet is down | InconsisID needs internet, for the sign-in itself (and the account page). An open session needs only the api, which checks its own session, but a new sign-in can't finish. Guests on a QR token depend only on the api, so hand out GUEST QRs if the connection is unreliable |
| Smoke test fails with 401s on every signed-in call | The api isn't running with `AUTH_TEST_SECRET`, or the test sees a different value |
| Player page stuck on "NO SIGNAL · RECONNECTING" | The api is down. The client retries a DB refusal every 3 s and reloads on `unauthorized` |
| `enum` doesn't compile | Intended: `erasableSyntaxOnly` is on. Use a `z.enum` in shared, or an `as const` object |
| Upgrading TypeScript breaks everything | Stay on 5.9 |
| A lost invite or guest QR | Codes are stored as hashes only, so they can't be shown again. Make a new one on PARTY (and REVOKE the old one if it may have leaked). A GM's access is their account, so there's no GM link to lose |
| The printed `/c/<id>` link opens on this machine but not on the tablet | It uses the first `WEB_ORIGIN` entry, `localhost`. Swap the host for the LAN address, or put the LAN address first |
| A QR code or invite link on PARTY won't open on a phone | The GM's browser is at localhost, so the code carries it and the phone resolves it to itself. Open the table at the LAN address, or set `NEXT_PUBLIC_DEV_HOST` (`apps/web/.env.local`) to this machine's LAN address |
| Read tool refuses a book PDF | Over 100 MB. Render the page with `pdftoppm` ([data.md](data.md)) |
| A phone opens the app over the LAN, but nothing works: the table sits on `SYNCING…`, sign-in is blank, no errors anywhere | `DEV_ORIGINS` isn't set, so the dev server 403s the HMR websocket and React never hydrates. The page renders server-side and then does nothing. Localhost is unaffected, so it only shows up on devices |
| `bun: command not found: next` | Bun linked no `node_modules/.bin`, and a plain `bun install` reports "no changes". `bun install --force` relinks. Workspace binaries land in the member dir (`apps/web/node_modules/.bin`), not the root |
| `npm error Unsupported URL Type "workspace:"` | npm can't resolve `workspace:*`. Use `bun install` — never npm |
| `bash: aspire: command not found` right after installing | The installer edited your user PATH; the open shell predates it. New terminal, or `export PATH="$HOME/.aspire/bin:$PATH"` |
| `aspire run` hangs at "Trusting certificates…" | It wants an OS dialog it can't show. Run `aspire certs trust` in an interactive terminal once |
| `bun --cwd <dir> run <script>` prints usage and exits 0 | Bun wants `--cwd=<dir>`. The space form is a silent no-op |
| Aspire starts nothing, socket refused | Podman machine is down, or Aspire is looking for Docker. `podman machine stop; podman machine start`, and set `DOTNET_ASPIRE_CONTAINER_RUNTIME=podman` |
| `aspire run` hangs on the api, or seeded campaigns "disappear" | The compose Postgres is still on 5434 from an earlier `bun run dev`. `docker compose stop postgres` — the two have separate volumes, so they are different databases with the same credentials |
| A join link answers "NO SIGNAL" rather than "LINK INVALID" | Not the token: the Next server couldn't reach the api, or got a 5xx (`app/join/[token]/route.ts`). A rejected token gives "LINK INVALID" instead. The api restarts on every file change under `bun --watch` |

## Not built yet

- The character builder, which replaces the planned Doctors of Doom import (its creation catalogue is done, `docs/data.md` §9)
- an items tracker
- rate limiting
- server-side undo
