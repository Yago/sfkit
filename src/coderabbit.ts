// Wait until CodeRabbit has reviewed a job's PR head, or give up after a timeout.
import { join } from "node:path"
import {
  Refused,
  type Runner,
  ensure,
  exitWith,
  findRepo,
  readJob,
  realRunner,
} from "./common.ts"

export const USAGE = `Wait for CodeRabbit's review of a job's PR.

Usage: sfkit coderabbit <job-id> [--timeout <seconds>]

Polls the check runs of the PR's head commit until CodeRabbit's check has
completed, then prints \`CODERABBIT: DONE <sha>\`. After the timeout (default
570 s, so a Bash call with a 10-minute limit returns) it prints
\`CODERABBIT: ABSENT <sha>\`. Both exit 0; any other failure exits 1.`

/** The GitHub App that runs CodeRabbit's check. */
export const CODERABBIT_APP = "coderabbitai"

export interface WaitOptions {
  pr: number
  run: Runner
  cwd: string
  timeoutMs: number
  intervalMs: number
  now: () => number
  sleep: (ms: number) => Promise<void>
}

function gh(o: WaitOptions, args: string[]): string {
  const res = o.run(["gh", ...args], { cwd: o.cwd })
  if (res.code !== 0)
    throw new Refused(`gh ${args.join(" ")}: ${res.stderr.trim()}`)
  return res.stdout
}

/** Whether CodeRabbit's check run on sha has completed. */
export function coderabbitDone(o: WaitOptions, sha: string): boolean {
  const runs: { app?: { slug?: string }; status?: string }[] = JSON.parse(
    gh(o, [
      "api",
      `repos/{owner}/{repo}/commits/${sha}/check-runs?per_page=100`,
      "--jq",
      ".check_runs",
    ])
  )
  return runs.some(
    (r) => r.app?.slug === CODERABBIT_APP && r.status === "completed"
  )
}

/** The PR head's sha and whether CodeRabbit has reviewed it before the timeout. */
export async function waitForCodeRabbit(
  o: WaitOptions
): Promise<{ sha: string; done: boolean }> {
  const sha = gh(o, [
    "pr",
    "view",
    String(o.pr),
    "--json",
    "headRefOid",
    "--jq",
    ".headRefOid",
  ]).trim()
  ensure(sha, `PR #${o.pr} has no head commit`)
  const deadline = o.now() + o.timeoutMs
  for (;;) {
    if (coderabbitDone(o, sha)) return { sha, done: true }
    if (o.now() >= deadline) return { sha, done: false }
    await o.sleep(Math.min(o.intervalMs, Math.max(0, deadline - o.now())))
  }
}

export async function cli(argv: string[]) {
  const die: (msg: string) => never = (msg) =>
    exitWith("sfkit coderabbit", msg, 1)
  const [jobId, flag, value] = argv
  if (!jobId || (flag !== undefined && flag !== "--timeout"))
    die(`usage: sfkit coderabbit <job-id> [--timeout <seconds>]\n\n${USAGE}`)
  const seconds = value === undefined ? 570 : Number(value)
  if (!(seconds >= 0)) die(`--timeout wants seconds, got '${value}'`)
  const repo = findRepo()
  const job = readJob<{ pr: number | null }>(join(repo, "factory"), jobId)
  if (!job.pr) die(`${jobId} has no PR yet`)
  try {
    const { sha, done } = await waitForCodeRabbit({
      pr: job.pr,
      run: realRunner,
      cwd: repo,
      timeoutMs: seconds * 1000,
      intervalMs: 20_000,
      now: Date.now,
      sleep: (ms) => Bun.sleep(ms),
    })
    console.log(`CODERABBIT: ${done ? "DONE" : "ABSENT"} ${sha}`)
  } catch (e) {
    die((e as Error).message)
  }
}
