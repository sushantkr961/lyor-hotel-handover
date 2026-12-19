import type { EventFields } from "../domain/types";

export interface InterpretContext {
  rooms: { room: number; scope: string }[];
  openDefects: { ref: string; rooms: number[]; severity: string; ambiguous: boolean; summary: string }[];
}

export interface LineReading {
  lineNo: number;
  events: EventFields[];
  interpreter: "ai" | "fallback";
  confidence: number;
  /** Why the AI read it this way, or why the fallback was used. */
  note: string;
}
