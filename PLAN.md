# Lyor Hotel Handover: Goal and Build Plan

> **Status (19 Dec 2026, 18:30 IST): built and tested.** What changed from this plan while building:
> - **Next.js 16.5** (Cache Components on): database reads sit inside `<Suspense>`, and GET routes call `connection()`.
> - **AI SDK v7:** structured output uses `generateText` + `Output.object` (`generateObject` is the older API).
> - **shadcn/ui components were written by hand on Radix** in the shadcn pattern (the shadcn registry wasn't reachable from the build workspace). Same result: the components live in `src/components/ui`, and on your Mac `pnpm dlx shadcn@latest add …` works if you want more.
> - **In-app AI is Google Gemini** (free tier, `GOOGLE_GENERATIVE_AI_API_KEY`), not Claude as planned below.
> - **Fonts** come from `@fontsource-variable/*` (no network needed at build time).
> - **Added beyond the plan:** a keyword fallback reader, an ETag/304 poll for live updates, a version check (409 "read again"), an audit log, `/api/health`, and a load test.
> - **Tests:** 210 unit/integration + 35 HTTP + 15 browser, all passing. See README and `docs/decisions.md`.

A working plan for the Lyor take-home ("Which rooms can we promise?"). Read sections 1–3 before writing code. Sections 4–9 are the developer docs, and section 10 is the four-hour schedule.

---

## 1. Goal

**Build and deploy a web app that a hotel shift manager can use at 3:45 pm on opening day to decide which room numbers to send to the client, and to explain every decision.**

The app is finished when a reviewer can:

1. Open a public URL and see the 3:45 pm state straight away, without running code, adding an API key or contacting us.
2. Copy or download the client list: **301, 303, 305** at 3:45 pm.
3. Click any held room and see what's missing, who can fix it, what would release it, and the original evidence (CSV row or chat line).
4. Paste one or more new site-chat lines (with or without the header). A deployed AI model proposes what changed, the manager reviews it, corrects anything the AI misread, and confirms.
5. See exactly what will change before confirming: for each room, the before and after state, plus additions and removals to the client list.
6. Paste the same message twice without anything doubling.
7. Reset the demo to 3:45 pm.

**What the reviewers are really testing:** whether we separate *interpreting messages* (AI) from *deciding* (plain, testable rules), and whether we handle the planted traps (section 2.3).

### Ground truth from the assignment

| File | What it tells us |
|---|---|
| `Client_email.txt` | The acceptance rules and who has authority. **This is the law.** |
| `Room_register.csv` | 301–307 are "tonight". 308 is "mock-up only" (out of scope). |
| `Inspection_export.csv` | QA inspections. Room 305 has two (HOLD at 12:15, PASS at 15:12), and the older one is listed *last*. |
| `Kit_receipts.csv` | Kit status per room. 304 is PARTIAL (bedside lamp outstanding). |
| `Site_chat_1545.txt` | Chat updates up to 15:45. Contains defects, an ambiguous defect, unauthorised "fixes" and noise. |
| `Practice_only.txt` | Two lines to test the paste flow. |

---

## 2. The rules (the core of the product)

### 2.1 Acceptance rules (from Anika's email)

A room is **SEND** only when **all** of these are true:

| # | Rule | Evidence | Who can satisfy it |
|---|---|---|---|
| R1 | Room is in scope tonight | Register `client_scope = tonight` | Hotel register (fixed) |
| R2 | **Latest** QA inspection by **event time** is PASS | Inspection export plus chat from Dev | Dev (QA) |
| R3 | Full kit receipt confirmed by **Meera** | Kit receipts plus chat from Meera | Meera (site stores) |
| R4 | No open **blocking** defects. Cosmetic issues don't block | Chat from Dev | Opened by anyone credible, **released only by Dev** |

Everything else follows from these:

- **Out of scope** (R1 fails): show it separately as "Not in tonight's scope". It is not "held".
- **Held**: any of R2–R4 fails, *or the evidence is unclear*. If in doubt, hold.
- **No manual override.** No button anywhere can force a room onto the list. The manager can only correct how a message was *interpreted*.
- **Event time beats file order** for inspections, corrections and anything else that conflicts.

### 2.2 Authority is enforced by code, not by the AI

The AI records **who said what**. The rules engine decides **whether that counts**:

- `defect_released` counts only if the author is **Dev**.
- `kit_confirmed` counts only if the author is **Meera**.
- `inspection_recorded` counts only if the author is **Dev**, or it comes from the inspection export.
- Anyone can *report* a problem. A blocking report from someone other than Dev is treated as a blocker, to be safe.
- Statements from people without authority (Ajay "sorted", Tara "lamp on the van", Rohan "all eight look ready") are stored as **information only** and shown in the room's timeline with the label "Doesn't count: only Dev can release defects".

### 2.3 Traps in the data, and the expected 3:45 pm result

| Room | Trap | Expected |
|---|---|---|
| 301 | none | **SEND** |
| 302 | B42 is blocking. Ajay (installer) says it's sorted, but only Dev can release it | HOLD. Next step: Dev releases B42 |
| 303 | C18 is cosmetic only (punch list) | **SEND** (C18 noted on the punch list) |
| 304 | PARTIAL kit. The lamp is "on the van", reported by Tara and then forwarded by Ajay (a duplicate), not confirmed by Meera | HOLD. Next step: Meera confirms full kit |
| 305 | HOLD row listed after PASS in the CSV, but PASS is later in time | **SEND** |
| 306 / 307 | G19 says "306 or 307", so it's ambiguous | HOLD both. Next step: Dev identifies the room for G19 |
| 308 | "mock-up only" | Out of scope, not on the list |
| all | Rohan says "all eight look ready" | Ignored, because he isn't an accepted source |

**Client list at 3:45 pm: `301, 303, 305`**

After pasting `Practice_only.txt`: Dev opens P71 (blocking) on 305, and Ajay says he fixed it, which doesn't count. **The list becomes `301, 303`, a change of −305.**

---

## 3. How it works (architecture)

```
 paste box
    │  raw text (one or more "HH:MM | Name (Role) | text" lines, header optional)
    ▼
 [1] Line splitter (code)  ── strips header, splits lines, parses time/author/role
    │
    ▼
 [2] Fingerprint (code)    ── sha256(normalised time|author|text) → already seen? → "Already applied", stop
    │
    ▼
 [3] AI interpreter (LLM)  ── text + current open defects + room list → structured events (Zod schema)
    │                          AI proposes only. It never decides a room.
    ▼
 [4] Review screen         ── manager sees each source line, the proposed events, and a preview diff:
    │                          "305: Send → Hold (P71 blocking)", list −305. Manager can edit/correct/reject.
    ▼
 [5] Confirm               ── save confirmed events in a transaction (idempotent on fingerprint)
    │
    ▼
 [6] Rules engine (code)   ── pure function: evaluate(register, inspections, kits, events) → decisions
    │
    ▼
 [7] Client list + held-room explanations + evidence links
```

### Key design decisions

1. **Event-sourced facts, computed decisions.** We store evidence (seed rows plus confirmed chat events) and *never* store a room's decision. Decisions are recalculated on every read by one pure function, so they can't drift and can always be explained.
2. **The 3:45 pm seed is pre-interpreted and checked by hand.** The initial chat lines are seeded as already-confirmed events, so the starting state doesn't depend on an AI call and always matches section 2.3. New pastes go through the AI.
3. **The preview uses the same engine.** The diff comes from `evaluate(current)` compared with `evaluate(current + proposed)`, so the preview and the result can never disagree.
4. **Idempotency at two levels.** A unique fingerprint on each message line, and a unique `(message_id, event_index)` on each event. Pasting the same line again shows "Already applied at 4:21 pm" and changes nothing.
5. **Corrections are events too.** If the manager changes "cosmetic" to "blocking", we save the corrected event and keep the AI's original reading next to it in the audit log.
6. **Hold when unsure.** If the AI's confidence is low, a room number is missing, or two rooms are possible, the event is marked `ambiguous`, and the rules treat it as blocking for every room it might apply to.

### Event types (what the AI can propose)

| Type | Fields | Example source |
|---|---|---|
| `defect_opened` | defectRef?, rooms[], severity: `blocking`/`cosmetic`, ambiguous, summary | "B42: room 302 door closer has failed. Blocking" |
| `defect_released` | defectRef, rooms[] | "B42 cleared, 302 OK" (by Dev) |
| `defect_room_identified` | defectRef, room | "G19 is in 307" (by Dev) |
| `defect_reclassified` | defectRef, severity | "C18 is actually blocking" |
| `inspection_recorded` | room, disposition `PASS`/`HOLD`/`FAIL` | "Re-inspected 302: pass" (by Dev) |
| `kit_confirmed` | room, status `COMPLETE`/`PARTIAL`, note | "Lamp received for 304, kit complete" (by Meera) |
| `info_only` | rooms[], summary | Ajay/Tara/Rohan updates, forwards, chit-chat |

Each event also carries: `authorName`, `authorRole`, `eventTime` (from the line), `sourceLineId`, `confidence`, `aiReason` (one sentence).

**Defect linking:** the prompt includes the list of open defects (`B42 on 302`, `G19 on 306|307`…), so "302 door is fine now, I've re-checked it" from Dev links to B42 even without the reference.

---

## 4. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js (latest, App Router) + TypeScript** | One repo for UI and API, server actions, deploys to Vercel in one step |
| UI kit | **shadcn/ui** (Radix primitives, copied into the repo) + **Tailwind CSS v4** | Pick-and-drop components we own and restyle. It's accessible by default |
| Icons | **lucide-react** | Comes with shadcn |
| Toasts | **sonner** | "Copied 3 rooms", "Message applied" |
| Motion | **motion** (Framer Motion) | Only for actions: a room tag moving on or off the list |
| Database | **PostgreSQL**: local for development, **Neon** (free hosted Postgres) for the deployed demo | Satisfies "my own local database" and a reviewer-ready URL |
| ORM | **Drizzle ORM + drizzle-kit** | Typed SQL, simple migrations and seeding |
| Validation | **Zod** | One schema shared by the AI output, the API and the forms |
| AI | **Vercel AI SDK (`ai`) + Anthropic provider**, model **Claude Haiku 5.5** (`claude-haiku-5-5`) | Structured output (`generateObject` with the Zod schema). Fast and cheap for short extraction. The key stays on the server |
| Tests | **Vitest** (rules engine and parser), **Playwright** (one end-to-end test of paste → confirm → list) | The rules are a pure function, so they're quick to test |
| Hosting | **Vercel** (app) + **Neon** (DB) | Free tier, public URL, environment variables for secrets |
| Package manager | **pnpm** | Fast, saves disk on an external drive |

> ⚠️ **Local database vs deployed demo.** Reviewers can't reach Postgres on your Mac. Develop against **local Postgres**, and deploy against **Neon**. It's the same schema and the same seed script, with only `DATABASE_URL` changing.

---

## 5. Design direction (so it doesn't look AI-generated)

**Subject:** a site handover desk on a hotel corridor. **Audience:** a shift manager under time pressure, with front-desk keys about to go out. **Main job:** "Which room numbers can I safely send, and why not the others?"

### Concept: "Key board"

Hotels keep keys on a **key board**, with numbered brass tags on hooks. The one memorable element is a **row of room key tags laid out like the floor-3 corridor** (301 → 308). A tag that's cleared to send hangs on the "Send" rail. A held tag hangs lower, with a small paper slip showing what's missing. Everything else stays quiet: plain tables, clear text, no decorative cards.

### Tokens

| Name | Hex | Use |
|---|---|---|
| Plaster | `#F3F4F1` | Page background (cool, not cream) |
| Corridor ink | `#1E2A33` | Text, rules, borders |
| Brass | `#A97C2F` | Key tags and the Send rail. The only warm accent |
| Cleared green | `#2E6A4F` | "Send" state, added (+) in diffs |
| Hold red | `#B0283A` | "Hold" state, removed (−) in diffs. Close to Lyor's brand red |
| Fog | `#8B949A` | Out of scope, secondary text |

**Type:**
- **Bricolage Grotesque** (variable, 600–800) for room numbers on key tags and page titles. Room numbers are the hero, so set them big.
- **Public Sans** for body text, tables and forms. It's plain and very readable, and was built for government services.
- No monospace for labels, no all-caps eyebrows, sentence case everywhere.

**Layout (desktop):**

```
┌──────────────────────────────────────────────────────────────────────┐
│ Lyor · Opening day, 9 Feb 2027                as of 15:45   [Reset]  │
├──────────────────────────────────────────────────────────────────────┤
│  Send rail  ═══[301]════[303]════[305]════════════════════           │
│  Held       [302]   [304]   [306]  [307]           Not tonight [308] │
│             slip    slip    slip   slip                              │
├──────────────────────────────┬───────────────────────────────────────┤
│ Client list                  │ Room 302 — held                       │
│ 301, 303, 305                │ ✓ In scope tonight                    │
│ [Copy list] [Download .txt]  │ ✓ Latest QA: pass (Q02, 13:32)        │
│                              │ ✓ Kit: complete (K02, Meera, 14:35)   │
│ Paste site messages          │ ✗ Blocking defect B42 open            │
│ ┌──────────────────────────┐ │   Who: Dev (QA)                       │
│ │                          │ │   Releases when: Dev clears B42       │
│ └──────────────────────────┘ │ Evidence ▸ 14:40 Dev "B42: room 302…" │
│ [Read messages]              │          ▸ 15:04 Ajay — doesn't count │
└──────────────────────────────┴───────────────────────────────────────┘
```

On mobile, the key rail scrolls sideways, and the panels stack (list, then room detail, then paste box).

**Review screen** (after "Read messages"): one block per source line, showing the line, what the AI understood (editable fields), and the effect, e.g. "305: Send → Hold". At the bottom: **Client list 301, 303, ~~305~~ (−305)**, with **[Apply changes]** and **[Discard]** buttons.

**Copy:** buttons say exactly what they do ("Copy list", "Apply 2 changes", "Reset to 3:45 pm"). Errors say what happened and what to do ("Couldn't read the time on line 2. Use HH:MM | Name (Role) | message").

**Quality floor:** responsive down to 360px, visible keyboard focus, `prefers-reduced-motion` respected, and AA contrast on every state colour. Don't rely on colour alone: tags also carry ✓/✗ and text.

---

## 6. Data model (Drizzle / Postgres)

```
rooms              room PK, floor, client_scope
inspections        ref PK, room FK, inspected_at timestamptz, disposition, source ('seed'|'chat'), source_line_id?
kit_receipts       ref PK, room FK, receiver, received_at, status, note, source, source_line_id?
messages           id PK, batch_id, fingerprint UNIQUE, raw_line, event_time, author_name, author_role,
                   is_seed bool, status ('proposed'|'applied'|'discarded'), created_at
proposed_events    id PK, message_id FK, idx, type, payload jsonb, ai_payload jsonb (original), confidence,
                   ai_reason, status ('proposed'|'confirmed'|'rejected'), corrected bool, UNIQUE(message_id, idx)
audit_log          id PK, at, actor ('manager'|'system'|'ai'), action, details jsonb
```

- Confirmed events + seed rows = **evidence**. `evaluate()` reads only these.
- Defects are not a table. They're derived by replaying `defect_*` events in event-time order.
- Times are stored as `timestamptz` in IST (`+05:30`), all on 2027-02-09.

---

## 7. Project structure

```
lyor-hotel-handover/
├── PLAN.md                     ← this file
├── README.md                   ← doubles as the submission handover (template sections)
├── docs/
│   ├── assignment/             ← original brief and case files (source of truth)
│   ├── ai-build-log.md         ← paste real prompts here AS YOU GO (needed for submission)
│   └── decisions.md            ← assumptions + tests run
├── src/
│   ├── app/
│   │   ├── page.tsx            ← handover desk
│   │   ├── layout.tsx, globals.css (tokens)
│   │   └── api/
│   │       ├── interpret/route.ts   ← POST raw text → proposals + preview diff
│   │       ├── apply/route.ts       ← POST confirmed (possibly corrected) events
│   │       ├── reset/route.ts       ← POST → reseed 3:45 pm
│   │       └── export/route.ts      ← GET client list as .txt/.csv
│   ├── components/
│   │   ├── ui/                 ← shadcn components
│   │   ├── key-rail.tsx        ← the key board
│   │   ├── client-list.tsx
│   │   ├── room-detail.tsx     ← conditions, next step, evidence
│   │   ├── paste-box.tsx
│   │   └── review-changes.tsx  ← proposals, edit form, diff
│   ├── lib/
│   │   ├── rules/evaluate.ts   ← PURE: evidence → decisions (the heart)
│   │   ├── rules/evaluate.test.ts
│   │   ├── chat/parse-lines.ts ← header strip, line split, fingerprint
│   │   ├── chat/parse-lines.test.ts
│   │   ├── ai/interpret.ts     ← prompt + generateObject + Zod schema
│   │   ├── ai/schema.ts
│   │   ├── db/schema.ts, db/client.ts
│   │   └── seed/seed-3-45.ts   ← loads CSVs + hand-verified chat events
├── e2e/handover.spec.ts        ← Playwright: paste practice lines → list = 301, 303
├── drizzle.config.ts
├── .env.example                ← DATABASE_URL, ANTHROPIC_API_KEY (no real values)
└── package.json
```

---

## 8. Developer guide

### 8.1 Install the tools (macOS)

```bash
# Homebrew (skip if installed): https://brew.sh
brew install node@22 pnpm
brew install --cask postgres-app      # or: brew install postgresql@17 && brew services start postgresql@17
# Optional: Docker Desktop instead of Postgres.app
```

**Postgres.app:** open it, click *Initialize*, and the server runs on `localhost:5432`. Add its CLI to your PATH:
`sudo mkdir -p /etc/paths.d && echo /Applications/Postgres.app/Contents/Versions/latest/bin | sudo tee /etc/paths.d/postgresapp`

Create the database:
```bash
createdb lyor_handover
```

**Docker alternative:**
```bash
docker run -d --name lyor-pg -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=lyor_handover -p 5432:5432 postgres:17
```

### 8.2 Create the project

```bash
cd "/Volumes/KINGSTON 1/Developer/Projects/lyor-hotel-handover"
pnpm create next-app@latest . --ts --tailwind --eslint --app --src-dir --import-alias "@/*"
pnpm dlx shadcn@latest init
pnpm dlx shadcn@latest add button textarea table dialog sheet badge tooltip separator select input label sonner alert-dialog
pnpm add drizzle-orm postgres zod ai @ai-sdk/anthropic motion lucide-react
pnpm add -D drizzle-kit vitest @vitest/coverage-v8 @playwright/test tsx dotenv
```

> The external drive: if `pnpm install` complains about hard links on the exFAT-formatted KINGSTON drive, run `pnpm config set package-import-method copy` once.

### 8.3 Environment variables

`.env.local` (never commit it):
```
DATABASE_URL=postgres://localhost:5432/lyor_handover
ANTHROPIC_API_KEY=sk-ant-...        # from console.anthropic.com, server-side only
AI_MODEL=claude-haiku-5-5
```
Commit only `.env.example` with empty values. Never put customer data or keys in AI prompts.

### 8.4 Everyday commands

| Command | What it does |
|---|---|
| `pnpm dev` | Run the app at http://localhost:3000 |
| `pnpm db:push` | Create or update tables from `db/schema.ts` |
| `pnpm db:seed` | Load the 3:45 pm state (also runs on Reset) |
| `pnpm db:studio` | Drizzle Studio: browse tables in the browser |
| `pnpm test` | Vitest: rules engine + parser |
| `pnpm test:e2e` | Playwright: full paste → apply flow |
| `pnpm build` | Production build (run before deploying) |

### 8.5 How to use the app (tutorial)

1. Open the app. The key board shows 301, 303 and 305 on the Send rail, 302, 304, 306 and 307 held, and 308 marked "Not tonight".
2. Click **302** to see its four conditions, the open blocker B42, who can release it (Dev) and the evidence. Ajay's 15:04 message is shown as "doesn't count".
3. Click **Copy list** (copies `301, 303, 305`) or **Download** (a .txt with a timestamp and the held-room reasons).
4. Paste both lines from `Practice_only.txt` into **Paste site messages** and click **Read messages**.
5. Review: line 1 proposes "P71 blocking on 305", and line 2 proposes "info only: Ajay isn't authorised to release". Preview: **305 Send → Hold, list −305**.
6. To correct the AI, open a line, change its type, severity, room or defect, and watch the preview update.
7. Click **Apply changes**. The list is now `301, 303`.
8. Paste the same two lines again. You'll see "Already applied", with no change.
9. Click **Reset to 3:45 pm** and confirm to restore the starting records.

### 8.6 Deploying (Vercel + Neon)

1. Push the repo to GitHub (private, or public if you're sharing it).
2. **Neon:** create a free project and copy its pooled connection string.
3. Run against Neon once: `DATABASE_URL=<neon> pnpm db:push && DATABASE_URL=<neon> pnpm db:seed`.
4. **Vercel:** import the repo and set environment variables `DATABASE_URL` (Neon), `ANTHROPIC_API_KEY` and `AI_MODEL`. Deploy.
5. Open the URL in a private window and test the tutorial above. Then **Reset to 3:45 pm** before sending.
6. Optional: set a spend limit on the Anthropic key, and rate-limit `/api/interpret` (for example 20 requests per minute per IP) so a public demo can't run up costs.

---

## 9. Testing plan

**Unit tests (`evaluate.test.ts`), which must all pass before touching the UI:**

| # | Input | Expected |
|---|---|---|
| T1 | 3:45 pm seed | Send = 301, 303, 305. Held = 302, 304, 306, 307. Out of scope = 308 |
| T2 | 305 inspections in file order HOLD-last | 305 is SEND (latest by time is PASS at 15:12) |
| T3 | `defect_released` B42 by Ajay | 302 still HOLD |
| T4 | `defect_released` B42 by Dev | 302 SEND (if other rules pass) |
| T5 | `kit_confirmed` 304 COMPLETE by Tara | 304 still HOLD |
| T6 | `kit_confirmed` 304 COMPLETE by Meera | 304 SEND |
| T7 | `defect_room_identified` G19 → 307 by Dev | 306 SEND, 307 HOLD |
| T8 | Cosmetic defect on 301 | 301 still SEND, punch list shows it |
| T9 | Practice lines (P71 by Dev, then Ajay's fix) | List = 301, 303 |
| T10 | Same message applied twice | Same result, one stored message |
| T11 | Correction: Dev releases B42 at 16:10, but an inspection at 16:05 says HOLD | 302 HOLD (inspection) |
| T12 | Later inspection by Dev says HOLD on 301 | 301 HOLD |

**Parser tests:** header present or absent, blank lines, Windows line endings, en dash vs pipe, a missing role, multiple lines.

**AI checks (manual, logged in `docs/decisions.md`):** paste 5–6 differently worded messages, such as "G19's in 307 btw", "Meera here, lamp arrived for 304, kit now complete", "302 re-checked by QA and fine". Record what the AI proposed and whether the diff was right. One of these goes into the submission.

**End-to-end test:** reset → paste practice lines → apply → list shows `301, 303` → paste again → "Already applied" → reset → `301, 303, 305`.

---

## 10. Four-hour schedule

> Start the timer when you start building, and write the start time in `docs/ai-build-log.md`. Save prompts as you go: the submission needs **two real prompt excerpts**, each with what the agent produced and what you checked or changed.

| Time | Milestone | Done when |
|---|---|---|
| 0:00–0:20 | Scaffold Next.js, shadcn and Drizzle. Local Postgres up. Schema and seed | `pnpm db:seed` loads 8 rooms |
| 0:20–1:05 | **Rules engine + tests T1–T12** | All unit tests green |
| 1:05–1:50 | UI: key rail, client list, copy/download, room detail with evidence | 3:45 pm state looks right in the browser. **First usable version: note the time** |
| 1:50–2:40 | Line parser, fingerprint, AI interpreter, review screen with edit and diff, apply, idempotency | Practice lines give `301, 303`. Replaying them changes nothing |
| 2:40–3:10 | Reset, end-to-end test, error states, mobile check | E2E test green |
| 3:10–3:35 | Deploy to Vercel + Neon. Test in a private window. Reset to 3:45 pm | Public URL works without login |
| 3:35–4:00 | README / handover template, assumptions, limitations, AI build log | Reply drafted on the email thread |

**If you fall behind, cut these (in this order):** motion polish → Playwright → CSV export (keep .txt) → mobile polish. **Never cut:** correct rules, evidence view, reviewing before applying, idempotency, reset.

---

## 11. Assumptions (record these in the submission)

1. Times are IST on 9 Feb 2027. A pasted line without a date uses that day.
2. Only Dev can release defects or record QA inspections, and only Meera can confirm kit, including messages they post in chat.
3. A blocking defect reported by someone other than Dev is still treated as blocking. It's safer to hold.
4. A defect that could apply to several rooms blocks all of them until Dev identifies the room.
5. An inspection recorded *before* a defect is still the "latest inspection". The open defect is what holds the room, so releasing the defect doesn't require a new inspection. **This assumption has the biggest effect on the design.** If it's wrong, add a rule that a defect release needs a later PASS inspection.
6. Forwarded messages are treated as information, never as new evidence.
7. Out-of-scope rooms are listed separately and never counted as "held".
8. If the AI's output fails validation or the AI is down, the line becomes a manual entry form, so the manager can still record it.

## 12. Known risks

| Risk | Mitigation |
|---|---|
| The AI misreads new wording at 4:20 pm | Review before applying, editable fields, rules enforce authority anyway |
| Someone abuses the public demo's AI | Rate limit + a spend cap on the API key |
| The external drive is slow, or `node_modules` has hard-link issues | `package-import-method copy`, or keep `node_modules` on the internal disk |
| Clock pressure | The cut list in section 10 |
