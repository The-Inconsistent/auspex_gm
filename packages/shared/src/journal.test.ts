import { test } from "node:test";
import assert from "node:assert/strict";
import { Action, draftRecap, journalLabel } from "./index.ts";

const e = (a: unknown, extra: object = {}) => ({ action: Action.parse(a), ...extra });
const id = "00000000-0000-4000-8000-000000000001";

test("a fight, the loot and the XP become recap lines", () => {
  const lines = draftRecap([
    e({ type: "encounter.start" }),
    e({ type: "combatant.addThreat", threatId: "ork-boy", mobCount: 6 }),
    e({ type: "combatant.addThreat", threatId: "ork-nob", label: "Big Nob" }),
    e({ type: "encounter.newRound" }),
    e({ type: "combatant.remove", id }),
    e({ type: "encounter.end" }),
    e({ type: "character.giveItem", id, itemId: id }),
    e({ type: "pool.adjust", pool: "glory", delta: -2 }),
    e({ type: "session.end", xp: 20 }),
  ]);
  assert.deepEqual(lines, [
    "Fight 1, 2 Rounds: ork-boy x6, Big Nob.",
    "1 combatant removed from the fight.",
    "1 item given out.",
    "glory pool down 2.",
    "20 XP awarded.",
  ]);
});

test("undone entries and undo entries are skipped", () => {
  const lines = draftRecap([
    e({ type: "encounter.start" }, { undoneBy: id }),
    e({ type: "journal.undo", entryId: id }, { undoes: id }),
    e({ type: "session.end", xp: 5 }),
  ]);
  assert.deepEqual(lines, ["5 XP awarded."]);
});

test("each fight in a session gets its own number", () => {
  const lines = draftRecap([
    e({ type: "encounter.start" }),
    e({ type: "combatant.addThreat", threatId: "ork-boy" }),
    e({ type: "encounter.end" }),
    e({ type: "encounter.start" }),
    e({ type: "combatant.addThreat", threatId: "ork-nob" }),
    e({ type: "encounter.end" }),
  ]);
  assert.deepEqual(lines, ["Fight 1: ork-boy.", "Fight 2: ork-nob."]);
});

const names: Record<string, string> = { [id]: "Brother A", "00000000-0000-4000-8000-000000000002": "Relic Bolter" };
const nameOf = (x: string) => names[x];
const label = (a: unknown) => journalLabel(Action.parse(a), nameOf);

test("labels read like the tracker's log, with names where the lookup has them", () => {
  assert.equal(label({ type: "combatant.adjust", id, wounds: 2 }), "Brother A: +2 Wounds");
  assert.equal(label({ type: "combatant.adjust", id, wounds: -1, shock: 3 }), "Brother A: \u22121 Wounds, +3 Shock");
  assert.equal(label({ type: "character.adjust", id, traumatic: 1 }), "Brother A: +1 Traumatic Injury");
  assert.equal(label({ type: "pool.adjust", pool: "glory", delta: -1 }), "Glory \u22121");
  assert.equal(label({ type: "turn.start", id }), "Brother A acting");
  assert.equal(label({ type: "turn.seize", id }), "Seize: Brother A acting");
  assert.equal(label({ type: "combatant.addCharacter", characterId: id }), "Add Brother A to the fight");
  assert.equal(label({ type: "combatant.addThreat", threatId: "ork-boy", mobCount: 6 }), "Add ork-boy x6 to the fight");
  assert.equal(
    label({ type: "combatant.addThreat", threatId: "ork-nob", label: "Big Nob" }),
    "Add Big Nob to the fight",
  );
  assert.equal(label({ type: "combatant.remove", id }), "Remove Brother A from the fight");
  assert.equal(
    label({ type: "character.giveItem", id, itemId: "00000000-0000-4000-8000-000000000002" }),
    "Give Relic Bolter to Brother A",
  );
  assert.equal(label({ type: "codex.save", kind: "item", data: { name: "Servo-skull" } }), "Add item Servo-skull");
  assert.equal(label({ type: "session.start" }), "Session started");
  assert.equal(label({ type: "encounter.newRound" }), "New Round");
});

test("the fight's turn flow, a scene begun and a whisper read in the table's words", () => {
  assert.equal(label({ type: "encounter.begin" }), "Begin Round 1");
  assert.equal(label({ type: "encounter.ambush", side: "threats", ambushed: true }), "Threats ambushed");
  assert.equal(label({ type: "turn.hold" }), "Turn ended, action held");
  assert.equal(label({ type: "turn.interrupt", id }), "Brother A interrupts");
  assert.equal(label({ type: "turn.mark", id, acted: false }), "Brother A: not yet");
  assert.equal(label({ type: "turn.back" }), "Turn back");
  assert.equal(label({ type: "combatant.manifest", id, power: "Smite" }), "Brother A manifests Smite");
  assert.equal(label({ type: "beat.begin", id }), "Begin Brother A");
  assert.equal(label({ type: "whisper.send", to: [id], text: "the vault is trapped" }), "Whisper to Brother A");
  assert.equal(label({ type: "beat.reorder", adventureId: id, ids: [id] }), "Scene reorder");
});

test("an unknown name falls back, and a type with no label of its own is spelled out", () => {
  const none = (a: unknown) => journalLabel(Action.parse(a), () => undefined);
  assert.equal(none({ type: "combatant.adjust", id, wounds: 1 }), "Someone: +1 Wounds");
  assert.equal(none({ type: "combatant.remove", id }), "Remove a combatant from the fight");
  assert.equal(none({ type: "journal.undo", entryId: id }), "Undo");
  assert.equal(label({ type: "journal.undo", entryId: id }), "Undo \u201cBrother A\u201d");
  assert.equal(none({ type: "character.respite", id }), "Character respite");
  assert.equal(none({ type: "test.close" }), "Test close");
});

test("a recap with names says who was removed and what went to whom", () => {
  const lines = draftRecap(
    [
      e({ type: "encounter.start" }),
      e({ type: "combatant.addThreat", threatId: "ork-nob" }),
      e({ type: "combatant.remove", id }),
      e({ type: "encounter.end" }),
      e({ type: "character.giveItem", id, itemId: "00000000-0000-4000-8000-000000000002" }),
    ],
    (x) => (x === "ork-nob" ? "Ork Nob" : nameOf(x)),
  );
  assert.deepEqual(lines, [
    "Fight 1: Ork Nob.",
    "Removed from the fight: Brother A.",
    "Given out: Relic Bolter to Brother A.",
  ]);
});

test("allies and given NPCs read apart from the Threats, with names and without", () => {
  const npc = "00000000-0000-4000-8000-000000000003";
  const entries = [
    e({ type: "encounter.start" }),
    e({ type: "combatant.addThreat", threatId: "ork-boy", mobCount: 6 }),
    e({ type: "combatant.addThreat", threatId: "ork-nob", ally: true, npcId: npc }),
    e({ type: "encounter.end" }),
    e({ type: "npc.give", id: npc, characterId: id }),
  ];
  assert.deepEqual(
    draftRecap(entries, (x) => (x === npc ? "Skitarii Vigil" : x === "ork-boy" ? "Ork Boy" : nameOf(x))),
    ["Fight 1: Ork Boy x6, with Skitarii Vigil beside them.", "Given out: Skitarii Vigil to Brother A."],
  );
  assert.deepEqual(draftRecap(entries), ["Fight 1: ork-boy x6, with ork-nob beside them.", "1 follower given out."]);
  assert.equal(
    journalLabel(Action.parse({ type: "npc.give", id: npc, characterId: id }), (x) =>
      x === npc ? "Vigil" : nameOf(x),
    ),
    "Give Vigil to Brother A",
  );
  assert.equal(
    journalLabel(Action.parse({ type: "npc.takeBack", id: npc }), (x) => (x === npc ? "Vigil" : nameOf(x))),
    "Take Vigil back",
  );
});

test("an XP award to one Agent: its label, and its recap line before the session's XP (§11.210)", () => {
  assert.equal(
    label({ type: "character.awardXp", id, amount: 4, reason: "cracked the cipher" }),
    "+4 XP to Brother A · cracked the cipher",
  );
  assert.equal(label({ type: "character.awardXp", id, amount: 2 }), "+2 XP to Brother A");
  const lines = draftRecap(
    [
      e({ type: "character.awardXp", id, amount: 4, reason: "cracked the cipher" }),
      e({ type: "character.awardXp", id, amount: 1 }, { undoneBy: id }),
      e({ type: "session.end", xp: 10 }),
    ],
    nameOf,
  );
  assert.deepEqual(lines, ["Bonus XP: Brother A +4.", "10 XP awarded."], "every seat reads the recap: no reason");
});

test("an XP award is 1 to 100 XP, never negative (Core p.146, §11.210)", () => {
  const ok = (a: object) => Action.safeParse({ type: "character.awardXp", id, ...a }).success;
  assert.ok(ok({ amount: 1 }));
  assert.ok(ok({ amount: 100, reason: "x".repeat(100) }));
  assert.ok(!ok({ amount: 0 }));
  assert.ok(!ok({ amount: -4 }));
  assert.ok(!ok({ amount: 101 }));
  assert.ok(!ok({ amount: 2.5 }));
  assert.ok(!ok({ amount: 4, reason: "x".repeat(101) }));
});
