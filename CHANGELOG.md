# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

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

[Unreleased]: https://github.com/Yago/sfkit/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/Yago/sfkit/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Yago/sfkit/releases/tag/v0.1.0
