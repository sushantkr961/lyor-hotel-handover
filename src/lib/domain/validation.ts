import { z } from "zod";
import { EVENT_TYPES, type EventFields } from "./types";

export const MAX_SUMMARY = 280;

/** Shape check plus the per-type rules: which fields each kind of event needs. */
export const eventFieldsSchema = z
  .object({
    type: z.enum(EVENT_TYPES),
    defectRef: z
      .string()
      .trim()
      .max(20)
      .regex(/^[A-Za-z0-9-]+$/, "Defect references use letters and numbers only, like B42")
      .transform((s) => s.toUpperCase())
      .nullable(),
    rooms: z.array(z.number().int().min(1).max(99999)).max(20),
    severity: z.enum(["blocking", "cosmetic"]).nullable(),
    ambiguous: z.boolean(),
    disposition: z.enum(["PASS", "HOLD", "FAIL"]).nullable(),
    kitStatus: z.enum(["COMPLETE", "PARTIAL"]).nullable(),
    summary: z.string().trim().min(1, "Add a short summary").max(MAX_SUMMARY),
  })
  .superRefine((e, ctx) => {
    const need = (cond: boolean, path: keyof EventFields, message: string) => {
      if (!cond) ctx.addIssue({ code: "custom", path: [path], message });
    };
    switch (e.type) {
      case "defect_opened":
        need(e.rooms.length > 0, "rooms", "Say which room or rooms the defect is in");
        need(e.severity !== null, "severity", "Choose blocking or cosmetic");
        need(!e.ambiguous || e.rooms.length > 1, "ambiguous", "An unclear room needs at least two possible rooms");
        break;
      case "defect_released":
        need(e.defectRef !== null || e.rooms.length > 0, "defectRef", "Say which defect or room was released");
        break;
      case "defect_room_identified":
        need(e.defectRef !== null, "defectRef", "Say which defect was located");
        need(e.rooms.length === 1, "rooms", "Choose exactly one room");
        break;
      case "defect_reclassified":
        need(e.defectRef !== null || e.rooms.length > 0, "defectRef", "Say which defect changed");
        need(e.severity !== null, "severity", "Choose blocking or cosmetic");
        break;
      case "inspection_recorded":
        need(e.rooms.length > 0, "rooms", "Say which room was inspected");
        need(e.disposition !== null, "disposition", "Choose pass, hold or fail");
        break;
      case "kit_confirmed":
        need(e.rooms.length > 0, "rooms", "Say which room the kit is for");
        need(e.kitStatus !== null, "kitStatus", "Choose complete or partial");
        break;
      case "info_only":
        break;
    }
  });

export type ValidEventFields = z.output<typeof eventFieldsSchema>;

/** Field-level messages for the correction form. Empty object means valid. */
export function eventErrors(e: EventFields): Partial<Record<keyof EventFields, string>> {
  const result = eventFieldsSchema.safeParse(e);
  if (result.success) return {};
  const out: Partial<Record<keyof EventFields, string>> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0] as keyof EventFields | undefined;
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

/** A blank event of the given type, used when the manager adds or changes an event. */
export function blankEvent(type: EventFields["type"] = "info_only", rooms: number[] = []): EventFields {
  return { type, defectRef: null, rooms, severity: type === "defect_opened" ? "blocking" : null, ambiguous: false, disposition: null, kitStatus: null, summary: "" };
}

export const EVENT_LABELS: Record<EventFields["type"], string> = {
  defect_opened: "Reports a defect",
  defect_released: "Says a defect is fixed",
  defect_room_identified: "Says which room a defect is in",
  defect_reclassified: "Changes a defect's severity",
  inspection_recorded: "Records a QA inspection",
  kit_confirmed: "Confirms kit receipt",
  info_only: "Information only",
};
