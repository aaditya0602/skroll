# Skroll

Scroll your way through a semester. Skroll turns a course folder (syllabus, slides, notes) into a
private feed of short animated lessons with quizzes and spaced review, using the Claude or ChatGPT
account you already have.

https://github.com/user-attachments/assets/44c3a1e1-4a28-417e-a0a4-fd55f8062019

![Three lessons in the three looks: notebook, poster and nightboard](docs/images/looks.png)

- **Lessons are drawn, not filmed.** Each is about a minute of narrated, captioned diagrams: graphs,
  memory layouts, code traces, timelines, charts. They play in the browser from a small file.
- **Every claim has a source.** Quotes are checked word for word against your files, and the Source
  button shows the page. Added examples are labelled as added. If your material does not cover
  something in the syllabus, Skroll says so instead of making it up.
- **A second model checks the first.** The writer never approves its own lesson. A separate checker
  recomputes the numbers and solves the quiz before anything is built.
- **It reacts to your answers.** Miss a question and you get a different explanation of the same idea,
  then a new question. What you know comes back after a day, three days, a week and so on.
- **It plans up to the exam.** Give it the date, the units and your minutes a day. It spreads lessons and
  reviews over the days left, and says so plainly when they are not enough.
- **It grows with the course.** Add next week's slides and only the new material gets lessons. Report a
  mistake and only that lesson is rewritten.
- **Your files stay yours.** Everything is stored in `~/.skroll` on your computer. The parts of your
  course needed for a lesson are sent to the AI account you connect. The voice runs locally.

## Status

Early, and honest about it.

| | |
|---|---|
| Course folder to finished feed, Claude Code agents driving the CLI | used for a real course of 28 lessons |
| The installable `/skroll` skill and its MCP agents | two live runs of 10 lessons each, on two courses |
| Updating a course and fixing reported lessons | covered by automated tests, one live run each on a demo course |
| Player in Chromium, phone and desktop sizes | covered by automated browser tests, and used on a real phone |
| Accessibility | every screen passes the automated WCAG 2.2 AA rules, zoom to 320 pixels and keyboard-only use. No test with a screen reader yet |
| Safari, Firefox | not tested yet |
| ChatGPT | not tested live, see [adapters/chatgpt](adapters/chatgpt/README.md) |

Lessons are written by a language model and checked by another. That catches a lot, not everything.
Use the Source button, and trust your lecturer over Skroll.

## Set up

You need [Node.js](https://nodejs.org) 22.18 or newer and [ffmpeg](https://ffmpeg.org) for the voice.

```sh
git clone https://github.com/aaditya0602/skroll
cd skroll
npm install
npm run build
npm run skroll -- doctor
```

The first build with voice downloads the voice model once, about 92 MB.

### With Claude Code

```sh
node adapters/install.ts
```

This adds a `/skroll` skill and four specialist agents (planner, lesson writer, quiz writer, checker)
to `~/.claude`, and prints the command that connects the Skroll MCP server. It does not overwrite
files you changed. Then, in Claude Code:

```
/skroll create path/to/course
```

You get to approve the lesson plan before any lesson is written. Expect it to use a good part of your
plan's usage limit: a unit of nine lessons takes dozens of agent runs.

## Commands

Run them as `npm run skroll -- <command>`.

| Command | What it does |
|---|---|
| `create <folder> --title <t> [--exclude <text>]` | Read a course folder: PDF, PPTX, DOCX, Markdown, text |
| `status <course>`, `plan <course>` | Progress, and what will be taught or is missing |
| `build <course> [--no-voice]` | Record the voice (1 to 4 minutes per lesson, faster when plugged in) and build the feed |
| `update <course> [--dry-run]` | Read the folder again. Finished lessons stay, new material is planned |
| `fix <course> <id> "<what is wrong>"` | Send one lesson or question back to be rewritten |
| `open <course> [--lan]` | Watch it here, or on a phone in the same network |
| `export <course> --out file.html` | One HTML file that works offline |
| `video <course> <lesson> --out file.mp4` | One lesson as a vertical video |

`SKROLL_VOICE` picks another [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) voice, for example
`af_bella` or `bm_george`. `SKROLL_HOME` moves the data folder; keep it out of synced folders.

Course material usually belongs to someone else. Keep built feeds private unless you have the rights.

## Development

```sh
npm run dev        # the player with a sample course
npm run check      # types, tests, build
npm run test:e2e   # browser and accessibility tests
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the design. Never commit real course material:
fixtures are synthetic.

MIT licensed. Fonts are under the [SIL Open Font License](src/player/fonts/OFL.txt).
