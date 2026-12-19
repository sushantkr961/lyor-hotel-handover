/**
 * Keyword reader used when the AI is not configured, times out, or returns something invalid.
 * It is deliberately simple and cautious; every reading still goes through the manager's review,
 * and the UI labels it "Keyword reading (AI unavailable)".
 */
import type { EventFields } from "../domain/types";
import type { InterpretContext, LineReading } from "./types";

const REF = /\b([A-Z]{1,3}\d{1,4}[A-Z]?)\b/g;

function findRooms(text: string, known: number[]): number[] {
  const found = [...text.matchAll(/\b(\d{3,4})\b/g)].map((m) => Number(m[1]));
  const inRegister = found.filter((n) => known.includes(n));
  return [...new Set(inRegister.length ? inRegister : found.filter((n) => n >= 100 && n < 10000))];
}

function findRef(text: string, rooms: number[]): string | null {
  for (const m of text.matchAll(REF)) {
    if (!rooms.includes(Number(m[1]))) return m[1];
  }
  return null;
}

/** The one defect reference in a message, or null if there are none or several. */
export function onlyRef(text: string): string | null {
  const refs = new Set([...text.matchAll(REF)].map((m) => m[1]));
  return refs.size === 1 ? [...refs][0] : null;
}

const has = (text: string, re: RegExp) => re.test(text);

const NEGATION = /\b(not|never|cannot|no(?! longer)|yet to|unable to|(is|are|was|were|has|have|had|do|does|did|ca|could|wo|would|should)n'?t)\b/;

/**
 * True when a negation comes before one of the words in the same clause ("not released", "hasn't arrived"),
 * or the message says "not yet" anywhere. When unsure this leans towards true, which holds the room.
 */
function negated(lower: string, words: RegExp): boolean {
  if (!has(lower, words)) return false;
  if (has(lower, /\bnot yet\b/)) return true;
  return lower.split(/[.,;!?]|\s[-–—]\s|\bbut\b/).some((clause) => {
    const not = clause.match(NEGATION);
    return not !== null && has(clause.slice(not.index! + not[0].length), words);
  });
}

/** First sentence, without a leading "B42:" reference, cut at a word boundary. */
export function shortSummary(text: string, max = 90): string {
  let s = text.replace(/^[A-Z]{1,3}\d{1,4}[A-Z]?\s*[:\-–]\s*/, "").trim();
  s = s.split(/(?<=[.!?])\s/)[0].replace(/[.!?]+$/, "").trim() || text.trim();
  if (s.length > max) s = s.slice(0, max).replace(/\s+\S*$/, "") + "…";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fallbackRead(body: string, ctx: InterpretContext): EventFields[] {
  const text = body.replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase().replace(/[‘’]/g, "'");
  const rooms = findRooms(text, ctx.rooms.map((r) => r.room));
  const statedRef = findRef(text, rooms);
  let defectRef = statedRef;
  const base: EventFields = { type: "info_only", defectRef: null, rooms, severity: null, ambiguous: false, disposition: null, kitStatus: null, summary: shortSummary(text) };

  // Link to an open defect when the message names its room but not its reference.
  if (!defectRef && rooms.length) {
    const open = ctx.openDefects.filter((d) => d.rooms.some((r) => rooms.includes(r)));
    if (open.length === 1) defectRef = open[0].ref;
  }

  if (has(lower, /\bforward(ed|ing)?\b|\bfwd\b/)) return [base];

  if (has(lower, /\bkit\b|signed for|received|lamp arrived|delivered to/) && has(lower, /\b(meera|kit|signed|received|complete|full)\b/)) {
    const partial = has(lower, /partial|missing|outstanding|short|not (yet )?(all|complete)|incomplete/) || negated(lower, /complete|full|received|signed|arrived|delivered|all items/);
    if (has(lower, /complete|full|received|signed for|all items/) || partial) {
      return [{ ...base, type: "kit_confirmed", kitStatus: partial ? "PARTIAL" : "COMPLETE" }];
    }
  }

  if (has(lower, /re-?inspect|inspection|\bqa\b.*\b(pass|passed|hold|fail)/) || negated(lower, /\bpass(ed)?\b/)) {
    const notPassed = negated(lower, /\bpass(ed)?\b|\bok\b|clear|\bdone\b|complete|finished/);
    const disposition = has(lower, /\bfail(ed)?\b/) ? "FAIL" : has(lower, /\bhold\b/) || notPassed ? "HOLD" : has(lower, /\bpass(ed)?\b|\bok\b|clear/) ? "PASS" : null;
    if (disposition) return [{ ...base, type: "inspection_recorded", disposition }];
  }

  const ambiguousWords = has(lower, /\beither\b|\bor\b|not sure which|can't (see|tell)/) && rooms.length > 1;
  const locatedWords = /\b(?:is in|it's in|it is in|located in|found in|identified (?:as|in)|turned out to be(?: in)?)\s+(?:room\s+)?(\d{3,4})\b/;
  const located = lower.match(locatedWords);
  if (defectRef && located && !negated(lower, locatedWords)) {
    return [{ ...base, type: "defect_room_identified", defectRef, rooms: [Number(located[1])] }];
  }

  const releaseWords = /\b(released?|cleared?|resolved|fixed|sorted|closed|done|ok now|fine now|opens now|works now|working now|adjusted|repaired|replaced)\b/;
  const blockWords = /\bblock(ing|ed)?\b|\bfail(ed|s)?\b|broken|cracked|leak|won't|will not|doesn't|does not|can't|cannot|not working|damaged|missing|unsafe|hold\b/;
  const cosmeticWords = /cosmetic|punch ?list|minor|scuff|scratch|crooked|smudge/;
  const cosmetic = has(lower, cosmeticWords) && !negated(lower, cosmeticWords);

  if (has(lower, /\b(downgrade|upgrade|reclassif|now cosmetic|actually cosmetic|is blocking|now blocking)/) && defectRef) {
    return [{ ...base, type: "defect_reclassified", defectRef, severity: cosmetic ? "cosmetic" : "blocking" }];
  }
  const explicitWords = /no longer block|not blocking any ?more|\bunblock(ed)?\b/;
  const explicitRelease = has(lower, explicitWords) && !negated(lower, explicitWords);
  if (!explicitRelease && (negated(lower, releaseWords) || negated(lower, explicitWords))) {
    // "Not fixed" / "do not release": never a release. If it's already on record there is nothing to add; otherwise hold the rooms.
    const known = ctx.openDefects.find((d) => d.ref === defectRef);
    const onRecord = known && rooms.every((r) => known.rooms.includes(r)) && (known.severity === "blocking" || statedRef !== null);
    if (onRecord || !rooms.length) return [{ ...base, defectRef: known ? defectRef : null }];
    return [{ ...base, type: "defect_opened", defectRef: statedRef, severity: "blocking", ambiguous: ambiguousWords }];
  }
  if (explicitRelease || (has(lower, releaseWords) && !has(lower, /\bblock(ing|ed)?\b/))) {
    return [{ ...base, type: "defect_released", defectRef }];
  }
  if (cosmetic && rooms.length) {
    return [{ ...base, type: "defect_opened", defectRef, severity: "cosmetic", ambiguous: ambiguousWords }];
  }
  if ((has(lower, blockWords) || negated(lower, cosmeticWords)) && rooms.length) {
    return [{ ...base, type: "defect_opened", defectRef, severity: "blocking", ambiguous: ambiguousWords }];
  }
  return [base];
}

export function fallbackReadAll(lines: { lineNo: number; body: string }[], ctx: InterpretContext, reason: string): LineReading[] {
  return lines.map((l) => ({ lineNo: l.lineNo, events: fallbackRead(l.body, ctx), interpreter: "fallback" as const, confidence: 0.4, note: reason }));
}
