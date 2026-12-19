import "server-only";
import { createHash } from "node:crypto";
import { fingerprintSource, type ParsedLine } from "./parse-lines";

export function fingerprint(date: string, line: Pick<ParsedLine, "time" | "authorName" | "body">): string {
  return createHash("sha256").update(fingerprintSource(date, line)).digest("hex");
}
