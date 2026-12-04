# Deploy

Production runs on the green-orange VPS (`newt-01`) as its own Dockhand stack, `auspex`, following the killteam-gm
pattern. There's no new hosting cost: the VPS, Pangolin, Dockhand, GHCR, GitHub Actions and InconsisID are all free
or already paid for.

```text
phone ──HTTPS──▶ Pangolin (TLS) ──▶ host :3004 ──▶ web (Next standalone)
                                                   ├─ pages, SSR apiGet ──▶ api:4000
                                                   └─ rewrites /api/*, /socket.io/* (websockets too) ──▶ api:4000
                                                                                         └──▶ postgres (green-orange_internal)
```

| | |
|---|---|
| URL | `https://auspex.ydothien.work`, a Pangolin resource pointing at host `:3004`, **with Pangolin SSO off** (guests on a QR code have no Pangolin login; InconsisID sign-in and guest tokens are the auth) |
| Images | `ghcr.io/the-inconsistent/glory-gm-{api,web}:latest`, **private**: they carry book text |
| Build | `.github/workflows/images.yml`, on a push to `main` that touches app code |
| Deploy | **By hand:** "Pull & redeploy" on the `auspex` stack in Dockhand |
| Stack | `docker-compose.prod.yml` (Dockhand git stack `auspex-gm`, compose path set to that file). Dockhand's stack name overrides the compose `name:`, so containers are `auspex-gm-api-1` and `auspex-gm-web-1` |
| Database | `wg`, owned by role `wg`, inside `green-orange-postgres-1` (Postgres 16) |

## Why this shape

- **The api needs a long-lived process** (Socket.IO), so serverless hosts (Vercel, Workers) are out.
- **Web sits next to it, on one origin.** The guest cookie is httpOnly and SameSite=Lax, and the browser opens
  `/socket.io` on the page's own host. Splitting web onto Vercel or Cloudflare would mean cross-site cookies and
  CORS, and Vercel rewrites don't carry websockets.
- **No Caddy.** Next's rewrites to an external URL proxy websocket upgrades (`ws: true` in Next's `proxy-request`).
  A websocket held for 150 s through the web container stayed up, with pings answered, so the proxy's 30 s timeout
  doesn't bite: Socket.IO pings every 25 s. Only `web` is published, and the api stays internal like Postgres.
  If sockets ever start dropping in prod, add a Caddy container that routes `/api` and `/socket.io` to `api:4000`.
- **No deploy webhook.** killteam-gm's Pangolin tunnel + Dockhand webhook answered 403, so it was dropped. A button
  in Dockhand is enough for a hobby app.

## First-time setup

Run on the VPS (the `vps-ssh` shell):

```bash
# 1. Disk: it was at 88%. Drop images no container uses that are over a week old (keeps recent rollbacks).
docker image prune -a --filter "until=168h"

# 2. Database. The password must be URL-safe: it's interpolated into DATABASE_URL.
PW=$(openssl rand -hex 24); echo "$PW"   # goes into Dockhand as WG_DB_PASSWORD
docker exec green-orange-postgres-1 psql -U postgres -c "CREATE USER wg PASSWORD '$PW'" -c "CREATE DATABASE wg OWNER wg"
```

3. Add `wg` to the nightly `pg_dump` crontab (green-orange `DEPLOY.md` §8).

Then, at InconsisID (`https://auth.inconsistable.app`), register the `auspex` client:

4. Generate the client's ES256 key pair with jose (InconsisID SDK README, "Secrets"). Keep the **private** JWK for
   the Dockhand stack env below.
5. Register the client in the InconsisID admin console, or on the IdP host with `admin apps add auspex '<json>'`:
   - redirect URI `https://auspex.ydothien.work/api/auth/callback`
   - post-logout URI `https://auspex.ydothien.work/`
   - back-channel logout URI `https://auspex.ydothien.work/api/auth/backchannel-logout`. It must be publicly reachable:
     the IdP refuses loopback and private addresses
   - the client's **public** JWK (auth method `private_key_jwt`, ES256)

   InconsisID has open sign-up, so anyone can make an account there. Auspex lets in only the accounts an admin links or
   an invite brings ([development.md](development.md#sign-in)); the book content depends on it.

In GitHub (`The-Inconsistent/auspex_gm`):

6. The api image installs the private InconsisID SDK from GitHub Packages with the workflow's `GITHUB_TOKEN`, passed as
   the build secret `node_auth_token`. Once, give this repo read access: org **Packages → inconsisid → Package
   settings → Manage Actions access → add `auspex_gm` (Read)**. There are no variables or secrets to add to the repo.
7. Run **Build images** once (Actions → Build images → Run workflow).

In Dockhand:

8. Add a git stack for `The-Inconsistent/auspex_gm` with compose file `docker-compose.prod.yml`, and set its env:

   | Var | Value |
   |---|---|
   | `WG_DB_PASSWORD` | from step 2 |
   | `ADMIN_KEY` | `openssl rand -hex 24`; for `seed.ts` and scripts only |
   | `IDP_CLIENT_JWK` | the client's **private** ES256 JWK from step 4, as one line of JSON. Compose mounts it into the api as the secret file `/run/secrets/idp_client_jwk` (`IDP_CLIENT_JWK_FILE`) |

   The rest of the sign-in config has defaults in `docker-compose.prod.yml` (`IDP_ISSUER`, `IDP_CLIENT_ID`,
   `IDP_REDIRECT_URI`); override one only to point at another server or client.

   GHCR pull already works: the classic PAT logged in inside the `dockhand` container covers the user's own
   packages.

In Pangolin:

9. Add a public resource `auspex.ydothien.work` → host `:3004`, the same way as `kt-api.ydothien.work`. Turn SSO
    off.

Finally, back in the VPS shell:

10. Seed a content pack, if you have one:

    ```bash
    docker exec auspex-gm-api-1 bun scripts/seed.ts <pack> --owner <app_user id>
    ```

## Checking a deploy

- `https://auspex.ydothien.work` loads, and SIGN IN reaches InconsisID and comes back. The lobby rendering proves SSR `apiGet` reaches
  `api:4000`.
- In DevTools → Network, `/socket.io/?EIO=4&transport=websocket` returns **101** and stays open.
- Sign out and in again: the account menu's SIGN OUT ends the session and lands on InconsisID's logout page.
- Open a guest QR on a phone over mobile data: the `wg_token` cookie is set with `Secure`, and the player view loads.
- A +1 Wound on the tablet shows on the phone live.
- On the VPS, check `docker stats auspex-gm-web-1 auspex-gm-api-1` and `df -h /`.

## Running the prod stack locally

Build both images, tag them with the GHCR names, and point the api at the dev database's network:

```bash
NODE_AUTH_TOKEN=$(gh auth token) docker build -f apps/api/Dockerfile --secret id=node_auth_token,env=NODE_AUTH_TOKEN -t ghcr.io/the-inconsistent/glory-gm-api:latest .
docker build -f apps/web/Dockerfile -t ghcr.io/the-inconsistent/glory-gm-web:latest .
set -a; source apps/api/.env; set +a
AUTH_TEST_SECRET= WG_DB_PASSWORD=wg ADMIN_KEY=test WEB_ORIGIN=http://localhost:3004 COOKIE_SECURE=false \
  PG_NETWORK=wrath_glory_default docker compose -f docker-compose.prod.yml -p auspex-local up -d
```

`bun run test:smoke` can't run against these images: they set `NODE_ENV=production`, and the api refuses
`AUTH_TEST_SECRET` in production.

## Gotchas

- **SIGN IN lands on `/?signin=failed`** means the api couldn't finish the sign-in: look in `docker logs
  auspex-gm-api-1`. Usual causes are an `IDP_REDIRECT_URI` that isn't registered at InconsisID exactly, an
  `IDP_CLIENT_JWK` that isn't the pair of the registered public key (or isn't one line of JSON), or the api can't reach
  `IDP_ISSUER`. The login form post also checks that it came from `WEB_ORIGIN`, so that must be the site's exact origin.
- **SIGN IN lands on `/?signin=pending`** is the invite-only gate, not a fault: the account isn't linked to a user yet.
  Link it on `/admin` (USERS › WAITING TO BE LET IN), or have the person sign in from an invite.
- **Sessions live in Postgres** (`api_session`, 30 days idle, 90 at most), so an api restart signs nobody out. If
  someone is signed out unasked, InconsisID's back-channel logout reached the api (they signed out elsewhere).
- **Cloudflare 523 = the DNS record points at the wrong origin.** The `auspex` record must target the Pangolin
  server, exactly like `kt-api`: `prp.hdc-cloud.org` (`42.96.17.33`), proxied. To test Pangolin while bypassing
  Cloudflare, run `curl -k --resolve auspex.ydothien.work:443:42.96.17.33 https://auspex.ydothien.work/`.
- **Never `build:` in the compose.** Dockhand's plain `up -d` would build once and then serve that stale image
  forever.
- **The web image bakes in `API_ORIGIN=http://api:4000`** for the rewrites (Next freezes it into the routes manifest).
  Changing it means a rebuild. Sign-in is not baked in: the web image knows nothing about InconsisID.
- **The web build runs on Node, not Bun.** Bun installs the dependencies, but Bun 1.3 crashes with SIGTRAP running
  `next build` when there's no `node` binary.
- **The api image build needs a token.** `bun install` reads the private SDK from GitHub Packages through the build
  secret `node_auth_token` (never a layer, never an arg). A build that fails with a 401 or 404 on
  `@the-inconsistent/inconsisid` means the package doesn't grant this repo Read yet (step 6), or a local build had no
  `NODE_AUTH_TOKEN`.
- **The CI build has provenance off.** Its attestation would be stored as an untagged GHCR version, and the
  untagged-version prune would delete it, breaking `:latest`.
- **Prod Postgres is 16; dev is 17.** Drizzle's generated SQL is plain, so this doesn't matter today. Moving dev to
  16 needs `docker compose down -v`.

## Cutover from Clerk

One-off, for the move from Clerk to InconsisID (issue #361). Old users keep their `app_user.id` (`user_…`), so their
seats and library characters stay; they only need their InconsisID account linked to it.

1. Do the first-time InconsisID steps above (client registered, `IDP_CLIENT_JWK` in the stack env, package access, images
   built). The old `CLERK_*` stack env vars and the `CLERK_PUBLISHABLE_KEY` variable in the repo's `prod` environment are
   no longer read; delete them.
2. Pull & redeploy. The migration (`0037`, additive) runs at startup.
3. **Link the first admin by SQL**, because until an admin is linked nobody can open `/admin`. The admin signs in once
   (they land on "not invited yet", and wait in `pending_identity`), then on the VPS:

   ```bash
   docker exec -i green-orange-postgres-1 psql -U wg wg <<'SQL'
   insert into identity_link (iss, sub, user_id)
     select iss, sub, '<old admin user_… id>' from pending_identity where name = '<their InconsisID display name>';
   delete from pending_identity where name = '<their InconsisID display name>';
   SQL
   ```

   The old admin id is in
   `app_user` (`select id, name, role from app_user`); `role` still holds the value copied from Clerk.
4. The admin opens `/admin`. Everyone else signs in once; each shows under USERS › WAITING TO BE LET IN, and the admin
   picks LET IN… › AS <their old user>. Someone with no old user is let in AS A NEW USER.
5. When everyone is linked, delete the Clerk application.
