# Architecture

How the pieces fit together. For the internals of each part, see [backend.md](backend.md), [frontend.md](frontend.md),
[game-logic.md](game-logic.md) and [data.md](data.md).

## Constraints that shaped it

| Constraint | Consequence |
| --- | --- |
| Played **in person** with real minis and terrain | No maps, dice or chat. The app tracks state and enforces limits; the table rolls the dice |
| GM on a tablet, players on phones | Mobile-first web app, no install. Screens stay awake (Wake Lock) |
| Several people tap at the same time | The server decides. Counters change by **delta**, never by overwriting a value |
| Players must not see what the GM hides | The server redacts every snapshot sent to players. The client never receives hidden data |
| Book content is copyrighted | No public pages. A table needs a seat (a signed-in account or a guest token); the builder's catalogue outside a table needs a signed-in account, and an account only becomes a user through an invite or the admin's say-so. The repo is private. Printed cards follow the screen's gates: the GM's browser builds the PDF from what `GmApp` already holds, and nothing is uploaded or stored |
| Rules must match the books | Rules live in one tested package, and each one cites its page |

## Shape

```text
 phones / tablet (browser)
        │  HTTPS: pages, /api/*, /socket.io/*
        ▼
 Pangolin (prod TLS) ─▶ Next rewrites (dev and prod)
        │
        ├──▶ apps/web   Next.js 16. Server Components resolve who you are; client apps render the table
        │
        └──▶ apps/api   NestJS on Bun (signs people in through InconsisID and keeps their sessions)
                ├─ REST       lobby, create campaign (creator or admin key), invites, guest join (token → cookie),
                │             your seat (me), threats (GM only), your character library (signed in, no campaign)
                └─ Socket.IO  the live table: every change is an `action`, every result is a snapshot
                        │
                        ▼
                  Postgres 17 (Drizzle). All live state; the api keeps none in memory
```

Both apps depend on these workspace packages:

- **`packages/shared`**: zod schemas for everything that crosses the wire, plus the pure rules functions. It's
  imported as TypeScript source, so web and api run the same rules code.
- **`packages/auth`**: the small shared bit of sign-in, with no dependencies: the cookie names, the `AuthUser` shape
  and the dev test tokens (`@wg/auth/api`). The sign-in itself is the api's, through the organisation's InconsisID SDK
  (`apps/api/src/auth/`).
- **`packages/data`**: threat stat blocks and content packs. Only the api loads it; the web gets threats from
  `/api/campaigns/:id/threats`.

## One mutation path

Every change to the game, from both GM and players, is a socket `action` event. It is one member of the zod `Action`
union in `packages/shared/src/actions.ts`.

```text
client send(action) ──▶ gateway ──▶ parse (zod) ──▶ db.transaction( authorize(ctx, action) → applyAction )
                                                                                     │ commit
      ◀── ack { ok, id? | error } ◀──────────────────────────────────────────────────┤
      ◀── "state" / "codex" snapshots to GM room + redacted to players room ◀─────────┘
```

- **Journaled.** The transaction also records every changed row (`journaled`, `journal/journal.service.ts`), so the GM can
  undo an action (`journal.undo`), see the history list (pushed to the GM room as the `journal` socket event, never to
  players) and read a recap draft (`docs/backend.md` §3.3).
- **Serialized per campaign.** An in-process promise queue runs one action at a time for each campaign. A check-then-act
  inside a handler is safe because of this. The queue assumes a **single api instance** (see the `ponytail:` note in
  `table.gateway.ts`).
- **Deltas, clamped in SQL.** `+2 Wounds` becomes `greatest(0, wounds + 2)`, and pools are capped by the rules, so two
  simultaneous taps both count.
- **Refusals** (`ActionError`) come back as `{ ok: false, error }`, and the UI shows the reason. Once the transaction
  has committed, the client is told "ok" even if the broadcast afterwards fails, so a retap can't apply the change twice.
- There are no Server Actions and no REST writes for game state. REST only covers setup (creating a campaign),
  identity (join, me, the lobby), invites and the character library. Accepting an invite changes who sits at a table,
  so it runs through `TableGateway.mutate`: the same per-campaign queue, then the same broadcast. A library character
  (issue #14) belongs to no table and is nobody's live state, so it writes over plain REST scoped to its owner —
  the documented exception, in [backend.md](backend.md) §3.1.

## Two snapshots, full state

After each action, the server sends the **whole** snapshot that the action touched. There is no patching.

| Snapshot | Contents | Sent when |
| --- | --- | --- |
| `state` (`LiveState`) | campaign and pools, characters, the active encounter with its combatants, and `access` (members and open invites) | combat, character, pool and access actions, and an accepted invite |
| `codex` (`Codex`) | factions, adventures and beats, locations, NPCs, handouts, sessions | codex and prep actions (`touches()` decides) |

Keeping them separate means a Wounds tap doesn't resend every NPC. A reconnecting client gets both snapshots on
connect, so there's no resync logic. Each snapshot is a few KB.

Each campaign has two rooms: `c:<id>:gm` gets snapshots as-is, and `c:<id>:players` gets them through `toPlayerView` /
`toPlayerCodex`. Those functions drop hidden threats, bars-only threat stats, GM notes, secrets, factions, adventures not shown to the party
(and every adventure's premise and scenes) and hidden entries. What's hidden is listed in [game-logic.md](game-logic.md). Both take the viewer's `characterId`, so the gateway
emits to each player socket, computing one view per character: a handout's `audience` and an Agent's `objectives`
reach only their own player.

## Book pages, served from the GM's tablet

Players can read a cited page ("Core p.113") while the GM's tablet serves that book. The PDFs never leave the GM's
device: the GM picks them in the BOOKS tab (`gm/books`, `hooks/use-book-server`), and pdf.js renders one page on
request. These are socket events outside the action path, since they change no game state:

```text
GM tablet ── book:serving { sources } ──▶ gateway: socket.data.books ──▶ book:available { sources } to both rooms
player ── book:request { source, page } ──▶ gateway ──▶ a GM socket serving that source (ack, 15 s)
player ◀── ack { ok, image: JPEG } ◀── gateway ◀── GM tablet renders printed page + BOOKS[source].offset
```

- Nothing is stored. The gateway keeps only `socket.data.books`, so a GM tab closing or losing signal stops serving,
  and `handleDisconnect` turns the players' links back into text.
- Only a GM socket's ack can answer, and the image goes back in the asker's own ack, so no other player receives it.
- `book:request` is limited to 30 per minute per socket, and a page is capped at `MAX_PAGE_BYTES`.
- Cites are parsed from the text the sheet stores (`parseCite`). The UI is `PageCite` inside `BooksProvider`.

## Access: accounts and guests

Three kinds of caller reach a table:

| Who | Proof | Seat |
| --- | --- | --- |
| Signed-in user | the `__Host-wg_session` cookie (an opaque session token), or the same token as a Bearer header from server-side Next | a `membership` row: `gm` or `player`, plus a character |
| Guest | a per-character player token (`access_token`) in the httpOnly `wg_token` cookie | player only |
| Table screen | a `screen` token (`access_token`, no character) in the same cookie, from PARTY's SCREEN QR | `screen`: read-only |
| Script or test | `ADMIN_KEY` | `POST /api/campaigns` with `ownerUserId`, and a GM socket with `auth: { adminKey, campaignId }` |

There are no GM links: the GM is always a signed-in member. A user whose `app_user.role` is `creator` can start a game
in the lobby and is seated as its GM. `role = "admin"` is a creator who also reaches `/admin` and, at any game without a
seat of their own, acts as its GM (`Ctx.admin`; PARTY doesn't list them, and what they do is logged in `admin_event`).
The role is kept in `app_user`, not read from the provider: InconsisID gives every new account `creator`, so Auspex
doesn't trust its roles yet. Nothing in the app sets a role now (a new user has none), and the value copied over from
the old Clerk accounts stays.

```text
creator ──POST /api/campaigns──▶ campaign + membership (gm) ──▶ /c/<id>
GM: invite.create ──▶ code (shown once) ──▶ QR / link  /invite/<code>
/invite/<code> ──POST /api/invites/:code/accept──▶ membership (signed in) | guest token + Set-Cookie wg_token
GM: token.issue ──▶ guest token ──▶ QR code  /join/<token> ──POST /api/join──▶ Set-Cookie wg_token ──303──▶ /c/<id>
/c/<id>/… ((table) layout, once) ──GET /api/campaigns/:id/me──▶ { campaignId, role, characterId, userId, admin } ──▶ GM app | player app
socket handshake { campaignId } + cookies ──▶ middleware resolves ctx before the connection is accepted
```

- **Sign-in is OpenID Connect against InconsisID** (`auth.inconsistable.app`), with the api as the client
  (`private_key_jwt`, ES256; setup in [development.md](development.md#sign-in)). SIGN IN is a form POST to
  `/api/auth/login`, which stores a single-use `oidc_tx` row and sends the browser to the provider. `/api/auth/callback`
  finishes the exchange, links the identity, and sets `__Host-wg_session`: an opaque token whose SHA-256 is the only
  thing stored (`api_session`, 30 days idle, 90 at most). `signedInUser(headers)` looks the session up on each request.
  A socket handshake carries the same cookie.
- **Invite-only.** An identity (`identity_link`: issuer and subject → `app_user.id`) becomes a user only if its sign-in
  started from a live invite (`/invite/<code>`). Any other new identity waits in `pending_identity` with no session,
  and the admin lets it in on `/admin`, as an old user or a new one. Old users keep their Clerk-era `user_…` ids and
  their seats; new users get a uuid.
- **Sign-out reaches everywhere.** `POST /api/auth/logout` ends the session and its sockets. The provider's back-channel
  logout (`POST /api/auth/backchannel-logout`, a signed logout token, each one usable once) ends sessions by `sid` or
  `sub` and kicks their sockets too.
- The DB stores only SHA-256 hashes of guest tokens and invite codes, so a lost one is replaced, not recovered.
- `member.remove` deletes a seat and **disconnects** that user. `campaign.delete` disconnects everyone at the game. `token.revoke` revokes a character's guest tokens and
  disconnects only guest sockets; a member playing that character keeps their seat.
- A table screen (a TV in the middle of the table) gets the players' view for no Agent (`toPlayerView(state, null)`),
  so no one's objectives or private handouts. `authorize()` refuses all its actions, and `/rules`, `/creation` and
  `book:request` refuse it. `screen.revoke` revokes every screen token and disconnects the screens.
- Players never receive invite codes or the invite list (`toPlayerView` clears `access.invites`).
- Signing in needs internet at the table, to reach InconsisID. Once a session is set, the api needs no call to the
  provider, so a signed-in player keeps playing if the connection drops. A guest on a QR token depends only on the api.
  With `IDP_SIGN_IN` off, the api runs with guests only.
- Every query is scoped to the caller's `ctx.campaignId`, and a row id sent by the client is looked up inside that
  campaign before it's used. That includes the cross-references `codex.save` stores: a beat's adventure, location,
  NPC and handout ids, an NPC's faction, and a location's parent. See [backend.md](backend.md).

## One app, two views

The GM board and the player view are one Next app with two routes: `/` is the lobby, and `/c/<campaignId>` is a
table. `app/c/[campaignId]/(table)/layout.tsx` asks `/api/campaigns/:id/me` for the caller's seat, once per load, and
the seat decides the view: `GmApp` for the GM (every GM tab, entry and editor is a route under it, frontend.md §1.1),
`PlayerApp` for a player. The code trees are separate (`components/gm/`, `components/player/`), and Next loads only the
client code for the view it rendered.

The two aren't separate apps because the separation that matters is in the **data**: the server redacts every player
snapshot, and the bestiary is fetched server-side for the GM only. So a player's browser never receives hidden data,
whichever app renders it. Two apps would duplicate the sign-in and join flow, the cookies, the socket hook, the UI kit and the
theme. They would also need two builds, two deploys, and either two origins or path-prefix routing, and an invite
would have to know which app to open.

If the views ever need their own URLs or install manifests (landscape tablet, portrait phone), split the table route
in two (`/c/<id>/gm` and `/c/<id>/play`), each checking the seat on the server, rather than into two apps.

## Static data, snapshotted

The api loads `packages/data` at startup and fails fast on a malformed file. When a threat joins an encounter, its stat
block at the campaign's Tier is **copied into the combatant row**. Fixing a threat file later doesn't change a fight
already in progress.

## Deliberate limits

These are marked `ponytail:` in the code, with an upgrade path.

| Limit | Ceiling | Upgrade path |
| --- | --- | --- |
| In-process action queue | one api instance | Postgres advisory locks |
| Full-snapshot broadcast | fine at a few KB | patches if the payload grows |
| Prepared-encounter row cap (`MAX_ENCOUNTER_ROWS`) | 60 combatants per beat, a Mob counts as 1 | raise it, or batch the inserts |

## Deployment

Its own Dockhand stack on the green-orange VPS: web (Next `output: "standalone"`) published behind Pangolin's TLS, the
api internal-only, and the green-orange Postgres. The Next rewrites route `/api` and `/socket.io` to the api in
production too, websockets included, so there is no Caddy. See [deploy.md](deploy.md).
