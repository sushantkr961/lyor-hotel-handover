/** Guards against the seed drifting from the original case files. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSiteChat } from "../chat/parse-lines";
import { SEED_CHAT, SEED_CHAT_HEADER, SEED_INSPECTIONS, SEED_KITS, SEED_ROOMS } from "./case-files";

const read = (name: string) => readFileSync(`docs/assignment/Case_files/${name}`, "utf8").trim().split(/\r?\n/);

describe("seed matches the case files", () => {
  it("register", () => {
    const rows = read("Room_register.csv").slice(1);
    expect(SEED_ROOMS.map((r) => r.source.kind === "csv" && r.source.text)).toEqual(rows);
  });
  it("inspections, including row order", () => {
    const rows = read("Inspection_export.csv").slice(1);
    expect(SEED_INSPECTIONS.map((r) => r.source.kind === "csv" && r.source.text)).toEqual(rows);
    expect(SEED_INSPECTIONS.map((r) => r.source.kind === "csv" && r.source.row)).toEqual(rows.map((_, i) => i + 2));
  });
  it("kit receipts", () => {
    expect(SEED_KITS.map((r) => r.source.kind === "csv" && r.source.text)).toEqual(read("Kit_receipts.csv").slice(1));
  });
  it("site chat", () => {
    const lines = read("Site_chat_1545.txt");
    expect(lines[0]).toBe(SEED_CHAT_HEADER);
    expect(SEED_CHAT.map((c) => c.raw)).toEqual(lines.slice(1));
    expect(parseSiteChat(lines.join("\n")).errors).toEqual([]);
  });
});
