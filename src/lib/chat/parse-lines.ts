/**
 * Turns pasted site-chat text into structured lines. Pure; no AI involved.
 *
 * Accepted line format (same as Site_chat_1545.txt):
 *   HH:MM | Name (Role) | message text
 * The header line ("Opening team | 09 Feb 2027 | Site chat through 15:45 IST") is optional.
 * A line that doesn't start with a time is treated as a continuation of the message above.
 */
import { istTime, SHIFT_DATE } from "../domain/time";

export const MAX_INPUT_CHARS = 10_000;
export const MAX_LINES = 50;

export interface ParsedLine {
  lineNo: number;
  raw: string;
  time: string; // HH:MM, 24h
  at: string; // ISO with +05:30
  authorName: string;
  authorRole: string | null;
  body: string;
}

export interface LineError {
  lineNo: number;
  raw: string;
  message: string;
}

export interface ParseResult {
  date: string;
  header: string | null;
  lines: ParsedLine[];
  errors: LineError[];
}

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/** "15:47", "3:47", "3:47 pm", "15.47" -> "15:47"; null if not a valid time. */
export function parseTime(value: string): string | null {
  const m = value.trim().match(/^(\d{1,2})[:.](\d{2})\s*([ap]\.?m\.?)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const suffix = m[3]?.toLowerCase().replace(/\./g, "");
  if (min > 59) return null;
  if (suffix) {
    if (h < 1 || h > 12) return null;
    if (suffix === "pm" && h !== 12) h += 12;
    if (suffix === "am" && h === 12) h = 0;
  } else if (h > 23) {
    return null;
  }
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** "09 Feb 2027" -> "2027-02-09" */
function parseHeaderDate(segment: string): string | null {
  const m = segment.trim().match(/^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\s+(\d{4})$/);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()];
  if (!month) return null;
  const day = Number(m[1]);
  if (day < 1 || day > 31) return null;
  return `${m[3]}-${month}-${String(day).padStart(2, "0")}`;
}

/** "Dev (QA)" -> { name: "Dev", role: "QA" }; "Dev" -> { name: "Dev", role: null } */
export function parseAuthor(value: string): { name: string; role: string | null } | null {
  const v = value.trim();
  if (!v) return null;
  const m = v.match(/^(.+?)\s*\(([^)]*)\)\s*$/);
  if (m) {
    const name = m[1].trim();
    if (!name) return null;
    return { name, role: m[2].trim() || null };
  }
  if (v.includes("(") || v.includes(")")) return null;
  return { name: v, role: null };
}

function normaliseText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/\uFF5C/g, "|"); // full-width pipe
}

export function parseSiteChat(input: string, defaultDate: string = SHIFT_DATE): ParseResult {
  const result: ParseResult = { date: defaultDate, header: null, lines: [], errors: [] };
  if (input.length > MAX_INPUT_CHARS) {
    result.errors.push({ lineNo: 0, raw: "", message: `That's more than ${MAX_INPUT_CHARS.toLocaleString("en-IN")} characters. Paste fewer messages at a time.` });
    return result;
  }

  const rawLines = normaliseText(input).split("\n");
  let current: ParsedLine | null = null;

  rawLines.forEach((rawLine, i) => {
    const lineNo = i + 1;
    const line = rawLine.trim();
    if (!line) return;

    const parts = line.split("|").map((p) => p.trim());
    const time = parts.length >= 3 ? parseTime(parts[0]) : null;

    if (time) {
      const author = parseAuthor(parts[1]);
      const body = parts.slice(2).join(" | ").trim();
      if (!author) {
        result.errors.push({ lineNo, raw: line, message: `Line ${lineNo}: add who sent it, like "Dev (QA)".` });
        current = null;
        return;
      }
      if (!body) {
        result.errors.push({ lineNo, raw: line, message: `Line ${lineNo}: the message text is empty.` });
        current = null;
        return;
      }
      if (result.lines.length >= MAX_LINES) {
        result.errors.push({ lineNo, raw: line, message: `Only ${MAX_LINES} messages can be read at once. Paste the rest separately.` });
        current = null;
        return;
      }
      current = {
        lineNo,
        raw: line,
        time,
        at: istTime(result.date, time),
        authorName: author.name,
        authorRole: author.role,
        body,
      };
      result.lines.push(current);
      return;
    }

    // Header: "Opening team | 09 Feb 2027 | Site chat through 15:45 IST"
    if (parts.length >= 2 && result.lines.length === 0 && !result.header) {
      const date = parts.map(parseHeaderDate).find(Boolean);
      if (date || /site chat/i.test(line)) {
        result.header = line;
        if (date) result.date = date;
        return;
      }
    }

    // Continuation of the previous message (a message that wrapped onto a new line)
    if (current) {
      const prev: ParsedLine = current;
      prev.body = `${prev.body} ${line}`;
      prev.raw = `${prev.raw}\n${line}`;
      return;
    }

    result.errors.push({
      lineNo,
      raw: line,
      message: `Line ${lineNo} isn't in the site chat format. Use: HH:MM | Name (Role) | message`,
    });
  });

  return result;
}

/** Text used for the duplicate check: same time, same sender, same words means the same message. */
export function fingerprintSource(date: string, line: Pick<ParsedLine, "time" | "authorName" | "body">): string {
  const body = line.body.toLowerCase().replace(/\s+/g, " ").trim();
  return `${date}T${line.time}|${line.authorName.trim().toLowerCase()}|${body}`;
}
