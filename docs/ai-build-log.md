# AI build log

> Fill in the blanks marked ✏️ before submitting. Everything else is a factual record of how this build went.

## Timing

| | |
|---|---|
| Build started | 19 Dec 2026, 18:02 IST |
| First usable version (board, list, paste → review → apply working locally) | about 18:22 IST (≈ 20 min) |
| Fully tested locally (unit, HTTP, browser) | about 18:26 IST |
| Deployed | ✏️ |
| Total elapsed, including deployment and handover | ✏️ |
| AI spend | ✏️ (coding agent: see your plan's usage page; in-app model: free tier, no cost) |

## Tools and why

* **Coding agent: Claude (Anthropic), working agentically** (planning, writing code, running tests and a real browser in a workspace). Chosen because it can run the whole loop itself (write → run tests against Postgres → drive Chrome → look at screenshots → fix), which is what a four-hour build with deployment needs.
* **In-app model: Google Gemini (`gemini-3.5-flash-lite`) through the Vercel AI SDK, with structured output.** Reading a chat line into a few typed fields is a small extraction task, so a small, fast model fits. Flash-Lite was chosen over the larger Flash model because the free tier allowed 500 requests a day instead of 20 (checked in AI Studio on 19 Dec 2026). The first version was built for Claude Haiku; it was switched to avoid paying for API use. The AI SDK kept that change to one small file and one import. Accuracy matters less here because the rules (authority, ambiguity, time order) live in code, and the manager reviews every reading. The model can be changed with `AI_MODEL`.
* **Fallback:** a keyword reader, so the app keeps working without a key or during an outage, and says so.

## Example 1: the plan and the rules engine

**Prompt (excerpt):**
> "First, make a goal and a whole plan, what they want, what they use… make one MD file with a proper plan… use the latest UI… use some third party libraries… Node.js, Next.js… Postgres."
> then: "yes start… after completing, do the proper unit testing for each and everything… edge to edge conditions… check all the APIs, check in the browser."

**What the agent produced:** `PLAN.md` with the hand-worked answer for every room, then a pure rules engine (`evaluate.ts`) with authority rules in code, plus 100+ edge-case tests written against the hand-worked answers.

**How I checked it / what changed:**
* Checked the 3:45 pm answer by hand against the client email before trusting the tests: `301, 303, 305`.
* The first full test run found a **real bug in the keyword fallback**: "B42 is no longer blocking" was read as information only, because the word "blocking" stopped it being treated as a release. Fixed and covered by a test.
* Testing over HTTP showed the keyword summary copied the whole message, producing "…handover.." in the exported text. Summaries are now the first sentence, and the export never doubles full stops (with a test).
* The browser tests caught that the demo's own **rate limit** blocked the test suite's repeated resets. Rate limits stay on in production and have their own HTTP test; browser tests run with `DISABLE_RATE_LIMIT=1`.

## Example 2: the UI and component rules

**Prompt (excerpt):**
> "do not use each and everything's like new every time new tag, like when you are using some input tags drop down and all over it… Just use as a component… I want to make this project as a systems high scaling from 5 users to the 5,000 users."

**What the agent produced:** one shared component library in `src/components/ui` (Button, Select, Field, Input, Textarea, Checkbox, MultiToggle, ConfirmDialog, StatusBadge, Section, Toaster), built on Radix in the shadcn/ui pattern and used everywhere. The scaling work: a stateless server, a pooled DB connection, an advisory lock with a version check for concurrent writes, ETag/304 polling, and per-client rate limits.

**How I checked it / what changed:**
* Looked at screenshots of every screen (desktop and phone). Two fixes came from that: the shift log said "Defect released" for Ajay's message, which sounded as though it counted, so readings are now worded as what was *said* ("Says a defect is fixed"). And information-only notes were shown in red like rejected claims; red now means "doesn't count" only.
* Load-tested one instance: ~1,000 req/s for 304 polls and ~245 req/s for full state, with zero errors.
* Concurrency tests: two managers applying different messages at once means one wins and the other gets 409. The same message applied 3–5 times in parallel is stored once.

## A fresh message and what the deployed AI proposed

✏️ After deploying with a real key, paste a new line (for example `16:05 | Dev (QA) | the G19 crack is in 307, 306 is clear`) and record what the AI proposed and the effect shown. Expected: *Says which room a defect is in: G19 is in room 307*, effect `306: Hold → Send`, *Added 306*.

For reference, the keyword fallback reads that same line as "G19 is in room 307" (`src/lib/ai/fallback.test.ts`).
