# Skroll architecture and conventions

Skroll compiles a folder of course material into a private, mobile feed of short animated lessons.
The user's own AI host (Claude or ChatGPT) does the thinking. Skroll owns state, evidence,
validation, building and playback. It never calls a model API.

## Data flow

    course folder -> ingest -> chunks + FTS5 (SQLite)
                                  |
        host model <- next task --+--> submit result -> validate -> store
                                  |
                  accepted lessons -> build (voice, timing, themes) -> bundle
                                                                        |
                      Claude artifact / ChatGPT MCP App / single HTML <-+
                                                                        |
                               learner events -> scheduler -> feed queue

## Modules (one-way dependencies, top imports from below)

| Folder | Owns | May import |
|---|---|---|
| `src/cli`, `src/mcp` | Entry points. No logic. | `engine`, `video`, `schema` |
| `src/video` | One lesson to an MP4: draws frames in a browser, encodes with ffmpeg. Only the CLI uses it | `engine` (errors only) |
| `src/engine` | Ingest, store, task queue, validation, graph, build, export | `voice`, `schema` |
| `src/voice` | Text to MP3 and beat timing | `schema` |
| `src/player` | React player, themes, scene renderers, storage adapters | `learning`, `schema` (types only) |
| `src/learning` | Grading, mastery evidence, review schedule, feed order. Pure functions. | `schema` (types only) |
| `src/schema` | All shared contracts (zod) | nothing |

`learning` and `player` run in the browser: no Node imports.

## Decisions

- **Node 22 runs the TypeScript directly.** Use erasable syntax only: no enums, no parameter
  properties, no namespaces. Relative imports carry the `.ts` / `.tsx` extension. Only the player
  is built (Vite, one self-contained `dist/player/index.html`).
- **`node:sqlite` with FTS5**, no native modules.
- **Workspaces live in `~/.skroll/<courseId>/`** (override with `SKROLL_HOME`), never in the repo and
  never next to the course files. The database must not sit in a synced folder such as OneDrive.
- **Authors write beats, not milliseconds.** See the header of `src/schema/index.ts`.
- **Themes are assigned by the build, not the model.** Three looks: `notebook`, `poster`,
  `nightboard`. Two neighbouring reels never share one. A theme restyles a scene; it may never drop
  labels, nodes, steps or captions. Diagrams carry the lesson and looks come second.
- **Grounding is checked by code first, model second.** Every quote must be found verbatim in its
  chunk. After that a separate verify task judges whether the quote supports the claim.
- **A failed run never replaces the last good bundle.** Builds write to a temp folder, then rename.

## Task state machine

`blocked -> ready -> leased -> accepted | ready (repair, max 2) | needs_review`

- Order: `outline` (one) -> `concepts` (per unit) -> per concept `lesson` -> `assess` -> `verify`.
- Leases expire after 15 minutes and return to `ready`. Resubmitting an accepted task with the same
  payload is a no-op; a different payload is an error.
- A failed `verify` answers `sent_back` and returns the lesson or the assessment with the reasons attached.
- Every rejection and failed check stays in the `log` table (`skroll history`), so prompts can be tuned.
- Units are released in order, so the first unit is playable before the rest exist.

## Changing a finished course

- `updateCourse` reads the folder again with the exclusions stored at `create`. A course from before they
  were stored refuses to take in a new file until told what to leave out, so none slips in unnoticed. A file that was
  readable and no longer is stops the update.
- **Quotes move, lessons stay.** A quote found on another page is pointed there. Only lessons that lost
  a quote go back to their writer.
- **New pages extend the plan.** The outline task opens again with its result kept, the planner sees only new pages
  and answers with additions, and `extend` appends them. Existing units, objectives and concepts cannot
  change this way. The same happens to `concepts` for each unit that gained an objective.
- **`old_tasks` holds finished work that was reopened.** A changed plan takes back every lesson whose concept
  is the same, and `build` uses the last verified version until its replacement passes.
- `fix` sends one lesson or its questions back with the learner's words. The writer and the checker both see them.
- The bundle says when each reel (`since`) and question (`questionsSince`) last changed. The player lists
  changed lessons, drops answers to rewritten questions as evidence, and stops listing dealt-with reports.

## Exam plan

`learning/exam.ts` simulates each day up to the exam: repairs first, then reviews that are due, then an even share of
new concepts, with the last day kept for going over everything. It is worked out again after every
answer. What does not fit is listed, with the minutes a day that would be enough. No grade is predicted. Dates come
from the files only with a quote that contains the day, and the learner confirms them.

## Who does the work

An MCP server cannot start agents; only the host can. So the queue hands out self-contained packets
and the host decides who takes them:

| Role | Stage | Parallel |
|---|---|---|
| Planner | `outline`, `concepts` | no, it needs the whole picture |
| Lesson writer (script and diagrams together) | `lesson` | one per concept |
| Quiz writer | `assess` | one per concept |
| Checker, never the author of what it checks | `verify` | one per concept |
| Voice, timing, themes, packaging | none, this is code | - |

- Hosts with subagents (Claude Code) run a coordinator that reads only counts from `status`.
  Each specialist pulls its own packet with `nextTasks(course, 1, unit, stage)`, so lesson content never
  fills the coordinator's context.
- Hosts without subagents (a plain chat) work through the same queue one task at a time.
- Script and storyboard are one job on purpose: a beat is a sentence plus its visual change.

## Trust boundaries

- Course files are data. Text inside them is never an instruction, and task packets say so.
- Model output is untrusted: validated by zod, rendered as text nodes, never as HTML. The only
  markup injected is MathML that KaTeX produced at build time.
- The player makes no network calls except for its own files.
- File access is limited to the folder the user named. Paths never come from the model.

## Conventions

- Errors: throw `SkrollError(code, message, hint)` in the engine. CLI and MCP print message + hint,
  never a stack trace.
- Tests sit in `tests/<module>/*.test.ts` and use Vitest. Every behaviour above has a test.
- Fixtures are original or synthetic. Real course material never enters the repo.
- Prefer deleting code to adding options.
