/**
 * Domain types shared by the server and the browser.
 * Everything in src/lib/domain is pure TypeScript: no database, no network, no Node APIs,
 * so the same rules run on the server (to decide) and in the browser (to preview).
 */

/** ISO-8601 timestamp with an explicit offset, e.g. 2027-02-09T14:40:00+05:30 */
export type IsoTime = string;

export type Disposition = "PASS" | "HOLD" | "FAIL";
export type KitStatus = "COMPLETE" | "PARTIAL";
export type Severity = "blocking" | "cosmetic";

/** Where a piece of evidence came from, so the manager can inspect the original. */
export type SourceRef =
  | { kind: "csv"; file: string; row: number; text: string }
  | { kind: "chat"; messageId: string; line: string };

export interface RoomRecord {
  room: number;
  floor: number;
  scope: string; // "tonight" | "mock-up only" | anything else the register says
  source: SourceRef;
}

export interface InspectionRecord {
  ref: string;
  room: number;
  at: IsoTime;
  disposition: Disposition;
  /** null for rows from the QA export (the export itself is QA's record) */
  by: string | null;
  source: SourceRef;
}

export interface KitRecord {
  ref: string;
  room: number;
  receiver: string;
  at: IsoTime;
  status: KitStatus;
  note: string;
  source: SourceRef;
}

export interface ChatMessage {
  id: string;
  /** Monotonic order of arrival; breaks ties between messages with the same minute. */
  seq: number;
  at: IsoTime;
  authorName: string;
  authorRole: string | null;
  body: string;
  raw: string;
  isSeed: boolean;
  appliedAt: IsoTime | null;
}

export const EVENT_TYPES = [
  "defect_opened",
  "defect_released",
  "defect_room_identified",
  "defect_reclassified",
  "inspection_recorded",
  "kit_confirmed",
  "info_only",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/**
 * One fact read out of a chat message. Deliberately flat (not a union) so the AI,
 * the correction form and the database all share one shape. Which fields matter
 * depends on `type`; see validateEventFields().
 */
export interface EventFields {
  type: EventType;
  defectRef: string | null;
  rooms: number[];
  severity: Severity | null;
  ambiguous: boolean;
  disposition: Disposition | null;
  kitStatus: KitStatus | null;
  summary: string;
}

export type Interpreter = "seed" | "ai" | "fallback" | "manual";

export interface ChatEvent extends EventFields {
  messageId: string;
  idx: number;
  interpreter: Interpreter;
  corrected: boolean;
}

/** Everything the rules look at. Decisions are always derived from this, never stored. */
export interface Evidence {
  rooms: RoomRecord[];
  inspections: InspectionRecord[];
  kits: KitRecord[];
  messages: ChatMessage[];
  events: ChatEvent[];
  /** The time the starting records run to (15:45). The board is "as of" max(this, latest message). */
  baselineAt: IsoTime;
}

export type RuleId = "scope" | "qa" | "kit" | "defects";
export type RoomStatus = "send" | "hold" | "out_of_scope";

export interface Check {
  rule: RuleId;
  label: string;
  ok: boolean;
  detail: string;
  sources: SourceRef[];
}

export interface Blocker {
  rule: RuleId;
  missing: string;
  who: string;
  release: string;
  sources: SourceRef[];
}

export interface EvidenceItem {
  at: IsoTime | null;
  label: string;
  counted: boolean;
  /** A claim that was made but doesn't count (wrong person, unclear target). Info-only messages are not rejected. */
  rejected: boolean;
  note: string | null;
  source: SourceRef;
}

export interface RoomDecision {
  room: number;
  floor: number;
  scope: string;
  status: RoomStatus;
  checks: Check[];
  blockers: Blocker[];
  punchList: { defectRef: string; summary: string; source: SourceRef }[];
  evidence: EvidenceItem[];
}

export interface DefectState {
  ref: string;
  labelled: boolean;
  rooms: number[];
  ambiguous: boolean;
  severity: Severity;
  open: boolean;
  summary: string;
  openedBy: string;
  openedAt: IsoTime;
  sources: SourceRef[];
}

export interface EvaluationResult {
  asOf: IsoTime;
  decisions: RoomDecision[];
  clientList: number[];
  defects: DefectState[];
  warnings: string[];
}
