# Backend: `apps/api`

How the NestJS api works and how to change it safely. For the system overview see [architecture.md](architecture.md).
For the client side of the socket see [frontend.md](frontend.md). For the rules functions in `packages/shared` see
[game-logic.md](game-logic.md). Threat JSON and content packs are covered in [data.md](data.md), and running things
locally in [development.md](development.md). Code style is binding: `.claude/backend-code-style.md`.

NestJS 12 on Bun, run from source (`bun --watch src/main.ts`) with no build step. Drizzle ORM on Postgres 17. One
Socket.IO gateway carries every mutation; REST exists only for setup, sign-in, the lobby, invites
and the bestiary.

---

## 1. Boot

`src/main.ts`:

1. `runMigrations()` (`core/db.ts`) applies `apps/api/drizzle/` before Nest starts. A failed migration stops the process.
2. `NestFactory.create(AppModule)`. `AppModule` wires five controllers (`AdminController`, `CampaignController`, `JournalController`,
   `LibraryController`, `SignInController`) and one provider (`TableGateway`). There's no DI beyond that: feature code is plain functions that take a `tx`.
3. Global prefix `api`, so REST lives under `/api/*`. Socket.IO keeps its default path `/socket.io/`.
4. Two in-process rate limiters (`core/rate-limit.ts`, fixed windows): 60/min **per IP** on the unauthenticated door
   (`/api/join`, `/api/guest`, `/api/invites`, `/api/auth`), and 120/min **per caller** on the library routes (`/api/library`,
   `/api/creation`, `/api/rules`, `/api/frameworks`, `/api/campaigns/import`, `/api/campaigns/:id/import-adventures`), keyed by a hash of their session token and falling back to the IP when there is
   none — a whole table building together sits behind one NAT, and the builder autosaves, so one shared bucket would cut
   them off. Over either, a `429`. Picture uploads (`POST /api/campaigns/:id/images`) get a third window, 20/min per
   caller, keyed the same way.
5. `enableShutdownHooks()`, then listen on `PORT` (default 4000).

`@wg/data` loads and zod-parses every threat JSON at import time, so a malformed file fails at startup ([data.md](data.md)).

REST has no CORS enabled: browsers reach it same-origin through the Next rewrites (dev and prod). The gateway sets
`cors: { origin: <WEB_ORIGIN split on commas> ?? false, credentials: true }`, the list that decides which origins may open
a socket.

## 2. Module map

| Folder | Owns | Key exports |
|---|---|---|
| `core/` | DB client, error type, SQL helpers | `db.ts`: `db`, `Tx`, `Db` (either), `runMigrations`. `errors.ts`: `ActionError`, `fail(msg): never`. `sql.ts`: `bump` (clamped delta), column builders `conditions`, `createdAt`, `body` |
| `auth/` | Signing in through InconsisID, users, seats, invites, guest tokens and the cookies | The shared bits are in `@wg/auth/api` (`packages/auth/src/api.ts`, no dependencies): `SESSION_COOKIE` (`"__Host-wg_session"`), `OIDC_TX_COOKIE`, `AuthUser`, `bearerOf`, `testSessionToken`, `testUser`. `auth.schema.ts`: `accessToken`, `appUser`, `membership`, `invite`. `session.schema.ts`: `oidcTx`, `identityLink`, `pendingIdentity`, `apiSession`, `logoutJti`. `auth.service.ts`: `COOKIE` (`"wg_token"`), `Ctx`, `hash`, `newSecret`, `issueToken`, `resolveGuest`, `readCookie`, `sessionTokenOf`, `signedInUser`, `resolveCtx`. `sign-in.rules.ts`: `loadSignInConfig`, `safeReturnTo`, `inviteCodeOf`, `idpAccountUrl`. `sign-in.service.ts`: `signInFlows` (start, finish, logout, receiveLogout), `linkIdentity`, `issueSession`, `endSessionByToken`. `sign-in.controller.ts`: `SignInController` (§3.4). `invite.service.ts`: `previewInvite`, `acceptInvite`. `access.actions.ts`: `AccessAction`, `applyAccessAction` |
| `campaign/` | Campaign row, pools, sessions; the table's REST | `campaign.controller.ts`: `CampaignController`. `campaign.service.ts`: `isAdmin`, `createCampaign`, `lobby`, `listThreats`. `campaign.actions.ts`: `CampaignAction`, `applyCampaignAction`, `campaignTier`. `campaign.schema.ts`: `campaign`, `session`, `owned()` |
| `character/` | Characters and guest tokens; the creation catalogue every builder resolves against | `character.actions.ts`: `CharacterAction`, `applyCharacterAction`, `ownCharacter`. `character.schema.ts`: `character`. `creation.service.ts`: `buildCatalogue`, `creationPayload`, `buildRefusal` (why a resolved build can't be saved, in the words both `character.build` and the library use) |
| `library/` | Characters a signed-in user owns outside any campaign, and their REST (issue #14) | `library.controller.ts`: `LibraryController`. `library.service.ts`: `listLibrary`, `readLibrary`, `createLibraryCharacter`, `saveLibraryCharacter`, `deleteLibraryCharacter`. `library.schema.ts`: `libraryCharacter` |
| `encounter/` | Encounters, turns, combatants, starting a beat's fight | `encounter.actions.ts`: `EncounterAction`, `applyEncounterAction`. `encounter.schema.ts`: `encounter`, `combatant` |
| `spend/` | Players' spend requests, answered by the GM (rules-flow §11.122) | `spend.actions.ts`: `SpendAction`, `applySpendAction`. `spend.clear.ts`: `clearSpendRequests`. `spend.schema.ts`: `spendRequest` (`combatant_id` → combatant **cascade**: an ask for an ally, issue #350). An ally's player may ask only `gloryDamage`, `seize` and `aware` for a row of the active fight that names their Agent as `controllerId`; ACCEPT runs `turn.seize` / `combatant.aware` on the ally's row, paid in Glory (§11.208). Kinds include `determination` (the Icons rolled; ACCEPT turns Wounds into Shock, §11.172) and `aware` (only while ambushed; ACCEPT runs `combatant.aware`, §11.177) |
| `test-call/` | The Test the GM calls at the table, and the results the phones report (rules-flow §11.143–147, issue #191) | `test-call.actions.ts`: `TestCallAction`, `applyTestCallAction`. `test-call.clear.ts`: `clearTestCall`. `test-call.schema.ts`: `testCall` (one row per campaign) |
| `whisper/` | The GM's private lines to Agents and their short replies, for one session (rules-flow §11.164) | `whisper.actions.ts`: `WhisperAction`, `applyWhisperAction`. `whisper.clear.ts`: `clearWhispers`. `whisper.schema.ts`: `whisper` |
| `codex/` | Factions, adventures, beats, locations, NPCs, handouts, items | `codex.actions.ts`: `CodexAction`, `applyCodexAction`. `codex.schema.ts`: the seven tables |
| `admin/` | The admin page's reads and housekeeping (§3.2) | `admin.controller.ts`: `AdminController`. `admin.service.ts`: `listUsers`, `listPending`, `linkPending`, `listCampaigns`, `listEvents`, `adminAction`, `removeSeats`. `admin.schema.ts`: `adminEvent` |
| `journal/` | The action journal: every change as an entry with row images, GM undo, the history list (a socket event) and recap draft (§3.3) | `journal.service.ts`: `installJournal`, `journaled`, `journalNames`, `entryLabels`, `listJournal`, `sessionRecapDraft`. `journal.actions.ts`: `applyJournalAction`. `journal.controller.ts`: `JournalController`. `journal.schema.ts`: `journalEntry`, `journalChange` |
| `table/` | The socket | `table.gateway.ts`: `TableGateway` (`run`: one action with its kicks and broadcast, for the socket and the admin route). `table.dispatch.ts`: `applyAction`, `touches`, `kicks` (and private `authorize`). `table.state.ts`: `loadState`, `loadCodex` |

Rules:

- `*.actions.ts` and `*.service.ts` import no Nest symbols. Transports (controller, gateway) parse, resolve `Ctx` and call them.
- Each feature owns its tables in `<feature>.schema.ts`. `drizzle.config.ts` globs `src/**/*.schema.ts`, and `core/db.ts`
  spreads every schema module into the client.
- `Ctx = { campaignId, role, characterId, userId, admin }` comes from a signed-in member's seat, a guest token, the admin key or
  an admin without a seat, and is the only source of campaign scope. `userId` is the `app_user` id; it's null for guests
  and the admin key. `admin` is true only for an admin acting as GM without a seat (§10).

## 3. REST endpoints

In `campaign/campaign.controller.ts` (a table's) and `library/library.controller.ts` (a signed-in user's own, outside any
table). Bodies and path params are zod-parsed by the local `parse()`, and a failure is a `400` with `z.prettifyError`
text.

- **Signed in** means the api's own session token: `Authorization: Bearer …` (server-side Next) or the
  `__Host-wg_session` cookie (the browser, through the rewrites), looked up by `signedInUser()` (§10). An unknown,
  expired or missing one counts as signed out.
- **Seat** means `resolveCtx({ campaignId, headers })`: a signed-in member of that campaign first, else a `wg_token`
  guest cookie for that same campaign. No seat is a `401`.
- `refusing()` turns an `ActionError` from the invite service into a `400` with its message.

| Method, path | Auth | Body | Success | Errors |
|---|---|---|---|---|
| `POST /api/campaigns` | `x-admin-key` equal to `ADMIN_KEY` (constant-time, `isAdmin`), else signed in with the creator role | `{ name: string 1–100, tier: 1–5 }` plus, optional, NEW CAMPAIGN's `framework`, `frameworkBonus`, `patron`, `kind` and `limits` (`CreateGame`, the same `CampaignSetup` limits as `campaign.update`), plus `ownerUserId` with the admin key | `201 { campaignId }`. The creator, or `ownerUserId`, is seated as GM | `401` not signed in. `403 "Only creators can start a game"`. `400` bad body |
| `GET /api/lobby` | Signed in | none | `200 Lobby` (`packages/shared/src/access.ts`): `canCreate`, `admin`, `mine`, `running` (sessions open under 18 h), `archived` (the caller's archived games, kept out of the other two), `characters` (the caller's library, §3.1). A card's `nextSessionAt` is set on members' cards only (issue #197), null on a stranger's | `401` |
| `GET /api/campaigns/:id/me` | Seat | none | `200` `Ctx` (`Me` in `packages/shared/src/state.ts`) | `400` bad id. `401` |
| `GET /api/campaigns/:id/threats` | Seat, GM only | none | `200 Threat[]`, the whole bestiary | `400` bad id. `401` no seat. `403` player |
| `GET /api/campaigns/:id/wargear` | Seat, GM only | none | `200 Wargear[]`, the whole catalogue | `400` bad id. `401` no seat. `403` player |
| `GET /api/campaigns/:id/scene-presets` | Seat, GM only | none | `200 ScenePresets`: `{ skillDns, tables, pools, hazards, spaceHulk, loot, relics }`, the sample DNs per Skill (Core pp.122–126), the books' event tables (#39), Ruin and Glory lists (#40), hazard tables for places (#49), the Space Hulk Generator (#50), loot tables and the Holy Relic creator (#51) | `400` bad id. `401` no seat. `403` player |
| `GET /api/frameworks` | Signed in with the creator role | none | `200 FrameworkCatalogue` from the official books, for NEW CAMPAIGN's PREMISE before the campaign exists | `401`. `403` not a creator |
| `GET /api/campaigns/:id/frameworks` | Seat, GM only | none | `200 FrameworkCatalogue`: `{ patrons, frameworks }`, the printed patrons and Frameworks for SETUP's picker (#45), without the homebrew books unless the campaign allows them | `400` bad id. `401` no seat. `403` player |
| `GET /api/campaigns/:id/faction-presets` | Seat, GM only | none | `200 FactionPresets`: `{ keywords, presets }`, the Keywords CODEX › FACTIONS suggests (keyword records, then the ones sub-factions fill in, each name once, with glossary `text`) and the printed factions for ADD FROM BOOK (#46), without the homebrew books unless the campaign allows them | `400` bad id. `401` no seat. `403` player |
| `GET /api/campaigns/:id/npc-presets` | Seat, GM only | none | `200 NpcPreset[]`: the printed NPCs for CODEX › NPCS' ADD FROM BOOK (#47), the creation catalogue's patrons (cite only) and then `npc-presets/*.json`, a transcribed NPC replacing the patron of the same id; without the homebrew books unless the campaign allows them | `400` bad id. `401` no seat. `403` player |
| `GET /api/campaigns/:id/places` | Seat, GM only | none | `200 PlaceSummary[]`: the books' places for CODEX › LOCATIONS' ADD FROM BOOK (#50), in file order with parents first: `id`, `name`, `parentId`, `source`, `page`, no printed text | `400` bad id. `401` no seat. `403` player |
| `GET /api/campaigns/:id/flavour` | Seat, GM only | none | `200 FlavourTable[]`: the creation catalogue's name lists and the Eye Colour, Hair Colour and Features tables (Core pp.27–33) for CODEX › NPCS' ROLL NAME and ROLL LOOK (#48); without the homebrew books unless the campaign allows them | `400` bad id. `401` no seat. `403` player |
| `POST /api/campaigns/import` | Signed in with the creator role | `{ file: CampaignExport, fresh?: boolean }` (`packages/shared/src/export.ts`), up to 100 MB (its pictures ride in it as base64), parsed only once the session is a verified creator's | `201 { campaignId, droppedPictures }`: a new campaign, the caller as GM, and how many of the file's pictures were left out (unreadable, or past the caps; a picture never refuses a file). `fresh` runs `freshStart` first | `401`. `403` not a creator. `400` bad file, unknown threat id, a repeated id, a place nested inside itself, a handout audience naming an Agent not in the file, an item with an unknown `wargearId`, two holders, or a holder once given |
| `POST /api/campaigns/:id/import-adventures` | Seat, GM only, checked before the body is parsed | `{ file: CampaignExport }`, up to 100 MB: the browser sends `sliceAdventures` of the picked adventures | `200 { adventures, scenes, reused, droppedPictures }`. IMPORT ADVENTURE on STORY: the api slices the file again by all its adventures, runs `freshStart` (prep: planned, hidden), and writes it through `writeFile` (the IMPORT GAME writer) in the table's queue (`TableGateway.mutate`, codex rebroadcast). An NPC, place, faction, handout or item named like one the campaign has (case-insensitive) is that entry, left as it is; a custom threat by its slug likewise. A handout's audience keeps the Agents matched by name | `401` no seat. `403` not the GM. `400` as IMPORT GAME |
| `GET /api/campaigns/:id/export` | Seat, GM only (an admin without a seat counts) | `?pictures=0` leaves the pictures out (EXPORT WITHOUT PICTURES) | `200 CampaignExport` as an attachment (`<name>.auspex.json`), with every picture as base64 | `400` bad id. `401` no seat. `403` player |
| `POST /api/campaigns/:id/images` | Seat, GM only | raw `image/webp` or `image/jpeg` bytes, at most 1 MB (issue #199; the browser shrinks first) | `200 { id }`: a stored picture, for `codex.save` to put on an NPC, place or handout as `imageId` | `400` bad id, bytes that aren't the type they claim, or over a cap (200 pictures, 100 MB per campaign). `401` no seat. `403` player. `413` over 1 MB |
| `GET /api/campaigns/:id/images/:imageId` | Seat: the GM any of the campaign's; a player only one `toPlayerCodex` leaves on an entry their phone has | none | `200` the bytes, `Cache-Control: private, max-age=31536000, immutable` (ids are never reused) | `400` bad id. `401` no seat. `404` anything else, the table screen included, so an id gives nothing away |
| `GET /api/campaigns/:id/next.ics` | Seat, any role | none | `200 text/calendar` as an attachment (`next-session.ics`): one VEVENT built by `toIcs` (`packages/shared/src/calendar.ts`, RFC 5545): UTC `DTSTART`, `DTEND` 3 h later (the app keeps no length), `SUMMARY` `<name> · Session <n>` (the number START SESSION will give), `LOCATION` the place, `UID` `<campaignId>-<epoch s>@auspex` (a moved date is a new event). Issue #197; per-seat and cheap, so no rate limit of its own | `400` bad id. `401` no seat. `404` no date set |
| `GET /api/campaigns/:id/rules` | Seat, any role | none | `200 RuleEntry[]`, the rules reference | `400` bad id. `401` no seat |
| `GET /api/campaigns/:id/creation` | Seat, any role | none | `200 CreationPayload`: the creation catalogue and the Wargear catalogue, without the homebrew books unless `campaign.homebrew`. Built and gzipped once per setting (about 220 KB, 440 KB with homebrew); `ETag` for a `304` | `400` bad id. `401` no seat |
| `GET /api/creation?homebrew=0\|1` | Signed in | none | `200 CreationPayload`, the same body and `ETag` as the campaign route, but the caller picks the books, because no campaign decides for them — so an account with no seat can read the homebrew books that a seated player at an official-only table can't | `401` |
| `GET /api/rules` | Signed in | none | `200 RuleEntry[]`, for the library builder's rule links | `401` |
| `GET /api/library` | Signed in | none | `200 LibraryCharacter[]`, the caller's own, newest first | `401` |
| `POST /api/library` | Signed in | `{ name?, homebrew? }` (`NewLibraryCharacter`) | `201 LibraryCharacter`, an empty row for the builder to autosave into | `400` at `LIBRARY_CAP` (20). `401` |
| `GET /api/library/:id` | Signed in, owner | none | `200 LibraryEntry`: the card plus `build`, `draft` and `detail` | `401`. `404` not the caller's |
| `PUT /api/library/:id` | Signed in, owner | `LibrarySave`: `name?`, `homebrew?`, `detail?`, `build?` (null drops it), `draft?` | `200 LibraryCharacter` | `400` with the build's refusal. `401`. `404` |
| `DELETE /api/library/:id` | Signed in, owner | none | `200 { ok: true }` | `401`. `404` |
| `POST /api/join` | the guest token in the body | `{ token: string 1–200 }` | `200` `Ctx`, and `Set-Cookie: wg_token` (flags in §10). The web uses `campaignId` to open the table | `400` bad body. `401 "Invalid or revoked link"` |
| `GET /api/guest` | `wg_token` cookie | none | `200` `Ctx` of the guest's table, so a returning guest lands back at it | `401` |
| `GET /api/invites/:code` | none; signed in if present | none | `200 InvitePreview`: campaign name and Tier, `mode`, the invited character or the open ones as read-only `Character` sheets (objectives blanked, Ability and Talent text stripped: the preview needs no account, and book prose needs a seat or an account, §3.1), `allowGuests`, `signedIn`, `member` | `400` expired, revoked or used up |
| `POST /api/invites/:code/accept` | Signed in, or none with `asGuest` | `AcceptInvite`: `characterId?`, `newCharacterName?`, `asGuest` | `200 { campaignId }`. A guest also gets `Set-Cookie: wg_token` | `400` with the refusal (see §10) |

### 3.1 The character library: REST outside the action path (issue #14)

A signed-in user owns characters that belong to no campaign, built from the same builder without a seat. This is the
**documented exception to "one mutation path"** (§5, and the root `CLAUDE.md`): a library character is nobody's live
state, so there is no campaign room to broadcast to and no action to serialise. Plain REST, `db` without a transaction,
every read and write filtered by `owner_user_id`.

What still holds:

- **The server decides.** `PUT` with a `build` re-runs `resolveBuild` against `buildCatalogue(homebrew)` with no `play`
  and refuses anything not ready, through the same `buildRefusal` as `character.build`, so both refuse in the same words.
  One difference, `gmLater`: problems only a GM judges (`severity: "gm"`) don't block a library save, because there is
  no GM to tick them; they come back on the campaign's REVIEW after the import (`docs/rules-flow.md` §11.59).
- **Scope.** A row that isn't the caller's is a `404`, never a `403`: a `403` would tell them the id exists.
- **Book text needs an account.** `/api/creation` and `/api/rules` serve book content without a seat, so the account is
  the gate (`/api/frameworks` also needs the creator role), and it holds because the api makes a user only from an invite or an admin's say-so (`linkIdentity`, §10), even
  though InconsisID's own sign-up is open (`docs/development.md` §Sign-in, `CLAUDE.md`, Copyright). If that ever
  opens, these need a role check — marked `// ponytail:` on the controller.
- **Bounded.** `LIBRARY_CAP` (20, `packages/shared/src/library.ts`) per account, and exactly: counting and inserting is a
  check-then-act, and REST doesn't run in the gateway's queue, so `createLibraryCharacter` locks the owner's `app_user`
  row (`select … for update`) for the transaction. Without it, concurrent posts all read the same count and all insert.
- **The draft is stored as the builder writes it**, so nothing downstream trusts its shape: `tierOf` parses the Tier
  (a bad one would break `Lobby`'s schema and take the lobby down with it), and the builder parses a draft it reads back
  (`StoredDraft`, `@wg/shared`).
- **The GM's part never travels.** A saved build is stored with `gm` cleared: rulings and ticks are made at a table,
  about that table's character.

Bringing one into a campaign adds no action: the campaign's builder copies the build into its draft (IMPORT FROM
LIBRARY), and the existing `character.draft` / `character.build` flow saves it. The copy is a snapshot, like a threat's
stat block joining an encounter, so later library edits don't change the campaign character, and advancement stays with
the campaign character. A Tier or homebrew mismatch is refused in the builder before it's sent, and by `campaignRules`
in `character.build` if it is.

`/api/me` and `/api/threats` no longer exist; both moved under `/api/campaigns/:id/`. `createCampaign` inserts the
campaign and the GM's `membership` in one transaction. The admin key's `ownerUserId` gets an `app_user` placeholder
named "GM" until they sign in. `lobby()` returns the caller's games (`mine`) and every game with a session in progress
(`running`, with `role` null where the caller has no seat); a card never opens a table. `/threats`, `/wargear` and `/rules`
are the REST routes that serve book content: the first two are GM-only, the rules reference needs any seat (see
CLAUDE.md, Copyright).

**Export and import** (`exportCampaign`, `importCampaign` in `campaign.service.ts`). An export is the `LiveState` and
the `Codex`, minus the seats (members, invites, guest tokens), the active encounter and builder drafts. It's GM-only,
because it carries GM notes, secrets and the book text in the sheets. Import doesn't replay actions, which would lose
counters, sessions and reveal times. It writes every row directly, inside `createCampaign`'s transaction (`fill`):
- each row gets a fresh id
- references are remapped through those new ids, and one pointing outside the file is dropped
- threat ids go through the same `checkThreats` as `codex.save`, and a location's hazards through `checkHazards`; a
  scene keeps only the hazard picks its location lists
- an exit keeps its target only if it's a beat of the same adventure in the file
- a file that nests a place inside itself, directly or through other places, is refused (`wouldCycle`). A pack can't
  do this, because its parents come first
- a handout audience must name Agents in the file, like `codex.save`: an empty audience means every player, so a
  dropped reader would leak a private handout
- each row's `createdAt` is its place in the file (one transaction shares one `now()`, and lists load in `createdAt`
  order)
- pictures (issue #199) go in first, through `putImage`, so the bytes are sniffed and the caps hold as for an upload;
  each NPC, place and handout then names its picture's new id. A picture is a nice-to-have, so it never refuses the
  file: a mangled entry parses as null (`CampaignExport.images`), a repeated one counts once, and one that fails a
  check is left out with its entries imported pictureless; the reply counts them (`droppedPictures`)
- the 100 MB JSON parser is mounted on this route only, after its rate limit and a verified creator's session (so no
  one else can make the api parse 100 MB); every other route keeps Express's 100 kB. Next's proxy buffer
  (`proxyClientMaxBodySize` in `next.config.ts`) and Cloudflare's free plan stop at 100 MB too, which is about 75 MB of
  pictures, so a campaign near its 100 MB picture cap won't import; EXPORT WITHOUT PICTURES is the way out, and the
  lobby says so before it uploads (a `ponytail:` in `main.ts`)
- builds are stored as exported, since a GM can already set any sheet with `character.update`

`fresh` (`freshStart`) keeps the sheets, builds and XP, because a build's XP ledger is spent against `xp`. It resets
the rest: sessions are dropped, the pools emptied, every reveal undone (pictures included), every Agent rested, adventures and beats go
back to `planned`, and the kind of game and limits are cleared, since the new table agrees its own (rules-flow §11.79).

**Codex pictures** (issue #199, `codex/image.store.ts`). An upload is REST, not an action: a picture is too big for a
socket frame and the 120-a-minute action limit. The upload returns an id, and the entry gets it through the normal
`codex.save`. An id that isn't one of this campaign's pictures (another's, or one swept or removed meanwhile) is saved
as no picture rather than refusing the edit (`hasImage`): a picture never blocks the GM. `image.store.ts` is the only code that reads or writes
`codex_image.bytes`. Callers hold only ids, so an S3 store can replace its functions without touching them. What it does:
- `sniffMime` checks the first bytes against the claimed type (JPEG `FF D8 FF`, WebP `RIFF…WEBP`).
- `putImage` checks the caps (200 pictures, 100 MB per campaign). It runs outside the action queue, so two uploads at
  once can pass a cap by one (a `ponytail:`).
- `sweepImages` runs at the start of every `codex.save` and `codex.delete`. It drops the pictures no NPC, place or
  handout points at, once they're a day old, so an upload whose SAVE hasn't come yet survives a long prep.
- The api never resizes. The GM's browser shrinks a picture to 1024 px on the long side first (`apps/web/lib/codex-image`).

### 3.2 Admin REST (`admin/`)

Every route is for an admin (`403 "Admins only"`, `401` signed out), under `/api/admin`, rate limited 120/min per
caller like the library. Shapes: `packages/shared/src/admin.ts`.

| Route | Body | Returns |
|---|---|---|
| `GET /api/admin/users` | none | `AdminUser[]` by name: `{ id, name, role: "creator" \| "admin" \| null, linked, lastSeenAt, seats: { campaignId, campaignName, role }[] }` |
| `DELETE /api/admin/users/:id/seats` | none | `200 RemovedSeats` (`{ removed, failed: { campaignName, error }[] }`): one `member.remove` per seat through `TableGateway.run` (kicks, rebroadcast, log), each its own transaction, so a refusal at one game leaves the rest done and is listed in `failed`. `400` for the caller's own id |
| `GET /api/admin/pending` | none | `AdminPending[]`, most recently seen first: the InconsisID accounts that signed in without an invite and aren't linked to a user, `{ iss, sub, name, createdAt, lastSeenAt }` (§3.4) |
| `POST /api/admin/pending/link` | `LinkPending`: `{ iss, sub, userId \| null }` | `200 ActionResult`: the account stops waiting and is linked to the old user `userId` (they keep their seats and library), or to a new user when it is null. A refusal is `{ ok: false, error }`: no such user, that user already has an InconsisID account, or the sign-in isn't waiting any more. Logged in `admin_event` as `identity.link` or `identity.allow`. `400` bad body |
| `GET /api/admin/campaigns` | none | `AdminCampaign[]`, newest activity first: `{ id, name, tier, gms, players, session: { number, startedAt } \| null, archivedAt, lastActivity }` |
| `POST /api/admin/campaigns/:id/action` | an `ActionInput` of `session.abandon`, `session.delete`, `member.seat`, `member.remove`, `campaign.archive`, `campaign.unarchive` or `campaign.delete` (`ADMIN_ACTIONS`) | `200 ActionResult` (a refusal is `{ ok: false, error }`, as on the socket). `400` bad body or another action, `404` no such game |
| `GET /api/admin/events` | none | the latest 50 `AdminEvent` rows: `{ id, actorUserId, action, campaignId, campaignName, targetUserId, detail, createdAt }` |

The action route runs `TableGateway.run` with `{ role: "gm", characterId: null, userId: <admin>, admin: true }`: the same
queue, transaction, kicks and broadcast as a socket action.

### 3.3 The action journal (`journal/`)

Every socket action that changes a row becomes a `journal_entry` (the parsed `Action`, the user, the time), and each
changed row a `journal_change` (`tbl`, `row_id`, `op`, and the before and after images; an UPDATE keeps only the changed
keys, and never `encounter.history`: TURN BACK's stack of whole-fight snapshots is rewritten on every turn step, so an
undone turn step stays on that stack, rules-flow §11.183). The GM undoes through the `journal.undo` action and reads the history list as a socket event; the one REST read
left is the recap draft.

- **`journal` event** (socket, GM room only): `JournalItem[]` (`packages/shared/src/journal.ts`), newest first, the last 50
  (`JOURNAL_PUSH` in `table.gateway.ts`). `label` is `journalLabel` with names from the rows the listed entries mention
  (live rows, then the journal's row images). Sent to a GM socket on connect and, after the ack, to the GM room once per
  action that left an entry (queued behind the campaign's waiting actions, and skipped when no GM is connected). Players
  never receive it. There is no REST route for it.

| Route | Returns |
|---|---|
| `GET /api/campaigns/:id/sessions/:sessionId/recap-draft` | `RecapDraft` (`{ lines }`) from that session's entries (made between its start and its end, or now), via `draftRecap`; `404` for a session of another game. GM only (`403` for a player, `401` signed out), scoped to the campaign, rate limited 120/min per caller |

How it works:

- `journaled(tx, { ctx, action, skip }, fn)` (`journal.service.ts`) wraps `applyAction` in the gateway's transaction. It
  inserts the entry, sets the transaction-local `wg.journal_entry`, runs `fn`, and drops the entry if no row changed. It
  returns `{ result, entry }`, and the gateway puts `entry` in the ack (`ActionResult.entry`) for the tracker's UNDO. The
  admin-key socket (`seed.ts`) runs with `skip`, so a pack load leaves no entries. `campaign.delete` is never journaled:
  `journal_entry` cascades from `campaign`, so the trigger would write change rows for an entry the delete just removed.
- `installJournal()` runs at every start, after the migrations: it (re)creates `journal.sql`'s functions and puts the
  `zz_journal` trigger on every base table of the `public` schema (read from `information_schema`, so a table missing
  from Drizzle's schema object, like `test_call`, is covered) except `UNJOURNALED`. A journaled table without a uuid `id`
  fails the start. `UNJOURNALED`: the access and sign-in tables, `library_character`, `admin_event` (an audit log that must survive an
  undo), `codex_image` (REST uploads, bytea too heavy to copy) and the two journal tables.
- `journal_undo(entry)` (SQL) restores the entry's rows newest first, checking each against the current row. A conflict
  raises `journal_conflict:<table>:<row id>`; `journal.actions.ts` finds the earliest standing entry after the target, preferring one that wrote the same column, that
  changed that row and refuses with ``Undo “<its label>” first.`` (a generic message if none is found). At its end, an undo
  whose own entry changed a row the target did not (a cascade into rows added since) is a conflict too. The restores run
  in a savepoint so the lookup can still query after a conflict.
- Refused by `blocker()` before any SQL: a session end, a deleted Agent, and a created Agent with a seat, invite or guest
  QR since (rules-flow §11.183).

### 3.4 Signing in (`auth/sign-in.controller.ts`, issue #361)

Plain REST under `/api/auth`, outside the action path like the library: a session belongs to no campaign. The api is an
OpenID Connect client of InconsisID (`https://auth.inconsistable.app`, contract `docs/client-contract.md` in its repo)
through the private SDK `@the-inconsistent/inconsisid`, signing in with a `private_key_jwt` (ES256, the key in
`IDP_CLIENT_JWK_FILE`). `loadSignInConfig` reads the `IDP_*` settings once at boot: without `IDP_SIGN_IN` sign-in is
off (`account`, `login`, `callback` and `backchannel-logout` are a `404`) and guests still play; with it, a
missing or unsafe value refuses to boot. The door's rate limit (§1) covers the whole prefix.

| Route | Does |
|---|---|
| `GET /api/auth/me` | `200` the signed-in `AuthUser` (`{ userId, name, creator, admin }`), else `401`. The web's lobby and `/admin` ask it first |
| `GET /api/auth/account` | `303` to InconsisID's account page (MANAGE ACCOUNT), which returns to the lobby |
| `POST /api/auth/login` | A form POST (`returnTo`) whose `Origin` must be the web origin, else it lands on `/?signin=failed`. Stores a single-use `oidc_tx` row, keyed by the hash of a handle that rides in the `__Host-wg_oidc_tx` cookie, then `303` to the provider. `returnTo` is checked by `safeReturnTo` against a closed list (`/`, `/library`, `/admin`, `/c/new`, `/c/<uuid>`, `/invite/<code>`); anything else is `/` |
| `GET /api/auth/callback` | The provider's redirect. Reads the `oidc_tx` row once (deleting it), runs the SDK's `finishSignIn`, takes the display name from the SDK's account API (the ID token has none), then `linkIdentity` and a fresh session in one transaction. Sets `__Host-wg_session` and `303`s to `returnTo`. An account with no link and no invite gets no session and lands on `/?signin=pending`; any refusal lands on `/?signin=failed` (the reason is only logged). A session the browser already held is ended, with its sockets |
| `POST /api/auth/logout` | Ends the api session and kicks its sockets, clears the session cookie and the guest cookie (a guest seat left on the device would bounce the lobby back into that table), then `303` to the provider's logout confirmation (`/` if it can't be reached) |
| `POST /api/auth/backchannel-logout` | The provider, server to server (the URL must be publicly reachable). The SDK verifies the logout token; a `jti` seen before is refused (`logout_jti`). A `sid` ends the sessions of that provider session, a token with only `sub` ends every session of the linked user; their sockets are kicked. `200`, or `400` when refused; never cached |

- **Invite-only.** An unlinked account becomes a user only when its sign-in started from a live invite
  (`returnTo` is `/invite/<code>`, `inviteCodeOf`): `linkIdentity` makes an `app_user` (uuid id) and an `identity_link`.
  Otherwise it is written to `pending_identity` and waits for an admin (§3.2): InconsisID's sign-up is open, so reaching
  the api proves nothing. Two first callbacks at once make one user: the link's primary key picks a winner and the
  loser drops the user it made.
- **Session.** `issueSession` stores `sha256(token)` of a `newSecret()` in `api_session` with the provider's `sid`
  (`op_sid`); the token rides in `__Host-wg_session` (`httpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 90 days).
  A session lives 30 days idle and 90 days at most. Dead ones are pruned when a new one is made.
- **Rows** (`session.schema.ts`, migration 0037, additive): `oidc_tx`, `identity_link (iss, sub) → app_user.id` (unique
  per user and `iss`), `pending_identity`, `api_session`, `logout_jti`. All five are in `UNJOURNALED`.

## 4. Socket lifecycle (`table/table.gateway.ts`)

### Handshake: `afterInit` middleware

Runs before the connection is accepted, so no event can arrive without a `Ctx`.

`handshakeCtx` parses `io({ auth })` with the `Handshake` schema: `{ campaignId?, token?, sessionToken?, adminKey? }`.

| Caller | Sends | Resolves to |
|---|---|---|
| Browser | `{ campaignId }`; the `__Host-wg_session` or guest `wg_token` cookie rides on the handshake `Cookie` header | `resolveCtx`: the member's seat, else the guest cookie's seat at that campaign |
| Script or test, as a guest | `token` (with or without `campaignId`) | `resolveGuest(token)`, which must match `campaignId` if one is sent |
| Script or test, as a signed-in user | `sessionToken` plus `campaignId` | `resolveCtx` with it as a Bearer token |
| Script (seed) | `adminKey` plus `campaignId` | GM with `userId: null`, if the key matches and the campaign exists |

- A lookup throws (DB unreachable) → refused with `Error("unavailable")`. It's transient, and the web client retries.
- No seat (no, bad, expired or revoked credential, or not a member here) → refused with `Error("unauthorized")`. It's
  permanent, and the web client reloads into its no-access screen.
- Otherwise `socket.data = ctx`.

`readCookie` swallows a malformed `%` escape and returns "no token". Otherwise the throw would be an unhandled rejection in
the middleware and would take the process down. `smoke.test.ts` covers this.

### `handleConnection`

1. Joins one room: `c:<campaignId>:gm` for the GM, `c:<campaignId>:players` for players.
2. Loads `loadState` and `loadCodex` in parallel and emits `state` then `codex` to that socket only: the full versions for
   the GM, and `toPlayerView` / `toPlayerCodex` for players. `state` is skipped if the campaign row is gone.

### The `action` event (`onAction`)

Clients call `emitWithAck("action", ActionInput)` and receive an `ActionResult`:
`{ ok: true, id?, token?, notices?, entry? } | { ok: false, error }`. `entry` is the journal entry the action became (§3.3). `notices` is one-off text for whoever sent the action,
for something no snapshot can show afterwards: `session.end` reports who crossed a Rank (it needs the XP from before
and after the award) and whether the group may now Ascend.

1. **Parse** `Action.safeParse(body)`. A failure acks `{ ok: false, error: <prettified zod error> }` at once, outside the queue.
2. **Queue** on `serial(ctx.campaignId, …)`.
3. **Transaction:** `db.transaction(tx => journaled(tx, …, () => applyAction(tx, { ctx, action })))` (§3.3). `applyAction` calls `authorize` first, so a
   refusal also happens inside the (then rolled back) transaction.
4. **Errors:**
   - An `ActionError` (thrown by `fail()`) rolls back and acks `{ ok: false, error: e.message }`. These messages are
     user-facing.
   - Anything else rolls back, is logged, and acks `{ ok: false, error: "Server error" }`. No stack reaches the client.
5. **After commit:** `kicks(action)` → disconnect the matching sockets. Then `broadcast(campaignId, touches(action))`.
   An error here is logged and **the committed result is still returned**. Reporting a failure would make the client
   retap and apply a delta twice; the next broadcast resyncs everyone.

### Per-campaign serial queue (`serial`)

`tails: Map<campaignId, Promise<void>>`. Each call awaits the previous tail for that campaign, runs, and becomes the new
tail. A rejected run doesn't break the chain. Different campaigns run concurrently.

This makes every check-then-act inside a handler safe, e.g. "no turn in progress" then "set current", or the full-set
check in `beat.reorder`. It's in-process, so it assumes **one api instance** (marked `ponytail:` in the file, and the
upgrade path is pg advisory locks). Direct SQL isn't covered by it.

REST that changes a table goes through `mutate({ campaignId, fn })`: the same `serial` queue, then a `state` broadcast.
Accepting an invite uses it, so two players claiming the last open agent can't both win.

### Broadcast

- `touches.state` → `loadState` → GM room gets it raw, players room gets `toPlayerView`.
- `touches.codex` → `loadCodex` → GM room raw, players room `toPlayerCodex`.
- An action that left a journal entry → `listJournal` → the GM room's `journal` event (§3.3); never the players room.

Always the full snapshot, never a diff.

## 5. Dispatch (`table/table.dispatch.ts`)

### `authorize(ctx, action)`

- `member.seat` needs `ctx.admin`, whatever the role (`"Admin only"`).
- GM: everything else.
- Player: only types in `PLAYER_ACTIONS` (`packages/shared/src/actions.ts`), else `"GM only"`. Then:

| Action | Extra player check | Refusal |
|---|---|---|
| `character.update`, `character.build`, `character.draft`, `character.supply`, `character.fitUpgrade`, `character.removeUpgrade` | `a.id === ctx.characterId` (so a player can't build a new character) | `"Not your character"` |
| `character.update` | no `overrides` field | `"Overrides are GM only"` |
| `character.update` | no `annihilated` field | `"GM only"` |
| `character.update` | no `stats` field | `"Stats are GM only"` |
| `character.update` | no `conditions` field | `"Conditions are the GM's"` |
| `character.supply` | no positive `wealth` or `ammo.delta` | `"Only the GM grants Wealth and Ammo"` (§11.57) |

A player may therefore edit their own character's `name` and `detail`, spend its Wealth and Ammo, and build it or save a builder draft. Nothing else:
Wounds, Shock, Wrath, Glory, Respite, Conditions, raw `stats` and granting Wealth or Ammo are the GM's.

### `touches(action)` → `{ state, codex }`

| Actions | state | codex |
|---|---|---|
| `codex.save`, `codex.delete`, `beat.reorder`, `beat.begin`, `codex.addPlaces`, `codex.addHulk`, `codex.addLoot`, `codex.addRelic`, `threat.save`, `threat.delete` | no | yes |
| `beat.startEncounter` (new encounter, and beat status → active), `codex.save` of an NPC as an Ally (its fight rows and asks move, §11.208), `npc.takeBack`, `session.*` (session list), `campaign.archive` (ends a running session) | yes | yes |
| `campaign.delete` | no | no (the room is kicked instead) |
| everything else | yes | no |

`token.*` rebroadcasts `state` even though tokens aren't in it. `invite.*` and `member.remove` change `state.access`.

### `kicks(action)` → `Kick` or null

| Action | Kick | Disconnects |
|---|---|---|
| `token.revoke` | `{ characterId, guestsOnly: true }` | guest sockets (`userId` null) playing that character. A member playing it keeps their seat |
| `character.delete` | `{ characterId: a.id, guestsOnly: false }` | every socket playing it. Its tokens and invites are cascade-deleted; a member's `character_id` is set null |
| `member.remove` | `{ userId }` | every socket of that user at this table |
| `campaign.delete` | `{ all: true }` | every socket at the game, a moment (200 ms) after the ack, so the sender's own ack still arrives |
| `screen.revoke` | `{ screens: true }` | every table screen socket at this table |

The gateway checks the sockets in both rooms of the campaign.

### `applyAction` routing

Around the routing, `applyAction` reads the campaign once: an **archived** game (`archived_at` set) refuses every action
but `campaign.unarchive`, `campaign.delete` and the ones that take access away (`seat.leave`, `token.revoke`,
`invite.revoke`) with `"This game is archived"` (an admin's `member.remove` is also let through, so REMOVE FROM ALL
GAMES reaches archived games). Archiving revokes the game's open invites, and `acceptInvite` refuses an archived game
too. Sockets still connect and receive snapshots, and
`LiveState.campaign.archived` tells both apps. After the handler, a housekeeping action (`ADMIN_ACTIONS`) applied with
`ctx.admin` writes one `admin_event` row (an admin's Wounds taps and turn steps at a table aren't logged) in the same transaction (action, campaign id and name, `targetUserId` when the action carries a
`userId`). The ADMIN_KEY ctx has `admin: false` and is never logged.

A `switch` on `action.type` hands each action to the owning feature's `apply*Action(tx, { ctx, action })`. Each feature
narrows its slice with `Extract<Action, …>` (`CampaignAction`, `CharacterAction`, `EncounterAction`, `CodexAction`),
so a type missing from the switch is a compile error. `invite.*`, `member.remove` and `member.seat` go to `applyAccessAction`
(`auth/access.actions.ts`, `AccessAction`).

## 6. Action catalogue

Schemas: `packages/shared/src/actions.ts`. "GM" means GM only. "Own" means a player on their own character, as in §5.
Snapshots: S = `state`, C = `codex`. Rule pages are printed Core pages; behaviour is in [game-logic.md](game-logic.md).

| Type | Who | What it does | Snap | Page |
|---|---|---|---|---|
| `campaign.update` | GM | Patch `name` (`CampaignName`, trimmed, 1–100: SETUP's RENAME, issue #175), `tier`, `framework`, `frameworkBonus`, `patron`, `kind` and `limits` (the table's lines, `TableLines`, rules-flow §11.79), `homebrew` (the builder may use Apocrypha and Necrontyr), `nextSessionAt` (ISO with an offset, or null; a past date is taken, as a fix) and `nextSessionPlace` (trimmed, ≤ 200; issue #197). Existing combatants keep the threat class they were added with. Raising `tier` by hand is still an Ascension to the rules, so it restarts the 100-XP window (every character's `xp_at_ascension` becomes its `xp`); `campaign.ascend` is the path that also awards and waives | S | |
| `campaign.ascend` | GM | Raises the Tier by 1 for the whole group (Core pp.147–148, §11.66). `kind: "experience"` needs every **living** character at 100+ XP in the current Tier (`xp − xpAtAscension`) and names who is short — a Dead character (`pcStatus`) has left the group (Core p.147), and a campaign with none alive is refused; `kind: "milestone"` is the GM's call and first awards every character 100 XP (step 1). Then the Tier moves (refused at Tier 5, and refused with no characters), every character's `xpAtAscension` becomes its post-award `xp`, and `ascensionPackageWaived` takes `waivePackage` — so a waiver is honoured and the next Ascension clears it. One transaction, delta SQL, no read-modify-write | S | Core pp.147–148 |
| `pool.adjust` | GM | `pool += delta`, clamped to `[0, poolMax(pool, #characters)]` | S | p.164, p.320 |
| `session.start` | GM | Every character Wrath → 2. Glory → 0. Ruin → number of characters. Clears `next_session_at` (it has come; the place stays, issue #197). Closes any open session (no XP). Inserts session `number = count + 1`, with the optional `title` (`SessionTitle`, trimmed, ≤ 100, issue #175). Returns `id`, and a `notices` line naming the built characters with XP left to spend (`xp − xpSpent`, the first `NUDGE_NAMES` of them and then "N more", since the GM report is one line), because XP is spent between sessions (Core p.146, p.148; §11.69) | S C | p.162, p.164, p.320 |
| `session.abandon` | GM | Ends the running session with `xp` 0: no XP, no Rank notices. `"No session in progress"` | S, C | |
| `session.delete` | GM | Deletes the latest session, once it has ended (`"End the session in progress before deleting it"`, `"This game has no sessions"`). Its XP stays on the characters, and the ack's `notices` says so | S, C | |
| `campaign.archive` | GM | Sets `archived_at`, ends a running session like `session.abandon` and revokes open invites. An archived game is read-only (§5) | S, C | |
| `campaign.unarchive` | GM | Clears `archived_at` | S | |
| `campaign.delete` | admin, or GM once archived | `{ name }`, which must equal the game's name (`"Type the game's name to delete it"`; `"Archive the game before deleting it"` for a GM). Deletes the campaign row; everything it owns cascades. The gateway then kicks the whole room and broadcasts nothing | | |
| `session.end` | GM | Open session gets `endedAt`, `recap`, `xp`. Every character `xp += xp`. Acks `notices`: each character that crossed a Rank (Core p.146) and, when every one of them has 100+ XP in the current Tier, that the group may Ascend (Core p.147). Fails `"No session in progress"` | S C | p.321 |
| `session.edit` | GM | `{ sessionId, title?, recap?, notes? }` (`title` trimmed, ≤ 100, issue #175) on any session of this campaign, open or ended (`"Session not found"`). A running session's recap is refused (`"A running session's recap is written at END SESSION"`, §11.153). No `xp` (§11.152) | C | p.317, p.321 |
| `character.create` | GM | Insert with `name`, `stats` (default `{}`). Returns `id` | S | |
| `character.build` | GM; Own | Re-runs `resolveBuild` on `build` with the campaign's homebrew setting, and for an existing character `play` (the campaign's Tier now, `character.xp` earned). A new build is at the campaign's Tier; a made one keeps the Tier it was made at, and a player may change only its `advancement` (and the choices under `advance/`): `"Only your GM changes a character's creation choices once it's made"`. Refuses `"Still to choose: …"` or the first problem. Writes the derived `stats`, the `build` and `built_at` (now: the builder drops device drafts older than it) and clears `build_draft`; a made character keeps what play changed (`keepPlay`: Wealth, Ammo, requisitions, gained weapons and gear) gains only the weapons and gear the new build adds over the stored one, and loses those the stored build gave and the new one doesn't (a gear swap's take out; one copy per copy, so a requisitioned copy stays; gear by exact line, so a printed line stays) (so a save with no changes changes nothing), a first build keeps `ammo` and `requisitioned`. A player's build keeps the stored `build.gm`. `keepSheet` (GM only, refused from a player as `"GM only"`): a first build over a hand-made sheet keeps its armour and gear lines and Wealth, as `keepPlay` would; its weapons are the build's, with their Talents applied on read (rules-flow.md §11.68). The seed uses it for a pack's pregens. No `id`: inserts a character (GM). Returns `id`. It also stamps the purchase history (§11.69): the client's `advancement.boughtIn` is replaced by the stored one, every advancement purchase the resolved ledger names that has no date yet takes the open session's number (else the last session played, else none), and a date whose purchase is gone is dropped. One extra query, and only when something new was bought | S | Core pp.17–38 |
| `character.draft` | GM; Own | Stores a builder draft (any JSON object up to `MAX_DRAFT_CHARS`, or null to clear) in `character.build_draft`, shown in LiveState as `draft`. A player's keeps the GM's part (`gm`) of the stored draft or build. `character.build` clears it | S | |
| `character.update` | GM; Own (`name`, `detail` only) | Patch `name`, `stats`, `overrides`, `conditions`. `stats` and `overrides` replace the whole jsonb value | S | |
| `character.adjust` | GM; Own (no `traumatic`) | Deltas on `wounds`, `shock`, `wrath`, `traumatic`, each floored at 0, no cap. Crossing into Dying adds `Prone` if missing. While Dying, a positive `wounds` delta adds 1 Traumatic Injury instead (one per hit), and a negative one sets Wounds to `least(maxWounds, wounds + delta)`, which ends Dying | S | p.193 |
| `character.supply` | GM; Own (negative deltas only) | Read-modify-write on `stats`: `wealth` delta floored at 0; `ammo: { kind, delta }` via `adjustAmmo` (floored at 0; −1 on an empty type removes it). Refused past `MAX_AMMO_TYPES` (12). No carry cap (§11.14) | S | p.206, p.229 |
| `character.gear` | GM | EDIT CARRIED: rewrites (`to`) or removes (`to: null`) the one `stats.gear` line equal to `line`. Refused `"That line has changed since you opened it; look again"` when no line matches, so an edit against a stale list never lands on the wrong line. The builder can't remove a printed or play-added line, so this is how one goes. |
| `character.requisition` | GM | Refused without an open session, when this session's slot (`wargear`, or `ammo` for ammo and grenades) is already used, with no Keyword in common (`requisitionTest`), when `spend` exceeds Wealth, or when Wealth is spent on a roll that already succeeded. Success (`icons + spend ≥ Value + Rarity`): with a `wargearId`, a catalogue weapon or grenade joins `weapons` once (`sheetWeapon`: thrown range = N × effective Strength) and other items become a `gearLine`; without one, wargear → `gear` as typed. Plus 1 `loadedWith` Ammo; ammo → +3 of that type; grenades → +5 − Rarity. Wealth −= `spend` (+1 on a Complication). With `fitTo` (a weapon's name) a successful **upgrade** goes straight onto that weapon instead of `gear`, through the same checks as `character.fitUpgrade`; the fit is checked **before** the session's Test is recorded, so a target that can't take it refuses the action and costs no Test. `fitTo` names a weapon only: an armour upgrade is requisitioned into `gear` and then fitted with `character.fitUpgrade`. Stats go through `saveStats` (schema-checked) | S | pp.205–206, p.229 |
| `character.giveItem` | GM | A codex item onto the Agent's sheet (issue #51), through the same `grantWargear` a successful Wargear requisition uses: a catalogue weapon joins `weapons` (with the item's `mods`, §11.116), an upgrade or other entry becomes a `gearLine`, a custom item its name. It takes no Test and leaves `requisitioned` alone (§11.112). Refused with no open session, and also refused: an item already given, an Ammo or grenade entry (§11.113), a weapon the Agent already carries by name (§11.118), a full gear list. Sets `item.given_to` and clears its place and NPC | S, C | pp.205–206 |
| `npc.give` | GM | `{ id, characterId }`: a Codex NPC given to an Agent as a follower (issue #350, §11.208), as `character.giveItem` gives an item: an open session (`"Start a session first: followers are given at the table"`), no Test. Sets `npc.follows_id` (server-owned: `codex.save` leaves it). Refused: an NPC of the **Ally** category (`"<name> is an Ally: only the GM controls it, it can't be given"`), one that already follows someone (`"take it back first"`) | C | |
| `npc.takeBack` | GM | `{ id }`: clears `follows_id`; no session needed. A row of the active fight (`npc_id`) that the Agent's player ran goes back to GM control (`controller_id` null) and stays an ally; its player's pending asks for it are deleted | S, C | |
| `character.takeItem` | GM | Undoes a GIVE (§11.114): the given weapon comes off with its fitted upgrades returned as gear lines, else the gear line goes, else a given upgrade fitted since comes off its host; a line already gone just clears `given_to` | S, C | |
| `character.fitUpgrade` | GM; Own | Fits a catalogue upgrade to one of the character's weapons by name, or to the armour they wear (`host: "armour"`, which needs no name: one suit at a time, Core p.231). `host` defaults to `"weapon"`, so an older client is unchanged. Checks the upgrade's `fits` against the host **as it stands** (upgrades already fitted included, so a Trait one added or removed counts), its kind (a weapon unless `fits.kinds` says otherwise, so a grenade is refused), the maximum of three (`exempt: "max"`, Distinction, doesn't count), one per `slot` — the slot being `slotOn[host] ?? slot` (§11.64), and `exempt: "slot"`, a T'au SUPPORT SYSTEM, doesn't take one — and an entry's own `copies` limit. Armour takes the same cap as a weapon (§11.65). A `gmOnly` entry (Matched Pair) is the GM's to fit. The id is written to `fitted` on the weapon or the suit and the upgrade's gear line is consumed; a player must own it, the GM need not (§11.57). An ambiguous name (120 catalogue names are shared by two books) is refused rather than guessed. `healthOf` derives from the upgraded sheet, so a fitted +1 AR counts toward Resilience the way the phones show it | S | Core pp.227–228 |
| `character.removeUpgrade` | GM; Own | Takes an upgrade off a weapon or off the armour (`host`) and back into `gear`. Only what is in `fitted`: an upgrade the build gives the host (§11.42) is changed in the builder, or the next rebuild would put it back. Refused when the gear list is full (60 lines) | S | Core p.227 |
| `character.respite` | GM | Wounds 0, Shock 0, Wrath 2. Refused while Dead or Dying (`pcStatus`, via `healthOf()`) | S | p.193, p.197 |
| `character.delete` | GM | Delete. Cascades to tokens and combatant rows. Kicks the player | S | |
| `token.issue` | GM | New guest token (the GUEST QR) for a character in this campaign. Returns `token` (plaintext, once) | S | |
| `token.revoke` | GM | Stamp `revokedAt` on all of the character's live guest tokens. Kicks guest sockets only | S | |
| `screen.issue` | GM | New table screen token (the SCREEN QR): role `screen`, no character, read-only. Returns `token` (plaintext, once). Touches neither snapshot | — | |
| `screen.revoke` | GM | Stamp `revokedAt` on every live screen token of this campaign. Kicks the screens | — | |
| `invite.create` | GM | New invite: `mode` `"room"` (no `characterId`) or `"character"` (needs one in this campaign, `maxUses` 1). `allowGuests` defaults to true, `hours` 1–720 (default 12). Returns `id` and the code in `token` (plaintext, once) | S | |
| `invite.revoke` | GM | Stamp `revokedAt` on one live invite. Anyone already seated keeps their seat | S | |
| `member.remove` | GM | Delete a user's `membership` here. Refuses yourself (`"You can't remove yourself"`). Kicks that user | S | |
| `member.seat` | admin | `{ userId }`: seats a known `app_user` as this table's GM, or turns their existing seat into the GM's (`character_id` null). `"Admin only"` without `ctx.admin`, `"User not found"` for an id the app hasn't seen | S | |
| `encounter.start` | GM | Deactivate any active encounter, insert an empty one. Returns `id` | S | |
| `encounter.end` | GM | Deactivate all the campaign's encounters; every pending ask that names an ally's row goes with the fight (a new `encounter.start` clears them too) | S | |
| `encounter.begin` | GM | BEGIN ROUND 1: leaves Round 0 (Steps 1 and 2, rules-flow §11.167). Refused outside Round 0. Clears any `acted` and `held` marks set by mistake in Round 0; the ambushes stay | S | p.176 |
| `encounter.ambush` | GM | `{ side, ambushed }`: set `ambushed` on a whole side's rows (allies count with the Agents) that haven't acted, in Round 0 or 1 (refused after). One row is `combatant.update { ambushed }` | S | p.176–177 |
| `encounter.newRound` | GM | BEGIN ROUND N: Round + 1. Clear `acted`, `ambushed`, `currentId`, `lastSide`, `seizedSide`, `held`. The Round never rolls over by itself (rules-flow §11.169) | S | p.176–177 |
| `turn.start` | GM | Set `currentId`, ending a running Turn first. Refused if the combatant is out (`isOut`: `"Dead: no more Turns"` / `"Slain: no more Turns"`), already acted or ambushed in Round 1. Order is a suggestion: `force: true` (JUST GO, free) starts a combatant whose side isn't `sideUpNext`, and is noted in the chronicle (§11.168) | S | p.177, p.193, p.324 |
| `turn.seize` | GM | As `turn.start`, but out of order. Needs `canSeize` (refused with `"No need to Seize: the <side> act next anyway"` when that side is up anyway), then spends 1 Glory (Agent) or 1 Ruin (Threat) and sets `seizedSide` | S | p.176–177, p.320 |
| `turn.end` | GM | Mark current `acted`, set `lastSide`, keep `seizedSide` only if the same side. When no combatant `canAct` (Slain and Dead ones don't hold it up) the Round is complete; the GM's `encounter.newRound` starts the next | S | p.176 |
| `turn.hold` | GM | End the current Turn as `turn.end` does (`acted`) and also set `held` (§11.171) | S | p.177, p.187 |
| `turn.interrupt` | GM | `{ id }`: clear the combatant's `held`. It does not start a Turn: the held Combat Action is used inside someone else's Turn (the opposed Initiative Test is at the table), and the row stays `acted` until the GM marks it NOT YET with `turn.mark` | S | p.177–178, p.187 |
| `turn.mark` | GM | Set a row's mark: `acted` or NOT YET (an extra Turn in the Round, §11.168) | S | p.176 |
| `turn.back` | GM | TURN BACK: restore the fight to before the last turn step from the server's last 30 snapshots (turn marks, Round, Wounds, Shock, Conditions, Mob counts, Traumatic Injuries, Annihilation); refunds the Glory or Ruin a Seize or AWARE cost (§11.170) | S | |
| `combatant.addThreat` | GM | Add a threat from `@wg/data` (or this campaign's custom ones) to the active encounter. `ally` puts it on the Agents' side (always `visibility: stats`), `controllerId` is the Agent whose player runs it (null: the GM), `npcId` the Codex NPC behind it, whose FIGHTS AS decides (§11.208): a Follower or Ally is refused as an enemy (`"<name> is a Follower: it fights only beside the Agents"`), an Ally is never run by a player (`"<name> is an Ally: only the GM runs it"`), and `controllerId` on a non-ally is refused. `label` defaults to the NPC's name. Snapshots its stat block and its class at the campaign Tier. `mobCount` makes it a Mob (`mobStart` = `mobCount`). `visibility` defaults to `bars` (rules-flow §11.56). `profiles` (VoA p.126) and `scale` (Core p.326) are applied by `prepareThreat` before the snapshot, scaling by the Agents holding a seat (`claimedCharacterIds`). Returns `id` | S | VoA p.126, Core p.326 |
| `combatant.addCharacter` | GM | Add a campaign character as a PC combatant. Refuses one already in (`"Already in this encounter"`). Returns `id` | S | |
| `combatant.update` | GM | `ambushed` on any combatant. `controllerId` on an ally row only (null = the GM; an Agent of this campaign; re-checks the NPC's current FIGHTS AS, §11.208; the old runner's pending asks for that row are deleted). `label`, `mobCount`, `conditions`, `visibility`, `marker` on threat combatants only. `mobCount` also sets `mobStart = greatest(coalesce(mobStart, 0), mobCount)`; `null` makes it a single Threat again and nulls `mobStart` | S | p.325 |
| `combatant.adjust` | GM | Threat combatants only. Deltas on `wounds`, `shock`, `personalRuin`, floored at 0. On a Mob, `wounds` removes members (clamped `[0, mobStart]`) instead, and one hit of `shock` above the members' max Shock removes one member (a smaller hit does nothing; a Mob keeps no Shock track). Refuses Shock for a threat whose Shock is "–" | S | p.324, p.325 |
| `combatant.aware` | GM | Ambushed combatant pays 1 Glory or Ruin by side (an ally is on the Agents' side: Glory, §11.208), then `ambushed = false` | S | p.177 |
| `combatant.manifest` | GM | `{ id, power }`: sets `manifested = true`; refuses a second activation in the Round and a combatant that is out. `newRound` clears it with `acted` | S | Core p.259 |
| `combatant.remove` | GM | Delete from the active encounter. `currentId` is nulled by the FK | S | |
| `threat.save` | GM | Insert (no `slug`) or replace the `data` of one `custom_threat` row (issue #43). The client sends the stat block without `id`, `source` and `page`: the server sets them (`custom-<slug>`, `custom`, 1) and re-parses it with `Threat`. A new one's slug comes from the name (`threatSlug`, `-2` on a clash) and never changes afterwards, so a rename leaves prepared encounters and NPCs alone. The 101st is refused (`CUSTOM_THREAT_CAP`). Returns `id` and `slug` | C | |
| `threat.delete` | GM | Delete one `custom_threat` row by `slug`. Refused while a prepared encounter or a bestiary NPC names it (`'Still used by the scene "x"'` / `"Still used by the NPC x"`); a fight already holding it doesn't block it, since that combatant carries its own snapshot | C | |
| `codex.save` | GM | Insert (no `id`) or full replace (`id`) of one codex row. `data` is validated per `kind` by `CodexInput`. A name or title may be blank here, so an older nameless row can still be revealed or toggled; the editors require one before SAVE (`CodexSave`, `useFieldErrors`). Every referenced id must be in the campaign (`checkRefs()`, `"<What> not found"`): a beat's `adventureId`, `locationId`, `npcIds`, `handoutIds` and `itemIds`, an item's `locationId` and `npcId`, an NPC's `factionId`, a location's `parentId`, which can't be the place itself or a place inside it (`wouldCycle`, `"<place> can't go inside <parent>: it is already inside it"`; issue #50; a save that keeps the parent skips this, so an older loop never locks a place). A beat's `exits[].beatId` must be a beat of the same adventure (`"Exit scene not found"`). A beat's encounter `threatId`s and a bestiary NPC's `statSource.threatId` must exist (`checkThreats()`, `'Unknown threat "x"'`). A location's book hazards must name a row of `scene-presets/hazards`, at an intensity it prints (`checkHazards()`, `'Unknown hazard "x"'`), and a beat keeps only the hazard picks its location lists. An item's `wargearId` must be in the catalogue (`checkWargear()`), it may have a place or an NPC but not both (`checkHolder()`), and a given item keeps no holder, and its name, catalogue entry and Powers, until TAKE BACK finds it on the sheet; `givenTo` is server-owned, so a save leaves it alone. Handouts stamp `revealedAt` on first reveal and clear it on unreveal. A new beat gets `max(order) + 1` in its adventure, so it goes last; an update leaves `order` to `beat.reorder`. An NPC's `fightsAs` can't be turned to Ally while it follows an Agent (`"<name> follows an Agent: take it back before making it an Ally"`); saved as Ally while fielded, its fight rows go back to the GM (`controller_id` null) and its player's pending asks are deleted. `followsId` is server-owned (`npc.give` / `npc.takeBack`): a save leaves it alone. A beat keeps only the `onEntry` picks it links (`onEntryIds`), and a save can't make it `active` (`"Begin the scene to play it"`; one already active may stay so). Returns `id` | C | |
| `codex.delete` | GM | Delete one codex row by `kind` and `id` (FK effects in §7). Deleting an NPC, handout or item also `array_remove`s its id from every beat's `npcIds` / `handoutIds` / `itemIds`, and an NPC, handout or location from `onEntry`. Deleting a beat sets `beatId: null` on every exit that led to it, keeping the label | C | |
| `beat.reorder` | GM | `ids` must list every beat of the adventure exactly once. Sets `order` = index | C | |
| `codex.addPlaces` | GM | ADD FROM BOOK (issue #50): copies the book place `placeId` and every place inside it (`places/*.json`, parents first) into one insert, under `parentId` (a location of this campaign, or top level). Each copy gets the printed name, `gmNotes` = `placeNotes` (the cite, stat line, hooks and description), an empty `description` (players see it) and `revealed: false`; ids are fresh, nesting kept. `'Unknown place "x"'`; more than 60 places refused (`ponytail:`; "add the places inside it one by one"); `"Parent location not found"`. Copying twice makes two copies (rules-flow §11.98). The client sends no book text. Returns the new root's `id` | C | |
| `codex.addHulk` | GM | SPACE HULK GENERATOR (issue #50 step 8, RR1 pp.6–11): row ids of `scene-presets/space-hulk.json`. With `hulk` (`name`, `origins` 1–5, `occupants`, `objective`, `hazards`), one hidden place under `parentId` with `gmNotes` = `hulkNotes` and each hazard as a book entry on its `hazardList` (rows of the RR1 Hazards Table only, §11.102), then `rooms` inside it, each named as printed with `gmNotes` = `roomNotes`, in the order sent (a repeat is a second room). With `hulk: null`, only the rooms, inside `parentId` (§11.102). `"Pick a room, and the place it goes inside"`, `'"x" isn't on the Rooms Table'` (each table by name), `"Parent location not found"`. The client sends no book text. Returns the hulk's `id`, or the parent's | C | |
| `codex.addLoot` | GM | FROM LOOT TABLE (issue #51): a row id of `scene-presets/loot`, one catalogue id per `pick` item in order (each must match its filter at the campaign's Tier), the roll that landed and a fault row of the table's `faults`. Makes one loose item per piece (§11.113; dice counts rolled here), at most `MAX_LOOT_ITEMS` (20), each with `gmNotes` = `lootNotes` (cite, roll, printed text, fault, GM note, what to award in PARTY). Ammo and grenade entries aren't made: they join the award line. `'Unknown loot row "x"'`, `"Pick N catalogue items for <row>"`, `"<row> makes no item: award it in PARTY"`. Returns the first item's `id` | C | |
| `codex.addRelic` | GM | HOLY RELIC CREATOR (issue #51 step 8, RR2 pp.12–19): row ids of `scene-presets/relic-creator.json` (`form`, `owner`, `anointment`, `power` from the Form's kind's table, `oddity`, `enemy` only when the Power names one) and the catalogue `wargearId` the Form became (must match its `pick` at the campaign's Tier). One loose item named `name` or "Relic <entry>", `gmNotes` = `relicNotes`, and the Power's `mods` when the entry is a weapon (§11.116). `'"x" isn't on the <table>'`, `"<power> names no enemy"`, `"<entry> isn't a <form>"`. Returns its `id` | C | |
| `beat.startEncounter` | GM | Validate the beat's `encounter` entries, start a new encounter, add every active Agent (`claimedCharacterIds`), then each entry (`asMob && count > 1` → one Mob row, else `count` rows labelled `Name 1..n`). Then begins the beat as `beat.begin` does. Returns the encounter `id` | S C | |
| `beat.begin` | GM | `beginBeat`: the beat (in the campaign, `"Scene not found"`) becomes the one `active` scene and the scene that was active goes to `leave` (`done`, or `planned` for the client's UNDO); a beat already active is left alone. With `reveal` (default), its `onEntry` place, NPCs and handouts that were hidden get `revealed` (a handout's `revealedAt` keeps its first stamp). Returns `id` and `revealed`, the ids it showed, so UNDO can seal exactly those | C | |

Notes:

- Every encounter action except `encounter.start`, `encounter.end` and `beat.startEncounter` needs an active encounter
  (`"No active encounter"`), and finds combatants only within it.
- `codex.save` with an `id` is a **full replace**. `CodexInput` fills defaults, so an omitted field reverts to its default.
  Clients send the whole row. `beat.order` isn't in `CodexInput` and so survives saves.
- Delta fields are ints in `[-100, 100]`. Other limits are in the zod schemas.

## 7. Database schema

Postgres, `snake_case` columns (`casing: "snake_case"` in both `drizzle.config.ts` and the client). Ids are `uuid`,
`defaultRandom()`, except `app_user.id`, a `text`: an old user keeps the Clerk `user_…` id from before InconsisID, a new one gets a uuid. Timestamps are `timestamptz`. The only unique
constraints beyond primary keys are `invite.code_hash` and `membership (campaign_id, user_id)`.
Campaign-owned rows share `owned()` from `campaign.schema.ts` (`id`, `campaign_id` → campaign **cascade**, `created_at`).
`campaign.delete` removes a campaign and the cascades take everything it owns.

| Table (file) | Purpose | Key columns | FKs (on delete) |
|---|---|---|---|
| `campaign` (`campaign.schema.ts`) | The root. Party Glory and GM Ruin live here | `name`, `tier`, `glory`, `ruin`, `framework`, `patron`, `next_session_at` and `next_session_place` (issue #197), `archived_at` | none |
| `session` (`campaign.schema.ts`) | Play sessions and recaps | `number`, `title` (the GM's name for it, `""` for none, issue #175), `started_at`, `ended_at` (null = in progress), `recap`, `notes` (the GM's own, issue #195), `xp` | campaign cascade |
| `access_token` (`auth.schema.ts`) | Guest tokens | `token_hash` (PK, SHA-256 hex), `role` (always `player` now), `character_id`, `revoked_at` | campaign cascade. character cascade |
| `app_user` (`auth.schema.ts`) | Users who have signed in or been let in | `id` (a Clerk `user_…` id for an old user, else a uuid), `name` (refreshed from InconsisID at each sign-in) and `role` (`creator`, `admin` or null; copied from Clerk and set by nothing now, so a new user has none until InconsisID#58), `last_seen_at` (rewritten at most hourly), `updated_at` | none |
| `identity_link`, `pending_identity`, `api_session`, `oidc_tx`, `logout_jti` (`session.schema.ts`) | Signing in through InconsisID (§3.4): which account is which user, accounts waiting for an admin, the api's own sessions, a sign-in in flight, logout tokens already acted on | `identity_link`: `iss`, `sub`, `user_id`. `pending_identity`: `iss`, `sub`, `name`, `last_seen_at`. `api_session`: `token_hash` (PK), `user_id`, `op_sid`, `last_seen_at`, `expires_at`. `oidc_tx`: `handle_hash` (PK), `transaction`, `return_to`. `logout_jti`: `jti`, `exp` | `identity_link` and `api_session`: app_user cascade |
| `admin_event` (`admin.schema.ts`) | What an admin did at a table | `actor_user_id`, `action`, `campaign_id`, `campaign_name` (copied), `target_user_id`, `detail`, `created_at` | none, so the log survives the game or user it names |
| `membership` (`auth.schema.ts`) | A signed-in user's seat at one table | `user_id`, `role`, `character_id` | campaign cascade. app_user cascade. character **set null** |
| `invite` (`auth.schema.ts`) | Invite links | `code_hash`, `mode`, `character_id`, `allow_guests`, `expires_at`, `max_uses` (null = until it expires), `uses`, `revoked_at` | campaign cascade. character cascade |
| `custom_threat` (`threat.schema.ts`) | A stat block the GM wrote or cloned for this campaign (issue #43) | `slug` (unique per campaign, made once from the name), `data` (a whole `Threat`, id `custom-<slug>`, source `custom`) | campaign cascade |
| `library_character` (`library.schema.ts`) | A character a signed-in user owns outside any campaign (§3.1) | `owner_user_id`, `name`, `build` (null until finished), `draft`, `homebrew`, `detail`, `updated_at`; indexed on the owner | app_user cascade |
| `character` (`character.schema.ts`) | Player characters | `name`, `wounds` (taken, not remaining), `shock`, `wrath`, `traumatic`, `xp`, `xp_spent` (what advancement has spent, from `resolveBuild`), `xp_at_ascension` (the `xp` at the last Ascension, so "100 XP in this Tier" is `xp − xp_at_ascension`), `ascension_package_waived` (Core p.148 step 2), `conditions text[]` | campaign cascade |
| `encounter` (`encounter.schema.ts`) | A fight. At most one `active` per campaign, enforced in code, not by a constraint. Ended ones stay as inactive rows | `active`, `round`, `current_id`, `last_side`, `seized_side` | campaign cascade. `current_id` → combatant **set null** |
| `combatant` (`encounter.schema.ts`) | One PC or threat (or Mob) in an encounter | `order` (display only), `acted`, `ambushed`, `kind`. PC: `character_id`. Threat: `threat_id` (text, no FK: static data), `threat_class`, `label`, `marker`, `mob_count`, `mob_start`, `personal_ruin`, `wounds`, `shock`, `conditions`, `visibility` (`hidden` / `bars` / `stats`, default `bars`), `ally` (Agents' side, §11.208), `controller_id` (the Agent whose player runs an ally, null = GM), `npc_id` (the Codex NPC behind it) | encounter cascade. character cascade. `controller_id` → character and `npc_id` → npc **set null** |
| `faction` (`codex.schema.ts`) | Factions | `name`, `keywords text[]`, `stance`, `notes`, `secrets` | campaign cascade |
| `adventure` | Adventures | `title`, `premise`, `status` | campaign cascade |
| `beat` | Scenes of an adventure | `adventure_id`, `order`, `title`, `type`, `status`, `read_aloud`, `gm_notes`, `outcome`, `location_id`, `npc_ids uuid[]`, `handout_ids uuid[]`, `item_ids uuid[]` | campaign cascade. adventure **cascade**. location **set null**. The id arrays have no FK |
| `location` | Places, nestable | `parent_id`, `name`, `description`, `gm_notes`, `hazards`, `hazard_list`, `revealed`, `image_id`, `image_revealed` | campaign cascade. `parent_id` → location **set null**. `image_id` → codex_image **set null** |
| `npc` | NPCs | `faction_id`, `name`, `role`, `description`, `gm_notes`, `secrets`, `attitude`, `fights_as` (`follower` / `ally` / `threat`, default `threat`, §11.208), `follows_id`, `revealed`, `image_id`, `image_revealed` | campaign cascade. faction **set null**. `follows_id` → character **set null**. `image_id` → codex_image **set null** |
| `handout` | Player handouts | `title`, `body`, `style` (default `plain`, issue #204), `header`, `revealed`, `revealed_at`, `audience uuid[]`, `image_id`, `image_revealed` | campaign cascade. `image_id` → codex_image **set null** |
| `codex_image` (`codex/image.schema.ts`) | A GM-uploaded picture (issue #199) | `mime` (`image/webp` or `image/jpeg`), `bytes bytea` | campaign cascade |
| `item` | What the Agents can find (issue #51) | `name`, `wargear_id`, `description`, `gm_notes`, `location_id`, `npc_id`, `mods jsonb`, `given_to` | campaign cascade. location, NPC and character **set null** |

Text-set columns (`role`, `side`, `kind`, `marker`, `threat_class`, `stance`, `status`, `type`, `attitude`) are `text` typed
with `.$type<>` from the shared `z.enum`s.

### jsonb columns

| Column | Holds (zod, `@wg/shared`) | Validated |
|---|---|---|
| `character.stats` | `CharacterStats` | On write by the action schema. On read, `loadState` parses it and fills defaults, so `{}` is a valid stored value |
| `character.overrides` | `Overrides` | Same as `stats` |
| `character.dod_raw` | nothing: no code reads or writes it. The Doctors of Doom import it was for is replaced by the planned character builder, so the column can go in a later migration | none |
| `combatant.stat_snapshot` | `Threat`, copied at add time so a data fix doesn't change a running fight | Parsed at startup by `@wg/data`, and cast on read |
| `beat.encounter` | `EncounterEntry[]`, at most `MAX_ENCOUNTER_ROWS` rows once expanded | On write by `CodexInput.beat`. Re-parsed by `beat.startEncounter`, and cast in `loadCodex` |
| `npc.stat_source` | `StatSource` | On write by `CodexInput.npc`, cast in `loadCodex` |
| `beat.exits` | `BeatExit[]`, at most `MAX_EXITS` | On write by `CodexInput.beat`, cast in `loadCodex` |
| `beat.tests` | `BeatTest[]`, at most 12; the kind decides which of Skill, Attribute and DN are set | On write by `CodexInput.beat`, cast in `loadCodex` |
| `beat.ruin`, `beat.glory` | `PoolEntry[]`, at most `MAX_POOL_LINES` | On write by `CodexInput.beat`, cast in `loadCodex` |
| `beat.spends` | `PoolSpend[]`, at most `MAX_POOL_LINES`; each names its pool and cost | On write by `CodexInput.beat`, cast in `loadCodex` |
| `location.hazard_list` | `LocationHazard[]`, at most `MAX_HAZARDS`: a book row by `hazardId` (and the intensity picked) or the GM's own (issue #49) | On write by `CodexInput.location` and `checkHazards`, cast in `loadCodex` |
| `beat.hazards` | `BeatHazard[]`, at most `MAX_HAZARDS`: the scene's picks of its location's hazards by entry id, each with `spotted` | On write by `CodexInput.beat`; `codex.save` and import drop a pick its location doesn't list, or a repeated one. A place that loses a hazard leaves its scenes' picks until each is saved again; PREP shows only the ones still listed |

The id arrays have no FK, so `codex.delete` of an NPC, handout or item clears its id from `beat.npc_ids` / `beat.handout_ids` / `beat.item_ids` itself, and `codex.delete` of a beat clears it from `beat.exits`.

## 8. Snapshots (`table/table.state.ts`)

Both loaders read with the top-level `db` after the commit. `loadState` also takes an optional `conn: Db`, so the turn actions can read the live state inside their own transaction (`liveTable()` in `encounter.actions.ts`) and apply the shared `isOut` / `canAct` / `sideUpNext` / `canSeize`.

**`loadState(campaignId, conn = db): LiveState | null`**, where null means no such campaign:

- `campaign`: `id`, `name`, `tier`, `glory`, `ruin`, `framework`, `patron`.
- `access`: `members` (each `membership` joined to `app_user` for the name, by `created_at`) and `invites` (live ones
  only: not revoked, not expired, uses left). No code or hash is ever included.
- `characters`, by `created_at`: counters, `conditions`, and `stats` / `overrides` parsed through their zod schemas.
- `encounter`: the active one or null, with `round`, `currentId`, `lastSide`, `seizedSide` and `combatants` by `order`.
  - PC → `{ id, kind, characterId, acted, ambushed }`.
  - Threat → the combatant row plus `maxWounds` / `maxShock` from the snapshot, `label` (falling back to the snapshot name)
    and `stats` = the full snapshot.

**`loadCodex(campaignId): Codex`:** six queries in parallel, then beats for the campaign's adventures, nested under each
adventure and sorted by `order`, then `created_at`. `campaignId` and `createdAt` are stripped. Dates are ISO strings. Sessions
are by `number`.

### Player redaction (`packages/shared`)

| Function | Hides from players | Keeps |
|---|---|---|
| `toPlayerView` (`state.ts`) | `access.invites` → `[]`. `encounter.upNext` ← `sideUpNext` of the full state; `currentId` → `UNSEEN_ID` while a hidden threat acts. Threat combatants with `visibility: "hidden"` are dropped; with `"bars"`: `stats` → null, `threatId` → `""`, `personalRuin` → 0 (never for an ally: its full stat block always goes, §11.208). `npcId` → null on every Threat row that is not an ally: a phone needs it only on an ally. Every other character's `objectives` → `[]` | Everything else, including `access.members`, threat label, class, Wounds, Shock, `maxWounds` / `maxShock`, conditions, and every character's full sheet |
| `toPlayerCodex` (`codex.ts`) | All factions. Adventures not `shown` (issue #196); a shown one's `premise` (→ `""`) and `beats` (→ `[]`). Every item not given to the viewer's Agent; a given one's `gmNotes` (→ `""`), `locationId` and `npcId` (→ null) (§11.166). Unrevealed locations and handouts, and NPCs not given to an Agent. Location `gmNotes`, `hazards`, `hazardList` (→ `[]`). NPC `gmNotes`, `secrets`, `statSource` (→ `{ kind: "none" }`), `factionId` (→ null), `fightsAs` (→ `threat`, never the real category). An NPC given to an Agent (`followsId`) is sent to every phone even unrevealed (the FOLLOWS line), but its `followerStats` (the stat block) only to the Agent it follows; every other seat and the table screen get null (§11.208). A location's `parentId` (→ null) unless the parent is revealed. A handout whose `audience` is set and excludes the viewer; `audience` → the viewer's own id only. A picture not yet shown (`imageRevealed` false): `imageId` → null, which is what the image route checks | Revealed locations, NPCs and handouts otherwise whole. All sessions with recaps, each session's GM `notes` → `""` (issue #195) |

Both take the viewer's `characterId`; the gateway emits one view per character. A new field is visible to players unless one of these functions drops it. Decide when you add it.

## 9. Concurrency and counters

- One action = one transaction. Handlers only write through `tx`.
- Counters change by **delta in SQL**, so two phones tapping `+1 Wound` at once both land. A read-modify-write in app
  code would let the last write win and would also break the "retap after commit" guarantee (§4).
  - `bump(col, d)` (`core/sql.ts`) → `greatest(0, col + d)`. It returns `undefined` for an absent delta, which Drizzle's
    `.set()` skips.
  - `pool.adjust` → `least(poolMax, bump(...))`. The cap is recomputed from the character count on each action.
  - Mob damage → `least(mobStart, greatest(0, mob_count - loss))`, where `loss` = Wounds, plus 1 for a hit of Shock over max.
  - Spending Glory or Ruin (`spend` in `encounter.actions.ts`) → `col - 1 … WHERE col > 0`. Zero rows updated means
    `"No Glory to spend"` / `"No Ruin to spend"`.
  - `session.end` → `xp = xp + n`.
- Absolute sets are used only where the rules reset a value (`session.start`, `character.respite`). `character.adjust`
  reads the row first to know whether the character is Dying; the per-campaign queue (§4) keeps that safe.
- Check-then-act logic (turn order, "already acted", beat reorder) relies on the per-campaign queue (§4).

## 10. Access (`auth/`)

Signed-in users hold a seat through `membership` (gm or player, plus a character). Guests hold a per-character player
token in `access_token`. The admin key is for scripts only. There are no GM tokens: the GM is always a member.

### Sessions (`auth.service.ts`, `@wg/auth/api`, `packages/auth/src/api.ts`)

How a person signs in is §3.4. Once they have, the api trusts only its own session:

- **Where the token comes from:** `sessionTokenOf` takes `bearerOf(Authorization)` first (server-side Next forwards the
  cookie as a Bearer), else the `__Host-wg_session` cookie. `@wg/auth/api` holds the cookie names, `AuthUser` and
  `bearerOf`, and has no dependencies.
- **Look-up:** `signedInUser()` joins `api_session` to `app_user` on `sha256(token)`, and accepts it before `expires_at`
  and within 30 days of `last_seen_at`. No row, or a token that isn't shaped like a `newSecret()`, is signed out. There is
  no network call. It rewrites the `last_seen_at` stamps (session and user) at most hourly, because the library builder
  autosaves every couple of seconds.
- **Claims:** there are none to read. The name is `app_user.name`, kept fresh at sign-in. `creator` is `app_user.role` of
  `"creator"` or `"admin"` (an admin is also a creator), and `admin` is `"admin"`. InconsisID gives every account
  `creator`, so the api doesn't take roles from it until InconsisID#58 lets an app grant its own: the role stays what it
  was, copied from Clerk, and nothing edits it in the app.
- **Ending:** logout and the back-channel logout delete `api_session` rows, and `TableGateway.endSessions(hashes)`
  disconnects the sockets that remember those hashes. A sign-in from a browser that already holds a session ends the old
  one first.
- **Test tokens:** with `AUTH_TEST_SECRET` set, `test.<secret>.<userId>.<creator|member|admin>` is accepted with no
  session behind it, and `signedInUser` makes its `app_user` row on the spot. `testSessionToken({ secret, userId, role })`
  builds one. It's for the smoke test only, and the api refuses to start if it's set with `NODE_ENV=production`.

### Admins

A user whose `app_user.role` is `"admin"` (several are fine) is also a creator. Nothing in the app sets a role, so
the admin is one that came across from Clerk, or is set in SQL.
`resolveCtx` lets a membership win; with none, an admin gets `{ role: "gm", characterId: null, userId, admin: true }`
at any game that exists, so every GM-only route and socket works for them without a seat, and PARTY never lists them.
`Me` and `Lobby` carry `admin`. Nothing admin-only goes into `LiveState` or `Codex`.

### Invites (`invite.service.ts`, `access.actions.ts`)

- **Create:** `invite.create` stores `sha256(code)` of a `newSecret()` and returns the code once. The web app makes two
  kinds: a **room QR** (`mode: "room"`, 168 h, unlimited uses, guests allowed) and a **per-character link**
  (`mode: "character"`, 168 h, one use).
- **Live** means not revoked, not expired, and `uses < max_uses` (or no limit). Anything else refuses with "This invite
  has expired or was already used. Ask your GM for a new one".
- **Accept** (`acceptInvite`, inside `TableGateway.mutate`): a guest needs `allowGuests`; otherwise the caller must be
  signed in. A signed-in member is already seated, so nothing is used up. Then the character is the invited one, an
  open one the player picked, or a new one by `newCharacterName` (room invites). "Open" means no member plays it and no
  live guest token points at it; a taken one refuses with "That character is already taken". `uses` goes up by one,
  then a member gets a `membership` row (`player`), or a guest gets a new guest token and the `wg_token` cookie.
- **End:** `invite.revoke` ends a link; seats already taken stay. `member.remove` deletes a seat and kicks the user.

### Guest tokens (`auth.service.ts`)

- **Issue:** `issueToken(tx, { campaignId, characterId })` → `randomBytes(24)` as base64url (32 chars), role `player`.
  They come from `token.issue` (the GUEST QR) and from a guest accepting an invite. The plaintext is returned once.
- **Store:** only `sha256(token)` hex, in `access_token.token_hash`.
- **Resolve:** `resolveGuest` matches the hash with `revoked_at IS NULL` and returns `Ctx` with `userId: null`.
- **Revoke:** `token.revoke` sets `revoked_at` on every live guest token of that character. `character.delete` removes
  them by cascade. Both kick the guest's live sockets. A reconnect then fails with `unauthorized`, and `/api/join`
  returns `401`.
- **Cookie** (set by `POST /api/join` and a guest invite accept): `wg_token`, `httpOnly`, `sameSite: "lax"`, `secure`
  only when `COOKIE_SECURE === "true"`, `maxAge` 365 days, `path: "/"`. The web `/join/<token>` route forwards the
  `Set-Cookie` ([frontend.md](frontend.md)).

### Migration `0001`

`drizzle/0001_curly_network.sql` is additive: it creates `app_user`, `membership` and `invite`. Old GM tokens are still
rows in `access_token`, but nothing resolves a GM token any more, so they open nothing.

## 11. Scripts (`apps/api/scripts/`)

It runs against a **running api**, not the DB. Run it from `apps/api` so Bun loads `.env`. There's no
`create-campaign` script any more: creators start empty games in the lobby.

| Script | Does | Env | Output |
|---|---|---|---|
| `bun run seed <pack> --owner <user id>` | `loadPack(pack)` (zod-parsed, [data.md](data.md)). `POST /api/campaigns` with the admin key and `ownerUserId`, which seats that user (an `app_user.id`, from the `/admin` users list or the DB) as GM. Connects a socket with `auth: { adminKey, campaignId }`, then sends normal actions in order: `campaign.update` (framework, patron), factions, locations (parent refs), NPCs (faction refs), handouts, items (place and NPC refs), adventures with their beats (location, NPC, handout and item refs), `character.create` per pack character. Pack `key`s map to returned ids | `ADMIN_KEY`, `API_URL` (else `http://localhost:$PORT`, PORT default 4000), `WEB_ORIGIN` (the first entry) for the link | A count summary and `<WEB_ORIGIN>/c/<campaignId>`. Without `--owner` it refuses to run. The first failed action throws with its error. No guest tokens or invites are issued |

Because seeding goes through the socket, it gets the same validation, scoping and broadcasts as live play.

## 12. Testing

`apps/api/test/smoke.test.ts`: end-to-end over HTTP and Socket.IO against a running api and Postgres (`node:test` run by
`bun test`). Each run creates fresh campaigns ("Smoke", "Edge" and "Elsewhere" for the edge cases, "Invites", "Builder",
"Import"…) and leaves them in the DB. Library rows outlive a run the way a campaign doesn't, so the library tests make a
fresh user id per run instead.

The api must run with `AUTH_TEST_SECRET` set (dev only), and the test must see the same value: it signs in as
users with test tokens (`test.<secret>.<userId>.<creator|member|admin>`, §10), sent as `Bearer` headers and socket
`sessionToken`s. No InconsisID server is involved, so the sign-in flow itself (§3.4) isn't in the smoke test.

```bash
bun run dev:db && bun run dev:api   # in another shell
bun run test:smoke                  # needs ADMIN_KEY and AUTH_TEST_SECRET (from apps/api/.env); API_URL / PORT optional
```

It covers:

- **REST:** creating a game is `401` signed out, `403` without the creator role, `201` for a creator. `/join` sets the
  HttpOnly cookie and returns the guest's `campaignId`, and a bad token is `401`. `/api/campaigns/:id/threats` is `200`
  for the GM, `403` for a guest player and `401` for someone with no seat. A malformed `wg_token` or `__session` cookie
  gives `401` on `/api/guest` and `/api/lobby` and `unauthorized` on the socket, without crashing the api.
- **Admin socket:** `auth: { adminKey, campaignId }` opens the table as the seed script does.
- **Redaction:** hidden threats not sent, threat stats withheld until `visibility: "stats"`, `maxWounds` visible, and the player codex shows revealed NPCs only,
  without `gmNotes`.
- **Mobs:** Wounds remove members, healing is capped at `mobStart`.
- **Player permissions:** own `character.adjust` passes and clamps at 0. Glory is allowed, Ruin is `"GM only"`,
  `combatant.remove` is `"GM only"`, another character is `"Not your character"`, and an invalid payload is refused.
- **Turns:** the suggested order and JUST GO, "Already acted", Seize refusal and cost, GM Seize at Round start, the
  Round waiting for the GM's `encounter.newRound`.
- **Ambush:** blocked in Round 1, then `combatant.aware`.
- **Sessions:** `session.start` resets and `session.end` awards XP.
- **Pools:** caps, asserted against `poolMax`.
- **Revoke:** `token.revoke` kicks the guest socket and kills the link.
- **Accounts** (fourth test): a room invite's preview, claim refused signed out, claimed by a member, "already taken"
  for a second claim, a guest claim with a new character and the guest cookie opening the table. A member plays only
  their own character and can't create invites, and players see no invites. A character invite refuses a guest when
  accounts-only and is used up after one claim. The lobby's `canCreate`, `mine` and `running` (a card, not a seat).
  `invite.revoke` ends the link, `member.remove` kicks the member, and the GM can't remove themselves.
- **Rules edge cases** (third test):
  - `campaign.update`, `character.update` and `character.delete`.
  - Dying: falling Prone, a Wound becoming a Traumatic Injury, healing ending Dying.
  - Respite refused while Dying and while Dead.
  - A duplicate `combatant.addCharacter` is refused.
  - `turn.start` refused for a Dead Agent and a Slain Troop, and the Round doesn't wait on them.
  - A no-need Seize is refused.
  - `encounter.newRound`, `combatant.remove` and `encounter.end`.
  - Mob size set by hand (`mobStart` follows), and Mob Shock above and below max.
  - Players get no `threatId` or `personalRuin` for a bars-only Threat, none of a hidden one, and no NPC `factionId`.
  - Codex reference checks: another campaign's faction, an unknown threat.
  - `beat.reorder`, NPC delete clearing beats' `npcIds`, and `beat.startEncounter`.

- **The character library** (§3.1): `/library`, `/creation` and `/rules` are `401` signed out and for a guest cookie.
  The catalogue's `ETag` gives a `304`, and `?homebrew=1` brings the homebrew books in. CRUD as the owner, a `404` on
  every verb for another user, a build refused in the builder's words, `gm` cleared on the way in, `LIBRARY_CAP`
  enforced and freed by a delete, and the lobby carrying the same characters.
- **Import** (§3.1): a library build saved into a Tier 4 campaign through plain `character.build`, the campaign copy
  unchanged by later library edits, and a Tier 2 campaign refusing it ("This campaign is Tier 2; build for Tier 2").

Pure rules functions are unit-tested in `packages/shared` (`bun run test`), see [game-logic.md](game-logic.md).

## 13. How-to

### Add an action

Worked example: a hypothetical `character.clearConditions` that a player may send for their own character (today
Conditions are GM only, §11.57; the example only shows the steps).

1. **Schema.** In `packages/shared/src/actions.ts`, add a member to the discriminated union:
   ```ts
   z.object({ type: z.literal("character.clearConditions"), id }),
   ```
2. **Handler.** In the owning feature's `*.actions.ts`, add a case. `CharacterAction` already matches `character.*`.
   Scope to `ctx.campaignId` and `fail()` if nothing matched:
   ```ts
   case "character.clearConditions": {
     const r = await tx.update(character).set({ conditions: [] }).where(inCampaign(a.id)).returning({ id: character.id });
     return r.length ? { ok: true } : fail("Character not found");
   }
   ```
3. **Dispatch.** Add the `case` to the character group in `applyAction` (`table/table.dispatch.ts`). A missing case is a
   type error.
4. **`touches()`.** Only needed if the action changes codex tables. This one changes `state`, which is the default.
5. **Players.** Add the type to `PLAYER_ACTIONS` and extend the ownership check in `authorize()` (the
   `a.id !== ctx.characterId` line). Skip this for GM-only actions.

Then add a success and a refusal assertion to `smoke.test.ts` (required by the style guide), and add a page cite if it's a
rule. A new counter is a delta through `bump`, never an absolute value. If the action should kick sockets, extend `kicks()`.

### Add a table or column

1. Edit (or create) `src/<feature>/<feature>.schema.ts`. A new file must match `*.schema.ts` and be spread into
   `schema` in `core/db.ts`. Use `owned()` for campaign-owned rows, `.$type<>()` from a shared `z.enum` for closed sets,
   and `$type<>` for jsonb with a zod schema that parses it on read.
2. `cd apps/api && bun run db:generate` writes a migration to `apps/api/drizzle/`. Restart the api, and `runMigrations`
   applies it on boot.
3. **Pre-release shortcut** (only while there's no real campaign data): delete `apps/api/drizzle/`, run `db:generate`
   to regenerate the migrations, then `docker compose down -v` (this wipes the DB volume) and `bun run dev:db`.
   Once real data exists, always add migrations and never rewrite them.
4. If players see it: add it to `loadState` / `loadCodex` and the shared `LiveState` / `Codex` types, and decide its
   redaction in `toPlayerView` / `toPlayerCodex`. If it's editable codex data: add it to `CodexInput`.

### Add a REST endpoint

REST is for things that can't be socket actions: setup, login, GM-only reads. **Game mutations are actions** (the one
mutation path).

1. Add a method to `CampaignController`, or add a new `@Controller()` to `AppModule.controllers`. The `api` prefix is
   global. The Next rewrites already forward `/api/*`.
2. Parse the body with a zod schema. `parse()` in `campaign.controller.ts` turns a failure into a `400`.
3. Resolve the caller with `resolveCtx({ campaignId, headers: headersOf(req) })` for a table route (`401` if null), or
   `signedInUser(headersOf(req))` for a route outside any table. Check `ctx.role` and throw `ForbiddenException` for the
   wrong role. `parse`, `headersOf` and `refusing` are module-private, so move them to `auth/` if a second controller
   needs them. If the route changes who's at a table, run it through `TableGateway.mutate` so it's queued and
   broadcast.
4. Put the logic in a `*.service.ts` function with no Nest imports, scoped to `ctx.campaignId`.
5. Never return book content or GM-only data to a player role.

## 14. Environment (`apps/api/.env.example`)

Bun loads `apps/api/.env` automatically.

| Var | Example | Effect |
|---|---|---|
| `DATABASE_URL` | `postgres://wg:wg@localhost:5434/wg` | Postgres connection. Required: `core/db.ts` throws at import if it's unset. Port 5434 matches `docker-compose.yml` |
| `ADMIN_KEY` | `change-me` | Script-only secret: `POST /api/campaigns` with `x-admin-key` (and `ownerUserId`), and a socket with `auth: { adminKey, campaignId }`. If unset, only creators can create campaigns. Read by the seed script and the smoke test |
| `WEB_ORIGIN` | `http://localhost:3000` | Comma-separated web origins: list localhost and the LAN address. Socket.IO CORS origins (CORS is disabled if unset). The seed script prints its first entry |
| `IDP_SIGN_IN` | empty | `1` turns on sign-in through InconsisID (§3.4). Without it only guests (and, in dev, test tokens) get in. With it, the four `IDP_*` below must be set or the api refuses to boot |
| `IDP_ISSUER` | `http://localhost:4100` | The provider, `https://auth.inconsistable.app` in production |
| `IDP_CLIENT_ID` | `auspex-dev` | This app's client id at the provider (`auspex` in production) |
| `IDP_REDIRECT_URI` | `http://localhost:3000/api/auth/callback` | Must be `<web origin>/api/auth/callback`: its origin is the one `POST /api/auth/login` accepts, and the post-logout address is that origin's `/` |
| `IDP_CLIENT_JWK_FILE` | (path) | A file holding the client's private ES256 JWK, for `private_key_jwt`. In production a Docker secret mounted at `/run/secrets/idp_client_jwk` |
| `IDP_DEV_HTTP` | empty | `1` allows plain `http` for the issuer and redirect URI, on localhost only and never in production (`__Host-` cookies need https elsewhere) |
| `AUTH_TEST_SECRET` | empty | **Dev/test only.** Enables the smoke test's fake session tokens. The api refuses to start with it when `NODE_ENV=production` |
| `COOKIE_SECURE` | `false` | `"true"` adds `Secure` to the guest cookie. Set it behind HTTPS |
| `PORT` | `4000` | Listen port (default 4000). The scripts and test use it to find the api when `API_URL` is unset |

`API_URL` isn't in the example. Only the scripts and the smoke test read it, to target a non-local api.
