# Decisions, assumptions and checks

## Assumptions

1. **Times** are IST on 9 Feb 2027. A pasted line without a header date uses that day; a header such as `Opening team | 10 Feb 2027 | …` sets the date.
2. **Authority** (from the client email): only **Dev** releases a blocking defect, records a QA inspection in chat, says which room an ambiguous defect is in, or downgrades a defect to cosmetic. Only **Meera** confirms kit. Names are matched exactly, ignoring case and spaces, so "Devendra" is not Dev.
3. **Anyone can raise a problem.** A blocking report from someone other than Dev still holds the room, because it's safer. Anyone can upgrade a defect to blocking.
4. **The latest inspection by event time** decides QA. The order of rows in the file doesn't matter.
5. **A PASS inspection taken before a defect still counts** once Dev releases the defect. *(This assumption shaped the design most; see the README for how to change it.)*
6. **Ambiguous rooms hold every candidate** until Dev identifies the room or releases the defect.
7. **Items in transit** ("lamp on van 2") and **forwarded messages** are information only, never evidence.
8. **Status claims from others** (Rohan: "all eight look ready") are information only.
9. **Out-of-scope rooms** (308, "mock-up only") are listed separately and never counted as held.
10. **Unclear facts default to holding:** unknown severity means blocking, a missing inspection result means not passed, a missing kit status means partial, and two disagreeing results in the same minute mean hold.
11. **A release must cover every room the defect could affect.** "306 is clear" doesn't close G19 while it could still be in 307.
12. **A release that doesn't say which defect** counts only if the room has exactly one open defect.
13. **Corrections use event times.** A message timestamped earlier than existing records is placed at its own time, not at the time it was pasted.
14. If the AI is unavailable or returns something invalid, the line is read by a **keyword fallback**, clearly labelled, and still reviewed by the manager.

## How decisions were checked

* **Hand-worked answer first.** Before writing code, each room was worked out from the client email (see `PLAN.md` §2.3). The tests assert those answers: `301, 303, 305` at 3:45 pm, and `301, 303` after the practice lines.
* **Case files guard.** `src/lib/data/case-files.test.ts` re-reads the original CSV and chat files and fails if the seed differs from them.
* **Tests (265 in total):**
  * 215 unit + integration tests (Vitest, real Postgres): rules engine edge cases (authority, ambiguity, event-time ordering, ties, missing data, unknown rooms, reopened defects, case-insensitive references), parser edge cases (12-hour times, header dates, wrapped lines, curly quotes, full-width pipes, size limits), AI reader with a mock model (valid, invalid, skipped, failed, non-JSON), keyword fallback, idempotent apply, stale-preview 409, concurrent applies, self-seeding under concurrent first requests, reset, export escaping, audit trail.
  * 35 HTTP tests against the production server: every route, status codes, malformed JSON, oversized bodies, wrong methods, SQL- and HTML-looking text, ETag/304, rate limits.
  * 15 browser tests in Chrome (Playwright): full review → correct → apply → replay flow, evidence drill-down, stale preview recovery, reset confirmation, copy and download, keyboard use, live update from another tab, no console errors, phone layout.

## Example check

| Input | Expected | Actual |
|---|---|---|
| `16:06 \| Meera (site stores) \| 304 sorted, lamp is in the room` (the keyword reader takes "sorted" as a defect release) | Manager corrects it to "Confirms kit receipt, full kit". Preview shows 304 Hold → Send, *Added 304*. After apply the list is `301, 303, 304, 305` and the log says "corrected by manager" | As expected (`e2e/handover.spec.ts`, "manager corrects a misreading before applying") |
