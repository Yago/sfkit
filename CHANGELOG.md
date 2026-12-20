# Changelog
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
