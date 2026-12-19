"use client";

import { Trash2 } from "lucide-react";
import { Button, Checkbox, Field, Input, MultiToggle, Select } from "@/components/ui";
import type { EventFields } from "@/lib/domain/types";
import { blankEvent, EVENT_LABELS, eventErrors } from "@/lib/domain/validation";
import { EVENT_TYPES } from "@/lib/domain/types";

const TYPE_OPTIONS = EVENT_TYPES.map((t) => ({ value: t, label: EVENT_LABELS[t] }));

/** Correct how one fact in a message was read. Only the fields that matter for the chosen type are shown. */
export function EventEditor({ id, value, onChange, onRemove, rooms }: { id: string; value: EventFields; onChange: (e: EventFields) => void; onRemove: () => void; rooms: number[] }) {
  const errors = eventErrors(value);
  const set = <K extends keyof EventFields>(key: K, v: EventFields[K]) => onChange({ ...value, [key]: v });
  const t = value.type;
  const usesRef = t !== "inspection_recorded" && t !== "kit_confirmed" && t !== "info_only";
  const roomOptions = [...new Set([...rooms, ...value.rooms])].sort((a, b) => a - b).map((r) => ({ value: String(r), label: String(r), muted: !rooms.includes(r) }));

  return (
    <fieldset className="space-y-3 rounded-md border border-ink/15 bg-plaster/60 p-3">
      <legend className="sr-only">Correct this reading</legend>
      <div className="flex items-end gap-2">
        <Field id={`${id}-type`} label="What happened" className="flex-1">
          <Select
            id={`${id}-type`}
            value={t}
            options={TYPE_OPTIONS}
            onValueChange={(type) => onChange({ ...blankEvent(type, value.rooms), defectRef: value.defectRef, summary: value.summary })}
          />
        </Field>
        <Button variant="ghost" size="icon" onClick={onRemove} aria-label="Remove this reading">
          <Trash2 aria-hidden />
        </Button>
      </div>

      <Field id={`${id}-rooms`} label="Rooms" error={errors.rooms}>
        <MultiToggle label="Rooms" value={value.rooms.map(String)} onValueChange={(v) => set("rooms", v.map(Number).sort((a, b) => a - b))} options={roomOptions} invalid={Boolean(errors.rooms)} />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        {usesRef && (
          <Field id={`${id}-ref`} label="Defect reference" hint="Like B42. Leave empty if none." error={errors.defectRef}>
            <Input id={`${id}-ref`} value={value.defectRef ?? ""} onChange={(e) => set("defectRef", e.target.value.trim() ? e.target.value.trim().toUpperCase() : null)} aria-invalid={Boolean(errors.defectRef) || undefined} />
          </Field>
        )}
        {(t === "defect_opened" || t === "defect_reclassified") && (
          <Field id={`${id}-severity`} label="Severity" error={errors.severity}>
            <Select id={`${id}-severity`} value={value.severity} invalid={Boolean(errors.severity)} onValueChange={(v) => set("severity", v)} options={[{ value: "blocking", label: "Blocking: holds the room" }, { value: "cosmetic", label: "Cosmetic: punch list" }]} />
          </Field>
        )}
        {t === "inspection_recorded" && (
          <Field id={`${id}-disposition`} label="Result" error={errors.disposition}>
            <Select id={`${id}-disposition`} value={value.disposition} invalid={Boolean(errors.disposition)} onValueChange={(v) => set("disposition", v)} options={[{ value: "PASS", label: "Pass" }, { value: "HOLD", label: "Hold" }, { value: "FAIL", label: "Fail" }]} />
          </Field>
        )}
        {t === "kit_confirmed" && (
          <Field id={`${id}-kit`} label="Kit" error={errors.kitStatus}>
            <Select id={`${id}-kit`} value={value.kitStatus} invalid={Boolean(errors.kitStatus)} onValueChange={(v) => set("kitStatus", v)} options={[{ value: "COMPLETE", label: "Full kit received" }, { value: "PARTIAL", label: "Partial" }]} />
          </Field>
        )}
      </div>

      {t === "defect_opened" && (
        <>
          <Checkbox id={`${id}-ambiguous`} checked={value.ambiguous} onCheckedChange={(c) => set("ambiguous", c)} label="The room isn't certain yet (hold every room listed)" />
          {errors.ambiguous && <p className="text-xs text-hold">{errors.ambiguous}</p>}
        </>
      )}

      <Field id={`${id}-summary`} label="Summary" error={errors.summary}>
        <Input id={`${id}-summary`} value={value.summary} onChange={(e) => set("summary", e.target.value)} maxLength={280} aria-invalid={Boolean(errors.summary) || undefined} />
      </Field>
    </fieldset>
  );
}

/** One-line plain-English description of a reading. */
export function describeEvent(e: EventFields): string {
  const rooms = e.rooms.length ? e.rooms.join(e.ambiguous ? " or " : ", ") : "no room";
  const ref = e.defectRef ? `${e.defectRef} ` : "";
  switch (e.type) {
    case "defect_opened":
      return `${e.severity === "cosmetic" ? "Cosmetic" : "Blocking"} defect ${ref}in ${rooms}${e.ambiguous ? " (room not certain)" : ""}`;
    case "defect_released":
      return `Says ${ref || "the defect "}is fixed${e.rooms.length ? ` (${rooms})` : ""}`;
    case "defect_room_identified":
      return `${ref || "Defect "}is in room ${rooms}`;
    case "defect_reclassified":
      return `${ref || "Defect "}is now ${e.severity ?? "?"}`;
    case "inspection_recorded":
      return `QA inspection of ${rooms}: ${e.disposition?.toLowerCase() ?? "no result"}`;
    case "kit_confirmed":
      return `Kit for ${rooms}: ${e.kitStatus === "COMPLETE" ? "full kit received" : "partial"}`;
    case "info_only":
      return `Information only${e.rooms.length ? ` (${rooms})` : ""}`;
  }
}
