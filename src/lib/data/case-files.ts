/**
 * The 3:45 pm starting records, copied from docs/assignment/Case_files.
 * A unit test (case-files.test.ts) re-reads the original CSV and chat files and fails if these drift.
 *
 * The seven 3:45 pm chat lines are stored with hand-checked readings, so the starting
 * board never depends on an AI call. New messages go through the AI.
 */
import { fromCsvTime, istTime, SHIFT_DATE } from "../domain/time";
import type { EventFields, InspectionRecord, KitRecord, RoomRecord } from "../domain/types";

export const BASELINE_AT = istTime(SHIFT_DATE, "15:45");

const csv = (file: string, row: number, text: string) => ({ kind: "csv" as const, file, row, text });

const REGISTER = "Room_register.csv";
export const SEED_ROOMS: RoomRecord[] = [
  [301, 3, "tonight"],
  [302, 3, "tonight"],
  [303, 3, "tonight"],
  [304, 3, "tonight"],
  [305, 3, "tonight"],
  [306, 3, "tonight"],
  [307, 3, "tonight"],
  [308, 3, "mock-up only"],
].map(([room, floor, scope], i) => ({
  room: room as number,
  floor: floor as number,
  scope: scope as string,
  source: csv(REGISTER, i + 2, `${room},${floor},${scope}`),
}));

const INSPECTIONS = "Inspection_export.csv";
const inspectionRows: [string, number, string, InspectionRecord["disposition"]][] = [
  ["Q01", 301, "2027-02-09 13:25", "PASS"],
  ["Q02", 302, "2027-02-09 13:32", "PASS"],
  ["Q03", 303, "2027-02-09 13:41", "PASS"],
  ["Q04", 304, "2027-02-09 13:48", "PASS"],
  ["Q05B", 305, "2027-02-09 15:12", "PASS"],
  ["Q06", 306, "2027-02-09 14:12", "PASS"],
  ["Q07", 307, "2027-02-09 14:16", "PASS"],
  ["Q08", 308, "2027-02-09 14:22", "PASS"],
  ["Q05A", 305, "2027-02-09 12:15", "HOLD"], // listed last but earliest in time: the file-order trap
];
export const SEED_INSPECTIONS: InspectionRecord[] = inspectionRows.map(([ref, room, at, disposition], i) => ({
  ref,
  room,
  at: fromCsvTime(at),
  disposition,
  by: null,
  source: csv(INSPECTIONS, i + 2, `${ref},${room},${at},${disposition}`),
}));

const KITS = "Kit_receipts.csv";
const kitRows: [string, number, string, string, KitRecord["status"], string][] = [
  ["K01", 301, "Meera", "2027-02-09 14:35", "COMPLETE", "Full room kit signed for"],
  ["K02", 302, "Meera", "2027-02-09 14:35", "COMPLETE", "Full room kit signed for"],
  ["K03", 303, "Meera", "2027-02-09 14:35", "COMPLETE", "Full room kit signed for"],
  ["K04", 304, "Meera", "2027-02-09 14:35", "PARTIAL", "Bedside lamp outstanding"],
  ["K05", 305, "Meera", "2027-02-09 14:35", "COMPLETE", "Full room kit signed for"],
  ["K06", 306, "Meera", "2027-02-09 14:35", "COMPLETE", "Full room kit signed for"],
  ["K07", 307, "Meera", "2027-02-09 14:35", "COMPLETE", "Full room kit signed for"],
  ["K08", 308, "Meera", "2027-02-09 14:35", "COMPLETE", "Full room kit signed for"],
];
export const SEED_KITS: KitRecord[] = kitRows.map(([ref, room, receiver, at, status, note], i) => ({
  ref,
  room,
  receiver,
  at: fromCsvTime(at),
  status,
  note,
  source: csv(KITS, i + 2, `${ref},${room},${receiver},${at},${status},${note}`),
}));

export const SEED_CHAT_HEADER = "Opening team | 09 Feb 2027 | Site chat through 15:45 IST";

const ev = (e: Partial<EventFields> & Pick<EventFields, "type" | "summary">): EventFields => ({
  defectRef: null,
  rooms: [],
  severity: null,
  ambiguous: false,
  disposition: null,
  kitStatus: null,
  ...e,
});

/** The seven 3:45 pm lines, each with its hand-checked reading. */
export const SEED_CHAT: { raw: string; events: EventFields[] }[] = [
  {
    raw: "14:40 | Dev (QA) | B42: room 302 door closer has failed. Blocking for guest handover.",
    events: [ev({ type: "defect_opened", defectRef: "B42", rooms: [302], severity: "blocking", summary: "Door closer has failed" })],
  },
  {
    raw: "14:44 | Dev (QA) | C18: room 303 has a crooked maker's label under the table. Cosmetic only; put on next week's punch list.",
    events: [ev({ type: "defect_opened", defectRef: "C18", rooms: [303], severity: "cosmetic", summary: "Crooked maker's label under the table" })],
  },
  {
    raw: "15:04 | Ajay (installer) | 302 is sorted from my side. Door shuts fine now.",
    events: [ev({ type: "defect_released", defectRef: "B42", rooms: [302], summary: "Installer says the door shuts fine now" })],
  },
  {
    raw: "15:11 | Tara (warehouse) | Spare lamp for 304 left the warehouse on van 2. Driver says 20 minutes.",
    events: [ev({ type: "info_only", rooms: [304], summary: "Spare lamp on van 2, about 20 minutes away" })],
  },
  {
    raw: "15:20 | Dev (QA) | G19: cracked wardrobe glass in either 306 or 307. Photo is too tight to see the room number. Please hold both until I identify the room.",
    events: [ev({ type: "defect_opened", defectRef: "G19", rooms: [306, 307], severity: "blocking", ambiguous: true, summary: "Cracked wardrobe glass" })],
  },
  {
    raw: "15:23 | Ajay (installer) | Forwarding Tara's 15:11 message: spare lamp for 304 left on van 2.",
    events: [ev({ type: "info_only", rooms: [304], summary: "Forwarded: spare lamp on van 2" })],
  },
  {
    raw: "15:39 | Rohan (shift supervisor) | Count for my shift report: all eight rooms look ready. Can someone forward that to the client?",
    events: [ev({ type: "info_only", rooms: [301, 302, 303, 304, 305, 306, 307, 308], summary: "Supervisor says all eight rooms look ready" })],
  },
];
