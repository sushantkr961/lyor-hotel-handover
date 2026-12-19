/**
 * The rules engine: evidence in, decisions out. Pure and deterministic.
 *
 * A room goes on the client list only when ALL of these hold (client email, 13:00):
 *   scope   - the register marks it "tonight"
 *   qa      - its latest QA inspection, by event time, is a PASS
 *   kit     - Meera has confirmed the full kit
 *   defects - no open blocking defect could apply to it
 * Anything missing or unclear holds the room. Nothing here can be overridden by hand.
 */
import {
  canConfirmKit,
  canDowngradeDefect,
  canIdentifyDefectRoom,
  canRecordInspection,
  canReleaseDefect,
  HOTEL_OPENING_TEAM,
  QA_LEAD,
  SITE_STORES,
} from "./authority";
import { compareTime, formatClock, maxTime } from "./time";
import type {
  Blocker,
  ChatEvent,
  ChatMessage,
  Check,
  DefectState,
  EvaluationResult,
  Evidence,
  EvidenceItem,
  InspectionRecord,
  IsoTime,
  KitRecord,
  RoomDecision,
  SourceRef,
} from "./types";

export const IN_SCOPE = "tonight";

interface Note {
  rooms: number[];
  at: IsoTime;
  label: string;
  counted: boolean;
  info?: boolean;
  note: string | null;
  source: SourceRef;
}

interface OrderedEvent {
  event: ChatEvent;
  message: ChatMessage;
  source: SourceRef;
}

/** Events in the order they happened: message time, then arrival order, then position in the message. */
export function orderEvents(evidence: Evidence): OrderedEvent[] {
  const byId = new Map(evidence.messages.map((m) => [m.id, m]));
  const out: OrderedEvent[] = [];
  for (const event of evidence.events) {
    const message = byId.get(event.messageId);
    if (!message) continue; // an event without its message cannot be traced, so it never counts
    out.push({ event, message, source: { kind: "chat", messageId: message.id, line: message.raw } });
  }
  out.sort(
    (a, b) =>
      compareTime(a.message.at, b.message.at) ||
      a.message.seq - b.message.seq ||
      a.event.idx - b.event.idx,
  );
  return out;
}

function who(m: ChatMessage): string {
  return m.authorRole ? `${m.authorName} (${m.authorRole})` : m.authorName;
}

function uniq(nums: number[]): number[] {
  return [...new Set(nums)].sort((a, b) => a - b);
}

/** Latest record by time. If two records share the latest minute and disagree, return null (unclear → hold). */
function latest<T extends { at: IsoTime }>(items: T[], same: (a: T, b: T) => boolean): { item: T | null; conflict: T[] } {
  if (items.length === 0) return { item: null, conflict: [] };
  const sorted = [...items].sort((a, b) => compareTime(a.at, b.at));
  const last = sorted[sorted.length - 1];
  const tied = sorted.filter((x) => compareTime(x.at, last.at) === 0);
  if (tied.some((x) => !same(x, last))) return { item: null, conflict: tied };
  return { item: last, conflict: [] };
}

export function evaluate(evidence: Evidence): EvaluationResult {
  const warnings: string[] = [];
  const registered = new Set(evidence.rooms.map((r) => r.room));
  const notes: Note[] = [];

  const inspections: InspectionRecord[] = [...evidence.inspections];
  const kits: KitRecord[] = evidence.kits.filter((k) => {
    if (canConfirmKit(k.receiver)) return true;
    notes.push({
      rooms: [k.room],
      at: k.at,
      label: `Kit receipt ${k.ref}: ${k.status.toLowerCase()} (${k.receiver})`,
      counted: false,
      note: `Doesn't count: only ${SITE_STORES.title} can confirm kit.`,
      source: k.source,
    });
    return false;
  });

  const defects = new Map<string, DefectState>();
  const ordered = orderEvents(evidence);

  const findTarget = (ref: string | null, rooms: number[]): DefectState | null | "ambiguous" => {
    if (ref) return defects.get(ref.toUpperCase()) ?? null;
    const candidates = [...defects.values()].filter((d) => d.open && d.rooms.some((r) => rooms.includes(r)));
    if (candidates.length === 1) return candidates[0];
    return candidates.length > 1 ? "ambiguous" : null;
  };

  for (const { event: e, message: m, source } of ordered) {
    const rooms = uniq(e.rooms);
    for (const r of rooms) {
      if (!registered.has(r)) warnings.push(`${formatClock(m.at)} ${m.authorName} mentions room ${r}, which isn't on the register. Ignored for that room.`);
    }
    const author = who(m);
    const base = { at: m.at, source };

    switch (e.type) {
      case "defect_opened": {
        const severity = e.severity ?? "blocking"; // unclear severity is treated as blocking
        const ref = (e.defectRef ?? `Unlabelled ${formatClock(m.at)} ${m.authorName}`).toUpperCase();
        const existing = defects.get(ref);
        if (existing) {
          existing.open = true;
          existing.rooms = uniq([...existing.rooms, ...rooms]);
          existing.ambiguous = (existing.ambiguous || e.ambiguous) && existing.rooms.length > 1;
          existing.severity = canDowngradeDefect(m.authorName) ? severity : existing.severity === "blocking" || severity === "blocking" ? "blocking" : "cosmetic";
          existing.sources.push(source);
        } else {
          defects.set(ref, {
            ref,
            labelled: Boolean(e.defectRef),
            rooms,
            ambiguous: e.ambiguous && rooms.length > 1,
            severity,
            open: true,
            summary: e.summary,
            openedBy: author,
            openedAt: m.at,
            sources: [source],
          });
        }
        const d = defects.get(ref)!;
        notes.push({
          ...base,
          rooms,
          label: `${author}: ${d.ref} ${severity === "blocking" ? "blocking defect" : "cosmetic, punch list"}`,
          counted: true,
          note: canReleaseDefect(m.authorName) || severity === "cosmetic" ? null : `Reported by ${author}, not QA. Held to be safe.`,
        });
        break;
      }

      case "defect_released": {
        const target = findTarget(e.defectRef, rooms);
        const affected = target && target !== "ambiguous" ? target.rooms : rooms;
        if (!canReleaseDefect(m.authorName)) {
          notes.push({ ...base, rooms: affected, label: `${author} says it's fixed`, counted: false, note: `Doesn't count: only ${QA_LEAD.title} can release a blocking defect.` });
        } else if (target === "ambiguous") {
          notes.push({ ...base, rooms: affected, label: `${author} released a defect`, counted: false, note: "Doesn't count yet: the room has more than one open defect and the message doesn't say which." });
        } else if (!target) {
          notes.push({ ...base, rooms: affected, label: `${author} released ${e.defectRef ?? "a defect"}`, counted: false, note: "No matching open defect found." });
        } else if (rooms.length && target.rooms.some((r) => !rooms.includes(r))) {
          // "306 is clear" must not close a defect that may be in 307.
          const left = target.rooms.filter((r) => !rooms.includes(r)).join(", ");
          notes.push({ ...base, rooms: uniq([...affected, ...rooms]), label: `${author} released ${target.ref} for ${rooms.join(", ")}`, counted: false, note: `Doesn't count: ${target.ref} could still affect ${left}, which this message doesn't release.` });
        } else {
          target.open = false;
          target.sources.push(source);
          notes.push({ ...base, rooms: target.rooms, label: `${author} released ${target.ref}`, counted: true, note: null });
        }
        break;
      }

      case "defect_room_identified": {
        const target = findTarget(e.defectRef, rooms);
        if (!canIdentifyDefectRoom(m.authorName)) {
          notes.push({ ...base, rooms, label: `${author} says which room has the defect`, counted: false, note: `Doesn't count: only ${QA_LEAD.title} can say which room a defect is in.` });
        } else if (!target || target === "ambiguous" || rooms.length !== 1) {
          notes.push({ ...base, rooms, label: `${author} identified a room`, counted: false, note: "Couldn't tell which defect or room this refers to." });
        } else {
          const before = target.rooms;
          target.rooms = rooms;
          target.ambiguous = false;
          target.sources.push(source);
          notes.push({ ...base, rooms: uniq([...before, ...rooms]), label: `${author}: ${target.ref} is in room ${rooms[0]}`, counted: true, note: null });
        }
        break;
      }

      case "defect_reclassified": {
        const target = findTarget(e.defectRef, rooms);
        const severity = e.severity ?? "blocking";
        if (!target || target === "ambiguous") {
          notes.push({ ...base, rooms, label: `${author} reclassified a defect`, counted: false, note: "Couldn't tell which defect this refers to." });
        } else if (severity === "cosmetic" && !canDowngradeDefect(m.authorName)) {
          notes.push({ ...base, rooms: target.rooms, label: `${author} says ${target.ref} is cosmetic`, counted: false, note: `Doesn't count: only ${QA_LEAD.title} can downgrade a defect.` });
        } else {
          target.severity = severity;
          target.sources.push(source);
          notes.push({ ...base, rooms: target.rooms, label: `${author}: ${target.ref} is ${severity}`, counted: true, note: null });
        }
        break;
      }

      case "inspection_recorded": {
        const disposition = e.disposition ?? "HOLD"; // an inspection without a clear result is not a pass
        if (!canRecordInspection(m.authorName)) {
          notes.push({ ...base, rooms, label: `${author} reports inspection ${disposition}`, counted: false, note: `Doesn't count: only ${QA_LEAD.title} records QA inspections.` });
          break;
        }
        rooms.forEach((room, i) =>
          inspections.push({ ref: `Chat ${formatClock(m.at)}${rooms.length > 1 ? `-${i + 1}` : ""}`, room, at: m.at, disposition, by: m.authorName, source }),
        );
        notes.push({ ...base, rooms, label: `${author}: QA inspection ${disposition}`, counted: true, note: null });
        break;
      }

      case "kit_confirmed": {
        const status = e.kitStatus ?? "PARTIAL"; // unclear means not confirmed complete
        if (!canConfirmKit(m.authorName)) {
          notes.push({ ...base, rooms, label: `${author} reports kit ${status.toLowerCase()}`, counted: false, note: `Doesn't count: only ${SITE_STORES.title} can confirm kit.` });
          break;
        }
        rooms.forEach((room, i) =>
          kits.push({ ref: `Chat ${formatClock(m.at)}${rooms.length > 1 ? `-${i + 1}` : ""}`, room, receiver: m.authorName, at: m.at, status, note: e.summary, source }),
        );
        notes.push({ ...base, rooms, label: `${author}: kit ${status.toLowerCase()}`, counted: true, note: null });
        break;
      }

      case "info_only": {
        notes.push({ ...base, rooms, label: `${author}: ${e.summary}`, counted: false, info: true, note: "For information only. Changes nothing." });
        break;
      }
    }
  }

  const defectList = [...defects.values()];

  const decisions: RoomDecision[] = [...evidence.rooms]
    .sort((a, b) => a.room - b.room)
    .map((reg) => {
      const room = reg.room;
      const checks: Check[] = [];
      const blockers: Blocker[] = [];

      // scope
      const inScope = reg.scope.trim().toLowerCase() === IN_SCOPE;
      checks.push({
        rule: "scope",
        label: "In tonight's scope",
        ok: inScope,
        detail: inScope ? "Register marks it tonight" : `Register says "${reg.scope}"`,
        sources: [reg.source],
      });
      if (!inScope) {
        blockers.push({ rule: "scope", missing: `Not in tonight's scope (register: "${reg.scope}")`, who: HOTEL_OPENING_TEAM.title, release: "The hotel adds it to tonight's register", sources: [reg.source] });
      }

      // qa
      const roomInspections = inspections.filter((i) => i.room === room);
      const qa = latest(roomInspections, (a, b) => a.disposition === b.disposition);
      if (qa.conflict.length) {
        const sources = qa.conflict.map((c) => c.source);
        checks.push({ rule: "qa", label: "Latest QA inspection is a pass", ok: false, detail: `Inspections at ${formatClock(qa.conflict[0].at)} disagree`, sources });
        blockers.push({ rule: "qa", missing: `Two QA results at ${formatClock(qa.conflict[0].at)} disagree`, who: QA_LEAD.title, release: `Dev records a single passing inspection for ${room}`, sources });
      } else if (!qa.item) {
        checks.push({ rule: "qa", label: "Latest QA inspection is a pass", ok: false, detail: "No QA inspection recorded", sources: [] });
        blockers.push({ rule: "qa", missing: "No QA inspection recorded", who: QA_LEAD.title, release: `Dev records a passing inspection for ${room}`, sources: [] });
      } else {
        const ok = qa.item.disposition === "PASS";
        const detail = `${qa.item.ref} at ${formatClock(qa.item.at)}: ${qa.item.disposition}`;
        checks.push({ rule: "qa", label: "Latest QA inspection is a pass", ok, detail, sources: [qa.item.source] });
        if (!ok) blockers.push({ rule: "qa", missing: `Latest QA inspection is ${qa.item.disposition} (${qa.item.ref}, ${formatClock(qa.item.at)})`, who: QA_LEAD.title, release: `Dev records a passing re-inspection for ${room}`, sources: [qa.item.source] });
      }

      // kit
      const roomKits = kits.filter((k) => k.room === room);
      const kit = latest(roomKits, (a, b) => a.status === b.status);
      if (kit.conflict.length) {
        const sources = kit.conflict.map((c) => c.source);
        checks.push({ rule: "kit", label: "Full kit confirmed by Meera", ok: false, detail: `Kit records at ${formatClock(kit.conflict[0].at)} disagree`, sources });
        blockers.push({ rule: "kit", missing: "Kit records disagree", who: SITE_STORES.title, release: `Meera confirms the full kit for ${room}`, sources });
      } else if (!kit.item) {
        checks.push({ rule: "kit", label: "Full kit confirmed by Meera", ok: false, detail: "No kit receipt from Meera", sources: [] });
        blockers.push({ rule: "kit", missing: "No kit receipt from Meera", who: SITE_STORES.title, release: `Meera confirms the full kit for ${room}`, sources: [] });
      } else {
        const ok = kit.item.status === "COMPLETE";
        const detail = `${kit.item.ref} at ${formatClock(kit.item.at)}: ${ok ? "complete" : `partial${kit.item.note ? `, ${kit.item.note.toLowerCase()}` : ""}`}`;
        checks.push({ rule: "kit", label: "Full kit confirmed by Meera", ok, detail, sources: [kit.item.source] });
        if (!ok) blockers.push({ rule: "kit", missing: `Kit is partial${kit.item.note ? `: ${kit.item.note}` : ""} (${kit.item.ref})`, who: SITE_STORES.title, release: `Meera confirms the full kit for ${room}`, sources: [kit.item.source] });
      }

      // defects
      const touching = defectList.filter((d) => d.rooms.includes(room));
      const openBlocking = touching.filter((d) => d.open && d.severity === "blocking");
      checks.push({
        rule: "defects",
        label: "No open blocking defects",
        ok: openBlocking.length === 0,
        detail: openBlocking.length === 0 ? "None open" : openBlocking.map((d) => d.ref).join(", ") + " open",
        sources: openBlocking.flatMap((d) => d.sources),
      });
      for (const d of openBlocking) {
        const others = d.rooms.filter((r) => r !== room);
        blockers.push(
          d.ambiguous && others.length
            ? { rule: "defects", missing: `${d.ref} could be in ${d.rooms.join(" or ")}: ${d.summary}`, who: QA_LEAD.title, release: `Dev says which room ${d.ref} is in, or releases it`, sources: d.sources }
            : { rule: "defects", missing: `Blocking defect ${d.ref} open: ${d.summary}`, who: QA_LEAD.title, release: `Dev releases ${d.ref}`, sources: d.sources },
        );
      }
      const punchList = touching
        .filter((d) => d.open && d.severity === "cosmetic")
        .map((d) => ({ defectRef: d.ref, summary: d.summary, source: d.sources[0] }));

      // evidence trail
      const items: EvidenceItem[] = [
        { at: null, label: `Register: ${reg.scope}`, counted: true, rejected: false, note: null, source: reg.source },
        ...inspections.filter((i) => i.room === room && i.source.kind === "csv").map((i) => ({ at: i.at, label: `QA inspection ${i.ref}: ${i.disposition}`, counted: true, rejected: false, note: null, source: i.source })),
        ...evidence.kits.filter((k) => k.room === room && canConfirmKit(k.receiver)).map((k) => ({ at: k.at, label: `Kit receipt ${k.ref}: ${k.status.toLowerCase()}${k.note ? `, ${k.note.toLowerCase()}` : ""}`, counted: true, rejected: false, note: null, source: k.source })),
        ...notes.filter((n) => n.rooms.includes(room)).map(({ at, label, counted, info, note, source }) => ({ at, label, counted, rejected: !counted && !info, note, source })),
      ];
      items.sort((a, b) => (a.at === null ? -1 : b.at === null ? 1 : compareTime(a.at, b.at)));

      const status = !inScope ? "out_of_scope" : blockers.length === 0 ? "send" : "hold";
      return { room, floor: reg.floor, scope: reg.scope, status, checks, blockers, punchList, evidence: items };
    });

  const asOf = maxTime([evidence.baselineAt, ...evidence.messages.map((m) => m.at)]) ?? evidence.baselineAt;

  return {
    asOf,
    decisions,
    clientList: decisions.filter((d) => d.status === "send").map((d) => d.room),
    defects: defectList,
    warnings: [...new Set(warnings)],
  };
}
