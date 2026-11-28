import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, max, sql } from "drizzle-orm";
import { hazards, hulkHazardIds, loot, places, relics, spaceHulk, wargear } from "@wg/data";
import type { z } from "zod";
import {
  LocationHazard,
  canGive,
  hulkNotes,
  lootNotes,
  relicNotes,
  sourceCite,
  MAX_LOOT_ITEMS,
  roll,
  wargearMatches,
  MAX_PLACES_PER_ADD,
  onEntryIds,
  placeNotes,
  roomNotes,
  wouldCycle,
  npcThreatId,
  type Action,
  type ActionResult,
  type CodexInput,
  type HulkTable,
  type UpgradeMod,
} from "@wg/shared";
import type { Ctx } from "../auth/auth.service.ts";
import { campaignRules } from "../campaign/campaign.actions.ts";
import { session } from "../campaign/campaign.schema.ts";
import { character } from "../character/character.schema.ts";
import type { Tx } from "../core/db.ts";
import { fail } from "../core/errors.ts";
import { combatant, encounter } from "../encounter/encounter.schema.ts";
import { clearAllySpends } from "../spend/spend.clear.ts";
import { checkThreats } from "../threat/threat.service.ts";
import { adventure, beat, faction, handout, item, location, npc } from "./codex.schema.ts";
import { hasImage, sweepImages } from "./image.store.ts";

export type CodexAction = Extract<
  Action,
  {
    type:
      | "codex.save"
      | "codex.delete"
      | "beat.reorder"
      | "beat.begin"
      | "codex.addPlaces"
      | "codex.addHulk"
      | "codex.addLoot"
      | "codex.addRelic"
      | "npc.give"
      | "npc.takeBack";
  }
>;

const codexTable = { faction, adventure, beat, location, npc, handout, item } as const;
type RefTable =
  typeof faction | typeof adventure | typeof location | typeof npc | typeof handout | typeof item | typeof character;

// Every id the client sends must name a row of this campaign; the FKs alone would accept another campaign's row.
async function checkRefs(
  tx: Tx,
  { campaignId, table, ids, what }: { campaignId: string; table: RefTable; ids: unknown[]; what: string },
) {
  const want = [...new Set(ids.filter((x): x is string => typeof x === "string"))];
  if (!want.length) return;
  const rows = await tx
    .select({ id: table.id })
    .from(table as typeof location)
    .where(and(inArray(table.id, want), eq(table.campaignId, campaignId)));
  if (rows.length !== want.length) fail(`${what} not found`);
}

// A place's book hazards must name a row of the catalogue, at an intensity that row prints (rules-flow.md §11.94).
export function checkHazards(list: LocationHazard[]) {
  if (new Set(list.map((h) => h.id)).size < list.length) fail("A place lists the same hazard entry twice");
  for (const h of list) {
    if (h.kind !== "book") continue;
    const row = hazards.get(h.hazardId);
    if (!row) fail(`Unknown hazard "${h.hazardId}"`);
    if (h.variant && !row.variants.some((v) => v.name === h.variant))
      fail(`"${row.name}" has no ${h.variant} intensity`);
  }
}

// An item's catalogue entry must exist, or GIVE couldn't build its profile later (issue #51).
export function checkWargear(wargearIds: (string | null)[]) {
  const unknown = wargearIds.find((w) => w !== null && !wargear.has(w));
  if (unknown) fail(`Unknown wargear "${unknown}"`);
}

// Rows of this NPC in the campaign's fights go back to the GM (§11.208), from `from` alone when given, and what their
// player had asked for goes with it: the ask names a runner who no longer runs it.
async function releaseAllies(
  tx: Tx,
  { campaignId, npcId, from }: { campaignId: string; npcId: string; from?: string },
) {
  const rows = await tx
    .update(combatant)
    .set({ controllerId: null })
    .where(
      and(
        eq(combatant.npcId, npcId),
        from ? eq(combatant.controllerId, from) : isNotNull(combatant.controllerId),
        inArray(
          combatant.encounterId,
          tx.select({ id: encounter.id }).from(encounter).where(eq(encounter.campaignId, campaignId)),
        ),
      ),
    )
    .returning({ id: combatant.id });
  await clearAllySpends(tx, { campaignId, combatantIds: rows.map((r) => r.id) });
}

// An item lies in one place or is carried by one NPC, not both (issue #51). Not a zod refinement: `.omit()` throws on a
// refined object, and the pack omits both.
export function checkHolder(i: { name: string; locationId: string | null; npcId: string | null }) {
  if (i.locationId && i.npcId) fail(`${i.name} lies in a place or is carried by an NPC, not both`);
}

// beat.begin (and a scene's fight): the one scene being played moves here (the beat_one_active index), the scene left
// goes to `leave`, and with `reveal` its ON ENTRY place, NPCs and handouts reach the phones. The reply lists only what
// was hidden before, so the GM's UNDO seals exactly that. A scene already being played is left as it is.
export async function beginBeat(
  tx: Tx,
  {
    campaignId,
    id,
    leave,
    reveal,
  }: { campaignId: string; id: string; leave: Extract<Action, { type: "beat.begin" }>["leave"]; reveal: boolean },
): Promise<ActionResult> {
  const [row] = await tx
    .select()
    .from(beat)
    .where(and(eq(beat.id, id), eq(beat.campaignId, campaignId)));
  const b = row ?? fail("Scene not found");
  if (b.status === "active") return { ok: true, id, revealed: [] };
  await tx
    .update(beat)
    .set({ status: leave })
    .where(and(eq(beat.campaignId, campaignId), eq(beat.status, "active")));
  await tx
    .update(beat)
    .set({ status: "active" })
    .where(and(eq(beat.id, id), eq(beat.campaignId, campaignId)));
  const on = reveal ? onEntryIds(b) : [];
  if (!on.length) return { ok: true, id, revealed: [] };
  const places = await tx
    .update(location)
    .set({ revealed: true })
    .where(and(eq(location.campaignId, campaignId), inArray(location.id, on), eq(location.revealed, false)))
    .returning({ id: location.id });
  const people = await tx
    .update(npc)
    .set({ revealed: true })
    .where(and(eq(npc.campaignId, campaignId), inArray(npc.id, on), eq(npc.revealed, false)))
    .returning({ id: npc.id });
  const props = await tx
    .update(handout)
    .set({ revealed: true, revealedAt: sql`coalesce(${handout.revealedAt}, now())` })
    .where(and(eq(handout.campaignId, campaignId), inArray(handout.id, on), eq(handout.revealed, false)))
    .returning({ id: handout.id });
  return { ok: true, id, revealed: [...places, ...people, ...props].map((r) => r.id) };
}

export async function applyCodexAction(
  tx: Tx,
  { ctx, action: a }: { ctx: Ctx; action: CodexAction },
): Promise<ActionResult> {
  const cid = ctx.campaignId;
  // A picture nothing points at any more goes with the next save or delete (issue #199).
  if (a.type === "codex.save" || a.type === "codex.delete") await sweepImages(tx, cid);

  switch (a.type) {
    case "codex.save": {
      // The per-kind shape was validated by CodexInput[kind]; the union just doesn't narrow `data` by `kind`.
      const table = codexTable[a.kind];
      const data: Record<string, unknown> = { ...a.data };
      const refs = (table: RefTable, ids: unknown[], what: string) =>
        checkRefs(tx, { campaignId: cid, table, ids, what });
      // A picture is a nice-to-have (issue #199): one that isn't this campaign's, or is gone (swept, or removed on another
      // tablet), is saved as no picture rather than refusing the GM's edit. Never another campaign's, either way.
      if (a.kind === "npc" || a.kind === "location" || a.kind === "handout") {
        const imageId = (a.data as { imageId: string | null }).imageId;
        if (imageId && !(await hasImage(tx, cid, imageId))) data.imageId = null;
      }
      if (a.kind === "beat") {
        const b = a.data as z.output<typeof CodexInput.beat>;
        await refs(adventure, [b.adventureId], "Adventure");
        await refs(location, [b.locationId], "Location");
        await refs(npc, b.npcIds, "NPC");
        await refs(handout, b.handoutIds, "Handout");
        await refs(item, b.itemIds, "Item");
        await checkThreats(
          tx,
          cid,
          b.encounter.map((e) => e.threatId),
        );
        // A scene picks among its place's hazards (§11.95). A pick its place no longer lists is dropped, not refused,
        // so a scene whose place lost a hazard still saves.
        const [place] = b.locationId
          ? await tx
              .select({ list: location.hazardList })
              .from(location)
              .where(and(eq(location.id, b.locationId), eq(location.campaignId, cid)))
          : [];
        const listed = new Set(
          LocationHazard.array()
            .safeParse(place?.list)
            .data?.map((h) => h.id),
        );
        data.hazards = b.hazards.filter((h, i) => listed.has(h.id) && b.hazards.findIndex((x) => x.id === h.id) === i);
        data.onEntry = onEntryIds(b);
        // Only beat.begin starts a scene, so one is played at a time and its ON ENTRY list goes out with it. A save that
        // keeps a scene running (an edit while it plays) passes.
        if (b.status === "active") {
          const [was] = a.id
            ? await tx
                .select({ status: beat.status })
                .from(beat)
                .where(and(eq(beat.id, a.id), eq(beat.campaignId, cid)))
            : [];
          if (was?.status !== "active") fail("Begin the scene to play it");
        }
        // An exit leads to a scene of the same adventure; checkRefs alone would accept one from another adventure.
        const targets = [...new Set(b.exits.flatMap((e) => (e.beatId ? [e.beatId] : [])))];
        if (targets.length) {
          const found = await tx
            .select({ id: beat.id })
            .from(beat)
            .where(and(inArray(beat.id, targets), eq(beat.adventureId, b.adventureId), eq(beat.campaignId, cid)));
          if (found.length !== targets.length) fail("Exit scene not found");
        }
      }
      if (a.kind === "npc") {
        const n = a.data as z.output<typeof CodexInput.npc>;
        await refs(faction, [n.factionId], "Faction");
        const threatId = npcThreatId(n.statSource);
        if (threatId) await checkThreats(tx, cid, [threatId]); // an Archetype's too: a known one, derived (§11.209)
        // A follower can't be turned into an Ally while an Agent has it: an Ally is never given (§11.208).
        if (a.id && !canGive(n.fightsAs)) {
          const [held] = await tx
            .select({ name: npc.name, followsId: npc.followsId })
            .from(npc)
            .where(and(eq(npc.id, a.id), eq(npc.campaignId, cid)));
          if (held?.followsId) fail(`${held.name} follows an Agent: take it back before making it an Ally`);
        }
      }
      if (a.kind === "location") {
        const parentId = (a.data as z.output<typeof CodexInput.location>).parentId;
        if (parentId && parentId === a.id) fail("A location can't be inside itself");
        checkHazards((a.data as z.output<typeof CodexInput.location>).hazardList);
        await refs(location, [parentId], "Parent location");
        // Nor inside a place that is inside it (issue #50). Only a saved place can have places inside; the action queue
        // serialises the campaign, so nothing moves between this read and the write. A save that keeps the parent
        // (REVEALED, an edit) passes, so a loop saved before this guard never locks a place.
        if (a.id && parentId) {
          const rows = await tx
            .select({ id: location.id, name: location.name, parentId: location.parentId })
            .from(location)
            .where(eq(location.campaignId, cid));
          const row = (id: string) => rows.find((l) => l.id === id);
          const parentOf = new Map(rows.map((l) => [l.id, l.id === a.id ? parentId : l.parentId]));
          if (row(a.id)?.parentId !== parentId && wouldCycle({ id: a.id, parentId, parentOf }))
            fail(`${row(a.id)?.name} can't go inside ${row(parentId)?.name}: it is already inside it`);
        }
      }
      if (a.kind === "item") {
        const i = a.data as z.output<typeof CodexInput.item>;
        checkHolder(i);
        checkWargear([i.wargearId]);
        await refs(location, [i.locationId], "Location");
        await refs(npc, [i.npcId], "NPC");
        // A given item is with an Agent now: TAKE BACK first (rules-flow.md §11.114). Its holder can't change, nor what
        // TAKE BACK finds on the sheet by (its name, catalogue entry and Powers); its notes can. `givenTo` itself is
        // server-owned, so CodexInput strips it and this save leaves it alone.
        if (a.id) {
          const [given] = await tx
            .select({ givenTo: item.givenTo, name: item.name, wargearId: item.wargearId, mods: item.mods })
            .from(item)
            .where(and(eq(item.id, a.id), eq(item.campaignId, cid)));
          const moved =
            i.locationId ||
            i.npcId ||
            i.name !== given?.name ||
            i.wargearId !== given?.wargearId ||
            JSON.stringify(i.mods) !== JSON.stringify(given?.mods);
          if (given?.givenTo && moved) fail(`${given.name} is with an Agent now: take it back first`);
        }
      }
      // A phone never shows a bare title in the mission log (rules-flow.md §11.150).
      if (a.kind === "adventure") {
        const m = a.data as z.output<typeof CodexInput.adventure>;
        if (m.shown && !m.brief.trim()) fail(`Write a brief before showing ${m.title || "the mission"} to the party`);
      }
      if (a.kind === "handout")
        await refs(character, (a.data as z.output<typeof CodexInput.handout>).audience, "Audience character");
      // First reveal stamps the time; later saves keep it (only an UPDATE can read the old value).
      if (a.kind === "handout")
        data.revealedAt = !data.revealed ? null : a.id ? sql`coalesce(${handout.revealedAt}, now())` : new Date();
      if (a.id) {
        const r = await tx
          .update(table)
          .set(data as never)
          .where(and(eq(table.id, a.id), eq(table.campaignId, cid)))
          .returning({ id: table.id });
        if (!r.length) fail("Not found");
        // Made an Ally while fielded: only the GM runs it now (§11.208).
        if (a.kind === "npc" && !canGive((a.data as z.output<typeof CodexInput.npc>).fightsAs))
          await releaseAllies(tx, { campaignId: cid, npcId: a.id });
        return { ok: true, id: a.id };
      }
      // A new beat goes last. The column default 0 would tie with the first beat once beat.reorder has numbered them.
      if (a.kind === "beat") {
        const adventureId = (a.data as z.output<typeof CodexInput.beat>).adventureId;
        const [{ m } = { m: null }] = await tx
          .select({ m: max(beat.order) })
          .from(beat)
          .where(and(eq(beat.adventureId, adventureId), eq(beat.campaignId, cid)));
        data.order = (m ?? -1) + 1;
      }
      const [row] = await tx
        .insert(table)
        .values({ ...data, campaignId: cid } as never)
        .returning({ id: table.id });
      return { ok: true, id: row!.id }; // the row was just inserted
    }

    // A Codex NPC given to an Agent as a follower (issue #350, §11.208), as an item is (§11.112): an open session, no Test.
    // `followsId` is server-owned, so a codex.save leaves it alone, as it does an item's givenTo.
    case "npc.give": {
      const [found] = await tx
        .select()
        .from(npc)
        .where(and(eq(npc.id, a.id), eq(npc.campaignId, cid)));
      if (!found) fail("NPC not found");
      const [agent] = await tx
        .select({ id: character.id, name: character.name })
        .from(character)
        .where(and(eq(character.id, a.characterId), eq(character.campaignId, cid)));
      if (!agent) fail("Character not found");
      if (!canGive(found.fightsAs)) fail(`${found.name} is an Ally: only the GM controls it, it can't be given`);
      if (found.followsId) fail(`${found.name} follows an Agent already: take it back first`);
      const [open] = await tx
        .select({ id: session.id })
        .from(session)
        .where(and(eq(session.campaignId, cid), isNull(session.endedAt)));
      if (!open) fail("Start a session first: followers are given at the table (rules-flow.md §11.208)");
      await tx.update(npc).set({ followsId: agent.id }).where(eq(npc.id, found.id));
      return { ok: true };
    }

    // TAKE BACK needs no session, as an item's doesn't (§11.114). A row of the current fight that the Agent's player ran
    // goes back to the GM; it stays an ally until the GM removes it.
    case "npc.takeBack": {
      const [found] = await tx
        .select({ name: npc.name, followsId: npc.followsId })
        .from(npc)
        .where(and(eq(npc.id, a.id), eq(npc.campaignId, cid)));
      if (!found) fail("NPC not found");
      if (!found.followsId) fail(`${found.name} follows no one`);
      await tx.update(npc).set({ followsId: null }).where(eq(npc.id, a.id));
      await releaseAllies(tx, { campaignId: cid, npcId: a.id, from: found.followsId });
      return { ok: true };
    }

    case "codex.delete": {
      const table = codexTable[a.kind];
      const r = await tx
        .delete(table)
        .where(and(eq(table.id, a.id), eq(table.campaignId, cid)))
        .returning({ id: table.id });
      if (!r.length) fail("Not found");
      // Beats list NPCs, handouts and items in uuid arrays, which have no FK to clear them.
      if (a.kind === "npc")
        await tx
          .update(beat)
          .set({
            npcIds: sql`array_remove(${beat.npcIds}, ${a.id}::uuid)`,
            onEntry: sql`array_remove(${beat.onEntry}, ${a.id}::uuid)`,
          })
          .where(eq(beat.campaignId, cid));
      if (a.kind === "handout")
        await tx
          .update(beat)
          .set({
            handoutIds: sql`array_remove(${beat.handoutIds}, ${a.id}::uuid)`,
            onEntry: sql`array_remove(${beat.onEntry}, ${a.id}::uuid)`,
          })
          .where(eq(beat.campaignId, cid));
      // The location FK clears locationId; its ON ENTRY pick goes too.
      if (a.kind === "location")
        await tx
          .update(beat)
          .set({ onEntry: sql`array_remove(${beat.onEntry}, ${a.id}::uuid)` })
          .where(eq(beat.campaignId, cid));
      if (a.kind === "item")
        await tx
          .update(beat)
          .set({ itemIds: sql`array_remove(${beat.itemIds}, ${a.id}::uuid)` })
          .where(eq(beat.campaignId, cid));
      // Exits name their target inside jsonb: keep the label, drop the target. The scene page's DONE and SKIP re-send
      // the whole beat, so a dangling id would make the save check refuse them.
      if (a.kind === "beat")
        await tx
          .update(beat)
          .set({
            exits: sql`(select jsonb_agg(case when e->>'beatId' = ${a.id} then jsonb_set(e, '{beatId}', 'null') else e end order by i)
              from jsonb_array_elements(${beat.exits}) with ordinality as t(e, i))`,
          })
          .where(and(eq(beat.campaignId, cid), sql`${beat.exits} @> ${JSON.stringify([{ beatId: a.id }])}::jsonb`));
      // A mission linked to it stays the Agent's, unlinked (§11.163): PARTY re-sends the whole list, which the link check
      // would refuse. An adventure takes its scenes with it.
      if (a.kind === "adventure" || a.kind === "beat") {
        const key = a.kind === "adventure" ? "adventureId" : "beatId";
        await tx
          .update(character)
          .set({
            objectives: sql`(select jsonb_agg(case when o->>'${sql.raw(key)}' = ${a.id} then o - 'adventureId' - 'beatId' else o end order by i)
              from jsonb_array_elements(${character.objectives}) with ordinality as t(o, i))`,
          })
          .where(
            and(
              eq(character.campaignId, cid),
              sql`${character.objectives} @> ${JSON.stringify([{ [key]: a.id }])}::jsonb`,
            ),
          );
      }
      return { ok: true };
    }

    case "beat.begin":
      return beginBeat(tx, { campaignId: cid, id: a.id, leave: a.leave, reveal: a.reveal });

    case "beat.reorder": {
      const rows = await tx
        .select({ id: beat.id })
        .from(beat)
        .where(and(eq(beat.adventureId, a.adventureId), eq(beat.campaignId, cid)));
      const ids = rows.map((r) => r.id);
      if (new Set(a.ids).size !== ids.length || !a.ids.every((x) => ids.includes(x)))
        fail("Reorder must list every beat exactly once");
      for (const [order, bid] of a.ids.entries()) await tx.update(beat).set({ order }).where(eq(beat.id, bid));
      return { ok: true };
    }

    // ADD FROM BOOK (issue #50): the place and everything inside it, from the server's own data, so the client never
    // sends book text. Parents come first in a place file, so one pass finds the subtree and one insert keeps it nested.
    case "codex.addPlaces": {
      const root = places.get(a.placeId) ?? fail(`Unknown place "${a.placeId}"`);
      const subtree = new Set([root.id]);
      for (const p of places.values()) if (p.parent && subtree.has(p.parent)) subtree.add(p.id);
      // ponytail: MAX_PLACES_PER_ADD keeps one action's insert small; a whole system goes in world by world.
      if (subtree.size > MAX_PLACES_PER_ADD)
        fail(`${root.name} holds ${subtree.size - 1} places; add the places inside it one by one`);
      await checkRefs(tx, { campaignId: cid, table: location, ids: [a.parentId], what: "Parent location" });
      const ids = new Map([...subtree].map((id) => [id, randomUUID()]));
      // One createdAt per row in book order, as import does: one transaction shares one now(), and lists load in
      // createdAt order.
      const t0 = Date.now();
      await tx.insert(location).values(
        // Every id in subtree came from places, and validate puts parents first, so each lookup below exists.
        [...subtree].map((id, i) => {
          const p = places.get(id)!;
          return {
            id: ids.get(id)!,
            campaignId: cid,
            name: p.name,
            parentId: p.id === root.id ? a.parentId : ids.get(p.parent!)!,
            gmNotes: placeNotes(p),
            createdAt: new Date(t0 + i),
          };
        }),
      );
      return { ok: true, id: ids.get(root.id)! };
    }

    // The Space Hulk Generator (issue #50 step 8, RR1 pp.6–11): the hulk with its origins, occupants, objective and
    // Stage 4 hazards, and its rooms inside it; or, with no hulk, more rooms inside a place already here (§11.102). The
    // client sends row ids only, as with ADD FROM BOOK.
    case "codex.addHulk": {
      if (!a.hulk && (!a.parentId || !a.rooms.length)) fail("Pick a room, and the place it goes inside");
      await checkRefs(tx, { campaignId: cid, table: location, ids: [a.parentId], what: "Parent location" });
      const rowOf = (t: HulkTable, rowId: string) =>
        t.rows.find((r) => r.id === rowId) ?? fail(`"${rowId}" isn't on the ${t.name}`);
      const rooms = a.rooms.map((r) => rowOf(spaceHulk.rooms, r));
      const h = a.hulk;
      const hulkId = h ? randomUUID() : null;
      // One createdAt per row, as addPlaces does, so the rooms list in the order they were rolled.
      const t0 = Date.now();
      const rows: (typeof location.$inferInsert)[] = rooms.map((r, i) => ({
        id: randomUUID(),
        campaignId: cid,
        name: r.name,
        parentId: hulkId ?? a.parentId,
        gmNotes: roomNotes(spaceHulk, r),
        createdAt: new Date(t0 + 1 + i),
      }));
      if (h && hulkId)
        rows.unshift({
          id: hulkId,
          campaignId: cid,
          name: h.name,
          parentId: a.parentId,
          gmNotes: hulkNotes(spaceHulk, {
            origins: h.origins.map((o) => rowOf(spaceHulk.origin, o)),
            occupants: rowOf(spaceHulk.occupants, h.occupants),
            objective: rowOf(spaceHulk.objectives, h.objective),
          }),
          // Every Stage 4 row reads "while aboard this vessel", so it sits on the hulk, not a room (§11.102).
          hazardList: [...new Set(h.hazards)].map((hazardId) => {
            if (!hulkHazardIds.has(hazardId)) fail(`"${hazardId}" isn't on the space hulk Hazards Table`);
            return { id: randomUUID(), kind: "book" as const, hazardId, variant: null };
          }),
          createdAt: new Date(t0),
        });
      await tx.insert(location).values(rows);
      // Without a hulk, the guard at the top of this case made sure parentId is set.
      return { ok: true, id: hulkId ?? a.parentId! };
    }

    // FROM LOOT TABLE (issue #51): one item per piece (§11.113), loose, with the printed result in GM NOTES. Ammo,
    // grenades, Wealth and boons aren't items: GIVE refuses them, so the notes tell the GM to award them in PARTY.
    case "codex.addLoot": {
      const { table, row } = loot.get(a.rowId) ?? fail(`Unknown loot row "${a.rowId}"`);
      const fault = a.faultId ? loot.get(a.faultId) : undefined;
      if (a.faultId && (!fault || fault.table.id !== table.faults))
        fail(`"${a.faultId}" isn't on the fault table for ${table.name}`);
      const picks = row.items.filter((it) => it.pick).length;
      if (a.picks.length !== picks) fail(`Pick ${picks} catalogue item${picks === 1 ? "" : "s"} for ${row.name}`);
      const { tier } = await campaignRules(tx, cid);
      const count = (c: number | Parameters<typeof roll>[0]) => (typeof c === "number" ? c : roll(c));
      const award = [
        ...row.ammo.map((x) => `${count(x.count)} ${x.kind} Ammo`),
        ...(row.wealth ? [`${row.wealth} Wealth`] : []),
      ];
      const made: { name: string; wargearId: string | null; mods: UpgradeMod[] }[] = [];
      let p = 0;
      for (const it of row.items) {
        // A pick is the GM's choice, in order (the count was checked above); anything else is the row's own.
        const id = it.pick ? a.picks[p++] : it.wargearId;
        const entry = id ? (wargear.get(id) ?? fail(`Unknown wargear "${id}"`)) : undefined;
        if (it.pick && !(entry && wargearMatches(entry, it.pick, { tier, newTier: tier })))
          fail(`${entry?.name ?? id} isn't one ${row.name} offers`);
        // LootItem holds a wargearId, a pick or a name, so one of these is there.
        const name = (it.pick ? undefined : it.name) ?? entry?.name ?? fail(`${row.name} names no item`);
        const n = count(it.count);
        if (entry?.kind === "ammo" || entry?.kind === "grenade") award.push(`${n} × ${name}`);
        else for (let i = 0; i < n; i++) made.push({ name, wargearId: entry?.id ?? null, mods: it.mods });
      }
      if (!made.length) fail(`${row.name} makes no item: award it in PARTY`);
      if (made.length > MAX_LOOT_ITEMS)
        fail(`${row.name} would make ${made.length} items, more than ${MAX_LOOT_ITEMS}`);
      const gmNotes = lootNotes({ table, row, roll: a.roll, fault: fault?.row, award });
      // Lists load in createdAt order, and now() is the same for the whole transaction: each item gets its own ms.
      const t0 = Date.now();
      const rows = await tx
        .insert(item)
        .values(made.map((m, i) => ({ ...m, gmNotes, campaignId: cid, createdAt: new Date(t0 + i) })))
        .returning({ id: item.id });
      return { ok: true, id: rows[0]!.id }; // at least one row was just inserted
    }

    // The Holy Relic creator (RR2 pp.12–19): one loose item, the catalogue entry its Form became, its Power's changes
    // where a weapon profile holds them (§11.116), and every roll with its text in GM NOTES.
    case "codex.addRelic": {
      const c = relics;
      const row = <R extends { id: string }>(t: { name: string; rows: R[] }, id: string) =>
        t.rows.find((x) => x.id === id) ?? fail(`"${id}" isn't on the ${t.name}`);
      const form = row(c.form, a.form);
      const powers = c.powers.find((p) => p.kind === form.kind)!; // validate holds one table per kind
      const power = row(powers, a.power);
      const enemy = a.enemy ? row(c.enemies, a.enemy) : undefined;
      if (enemy && !power.enemy) fail(`${power.name} names no enemy`);
      const entry = wargear.get(a.wargearId) ?? fail(`Unknown wargear "${a.wargearId}"`);
      const { tier } = await campaignRules(tx, cid);
      if (!wargearMatches(entry, form.pick, { tier, newTier: tier })) fail(`${entry.name} isn't a ${form.name}`);
      const gmNotes = relicNotes({
        creator: c,
        form,
        item: `${entry.name} (${sourceCite(entry)})`,
        owner: row(c.owners, a.owner),
        anointment: row(c.anointments, a.anointment),
        power: { ...power, kind: form.kind },
        oddity: row(c.oddities, a.oddity),
        enemy,
      });
      const [made] = await tx
        .insert(item)
        .values({
          campaignId: cid,
          name: a.name ?? `Relic ${entry.name}`,
          wargearId: entry.id,
          gmNotes,
          mods: entry.weapon ? power.mods : [], // on anything else the Power stays in the notes (§11.116)
        })
        .returning({ id: item.id });
      return { ok: true, id: made!.id }; // the row was just inserted
    }
  }
}
