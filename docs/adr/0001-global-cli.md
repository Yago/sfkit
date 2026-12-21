# 1. sfkit is a global CLI, not a project dependency

Date: 2026-12-21

## Status

Accepted

## Context

The Engine could reach a project in two ways: as a CLI installed once on the machine
(`bun add -g sfkit-cli`, or `bunx sfkit-cli`), or as a dev dependency in each project's
`package.json`.

A dependency pins the Engine's exact version in the project's lockfile and installs it with the
project. We considered it because that is how most JavaScript tooling ships.

## Decision

sfkit stays a global CLI. A project states the versions it accepts as a semver range, `"sfkit"`
in `factory/config.json`, and the Engine refuses to run outside it.

## Why

- The factory must work in projects without a `package.json` (PHP, Drupal and others). A
  dependency would force a manifest and a JavaScript package manager on them.
- Jobs run in git worktrees, which have no `node_modules`. The builder's Stop hook
  (`sfkit gate --hook`) and every agent command would have to find the main checkout's copy
  first. A global command is the same everywhere.
- The Engine needs Bun whatever the project's package manager is, so a dependency would not make
  `npm install` or `pnpm install` enough on its own.
- The version range already stops a wrong Engine from touching a project's jobs. What it does not
  give is an exact, lockfile-pinned version, and nobody has needed that yet.

## Consequences

- Everyone who runs the factory installs sfkit themselves; the refusal message gives the command.
- Two people can run different Engine versions inside the accepted range. Keep job files
  compatible within a minor version.
- Reopen this when a project needs an exact Engine version for every contributor or in CI. The
  likely answer then is a global `sfkit` that hands over to a project-local copy when there is
  one, not a dependency-only mode.
