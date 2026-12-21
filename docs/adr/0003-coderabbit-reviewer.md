# 3. CodeRabbit is an optional reviewer agent, with its own engine command

Date: 2026-12-21

## Status

Accepted

## Context

Some projects have CodeRabbit review their pull requests. Its comments are worth having in a job,
but they arrive on GitHub minutes after the PR is ready, many are noise for a given repository,
and the builder only acts on `review-<r>.md` files. Something has to wait for CodeRabbit, decide
which comments count, and hand those to the builder.

Two rules of the factory stood in the way. The Engine knows no vendor: it moves jobs and runs the
project's checks. And agents write files, while GitHub side effects (labels, comments, merges)
go through the Engine so that nobody improvises them.

## Decision

1. CodeRabbit enters a job as a **First-review reviewer**: an agent, `reviewer-coderabbit`, that
   triages its comments and writes a review like any other reviewer, in the job's first review
   round only.
2. That agent is an **optional** part of the Project kit: it ships under `templates/optional/`
   and `sfkit init` never seeds it.
3. The Engine has one vendor-named command, `sfkit coderabbit <job>`, which only waits for
   CodeRabbit's check on the PR head and reports how it ended.
4. The agent itself answers and resolves the threads it dismisses, and the builder those it
   fixes. This is the one place where agents write to GitHub outside the Engine.

## Why

- Triage is judgement against the repository's conventions: a prompt's job. Waiting is polling
  with a deadline: a script's job, and one an agent does badly and at a high token cost.
- A generic "wait for a check from app X" command was the alternative. We have one external
  reviewer; a generic command would be designed from a single example. The vendor's name is
  confined to one small file that is cheap to replace.
- First round only, because CodeRabbit's value is a second look at the first complete diff.
  Triage on every round would add an agent and up to ten minutes of waiting to each.
- Replies on threads are per-comment prose tied to the agent's reasoning. Routing them through
  the Engine would need a command and a file format for little safety: the worst case is a wrong
  reply on a PR thread, which changes no job state. Stage changes, labels and merges stay with
  the Engine.
- Optional, because most projects don't have CodeRabbit, and a seeded agent nobody routes to is
  clutter the project then owns.

## Consequences

- CodeRabbit's comments on later pushes are not triaged and stay open. A repository that requires
  resolved conversations will see such jobs fail to merge and go to a human.
- When CodeRabbit doesn't answer in time, or its check ends without a review, the reviewer passes
  and says so in its Summary: the job is not held back by a third party.
- A second external reviewer is the moment to reconsider a generic wait command, and to give
  optional kit files a proper install command instead of the README's `cp`.
- The agent and the builder need `gh` rights to comment on and resolve PR threads.
