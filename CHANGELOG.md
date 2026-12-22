# Changelog
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]
### Added
- The README shows the dashboard: the board, and a job's drawer.
- `bun scripts/demo.ts` writes a made-up project with jobs at every stage, to run the dashboard
  on without a real factory. The screenshots come from it.
- A `NOTICE` file with the copyright notices of sfkit and of the zazencodes factory it adapts.
- Each seeded template starts with a license comment (`SPDX-License-Identifier: GPL-3.0-only`)
  naming where it comes from, and the setup prompt asks to keep it. The README says these files
  stay under GPL-3.0-only in the projects they are seeded into.

### Changed
- Project kit templates, from improvements made in a project kit:
  - `intake` reads `CONTEXT.md` when there is one.
  - The `builder`'s reply to a review thread names the commit of the fix (`Fixed in <sha>: …`).
  - `reviewer-ux` checks WCAG 2.2 AA, focus traps in dialogs and overlays, `prefers-reduced-motion`,
    and phone, tablet and desktop widths.
  - The `/factory` skill's diagram says the draft PR becomes ready at the first gate PASS when
    `first_review_reviewers` is set.

  Project kits seeded earlier keep working unchanged; take those lines from the templates to get
  them.

## [0.4.2] - 2026-12-21
### Changed
- The dashboard's title is the project's name, from its `origin` remote or else its folder,
  instead of "Software factory", and it sits on the first line.
- The dashboard lets the terminal's background show through and picks a dark or light palette to
  match it; its panels and cards are drawn a shade off that background. A terminal that doesn't
  report its background gets the dark palette on `#0c0d15`.

## [0.4.1] - 2026-12-21
### Changed
- `sfkit coderabbit` prints the check's conclusion: `CODERABBIT: DONE <sha> <conclusion>`. The
  `reviewer-coderabbit` agent no longer reports a review when the check ended skipped or failed
  and left no comment.
- The `builder` template answers and resolves a PR review thread that a finding names, once its
  fix is pushed. Project kits seeded earlier should take that paragraph (step 5 of its reading
  list) when they add a reviewer that keeps threads open, such as `reviewer-coderabbit`.
- The README's CodeRabbit example routes the reviewer to `opus`, as its agent expects, and says
  what happens to CodeRabbit's comments after the first review round.
- Upgrading from 0.3: set `"sfkit": "^0.4.0"` in `factory/config.json`. A `^0.3.0` range doesn't
  accept 0.4, and the engine refuses to run outside the range. Nothing else in a 0.3 project kit
  has to change.

### Fixed
- `sfkit coderabbit` says `no job <id>` for an unknown job instead of crashing, prints its usage
  on `--help`, and refuses `--timeout` without a value.

## [0.4.0] - 2026-12-21
### Added
- `sfkit coderabbit <job-id> [--timeout <seconds>]`: waits until CodeRabbit's check run on the
  job's PR head has completed, then prints `CODERABBIT: DONE <sha>`, or `CODERABBIT: ABSENT <sha>`
  after the timeout (570 s by default).
- `templates/optional/`: kit files a project opts into, which `sfkit init` never seeds. The first is
  `.claude/agents/reviewer-coderabbit.md`, the agent that waits for CodeRabbit's review and
  triages its comments; the README's CodeRabbit section says how to add it.

## [0.3.0] - 2026-12-21
### Added
- The approver has a third verdict, `CHANGES`: `approve → build` sends a defect back to the
  builder for a full round instead of escalating it. In the last round allowed, the job goes to
  `needs-human` with the approver's findings.
- `human_paths` in `factory/config.json`: the paths whose changes a human always decides on.
  `sfkit job merge` never merges a job that touches one: it moves it to `needs-human` with the
  approver's decision as advice. `job.json` lists the touched paths for the approver.
- Notices: a `## Notice` section in an approving `decision.md` is posted on the merged PR, and the
  job shows as `notice` on the dashboard and `merged (notice)` in `sfkit job summary`.
- `docs/adr/`: why sfkit is a global CLI, and how the factory decides when to escalate.

### Changed
- The `approver` template no longer escalates by category (a new dependency, a CI change, a schema
  migration…). It escalates a risk or a choice it can name, sends fixable defects back to the
  builder, and merges cheap-to-reverse product assumptions with a notice.
- Project kits seeded earlier keep working unchanged: without `human_paths` nothing is held back,
  and their approver never says `CHANGES`. To get the new behaviour, take from the templates:
  `.claude/agents/approver.md` (the Decide and Notice sections and the `decision.md` template),
  the `CHANGES` step and the `job merge` paragraph of `.claude/skills/factory/SKILL.md`, step 4 of
  the builder's reading list in `.claude/agents/builder.md`, the Assumptions line of
  `.claude/agents/spec-writer.md`, and add `"human_paths": []` to `factory/config.json`.
- Each round's `build.md` and `decision.md` move into its `round-<N>/` folder when the next round
  starts. Project kits seeded earlier should take the matching wording from the `builder` agent
  and the `/factory` skill templates.
- `job.json` records a used conflict round as `conflict_round_used` (was `rebased`).
- `sfkit route` takes an issue number as well as a job id.

### Fixed
- An approval or a `STATUS: READY` from an earlier round no longer justifies a move in a later
  one: the round after a merge conflict needs its own build report and its own approval.
- `merging → needs-human` is refused unless `decision.md` is an escalation.
- `needs-info → intake` is refused until the author or the operator replied on the issue.
- The gate sees protected paths whose names git quotes (non-ASCII characters, tabs).
- `sfkit job` and `sfkit gate` print their usage outside a set-up project instead of crashing.
- The `/factory` skill and the dashboard leave first-review reviewers out of later rounds.

## [0.2.0] - 2026-12-20
### Changed
- ♻️ Replace API cost with token counts

## [0.1.0] - 2026-12-17
### Added
- `sfkit job`, the only writer of `job.json`: queue, create, advance, merge, feedback, reject,
  agents, sync and summary. It takes each `factory`-labeled issue through intake → spec → build →
  gate → review → approve → merge, and refuses any move the job's files do not justify.
- `sfkit gate`, which runs the project's `factory/checks.sh` in the job's worktree.
- `sfkit route`, which picks the reviewers for a job from the routing in `factory/config.json`.
- `sfkit dashboard`, a terminal board of the jobs.
- `sfkit init`, which copies the project kit (agents, the `/factory` skill, `config.json`,
  `checks.sh`) without overwriting existing files and prints a setup prompt.
- A check that the installed sfkit falls within the `sfkit` version range in `config.json`.
- An API-equivalent cost per job, computed from Claude Code transcripts.

[Unreleased]: https://github.com/Yago/sfkit/compare/v0.4.2...HEAD
[0.4.2]: https://github.com/Yago/sfkit/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/Yago/sfkit/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/Yago/sfkit/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Yago/sfkit/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Yago/sfkit/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Yago/sfkit/releases/tag/v0.1.0
