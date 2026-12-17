import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Config, RunResult, Runner } from "../src/common.ts"
import { Factory, type Job } from "../src/job.ts"

export const CONFIG: Config = JSON.parse(
  readFileSync(
    join(import.meta.dir, "../templates/factory/config.json"),
    "utf8"
  )
)

type Reply = Partial<RunResult> | ((cmd: string[]) => Partial<RunResult>)

/** A Runner that answers by command prefix and records every call. Unmatched commands succeed silently. */
export class FakeRunner {
  calls: string[] = []
  private routes: [string, Reply][] = []

  on(prefix: string, reply: Reply) {
    this.routes.unshift([prefix, reply])
    return this
  }

  json(prefix: string, value: unknown) {
    return this.on(prefix, { stdout: JSON.stringify(value) })
  }

  runner: Runner = (cmd) => {
    const line = cmd.join(" ")
    this.calls.push(line)
    const route = this.routes.find(([p]) => line.startsWith(p))
    const reply = route
      ? typeof route[1] === "function"
        ? route[1](cmd)
        : route[1]
      : {}
    return { code: 0, stdout: "", stderr: "", ...reply }
  }

  called(prefix: string) {
    return this.calls.filter((c) => c.startsWith(prefix))
  }
}

export interface Setup {
  repo: string
  fake: FakeRunner
  factory: Factory
  out: string[]
}

export function setup(config: Partial<Config> = {}): Setup {
  const repo = mkdtempSync(join(tmpdir(), "factory-test-"))
  mkdirSync(join(repo, "factory", "jobs"), { recursive: true })
  const fake = new FakeRunner().on("gh api user", { stdout: "operator\n" })
  const out: string[] = []
  const factory = new Factory({
    repo,
    config: { ...CONFIG, ...config },
    run: fake.runner,
    now: () => new Date("2026-12-14T10:00:00Z"),
    transcripts: join(repo, "transcripts"),
    out: (l) => out.push(l),
  })
  return { repo, fake, factory, out }
}

export function makeJob(s: Setup, patch: Partial<Job> = {}): Job {
  const id = patch.id ?? "001-some-feature"
  const job: Job = {
    id,
    issue: 7,
    title: "Some feature",
    issue_url: "https://github.com/o/r/issues/7",
    pr: null,
    pr_url: null,
    branch: `factory/${id}`,
    worktree: join(s.repo, ".worktrees", id),
    stage: "intake",
    round: 0,
    round_limit: 3,
    intake: null,
    agents: null,
    gate: null,
    reviews: {},
    cost_usd: 0,
    started: "2026-12-14T09:00:00Z",
    ended: null,
    ...patch,
  }
  mkdirSync(s.factory.jobDir(id), { recursive: true })
  if (job.round) mkdirSync(s.factory.roundDir(job), { recursive: true })
  s.factory.save(job)
  return job
}

export function write(s: Setup, job: Job, name: string, text: string) {
  const path = join(s.factory.jobDir(job.id), name)
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, text)
}

export function issue(n: number, patch: Record<string, unknown> = {}) {
  return {
    number: n,
    title: `Issue ${n}`,
    body: "Please build it.",
    author: { login: "author" },
    labels: [{ name: "factory" }],
    state: "OPEN",
    url: `https://github.com/o/r/issues/${n}`,
    comments: [],
    ...patch,
  }
}
