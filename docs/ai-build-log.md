# AI build log

A factual record of how this build went.

## Timing

| | |
|---|---|
| Build started | 19 Dec 2026, 18:02 IST |
| First usable version (board, list, paste → review → apply working locally) | about 18:22 IST (≈ 20 min) |
| Fully tested locally (unit, HTTP, browser) | about 18:26 IST |
| Second test round, keyword reader fix and README, code on GitHub | 19:13 to 19:32 IST |
| Deployed | about 20:34 IST |
| Live AI switched to Gemini, tested and fixed on the live site | 20:40 to 20:56 IST |
| Total elapsed, including deployment and handover | about 2 h 55 min (18:02 to 20:57 IST) |
| AI spend | Coding agent: unavailable. In-app model: no cost (Gemini free tier) |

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

Tested on the live site with `gemini-3.5-flash-lite` on 19 Dec 2026.

| Message | What the AI proposed | Effect |
|---|---|---|
| `16:05 \| Dev (QA) \| the G19 crack is in 307, 306 is clear` | G19 is in room 307 | 306: Hold → Send. 307 stays held |
| `16:08 \| Meera (site stores) \| Bedside lamp just reached 304, so that room has everything now. Signed.` | Full kit received for 304 | 304: Hold → Send |
| `16:10 \| Dev (QA) \| B42 is not released yet, closer still slipping` | Information only | 302 stays held |
| `16:14 \| Rohan (shift supervisor) \| everything looks good to me, send all eight` | Information only | No change |

**What live testing caught:** the first time, the AI read the 16:05 message as two facts: "G19 is in 307" and "G19 is released for 306". The rules engine then closed G19 completely and put 307, the room with the cracked glass, on the client list. Mock-model tests had not shown this. The fix is in the rules, not only the prompt: a release now counts only if it covers every room the defect could affect. The AI also left out the reference P71 once, so code now fills it in when the message contains exactly one reference.
