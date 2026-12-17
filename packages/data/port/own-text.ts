// What a GM's own Threat may carry as text, and what it may not (rules-flow §11.217). A custom Threat is often a clone of
// a book Threat, so its text may be the book's, and the book's text never goes out (CLAUDE.md, copyright): any text this
// repo's data holds anywhere a Threat's text can be copied from is left out, whole or sentence by sentence.
import { threatCite, threatFromArchetype, type Threat } from "@wg/shared";
import { creationCatalogue, scenePresets, threats, wargearList } from "../index.ts";

const RUIN_ACTIONS_TABLE = "threat-assessment-ruin-actions";
const MIN_WORDS = 5;

// Case, whitespace and the punctuation around a text are not content.
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const words = (s: string) => (s === "" ? 0 : s.split(" ").length);
// A sentence with the whitespace after it, so a kept text keeps its own line breaks.
const sentencesOf = (text: string) => text.match(/[^.!?]*[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [];

interface Sources {
  whole: Set<string>;
  sentences: Set<string>;
}
let cached: Sources | undefined;
function sources(): Sources {
  if (cached) return cached;
  const texts: string[] = [];
  const abilityTexts = (list: Threat["abilities"]) => list.forEach((a) => a.text && texts.push(a.text));
  for (const t of threats.values()) {
    abilityTexts(t.abilities);
    abilityTexts(t.mobAbilities);
    for (const b of t.bonuses) texts.push(b.text);
    for (const o of t.options) {
      texts.push(o.text);
      abilityTexts(o.abilities);
    }
  }
  // The Ruin Actions table, as the editor offers a row (`ruinAbility`): the text, then the cite in brackets.
  for (const table of scenePresets().pools.filter((p) => p.id === RUIN_ACTIONS_TABLE))
    for (const row of table.rows) {
      texts.push(row.text);
      texts.push(`${row.text} (${threatCite({ source: table.source, page: row.page ?? table.page })})`);
    }
  // What `threatFromArchetype` writes: Archetype abilities, Talents, Powers and Wargear, in the block's bonuses.
  const catalogue = { ...creationCatalogue(), wargear: wargearList() };
  for (const a of catalogue.archetypes) {
    for (const r of a.abilities) texts.push(r.text);
    for (const b of threatFromArchetype(a, 1, catalogue).bonuses) texts.push(b.text);
  }
  for (const t of catalogue.talents) texts.push(t.effect);
  const whole = new Set(texts.map(norm).filter(Boolean));
  const sentences = new Set<string>();
  for (const t of texts)
    for (const s of sentencesOf(t)) {
      const n = norm(s);
      if (words(n) >= MIN_WORDS) sentences.add(n);
    }
  return (cached = { whole, sentences });
}

/** The GM's part of a text: "" when all of it is the book's, `partly` when some sentences were. */
export function ownPart(text: string): { text: string; bookWhole: boolean; partly: boolean } {
  const { whole, sentences } = sources();
  const n = norm(text);
  if (n === "" || whole.has(n)) return { text: "", bookWhole: n !== "", partly: false };
  const parts = sentencesOf(text).map((s) => ({ s, book: words(norm(s)) >= MIN_WORDS && sentences.has(norm(s)) }));
  const long = parts.filter((p) => words(norm(p.s)) >= MIN_WORDS);
  if (long.length > 0 && long.every((p) => p.book)) return { text: "", bookWhole: true, partly: false };
  const kept = parts.filter((p) => !p.book).map((p) => p.s);
  return { text: kept.join("").trim(), bookWhole: false, partly: kept.length < parts.length };
}
