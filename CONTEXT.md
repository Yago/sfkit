# sfkit

A software factory for Claude Code: it turns GitHub issues into merged pull requests, one job per
issue.

## Language

**Engine**:
The part of the factory that sfkit ships: the commands that hold each job's state and refuse
illegal moves, the dashboard, and the templates the Project kit starts from.
_Avoid_: module, core, package

**Project kit**:
The part of the factory each project owns: its configuration, its checks, its agents and the
orchestrating skill. `sfkit init` seeds it once; the project edits it from then on.
_Avoid_: local components, templates (the templates are only its starting point)

**Runtime state**:
What the factory writes while it works: the jobs' files and their worktrees. Never committed.
_Avoid_: cache, artifacts

**Job**:
The factory's work on one issue, from intake to merge or rejection, delivered as one pull request.

**Stage**:
Where a job stands in the pipeline. A job only changes stage through the Engine, which refuses
moves the job's files do not justify.

**Round**:
One build → gate → review pass of a job. A job has a bounded number of rounds before it needs a
human.

**Gate**:
The step that runs the project's checks on a job's work; a failing gate sends the job back to build
without any reviewer seeing it.

**First-review reviewer**:
A reviewer every job gets, in its first review round only, whatever its risk and surfaces.
_Avoid_: one-shot reviewer, external reviewer

**Escalation**:
Handing a job to a human before it merges, because the factory can't make a decision the job
needs. The job waits until the human merges its pull request, gives feedback or rejects it.
_Avoid_: blocking, handoff

**Notice**:
What a human should read about a job after it merged. Nothing waits on it.
_Avoid_: follow-up, caveat, warning

**Human paths**:
The paths, listed by the project, whose changes a human always decides on. The Engine escalates
every job that touches one, whatever the approver concluded.
_Avoid_: sensitive paths; protected paths (those no job may change at all)

**Orchestrator**:
The Claude Code session running the factory skill. It spawns every agent for every job and never
does their work itself.
_Avoid_: runner, scheduler

## Relationships

- The **Engine** seeds the **Project kit**; the **Project kit** then belongs to the project.
- The **Orchestrator** drives each **Job** through its **Stages** by calling the **Engine**.
- A **Job** has one or more **Rounds**; each **Round** passes the **Gate** before review.
- A **Job**'s files and worktree are **Runtime state**.
- A **First-review reviewer** reviews a **Job** once; the **Rounds** after that go without it.
- A **Job** ends a **Round** approved, sent back for another **Round**, or with an **Escalation**.
- An approved **Job** that touches **Human paths** gets an **Escalation** from the **Engine**.
- A merged **Job** may carry a **Notice**; a **Job** under **Escalation** never does.

## Example dialogue

> **Dev:** "If I change the reviewer agent, do I need a new sfkit release?"
> **Maintainer:** "No: agents are part of the **Project kit**, so you edit them in your repo. Only a
> change to how **Stages** move needs the **Engine**."

> **Dev:** "The approver wasn't sure about the wording of the empty state. Does the job wait for
> me?"
> **Maintainer:** "No: wording is cheap to change, so the job merges with a **Notice** you read
> afterwards. An **Escalation** is for what you must decide before the merge, like anything under
> the project's **Human paths**."

## Flagged ambiguities

- "needs a human" covered both a decision owed before the merge and a remark worth reading after
  it. Resolved: **Escalation** for the first, **Notice** for the second.

- "module" was used for the **Engine** and "local components" for the **Project kit**. Resolved:
  those two terms, plus **Runtime state** for the gitignored files.
