import { Logger } from "@nestjs/common";
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import {
  CharacterDetail,
  EncounterEntry,
  CharacterStats,
  Objectives,
  Overrides,
  StatSource,
  XpAwards,
  isArchetypeThreatId,
  npcThreatId,
  rankOf,
  withUpgrades,
  withWeaponEffects,
  type Character,
  type Codex,
  type Combatant,
  type LiveState,
  type Threat,
} from "@wg/shared";
import { wargear } from "@wg/data";
import { accessToken, appUser, invite, membership } from "../auth/auth.schema.ts";
import { campaign, session } from "../campaign/campaign.schema.ts";
import { character } from "../character/character.schema.ts";
import { adventure, beat, faction, handout, item, location, npc } from "../codex/codex.schema.ts";
import { db, type Db } from "../core/db.ts";
import { combatant, encounter } from "../encounter/encounter.schema.ts";
import { spendRequest } from "../spend/spend.schema.ts";
import { testCall } from "../test-call/test-call.schema.ts";
import { loadCustomThreats, loadThreats } from "../threat/threat.service.ts";
import { whisper } from "../whisper/whisper.schema.ts";

// Upgrades held in gear, keyed off the gear line a requisition writes ("Magnocular Scope (Core p.228)"). The catalogue
// is the api's, so this is where an id can be put next to a name for the phones (Core p.227, §11.63).
const upgradesByLine = new Map(
  [...wargear.values()]
    .filter((w) => w.upgrade)
    .map(
      (w) =>
        [
          w.name,
          {
            id: w.id,
            name: w.name,
            slot: w.upgrade!.slot,
            // What it may be fitted to, so a phone offers a suit's system on the armour and not on a rifle (§11.64). An
            // entry naming neither host is offered nowhere, which is the safe default.
            hosts: (w.upgrade!.fits.kinds ?? ["weapon"]).filter((k) => k === "weapon" || k === "armour"),
            ...(w.upgrade!.gmOnly ? { gmOnly: true } : {}),
          },
        ] as const,
    ),
);
const ownedUpgrades = (gear: string[]) =>
  gear
    .map((g) => upgradesByLine.get(g.replace(/ \([^()]*\)$/, ""))) // only the cite: a name may hold brackets too
    .filter((u) => u !== undefined)
    .map((u) => ({ ...u }));

// A character row as the table sees it (LiveState, the invite preview).
export const toCharacter = ({
  id,
  name,
  stats,
  overrides,
  build,
  buildDraft,
  builtAt,
  wounds,
  shock,
  wrath,
  traumatic,
  annihilated,
  xp,
  xpSpent,
  xpAtAscension,
  ascensionPackageWaived,
  xpAwards,
  conditions,
  detail,
  objectives,
}: typeof character.$inferSelect): Character => ({
  id,
  name,
  // The sheet as shown, not as stored: the fitted upgrades are applied here (Core p.227, §11.63), so a phone doesn't
  // need the 2 MB catalogue to read its own weapons and the stored profile stays the printed one.
  // Then the standing weapon effects, at the Rank the XP earned gives now (rules-flow.md §11.68).
  stats: withWeaponEffects(withUpgrades(CharacterStats.parse(stats), wargear), {
    rank: rankOf(xp),
    catalogue: wargear,
  }),
  ownedUpgrades: ownedUpgrades(CharacterStats.parse(stats).gear),
  overrides: Overrides.parse(overrides),
  wounds,
  shock,
  wrath,
  traumatic,
  annihilated,
  xp,
  xpSpent,
  xpAtAscension,
  ascensionPackageWaived,
  xpAwards: XpAwards.parse(xpAwards),
  conditions,
  detail: CharacterDetail.parse(detail),
  objectives: Objectives.parse(objectives),
  build: build ?? null,
  draft: buildDraft ?? null,
  builtAt: builtAt?.getTime() ?? null,
});

// `conn` lets an action read the live state inside its own transaction (the turn rules in encounter.actions).
export async function loadState(campaignId: string, conn: Db = db): Promise<LiveState | null> {
  const [c] = await conn.select().from(campaign).where(eq(campaign.id, campaignId));
  if (!c) return null;

  const chars = await conn
    .select()
    .from(character)
    .where(eq(character.campaignId, campaignId))
    .orderBy(asc(character.createdAt));
  // Only the newest TURN BACK label, not the whole history: this runs on every broadcast.
  const [enc] = await conn
    .select({
      id: encounter.id,
      round: encounter.round,
      currentId: encounter.currentId,
      lastSide: encounter.lastSide,
      seizedSide: encounter.seizedSide,
      back: sql<string | null>`${encounter.history} -> -1 ->> 'label'`,
    })
    .from(encounter)
    .where(and(eq(encounter.campaignId, campaignId), eq(encounter.active, true)));
  const rows = enc
    ? await conn.select().from(combatant).where(eq(combatant.encounterId, enc.id)).orderBy(asc(combatant.order))
    : [];
  const members = await conn
    .select({
      userId: membership.userId,
      name: appUser.name,
      role: membership.role,
      characterId: membership.characterId,
    })
    .from(membership)
    .innerJoin(appUser, eq(appUser.id, membership.userId))
    .where(eq(membership.campaignId, campaignId))
    .orderBy(asc(membership.createdAt));
  const invites = await conn
    .select()
    .from(invite)
    .where(
      and(
        eq(invite.campaignId, campaignId),
        isNull(invite.revokedAt),
        gt(invite.expiresAt, new Date()),
        or(isNull(invite.maxUses), sql`${invite.uses} < ${invite.maxUses}`),
      ),
    )
    .orderBy(asc(invite.createdAt));
  const guests = await conn
    .selectDistinct({ characterId: accessToken.characterId })
    .from(accessToken)
    .where(and(eq(accessToken.campaignId, campaignId), isNull(accessToken.revokedAt)));

  const spends = await conn
    .select()
    .from(spendRequest)
    .where(eq(spendRequest.campaignId, campaignId))
    .orderBy(asc(spendRequest.createdAt));
  const [call] = await conn.select().from(testCall).where(eq(testCall.campaignId, campaignId));
  const whispers = await conn
    .select()
    .from(whisper)
    .where(eq(whisper.campaignId, campaignId))
    .orderBy(desc(whisper.createdAt));

  return {
    campaign: {
      id: c.id,
      name: c.name,
      tier: c.tier,
      glory: c.glory,
      ruin: c.ruin,
      framework: c.framework,
      frameworkBonus: c.frameworkBonus,
      patron: c.patron,
      kind: c.kind,
      limits: c.limits,
      homebrew: c.homebrew,
      archived: c.archivedAt !== null,
      nextSessionAt: c.nextSessionAt?.toISOString() ?? null,
      nextSessionPlace: c.nextSessionPlace,
    },
    characters: chars.map(toCharacter),
    encounter: enc
      ? {
          id: enc.id,
          round: enc.round,
          currentId: enc.currentId,
          lastSide: enc.lastSide,
          seizedSide: enc.seizedSide,
          back: enc.back,
          // A pc row always has characterId; a threat row always has threatId, threatClass and statSnapshot (see addThreat).
          combatants: rows.map((r): Combatant =>
            r.kind === "pc"
              ? {
                  id: r.id,
                  kind: "pc",
                  characterId: r.characterId!,
                  acted: r.acted,
                  ambushed: r.ambushed,
                  held: r.held,
                  manifested: r.manifested,
                }
              : {
                  id: r.id,
                  kind: "threat",
                  acted: r.acted,
                  ambushed: r.ambushed,
                  held: r.held,
                  manifested: r.manifested,
                  marker: r.marker,
                  threatId: r.threatId!,
                  threatClass: r.threatClass!,
                  label: r.label ?? r.statSnapshot!.name,
                  mobCount: r.mobCount,
                  mobStart: r.mobStart,
                  wounds: r.wounds,
                  shock: r.shock,
                  personalRuin: r.personalRuin,
                  maxWounds: r.statSnapshot!.wounds,
                  maxShock: r.statSnapshot!.shock,
                  conditions: r.conditions,
                  visibility: r.visibility,
                  stats: r.statSnapshot,
                  ally: r.ally,
                  controllerId: r.controllerId,
                  npcId: r.npcId,
                },
          ),
        }
      : null,
    spendRequests: spends.map(({ id, characterId, kind, amount, combatantId, createdAt }) => ({
      id,
      characterId,
      kind,
      amount,
      combatantId,
      createdAt: createdAt.toISOString(),
    })),
    testCall: call
      ? {
          id: call.id,
          test: call.test,
          fear: call.fear,
          hideDn: call.hideDn,
          who: call.who,
          reports: call.reports,
          createdAt: call.createdAt.toISOString(),
        }
      : null,
    whispers: whispers.map(({ id, to, text, replies, createdAt }) => ({
      id,
      to,
      text,
      replies,
      createdAt: createdAt.toISOString(),
    })),
    access: {
      members,
      invites: invites.map((i) => ({
        id: i.id,
        mode: i.mode,
        characterId: i.characterId,
        allowGuests: i.allowGuests,
        expiresAt: i.expiresAt.toISOString(),
        uses: i.uses,
        maxUses: i.maxUses,
      })),
      guests: guests.flatMap((g) => (g.characterId ? [g.characterId] : [])),
    },
  };
}

const strip = <T extends { campaignId: string; createdAt: Date }>({ campaignId, createdAt, ...rest }: T) => rest;

// One beat's prepared roster, with every field a row may predate filled in by its default. A roster this can't parse
// can only come from a hand-edited database, and the codex is the whole GM app: an empty list there loses one scene's
// roster on screen, where throwing would leave the tablet on SYNCING COGITATOR with nothing to work from. The row is
// untouched, so `beat.startEncounter` still refuses it loudly.
const entriesOf = (b: { id: string; encounter: unknown[] }) => {
  const r = EncounterEntry.array().safeParse(b.encounter);
  if (r.success) return r.data;
  new Logger("loadCodex").warn(`beat ${b.id}: unreadable prepared encounter, sent as empty`);
  return [];
};

export async function loadCodex(campaignId: string): Promise<Codex> {
  const [factions, adventures, locations, npcs, handouts, items, sessions, customThreats] = await Promise.all([
    db.select().from(faction).where(eq(faction.campaignId, campaignId)).orderBy(asc(faction.createdAt)),
    db.select().from(adventure).where(eq(adventure.campaignId, campaignId)).orderBy(asc(adventure.createdAt)),
    db.select().from(location).where(eq(location.campaignId, campaignId)).orderBy(asc(location.createdAt)),
    db.select().from(npc).where(eq(npc.campaignId, campaignId)).orderBy(asc(npc.createdAt)),
    db.select().from(handout).where(eq(handout.campaignId, campaignId)).orderBy(asc(handout.createdAt)),
    db.select().from(item).where(eq(item.campaignId, campaignId)).orderBy(asc(item.createdAt)),
    db.select().from(session).where(eq(session.campaignId, campaignId)).orderBy(asc(session.number)),
    loadCustomThreats(db, campaignId),
  ]);
  // Each NPC's threat id: a bestiary, custom or Archetype one (§11.209), resolved in one lookup for a given NPC's sheet
  // (§11.208) and for the Archetype blocks the GM's app shows.
  const statIds = new Map(
    npcs.flatMap((n) => {
      const src = StatSource.safeParse(n.statSource);
      const id = src.success ? npcThreatId(src.data) : null;
      return id ? [[n.id, id] as const] : [];
    }),
  );
  const wanted = npcs.flatMap((n) => {
    const id = statIds.get(n.id);
    return id && (n.followsId || isArchetypeThreatId(id)) ? [id] : [];
  });
  const statThreats = wanted.length ? await loadThreats(db, { campaignId, ids: wanted }) : new Map<string, Threat>();
  const followerStats = new Map(
    npcs.flatMap((n) => (n.followsId ? [[n.id, statThreats.get(statIds.get(n.id) ?? "") ?? null] as const] : [])),
  );
  const archetypeThreats = [...statThreats.values()].filter((t) => isArchetypeThreatId(t.id));
  const beats = adventures.length
    ? await db
        .select()
        .from(beat)
        .where(
          inArray(
            beat.adventureId,
            adventures.map((a) => a.id),
          ),
        )
        .orderBy(asc(beat.order), asc(beat.createdAt))
    : [];
  // DB rows were validated by CodexInput on write; the casts only narrow the untyped jsonb columns
  // (location.hazardList, npc.statSource, item.mods). A beat's `encounter` is parsed rather than cast, because a row written
  // before a field existed doesn't carry it: a scene saved before `profiles` and `scale` (issue #42) would reach the
  // GM's app without them and break every reader that counts on the defaults. Parsing here is where the snapshot
  // promises the shape its type claims.
  return {
    factions: factions.map(strip),
    adventures: adventures.map((a) => ({
      ...strip(a),
      beats: beats.filter((b) => b.adventureId === a.id).map((b) => ({ ...strip(b), encounter: entriesOf(b) })),
    })) as Codex["adventures"],
    locations: locations.map(strip) as Codex["locations"],
    npcs: npcs.map((n) => ({ ...strip(n), followerStats: followerStats.get(n.id) ?? null })) as Codex["npcs"],
    handouts: handouts.map((h) => ({ ...strip(h), revealedAt: h.revealedAt?.toISOString() ?? null })),
    items: items.map(strip) as Codex["items"],
    customThreats,
    archetypeThreats,
    sessions: sessions.map((s) => ({
      id: s.id,
      number: s.number,
      title: s.title,
      startedAt: s.startedAt.toISOString(),
      endedAt: s.endedAt?.toISOString() ?? null,
      recap: s.recap,
      notes: s.notes,
      xp: s.xp,
    })),
  };
}
