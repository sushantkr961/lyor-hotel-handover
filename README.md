# Lyor: Opening Day Handover

**Decide which hotel rooms can be promised to the client tonight, and explain every decision.**

![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14%2B-4169E1?logo=postgresql&logoColor=white)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)

**[Open the live demo](https://lyor-hotel-handover.vercel.app)** (no sign-in needed)

It's 3:45 pm on a hotel's opening day. The supervisor says all eight rooms look ready, and the front desk is about to issue keys. But the inspections, kit receipts and site chat tell a different story.

This app turns those records into a client list the shift manager can trust. New site messages are pasted in, read into facts, reviewed by the manager, and then checked against fixed rules. **AI reads the messages. It never decides which rooms are released.**

![The board at 3:45 pm: rooms 301, 303 and 305 are ready, four rooms are held with reasons, and 308 is out of scope](docs/screenshots/board.png)

> Built for the Lyor "Which rooms can we promise?" take-home exercise. All hotel data is fictional. The brief and case files are in [`docs/assignment`](docs/assignment).

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Try it in two minutes](#try-it-in-two-minutes)
- [How it works](#how-it-works)
- [Product decisions](#product-decisions)
- [API](#api)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Scaling](#scaling)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)
- [More documentation](#more-documentation)

## Features

- **A clear client list.** Copy the room numbers, or download them as text or CSV with the reason for every held room.
- **A next step for every held room.** See what is missing, who can resolve it and what would release it.
- **Evidence behind every decision.** Open the original CSV row or chat line from any condition.
- **Review before anything changes.** See how each message was read, which rooms it affects and the resulting client list.
- **Corrections.** The manager can fix a misread message, but can't waive a rule.
- **Safe to repeat.** Pasting the same message twice never applies it twice.
- **Works without AI.** If there is no API key, or the AI fails, a cautious keyword reader takes over and the screen says so.

| Review a message before applying it | On a phone |
|---|---|
| <img src="docs/screenshots/review.png" alt="Review screen showing room 305 moving from Send to Hold" width="560"> | <img src="docs/screenshots/mobile.png" alt="The app on a phone-sized screen" width="180"> |

## Quick start

**You need:** Node.js 22+, [pnpm](https://pnpm.io) and PostgreSQL 14+ running locally.

```bash
git clone https://github.com/sushantkr961/lyor-hotel-handover.git
cd lyor-hotel-handover
pnpm install
pnpm db:setup     # creates the databases, .env.local and the tables
pnpm dev
```

Open <http://localhost:3000>. The 3:45 pm records load on the first visit, and no sign-in is needed.

<details>
<summary><b>Set it up by hand, or use Docker</b></summary>

Start PostgreSQL in Docker (skip this if you already have it running):

```bash
docker run -d --name lyor-pg -e POSTGRES_USER=lyor -e POSTGRES_PASSWORD=lyor \
  -e POSTGRES_DB=lyor_handover -p 5432:5432 postgres:17
docker exec lyor-pg createdb -U lyor lyor_handover_test
```

Then create the env file, fill in both database URLs and create the tables:

```bash
cp .env.example .env.local
# DATABASE_URL=postgres://lyor:lyor@localhost:5432/lyor_handover
# TEST_DATABASE_URL=postgres://lyor:lyor@localhost:5432/lyor_handover_test
pnpm db:migrate
```

</details>

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection for the app |
| `TEST_DATABASE_URL` | For tests | Separate test database. **It is wiped on every test run** |
| `GOOGLE_GENERATIVE_AI_API_KEY` | No | Turns on AI reading with a free [Google AI Studio](https://aistudio.google.com/apikey) key. Without it, the keyword reader is used |
| `AI_MODEL` | No | Model that reads messages. Default: `gemini-3.5-flash-lite` |
| `DB_POOL_MAX` | No | Maximum database connections per instance. Default: `5` |

Keep real keys in `.env.local`, which git ignores.

## Try it in two minutes

1. **Open the app.** The client list is `301, 303, 305`.
2. **Click room 302.** It's held because its door closer failed, and only Dev (QA) can release it.
3. **Paste these lines** into *New site messages* and click **Read messages**:

   ```text
   15:47 | Dev (QA) | P71: the bathroom door in room 305 will not open from inside. Block 305 for guest handover.
   15:50 | Ajay (installer) | I have adjusted the door in 305. It opens now. Can the front desk issue keys?
   ```

4. **Check the preview.** Room 305 moves from Send to Hold. Ajay's fix doesn't count, because only Dev can release a defect.
5. **Click Apply.** The list becomes `301, 303`.
6. **Paste the same lines again.** Both show *Already applied*.
7. **Click Reset to 3:45 pm** to restore the starting records.

If a message is read wrongly, click **Correct this reading** before applying it. The preview updates as you edit.

## How it works

```mermaid
flowchart LR
    A[Pasted site chat] --> B[Split into lines]
    B --> C{Already applied?}
    C -- Yes --> D[Skipped]
    C -- No --> E[AI or keyword reader<br/>proposes facts]
    E --> F[Manager reviews<br/>and corrects]
    F --> G[(Evidence in<br/>PostgreSQL)]
    G --> H[Rules engine]
    H --> I[Client list<br/>with reasons]
```

A room goes on the client list only when **all four** conditions are met:

| Condition | Who can confirm it |
|---|---|
| It is in tonight's scope | The room register |
| Its latest QA inspection is a pass | Dev (QA lead) |
| The full room kit is confirmed | Meera (site stores) |
| It has no open blocking defect | Dev (QA lead) releases defects |

**Tech stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Radix UI, PostgreSQL with Drizzle ORM, Zod, Vercel AI SDK with Google Gemini, Vitest and Playwright.

## Product decisions

- **Rules decide, not AI.** The decision logic is one pure function, [`evaluate.ts`](src/lib/domain/evaluate.ts), covered by tests.
- **Only evidence is stored.** The list is recalculated from the evidence each time, so it can't drift from its sources.
- **The preview uses the same rules engine** as the server, so it matches what Apply will do.
- **When unsure, hold.** If a defect could be in 306 or 307, both rooms are held.
- **The time of an event matters, not its position in a file.** Room 305's older HOLD row doesn't hide its later PASS.
- **No working from old data.** If the records change after a message is read, Apply is refused and the manager is asked to read it again.

**The assumption that shaped the design most:** a room's earlier PASS still counts after Dev releases a later defect. If a fresh inspection were required, the change would be one extra rule in `evaluate.ts`.

**One check I ran:**

| Input | Expected | Actual |
|---|---|---|
| Apply both lines above, then paste them again | 305 moves to Hold, the list becomes `301, 303`, and the second paste changes nothing | As expected. Automated in [`handover.spec.ts`](e2e/handover.spec.ts) |

All assumptions are listed in [`docs/decisions.md`](docs/decisions.md).

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/state` | Current records and decisions. Supports `ETag` and `304` |
| `POST` | `/api/interpret` | Reads pasted text and returns a preview. Stores nothing |
| `POST` | `/api/apply` | Stores reviewed messages. Returns `409` if the preview is out of date |
| `POST` | `/api/reset` | Restores the 3:45 pm records |
| `GET` | `/api/export?format=txt\|csv` | Downloads the list with reasons |
| `GET` | `/api/health` | Reports app and database status |

Errors use one format: `{ "error": { "code", "message", "details?" } }`.

## Testing

| Suite | Tests | Command |
|---|---|---|
| Unit and integration | 215 | `pnpm test` |
| HTTP API | 35 | `API_BASE_URL=http://localhost:3000 pnpm test:api` |
| Browser, desktop and mobile | 15 | `pnpm test:e2e` |

The API and browser suites need a running app. **They reset its records**, so use a demo database and run them one after the other:

```bash
pnpm build
GOOGLE_GENERATIVE_AI_API_KEY= DISABLE_RATE_LIMIT=1 pnpm start   # for API tests, leave out DISABLE_RATE_LIMIT
pnpm exec playwright install chromium      # first time only
pnpm test:e2e                              # in a second terminal
```

The automated tests run without an AI key, because some of them check the keyword reader's exact wording.

Code checks: `pnpm lint` and `pnpm typecheck`. On a fresh clone, run `pnpm build` once before `pnpm typecheck`, because Next.js generates some of the types.

## Project structure

```text
src/
├── app/                  Page and API routes
├── components/
│   ├── handover/         Board, room detail, message review and shift log
│   └── ui/               Shared buttons, fields, dialogs and badges
└── lib/
    ├── domain/           Rules engine, authority rules and validation
    ├── ai/               AI reader and keyword fallback
    ├── chat/             Site chat parser and duplicate detection
    ├── data/             The 3:45 pm starting records
    ├── db/               Database schema and connection
    └── server/           Apply, reset, export and rate limiting
drizzle/                  Database migrations
e2e/, test/               Browser tests, API tests and helpers
docs/                     Decisions, build log, brief and screenshots
```

Other commands: `pnpm db:seed` reloads the starting records, `pnpm db:studio` opens the database browser, and `pnpm db:generate` creates a migration after a schema change.

## Scaling

- App servers hold no shift data, so more can be added behind a load balancer.
- Open pages check for updates every 15 seconds, and unchanged data returns a small `304` response.
- Writes use a database lock and a version check, so two managers can't overwrite each other.
- In a load test during the build, one 2-core instance served about 1,000 unchanged checks per second, or about 245 full responses per second, with no errors.

## Deployment

The live demo runs at <https://lyor-hotel-handover.vercel.app> on [Vercel](https://vercel.com), with a [Neon](https://neon.tech) PostgreSQL database. Every push to `main` deploys automatically.

To deploy your own copy:

1. Create the database and copy its pooled connection string.
2. Create the tables: `DATABASE_URL="<connection string>" pnpm db:migrate`.
3. Import this repository into Vercel.
4. Set `DATABASE_URL`, `GOOGLE_GENERATIVE_AI_API_KEY` and `AI_MODEL`, then deploy.
5. Keep the app close to its database. [`vercel.json`](vercel.json) runs it in Singapore (`sin1`), so change this if your database is elsewhere.
6. Keep the Gemini project on the free tier, or set a spending limit, because the demo has no sign-in.

## Known limitations

- **AI readings can vary, and Gemini is sometimes briefly overloaded.** The app retries, then uses the keyword reader. The manager reviews every reading either way.
- **The free Gemini tier has usage limits, and Google may use its content to improve products.** Use fictional data only. If a limit is reached, the keyword reader takes over.
- **The keyword reader is simple.** It handles negatives such as "not released yet", but unusual wording may still need correcting.
- **There is one shared demo shift and no sign-in.** Sender names come from the pasted chat and aren't verified.
- **Applied messages can't be undone one at a time.** Reset restores everything.
- **Rate limits are kept in memory**, so each server instance counts separately.

## More documentation

- [Decisions and assumptions](docs/decisions.md)
- [AI build log](docs/ai-build-log.md)
- [Build plan](PLAN.md)
- [Original brief](docs/assignment/Start_here.pdf)
