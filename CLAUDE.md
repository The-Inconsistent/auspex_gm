# Auspex: Wrath & Glory table companion

A companion app for **in-person** games of *Warhammer 40,000: Wrath & Glory* (Cubicle 7). The group plays with
real miniatures and terrain, so there are **no maps, dice or chat**. (One exception: the GM may let the app roll on a book
table, such as a travel event in prep or a Mutation table after a failed Mutation Test; Tests stay physical dice,
`packages/shared/src/roll-table.ts`.) The app covers:

- **GM (tablet):** live combat tracker, campaign prep (adventures → scenes; the UI says SCENE, code keeps `beat`), codex (NPCs, locations, handouts,
  factions), party and session management.
- **Players (phones):** live play sheet, the fight as the GM allows them to see it, handouts, known NPCs and
  locations, session recaps.

Everything syncs live. UI style is the "Imperial Manuscript", after the books' print design: a cold grey page, crimson ink and charcoal
iron (Cinzel + Crimson Pro; IBM Plex Mono only for in-world print-outs and the player phone's dataslate readouts), with a night "vigil" theme (`docs/frontend.md` §7).

## Rules come from the books, never from memory

This app encodes game rules. **Do not invent rules.** Every rule in code cites its printed page
(`// p.177`, `Core p.324`, `VoA p.43`, `TA p.8`, `D&H p.114`). Where a book is ambiguous, the house decision is written down
in `docs/rules-flow.md` §11. Add new ones there, not silently in code.

- **Specs:** (index: `docs/README.md`; code-level docs: `architecture`, `backend`, `frontend`, `game-logic`, `data`,
  `development`, `deploy`)
  - `docs/rules-flow.md`: game flow (session, pools, combat state machine, damage, conditions, traits).
  - `docs/campaign-model.md`: the campaign and codex model.
- **Books** are the PDFs in `books/`, gitignored. Page offsets:
  - Core rulebook: PDF page = printed + 1.
  - Vow of Absolution, Threat Assessment, Gutshiva's Kommandos: PDF page = printed.
  - Threat Assessment: Daemons & Heretics (`daemons-and-heretics`, cite D&H): PDF page = printed. It's image-only (no text layer), so read it
    from page renders. Its creation content, relics, Sonic Weapon trait and threats (`dh-*`) are in.
  - Forsaken System Player's Guide, Aeldari: Inheritance of Embers: PDF page = printed. Apocrypha (homebrew): PDF = printed + 3.
    Legacy of the Necrontyr (homebrew): no printed pages, cite PDF pages. Church of Steel (CoS), Redacted Records (RR1),
    Redacted Records 2 (RR2), Darktide, Litanies of the Lost, Wretches of the Writ, Bloody Gates (BG), Affliction
    Ascendant (AA): PDF page = printed. Full table: `docs/data.md` §3.
- **Reading the PDFs:**
  - Text: use `pdftotext -f N -l N "<pdf>" -` and filter the watermark with `grep -v "Order #"`.
  - Stat blocks and tables garble in text, so verify them against a page image. The Read tool refuses PDFs over
    100 MB; render with `pdftoppm -f N -l N -r 110 -png "<pdf>" <scratch>/p` and Read the PNG.
  - Split large reading jobs across subagents, one book section each.
- **Copyright:** the book PDFs and the stat-block and rules text in `packages/data` are copyrighted. Keep the
  repo private and never serve book content to anyone without an account (`/api/campaigns/:id/threats`, `/wargear`,
  `/scene-presets`, `/frameworks`, `/faction-presets`, `/npc-presets`, `/flavour` and `/places` are GM-only, and the seatless `/api/frameworks` for NEW CAMPAIGN needs the creator role; `/rules` and `/creation` need any seat, and a rules entry flagged `gm` goes to the GM's seat only; their seatless twins `/api/rules` and `/api/creation`, for the
  character library, need a signed-in user, and so does the Ability and Talent text an invite's preview keeps for
  a signed-in visitor (a guest gets names and cites). That gate holds only because sign-in is **invite-only**:
  InconsisID has open sign-up, so an account becomes an Auspex user only by signing in from a live invite or being let
  in on /admin (`linkIdentity`, `apps/api/src/auth/sign-in.service.ts`; issue #361). Never let an unlinked account in
  without a membership check on those two).
  Book pages reach seated players only live: the GM's tablet renders the one tapped page from the GM's own PDF, and
  the api relays it without storing anything (`book:*` socket events, `docs/architecture.md`). Printed cards follow the
  screen's gates: only `GmApp` mounts the print dialog, and the GM's own browser builds the PDF from what it already
  holds; nothing is uploaded or stored (`docs/frontend.md` §5.1). The character-sheet export also mounts outside it, on
  the player's DOSSIER and the builder's REVIEW (and in GM PARTY's SHEET): it prints only what that seat already sees,
  in its own browser. `apps/web/public/sheet/` is artwork cut from Cubicle 7's free official character sheet, which
  the publisher offers for anyone to print; the user confirmed its use (November 2026), and it holds no rules text.
  **One exception:** faction Keyword text (the Keyword entries in `packages/data/creation/keywords`, which the
  publisher also prints on its website) may be shown in full to anyone, the JOIN page's guests included: the
  publisher approved it (October 2026). It reaches the browser only through `@wg/data/keyword-texts`; nothing else in
  `packages/data` is bundled into the web app.

## Stack

**Bun** is the package manager, runtime and test runner. Don't use npm or pnpm. **Turborepo** (`turbo.json`) runs
the multi-package tasks (`bun run dev`, `bun run build`); it needs the root `packageManager` field (`bun@…`) to
find the Bun workspaces. `typecheck`, `test` and `validate` stay plain root scripts.

| Part | Tech |
|---|---|
| `apps/web` | Next.js 16 (App Router), React 19, socket.io-client, `qrcode`, `lucide-react`, `@react-pdf/renderer` (printed cards, loaded on first use) |
| `apps/api` | NestJS 12 on Bun, run from source with no build step (Bun handles decorators). Socket.IO gateway, Drizzle ORM, Postgres 17 |
| `packages/shared` | zod 4 schemas and pure rules functions, imported as TypeScript source by web and api |
| `packages/auth` | `@wg/auth/api`: the session and sign-in cookie names, `AuthUser`, the smoke test's tokens; no dependencies. The api signs in through InconsisID with the private SDK `@the-inconsistent/inconsisid` (GitHub Packages, root `.npmrc`, `NODE_AUTH_TOKEN` with `read:packages`) |
| `packages/data` | threat stat blocks (`threats/*.json`), the Wargear catalogue (`wargear/*.json`, Core pp.211–247, VoA pp.59–75), the rules reference (`rules/*.json`: Conditions, weapon and armour traits, combat actions, stat block terms), the creation catalogue (`creation/<type>/<source>.json`: species, archetypes, talents, packages, powers…, docs/data.md §9), GM-only scene presets (`scene-presets/*.json`: the sample DNs per Skill, Core pp.122–126, the books' event tables; `scene-presets/pools/*.json`: their Ruin and Glory lists), content packs (`packs/<name>/pack.json` + `characters/*.json`), `validate.ts`, server-side loaders (`index.ts`) |

TypeScript is pinned to **5.9**. TS 7 breaks the Next and Nest toolchains, so don't upgrade it.

## Architecture

```
phones/tablets ──HTTPS──▶ Pangolin (prod TLS) ──▶ Next ──rewrites /api/*, /socket.io/*──▶ NestJS ──▶ Postgres
```

- **One mutation path.** Every change is a socket `action` event, validated against the zod `Action` union
  (`packages/shared/src/actions.ts`). The gateway (`apps/api/src/table/table.gateway.ts`) handles each one in order:
  1. `applyAction` runs inside a DB transaction.
  2. It first calls `authorize(ctx)`, which checks the caller's role and ownership.
  3. The gateway rebroadcasts.
  Actions are serialised per campaign with an in-process queue, which assumes a single api instance.
  There are two exceptions. The first is the **character library** (`/api/library`, `docs/backend.md` §3.1): a character outside any
  campaign is nobody's live state, so there is no room to broadcast to and no action to queue. It's plain REST, scoped
  to the owner, and still re-resolves a build server-side before saving it. The second is the **admin page's
  housekeeping** (`POST /api/admin/campaigns/:id/action`, `docs/backend.md`): an admin outside any table sends an
  allowlisted action over REST, and `TableGateway.run` gives it the socket path exactly (queue, transaction,
  `authorize`, kicks, broadcast).
- **The server decides.** Counters take deltas (`+2 Wounds`), clamped at 0 and capped where the rules cap them,
  so simultaneous taps never overwrite each other. Postgres holds all live state; the server keeps no in-memory
  game state.
- **Every action is journaled.** `journaled()` (`apps/api/src/journal/journal.service.ts`) wraps `applyAction` in the same
  transaction: it opens a `journal_entry` and a row trigger (`zz_journal`, on every public table but the `UNJOURNALED`
  list, installed at start) copies each changed row into `journal_change`. The ack carries the entry id. `journal.undo`
  (GM only) reverts an entry's rows and refuses when a later change touched them, naming that entry; undoing an undo is a
  redo. The api pushes the GM's history list over the socket (`journal` event, GM room only) and the GM reads a session's
  recap draft over REST (`docs/backend.md` §3.3, rules-flow §11.183). `campaign.delete` is the one action not journaled.
- **Two snapshots, full-state broadcast.**
  - `state` (`LiveState`): campaign pools, characters, active encounter.
  - `codex` (`Codex`): factions, adventures and beats, locations, NPCs, handouts, sessions.
  - `touches(action)` decides which of the two to rebroadcast.
  - The GM room gets everything. The players room gets `toPlayerView` / `toPlayerCodex`, which drop hidden
    threats, bars-only threat stats, GM notes, secrets and hidden entries. They filter per viewer (`characterId`):
    the gateway emits to each player socket, so private handouts (`audience`) and objectives reach only their Agent.
- **Access: InconsisID accounts, plus guest QR tokens.**
  - Sign-in is the organisation's own OpenID provider, InconsisID (`https://auth.inconsistable.app`, issue #361). The
    api is its OIDC client (`apps/api/src/auth/sign-in.*.ts`, routes under `/api/auth`): it runs the code flow, links the
    account by `identity_link(iss, sub) → app_user.id`, and issues its own opaque session in the httpOnly
    `__Host-wg_session` cookie (`api_session`, only the hash stored). The provider's back-channel logout ends sessions
    and kicks their sockets. Invite-only: an unlinked account without an invite waits in `pending_identity` for /admin.
  - Signed-in users hold a seat through `membership` (gm or player, plus a character). The GM is always a member;
    there are no GM links. `app_user.role = "creator"` lets a user start games in the lobby; `"admin"` is a creator who
    also reaches `/admin` and acts as GM at every game without a seat (`Ctx.admin`, logged in `admin_event`). The roles
    were copied from Clerk and nothing in the app sets them: they come from InconsisID once it grants them per app
    (InconsisID#58). Old users keep their Clerk `user_…` ids as `app_user.id`.
  - Guests hold a per-character player token (`access_token`) in the httpOnly `wg_token` cookie, from a GUEST QR
    (`/join/<token>`) or a guest-friendly invite.
  - The GM invites from PARTY: a room QR (`mode: "room"`, 168 h) or a single-use per-character link (`mode:
    "character"`, 168 h), at `/invite/<code>`. Accepting runs through `TableGateway.mutate` (the action queue, then a
    broadcast). Players never receive invites (`toPlayerView` clears `access.invites`).
  - `ADMIN_KEY` is for scripts only: `POST /api/campaigns` with `ownerUserId`, and a socket with
    `auth: { adminKey, campaignId }`.
  - Browsers open the socket with `io({ auth: { campaignId } })` and prove who they are with the session or guest
    cookie. `Ctx` carries `userId` (null for guests and the admin).
  - The DB stores only SHA-256 hashes of guest tokens and invite codes. `member.remove` kicks that user;
    `token.revoke` kicks only guest sockets.
- **Rules live in `packages/shared`,** as pure, tested functions, so the web and the api agree:
  - `deriveStats` (traits, minimum 1)
  - `resolveBuild` (creation choices → sheet, XP ledger, pending choices, problems; `build.ts`)
  - `sideUpNext` / `canSeize` / `canAct` (alternating initiative, Seize, ambush)
  - `threatStatus` / `pcStatus` (per-class death rules)
  - `poolMax`
  - turn reminders
- **Threat data is static.** `packages/data` is loaded by the api at startup, and a malformed file fails fast. When
  a threat joins an encounter, its stat block is snapshotted into the combatant row, so a later data fix doesn't
  change a fight in progress.

### Game flow (details in docs/rules-flow.md)

- **Turns alternate between sides, as a suggestion.** Initiative is not a fixed order. After an Agent acts, a Threat
  acts; if one side runs out, the other goes back to back. The players pick first each Round. The GM may start anyone
  READY (JUST GO, free). The GM ends each Round (BEGIN ROUND N), and TURN BACK undoes the last step.
- **Seizing the Initiative** costs 1 Glory or 1 Ruin, and lets the side that just acted go again, once. The GM can
  also Seize at the start of a Round.
- **Ambush:** the GM marks it in Round 0, before Round 1; ambushed combatants skip Round 1. Paying 1 Glory or Ruin makes one aware.
- **Mobs:** every member has 1 Wound, so Wounds remove members. Once half are slain, the app prompts a DN 3 Resolve
  Test.
- **Death by threat class:** a Troop over max Shock is slain. Troops, Elites and Monstrous Creatures over max
  Wounds are slain. An Adversary is Dying or dead, as the GM decides.
- **Session start:** every character's Wrath → 2, Glory → 0, Ruin → number of players. **Session end** awards XP.

## Layout

```
apps/api/src/
  main.ts, app.module.ts
  core/        db.ts (drizzle client, migrations), errors.ts (ActionError, fail), sql.ts (clamped deltas, column helpers)
  auth/        auth.schema.ts (access_token, app_user, membership, invite),
               auth.service.ts (guest tokens, cookie, Ctx, signedInUser, resolveCtx), invite.service.ts (preview, accept),
               access.actions.ts (invite.create/revoke, member.remove),
               session.schema.ts (oidc_tx, identity_link, pending_identity, api_session, logout_jti; issue #361),
               sign-in.rules.ts (boot config, return_to), sign-in.service.ts (the InconsisID flows, invite-only
               linkIdentity, sessions), sign-in.controller.ts (/api/auth: me, account, login, callback, logout,
               backchannel-logout)
  admin/       admin.controller.ts (REST /api/admin: users, waiting sign-ins and LET IN, games, one housekeeping action, events), admin.service.ts, admin.schema.ts (admin_event)
  campaign/    campaign.controller.ts (REST: campaigns, lobby, me, threats, join, guest, invites), campaign.service.ts,
               campaign.actions.ts (campaign, pools, sessions), campaign.schema.ts
  character/   character.actions.ts (characters, guest tokens), character.schema.ts,
               creation.service.ts (buildCatalogue, creationPayload, buildRefusal)
  library/     library.controller.ts (REST: creation, rules, library CRUD for a signed-in user),
               library.service.ts, library.schema.ts (library_character: characters outside any campaign)
  encounter/   encounter.actions.ts (encounters, turns, combatants, beat.startEncounter), encounter.schema.ts
  codex/       codex.actions.ts (codex save/delete, beat order), codex.schema.ts,
               image.schema.ts (codex_image: GM-uploaded pictures, issue #199), image.store.ts (the only code that
               touches their bytes: sniff, caps, sweep; swap for S3 here)
  test-call/   test-call.schema.ts (test_call: the Test the GM called, one per campaign), test-call.actions.ts
               (test.call/report/close; a player reports for their own Agent), test-call.clear.ts (session start/end)
  threat/      threat.schema.ts (custom_threat: the GM's own stat blocks), threat.actions.ts (threat.save/delete),
               threat.service.ts (loadThreats: bestiary + this campaign's customs, checkThreats)
  whisper/     whisper.schema.ts (whisper: the GM's private lines to Agents and their replies, one session),
               whisper.actions.ts (whisper.send/reply/delete), whisper.clear.ts (session start/end)
  journal/     journal.schema.ts (journal_entry, journal_change), journal.sql (capture trigger, journal_undo), journal.service.ts
               (installJournal, journaled, names, labels, list, recap draft), journal.actions.ts (journal.undo), journal.controller.ts (GM REST: the recap draft; the history list is the `journal` socket event)
  table/       table.gateway.ts (socket), table.dispatch.ts (authorize, touches, kicks, applyAction), table.state.ts
apps/api/drizzle/   generated migrations (applied automatically at startup)
apps/api/test/      smoke.test.ts: end-to-end GM, player, guest and invite sessions against a running api
apps/api/scripts/   seed.ts (load a content pack, --owner <app_user id> as GM)
apps/web/proxy.ts   authMiddleware(), protects nothing, skips /api and /socket.io
apps/web/app/       page.tsx (lobby, guest redirect, sign-in landing), c/new/page.tsx (CREATE NEW CAMPAIGN before the campaign exists),
                    c/[campaignId]/(table)/layout.tsx (seat → GM or player app, once; GmApp is the shell and every GM
                    tab, entry and editor is a route under it: scene/fight, story/<adv>/<scene>/edit/<section>,
                    codex/<kinds>/<entry>/edit, party/<character>/<tab>; links via lib/gm-path, docs/frontend.md §1.1),
                    c/[campaignId]/start/page.tsx (CREATE NEW CAMPAIGN after CREATE: setting, factions, players),
                    c/[campaignId]/build/[characterId]/page.tsx (character builder; `new` for a new one),
                    library/[characterId]/page.tsx (the builder without a campaign),
                    invite/[code]/page.tsx, join/[token]/route.ts (guest token → cookie),
                    server-api.ts (apiGet: session Bearer + guest cookie, signedInUserId), layout.tsx
apps/web/components/lobby/   lobby-view (your games, CREATE NEW CAMPAIGN, import, your characters, running now)
apps/web/components/new-campaign/  the CREATE NEW CAMPAIGN steps before CREATE: tier, premise, name (table is ui/table-talk)
apps/web/components/campaign-setup/  its steps after CREATE: setting, factions, players (CODEX's pickers, PARTY's RoomInvite)
apps/web/components/invite/  invite-accept (agent-card: each Agent to skim before taking a seat; READ opens its character sheet, read-only)
apps/web/components/admin/   admin-view (the /admin page: users-tab, games-tab with game-card, events-log; lib/admin has its calls)
apps/web/components/gm/      gm-app (the shell, useGm(); rail: SCENE · STORY · CODEX · PARTY · RULES · BOOKS, SETUP at the foot), scene (the play home:
                             reveals, CALL, exits, the FIGHT layer), tracker (the FIGHT layer: four-button key bar, delta pad),
                             story (prep as a storyboard: board and page), prep (the scene editor and scene parts STORY and
                             SCENE reuse), header (seal pads, CALL A TEST, SPEND ASKED), setup (checklist, framework, export),
                             codex, party (one-button cards, the dossier sheet), test-call (the call form and tally, issue #191),
                             spend-requests (kebab-case folders, children under components/)
apps/web/components/player/  player-app (the shell: header, vitals-strip, icon tabs with the tab in ?tab=; fight; intel: INBOX, ARCHIVE, entry sheet,
                             SHOW THE TABLE, NEW marks), player-sheet (AT A GLANCE, and the DOSSIER as the book's character sheet, Core pp.40–41),
                             test-prompt (a called Test as a bottom sheet: pool, PASSED / FAILED; #191),
                             whisper-sheet (a GM whisper as a bottom sheet with a buzz, and the one-line reply; §11.164)
apps/web/components/builder/ builder (draft, live resolveBuild, one screen per creation step, XP ledger; one Bench for a
                             campaign or the library, import-library for bringing a library character in)
apps/web/components/ui/      sign-in-button (SIGN IN: a form POST to /api/auth/login with a return route), account-menu (MANAGE ACCOUNT,
                             SIGN OUT), archetype-pick (FROM AN ARCHETYPE: finds a Chapter 4 Archetype, fetches the creation catalogue on open, builds its stat block; NEW THREAT and the NPC editor), rules-ref (the RULES tab, GM and player), rules-provider + rule-link (tap a trait or Condition
                             to read its rule), mentions + mention-field (codex @mentions: tap-to-peek links, the @ list in
                             a text field; issue #200), codex-search (one box over every codex entry, a hit opens its peek; #198), find-field (find an entry to add or name a new one), term (tap a sheet word for its plain meaning and page; Critical Hit and Perils of the Warp too), combat-options (OPTIONS: the combat actions in groups, on the phone's Turn and in the tracker's attack guide) + sheet-guide (HOW TO READ THIS SHEET), weapon-line, book-sheet (the book's character sheet, Core pp.40–41: the player's DOSSIER, GM PARTY's SHEET, JOIN's READ; one component, so a change reaches all three), request-spend (SPEND and the pending list), supply-row, upgrade-row, bar, stat-block, status-chips,
                             status-screen, refusal, table-talk (kind of game and limits), wizard-steps (NEW CAMPAIGN's step strip),
                             field-error (a refused field's reason), threat-builder + threat-starts (a custom stat block, from
                             CODEX › THREATS or a scene), print-dialog (PrintProvider, usePrint: the printed cards and handouts PDF), print-pick (a row's tick for PRINT N),
                             sheet-export (EXPORT SHEET: the official character sheet as a PDF, outside PrintProvider),
                             handout-doc (a handout drawn as its prop: plain, slate, form, vox, decree; issue #204),
                             codex-picture (PictureProvider + CodexPicture: an NPC, place or handout picture; issue #199)
apps/web/components/print/   card-sheet (the react-pdf Document: tent, Threat and item cards on a 3 × 3 poker grid),
                             handout-sheet (handouts as printed props, one to a page), character-sheet (Cubicle 7's
                             two-page character sheet, print-friendly or full art), fonts.ts (registerFonts)
apps/web/hooks/use-table/    socket + wake lock
apps/web/hooks/use-reorder/  drag a row by its handle (touch, pen, mouse, arrow keys): the scene editor's Tests, spends, fight
apps/web/hooks/use-seen/     what this phone has seen of the codex (localStorage), for INTEL's NEW
apps/web/hooks/use-field-errors/  CREATE/ADD/SAVE check a shared zod schema first and mark refused fields (ui/field-error)
apps/web/lib/                command (tracker command line), sheet-pools (a weapon's and a Skill's dice), sheet-input (what the printed character sheet holds), sheet-terms (each sheet term's plain meaning, page and rule), blocks, weapon-line, tokens (raw colour values),
                             share-origin (QR and invite links carry an address a phone can reach), qr (a join link as a QR image),
                             print-cards (what a print holds, card sizes, the sheet layout), vox-lines (a vox handout's stamps),
                             codex-image (shrink a picture in the browser, upload it, its seat-gated URL), scene (currentScene),
                             scene-reveal (a reveal's codex.save, UNDO of a begin), story-scenes (READY / TO FIX, taglines),
                             fight-delta (the delta pad's signed number), chronicle (the tracker's log as one entry per Turn), party-view (the dossier's pad actions), seen (NEW)
apps/web/public/fonts/       Cinzel, Crimson Pro and IBM Plex Mono static WOFF (SIL OFL) for the printed PDF
packages/shared/src/         source.ts (SOURCES: book ids, precedence, cites), threat.ts, threat-scale.ts (Tier 5
                             profiles, Scaling Threats), state.ts, codex.ts, actions.ts, access.ts (lobby, invite REST shapes), library.ts (personal library REST shapes, LIBRARY_CAP), pack.ts, requisition.ts, wargear.ts, rules.ts, creation.ts,
                             mention.ts (codex mention tokens, auto-link, the import remap), corruption.ts (levels, the Test DN,
                             gain, Mutation Test DNs), mutation.ts (Mutation tables, severity, the d66 lookup), test-call.ts (a called Test: its pool, DN, labels)
packages/auth/               src/api.ts (cookie names, AuthUser, test tokens, bearerOf)
packages/data/               threats/*.json, wargear/*.json, rules/*.json, creation/<type>/<source>.json, mutations/*.json, packs/<name>/, validate.ts, index.ts (loaders),
                             creation.test.ts (the pregen fixtures resolve in the creation catalogue)
aspire-apphost/     apphost.mts: optional Aspire TypeScript AppHost (Postgres → api → web, with a dashboard)
```

## Commands

Run these from the repo root unless noted.

```bash
bun install
bun run dev                 # whole stack via Turborepo (turbo.json): dev:db first, then api + web in parallel
bun run dev:db              # Postgres in Docker on localhost:5434 (5432/5433 are taken on this machine)
bun run dev:api             # NestJS on :4000, watches src
bun run dev:web             # Next on :3000; proxies /api and /socket.io to :4000
aspire run                  # optional: same stack with a dashboard (logs, OTel traces), health-gated startup.
                            # TypeScript AppHost, no .NET SDK. Podman needs DOTNET_ASPIRE_CONTAINER_RUNTIME=podman.
                            # Turborepo still owns `build`; deploy unchanged. See docs/development.md §Aspire
cd apps/api && bun run seed <pack> --owner user_2abc…       # packages/data/packs/<pack>, that user as GM; prints /c/<id> (no pack ships in the repo now)

bun run typecheck           # shared + api + web (with test, the Husky pre-commit hook: .husky/pre-commit)
bun run lint                # ESLint (eslint.config.mjs): typescript-eslint everywhere, Next + React rules in apps/web
bun run format              # Prettier, width 120 (format:check only checks). Skips *.md and packages/data JSON
bun run test                # unit tests: rules functions, command parser
bun run validate            # every threat JSON against the schema, with bestiary progress
bun run test:smoke          # end-to-end; needs dev:db, and dev:api with AUTH_TEST_SECRET set
cd apps/api && bun run db:generate                           # after editing any src/**/*.schema.ts
```

- `apps/api/.env` holds `DATABASE_URL`, `ADMIN_KEY`, `WEB_ORIGIN` (comma separated: localhost and the LAN origin),
  `COOKIE_SECURE`, `PORT`, the sign-in settings `IDP_SIGN_IN`, `IDP_ISSUER`, `IDP_CLIENT_ID`, `IDP_REDIRECT_URI`,
  `IDP_CLIENT_JWK_FILE` (and `IDP_DEV_HTTP` for plain http on localhost) and, in dev only, `AUTH_TEST_SECRET` (the smoke
  test's fake users; the api refuses to start with it in production). Bun loads it automatically. See `.env.example`.
  Without `IDP_SIGN_IN` only guests and test tokens work; signing in locally needs an InconsisID dev server
  (`docs/development.md` §Sign-in). `bun install` needs `NODE_AUTH_TOKEN` for the private SDK.
- `apps/web/.env.local` needs nothing for sign-in.
- The app is pre-release, so schema changes may regenerate the migrations: delete `apps/api/drizzle/`, run
  `db:generate`, then `docker compose down -v`. **Once there is real campaign data, add migrations instead.**
  `0001` (accounts) is additive; old GM tokens still sit in `access_token` but open nothing.

## Branches and PRs

Use **`gh stack`** (the `github/gh-stack` extension), not Graphite or raw `git` branch commands, for branches and PRs
(README §Branches and PRs). The trunk is `main`.

- `gh stack init <branch>` starts a stack from `main` (and adopts an existing branch). `gh stack add <branch> -A -m
  "<msg>"` commits the next step as a new branch on top, so a multi-step feature stacks.
- To change a branch: `git commit` on it, then `gh stack rebase --upstack` so the branches above pick it up.
- `gh stack submit` pushes and opens or updates the PRs (`--auto` skips the editor and makes drafts, then set the
  title and body with `gh pr edit`). `gh stack sync --prune` after a merge.
- Stacked PRs aren't enabled on the GitHub repo, so `submit` warns about it. The PRs still open, each based on the one
  below; GitHub just doesn't link them into a stack.
- Never `git rebase` a stacked branch, or push one with `git push`; `gh stack rebase` and `gh stack push` keep the
  parents and each PR's base in step.
- Read-only `git` (`status`, `diff`, `log`, `show`, `blame`) and `gh` for reading PRs and posting reviews are fine.

## Standards

These are binding; follow them when writing code and use them when reviewing:
- **Backend:** `.claude/backend-code-style.md` (NestJS, Drizzle, Bun).
- **Frontend:** `.claude/frontend-code-style.md` (Next.js 16, React 19, plain CSS tokens).
- **Reviews:** `.claude/code-review.md` (checklist and block-merge rules).
- **Review procedure:** the `/review` command (`.claude/commands/review.md`), which falls back to the local diff when
  there's no PR.
- **Multi-file investigation:** the `codebase-navigator` agent.

## Conventions and gotchas

- **Adding an action** touches these places:
  1. its zod schema in `packages/shared/src/actions.ts`
  2. its handler in the owning feature's `*.actions.ts`
  3. its `case` in `table/table.dispatch.ts` (a missing case is a type error)
  4. `touches()`, if it changes the codex
  5. `PLAYER_ACTIONS` / `authorize()`, if players may send it
- **Scope every query to `ctx.campaignId`.** Never trust ids from the client.
- **Clients send `ActionInput`** (zod input: defaulted fields optional). The server sees `Action` (parsed output).
- **Threat JSON conventions:**
  - `id` = filename; `source` = book id; `page` = printed page.
  - `threat` holds 4–5 Tier letters.
  - Weapons sit under an `ACTION` ability.
  - `shock: null` means "–".
  - Mob content goes in `options` (kind `mob`) and `mobAbilities`.
  - Print errors are copied as printed and noted in the commit or PR, not corrected silently.
- **Content packs** (`Pack` in `packages/shared/src/pack.ts`) reference entries by `key`. Parents come before children,
  and every encounter or NPC `threatId` must exist; `bun run validate` checks all of it. `apps/api/scripts/seed.ts`
  loads a pack through the normal socket actions, never direct SQL.
- **Character stats** (`CharacterStats`) carry additive `mods`, e.g. Primaris +3 Wounds or Honour the Chapter
  +1 Resolve; GM `overrides` win over everything. Melee wargear uses `addStrength` (damage = S + X, including the
  armour's Powered bonus).
- **Deploy** (`docs/deploy.md`): CI builds private GHCR images, then "Pull & redeploy" in Dockhand; the VPS never
  builds, so `docker-compose.prod.yml` never gets `build:`. There's no Caddy: Next's rewrites proxy `/api` and `/socket.io` in prod too.
- **Signing in needs internet** (InconsisID); a signed-in session then depends only on the api, as a guest's QR token
  does.
- **Next rewrites:** `skipTrailingSlashRedirect` plus an explicit `/socket.io/` rewrite are required, otherwise
  socket.io's handshake gets a 308 or 404.
- **Rate limits** (`apps/api/src/core/rate-limit.ts`, in-process): 60/min per IP on `/api/join`, `/api/guest` and
  `/api/invites`, 120/min **per caller** (their session, falling back to the IP) on `/api/library`, `/api/creation`,
  `/api/rules`, `/api/frameworks`, `/api/campaigns/import` and `/api/campaigns/:id/import-adventures`, because the library builder autosaves and a whole
  table shares one IP, and likewise on `/api/campaigns/:id/sessions` (the recap draft, which reads a session's journal),
  60 socket connects/min per IP, 120 actions/min per socket (the admin key is exempt, for `seed.ts`).
  The IP is `CF-Connecting-IP`, so Next's server-side fetches to the api must forward it.
- **Style:** match the surrounding code. Comments say *why*, with page cites. Deliberate shortcuts are marked
  `// ponytail: <ceiling>, <upgrade path>`.
