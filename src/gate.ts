// The deterministic gate: does the job's branch pass the repo's checks?
// Bun port of the reference factory/bin/gate (Python).
import { readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import {
  type Config,
  findRepo,
  type Runner,
  exitWith,
  fnmatch,
  loadConfig,
  readJob,
  realRunner,
} from "./common.ts"
import { promptText } from "./transcripts.ts"

export const USAGE = `The deterministic gate: does the job's branch pass the repo's checks?

Usage:
  gate <job-id>            write round-N/checks.md; exit 0 on PASS, 1 on FAIL
  gate <job-id> --merge    same, as round-N/merge-checks.md (job merge runs it)
  gate --hook              builder SubagentStop hook: run the checks once, exit 2 on failure

The gate runs the main checkout's factory/checks.sh inside the job's worktree,
so a branch can't change the checks it is judged by. It also fails when the
branch adds, modifies, deletes, renames or copies a file matching
config.json \`protected_paths\` (fnmatch patterns, where \`*\` also matches \`/\`),
on either side of a rename or copy.`

const TAIL = 80

/** A refusal of the gate itself (bad usage, git failing); exits 2 like the reference's die(). */
export class GateError extends Error {}

/**
 * Every path under protected_paths that a `git diff --name-status -z` touches, source or
 * destination. With -z, git separates fields with NUL and writes each path as it is: without it,
 * a path with a non-ASCII character comes out quoted and escaped, and matches no pattern.
 */
export function protectedChanges(
  nameStatus: string,
  patterns: string[]
): string[] {
  const hits: string[] = []
  const fields = nameStatus.split("\0")
  for (let i = 0; i < fields.length;) {
    const status = fields[i++]!
    if (!status) continue
    // Renames and copies list the source, then the destination: both count.
    const paths = fields.slice(i, i + (/^[RC]/.test(status) ? 2 : 1))
    i += paths.length
    for (const path of paths)
      if (patterns.some((p) => fnmatch(path, p)))
        hits.push(`${status[0]} ${path}`)
  }
  return hits
}

/** The last n lines of a log, after trimming trailing whitespace. */
export function tail(log: string, n: number): string {
  return log.trimEnd().split(/\r?\n/).slice(-n).join("\n")
}

export class Gate {
  readonly factory: string
  readonly config: Config
  readonly run: Runner
  readonly checks: string

  constructor(opts: { repo?: string; config?: Config; run?: Runner } = {}) {
    this.factory = join(opts.repo ?? findRepo(), "factory")
    this.config = opts.config ?? loadConfig(this.factory)
    this.run = opts.run ?? realRunner
    this.checks = join(this.factory, "checks.sh")
  }

  git(worktree: string, ...args: string[]): string {
    const res = this.run(["git", ...args], { cwd: worktree })
    if (res.code !== 0)
      throw new GateError(
        `\`git ${args.join(" ")}\` failed: ${res.stderr.trim()}`
      )
    return res.stdout
  }

  runChecks(worktree: string) {
    const start = performance.now()
    const res = this.run(["bash", this.checks], { cwd: worktree })
    return {
      code: res.code,
      log: res.stdout + res.stderr,
      seconds: Math.floor((performance.now() - start) / 1000),
    }
  }

  /** Write round-N/checks.md (or merge-checks.md) and return the verdict. */
  gate(
    jobId: string,
    merge: boolean
  ): { verdict: "PASS" | "FAIL"; line: string } {
    const job = readJob(this.factory, jobId)
    const worktree = job.worktree
    if (job.round < 1)
      throw new GateError(`${jobId} hasn't started a build round`)
    const roundDir = join(this.factory, "jobs", jobId, `round-${job.round}`)
    const commit = this.git(worktree, "rev-parse", "HEAD").trim()
    const diff = this.git(
      worktree,
      "diff",
      "--name-status",
      "-z",
      `origin/${this.config.base_branch}...HEAD`
    )
    const prot = protectedChanges(diff, this.config.protected_paths)
    const { code, log, seconds } = this.runChecks(worktree)
    const verdict = code === 0 && !prot.length ? "PASS" : "FAIL"
    const name = merge ? "merge-checks" : "checks"
    writeFileSync(join(roundDir, `${name}.log`), log)
    const summary = [
      `checks.sh ${code === 0 ? "passed" : `failed with exit ${code}`} in ${seconds}s`,
      `Protected paths: ${prot.length ? "changed: " + prot.join(", ") : "none changed"}`,
      `Commit ${commit.slice(0, 7)}` +
        (merge
          ? `, synced with the latest ${this.config.base_branch} before merging`
          : ""),
    ]
    writeFileSync(
      join(roundDir, `${name}.md`),
      `GATE: ${verdict}\nCOMMIT: ${commit}\n\n` +
        "## Summary\n" +
        summary.map((s) => `- ${s}`).join("\n") +
        "\n\n## Protected paths\n" +
        (prot.length ? prot.map((p) => `- ${p}`).join("\n") : "None changed.") +
        `\n\n## checks.sh\nExit ${code} in ${seconds}s. Last ${TAIL} lines of ${name}.log:\n\n\`\`\`\n${tail(log, TAIL)}\n\`\`\`\n`
    )
    const line =
      `GATE: ${verdict} (${jobId} round ${job.round}, checks.sh exit ${code} in ${seconds}s` +
      (prot.length ? `, protected paths changed: ${prot.join(", ")}` : "") +
      ")"
    return { verdict, line }
  }

  /** Builder Stop hook: one nudge per stop when checks.sh fails. Returns the exit code. */
  hook(eventJson: string, err: (s: string) => void): number {
    const event = JSON.parse(eventJson)
    if (event.stop_hook_active) return 0 // one nudge per stop; the gate decides
    const path = String(event.agent_transcript_path).replace(
      /^~(?=\/)/,
      homedir()
    )
    const prompt = promptText(readFileSync(path, "utf8").split("\n", 1)[0]!)
    const jobId = prompt.split("Job: ").slice(1).join("Job: ").split(".", 1)[0]!
    const { code, log } = this.runChecks(readJob(this.factory, jobId).worktree)
    if (code === 0) return 0
    err(
      `factory/checks.sh fails in your worktree (exit ${code}). The gate will reject this ` +
        `build. Fix it, or write STATUS: BLOCKED in build.md if you can't.\n\n${tail(log, 40)}`
    )
    return 2
  }
}

/**
 * Exit codes follow the reference: 0 PASS, 1 FAIL, 2 for the gate's own
 * refusals. Anything unexpected is thrown, so Bun exits 1; for the --hook that
 * means a crash never blocks the builder's Stop.
 */
export function cli(argv: string[]) {
  const [first, flag] = argv
  const hook = argv.length === 1 && first === "--hook"
  const merge = argv.length === 2 && flag === "--merge"
  // Usage needs no project: check it before looking for factory/config.json.
  if (
    !hook &&
    (!first || first.startsWith("-") || !(argv.length === 1 || merge))
  ) {
    exitWith("gate", USAGE, 2)
  }
  try {
    const gate = new Gate()
    if (hook) {
      process.exit(gate.hook(readFileSync(0, "utf8"), (s) => console.error(s)))
    }
    const { verdict, line } = gate.gate(first, merge)
    console.log(line)
    process.exit(verdict === "PASS" ? 0 : 1)
  } catch (e) {
    if (!(e instanceof GateError)) throw e
    exitWith("gate", e.message, 2)
  }
}
