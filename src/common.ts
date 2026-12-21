// Shared plumbing for sfkit job, gate and route.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, join } from "node:path"

/** Reviewer name → model alias, e.g. { code: "sonnet", ux: "sonnet" }. */
export type Reviewers = Record<string, string>

export type Decision = "ACCEPT" | "NEEDS-INFO" | "REJECT"

/** What intake.md's header says, as job.json stores it. */
export interface Intake {
  decision: Decision | null
  rescoped: boolean
  risk: string | null
  surfaces: string[]
}

export interface Config {
  concurrency: number
  max_rounds: number
  base_branch: string
  merge_method: "merge" | "squash" | "rebase"
  labels: { queue: string; needs_info: string; needs_human: string }
  routing: Record<string, Reviewers>
  surface_reviewers: Record<string, Reviewers>
  /** The sfkit versions this project works with, as a semver range. */
  sfkit?: string
  /** Reviewers every job gets, in its first review round only (CodeRabbit's triage). */
  first_review_reviewers?: Reviewers
  protected_paths: string[]
  /**
   * Paths whose changes a human always decides on: a job that touches one is never merged by
   * the factory. Same fnmatch patterns as protected_paths; absent means none.
   */
  human_paths?: string[]
  ports: { base: number; step: number }
}

/** A token count at a glance: 340, 12k, 1.2M. Anything not a number reads as 0. */
export function formatTokens(n: unknown): string {
  const v = Number(n)
  if (!Number.isFinite(v) || v < 0) return "0"
  if (v < 1000) return String(Math.round(v))
  const k = Math.round(v / 1000)
  return k < 1000 ? `${k}k` : `${(v / 1e6).toFixed(1)}M`
}

export interface RunResult {
  code: number
  stdout: string
  stderr: string
}

export type Runner = (
  cmd: string[],
  opts?: { cwd?: string; input?: string }
) => RunResult

export const realRunner: Runner = (cmd, opts = {}) => {
  try {
    const p = Bun.spawnSync(cmd, {
      cwd: opts.cwd,
      stdin: opts.input === undefined ? "ignore" : Buffer.from(opts.input),
      stdout: "pipe",
      stderr: "pipe",
    })
    return {
      code: p.exitCode ?? 1,
      stdout: p.stdout.toString(),
      stderr: p.stderr.toString(),
    }
  } catch (e) {
    return { code: 127, stdout: "", stderr: String(e) }
  }
}

/** A refused move or a failed command; the CLI prints it and exits non-zero. */
export class Refused extends Error {}

/** Refuse with msg unless cond holds. */
export function ensure(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Refused(msg)
}

/** Print `<tool>: <msg>` on stderr and exit with code. */
export function exitWith(tool: string, msg: string, code: number): never {
  console.error(`${tool}: ${msg}`)
  process.exit(code)
}

/**
 * The main checkout of the git repository around `cwd`. From a job's worktree it is still the
 * main checkout, where factory/config.json, checks.sh and jobs/ live.
 */
export function findRepo(cwd = process.cwd()): string {
  const r = Bun.spawnSync(
    ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
    { cwd, stdout: "pipe", stderr: "pipe" }
  )
  if (r.exitCode !== 0) throw new Refused(`not inside a git repository: ${cwd}`)
  return dirname(r.stdout.toString().trim())
}

/**
 * Refuse to run when the project's config.json asks for an sfkit range this version is outside of.
 * A config without `sfkit` runs, with a warning.
 */
export function checkVersion(
  config: { sfkit?: string },
  version: string
): string | null {
  if (!config.sfkit)
    return `factory/config.json has no "sfkit" version range; add "sfkit": "^${version}"`
  ensure(
    Bun.semver.satisfies(version, config.sfkit),
    `this project needs sfkit ${config.sfkit}, but sfkit ${version} is installed: bun add -g sfkit-cli@'${config.sfkit}', or read the CHANGELOG and set "sfkit": "^${version}" in factory/config.json`
  )
  return null
}

/** sfkit's own entry point, so the engine can run its other commands. */
export const SFKIT_BIN = join(import.meta.dir, "../bin/sfkit.ts")

/** A command line that runs `sfkit <args>` with the current Bun. */
export function sfkit(...args: string[]): string[] {
  return [process.execPath, SFKIT_BIN, ...args]
}

export function loadConfig(factory: string): Config {
  return JSON.parse(readFileSync(`${factory}/config.json`, "utf8"))
}

/** Read factory/jobs/<id>/job.json without taking the job's lock. */
export function readJob<T = { worktree: string; round: number }>(
  factory: string,
  id: string
): T {
  return JSON.parse(readFileSync(`${factory}/jobs/${id}/job.json`, "utf8"))
}

/** A first line for a refusal message: quoted, or None when the file is missing. */
export function quoteOrNone(s: string | null): string {
  return s === null ? "None" : `'${s}'`
}

export function firstLine(path: string): string | null {
  return existsSync(path)
    ? readFileSync(path, "utf8").split("\n", 1)[0]!.trim()
    : null
}

/** Every file under dir, as paths relative to it, sorted within each folder. */
export function filesUnder(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory()
        ? filesUnder(path).map((f) => join(name, f))
        : [name]
    })
}

/** What a gate or a review says on its first line; `pending` without a file, `invalid` when unreadable. */
export type Verdict = "PASS" | "CHANGES" | "FAIL" | "pending" | "invalid"

const VERDICT_LINE = {
  gate: /^GATE:\s*(PASS|FAIL)$/,
  review: /^VERDICT:\s*(PASS|CHANGES)$/,
}

/** The verdict on the first line of a gate's checks.md or a reviewer's review-<r>.md. */
export function verdictOf(
  line: string | null | undefined,
  kind: keyof typeof VERDICT_LINE
): Verdict {
  if (line === null || line === undefined) return "pending"
  const m = line.match(VERDICT_LINE[kind])
  return m ? (m[1] as Verdict) : "invalid"
}

/** Time between two instants at a glance: 42m, 2h05m. */
export function elapsed(start: Date, end: Date): string {
  const minutes = Math.max(
    0,
    Math.floor((end.getTime() - start.getTime()) / 60000)
  )
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m`
    : `${minutes}m`
}

/** KEY: value lines at the top of an agent's file, up to the first blank line. */
export function header(path: string): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line.trim()) break
    const i = line.indexOf(":")
    const key = i < 0 ? line : line.slice(0, i)
    fields[key.trim().toUpperCase()] = i < 0 ? "" : line.slice(i + 1).trim()
  }
  return fields
}

/** Body of a `## heading` section, or null. */
export function section(path: string, heading: string): string | null {
  const lines = readFileSync(path, "utf8").split("\n")
  const start = lines.indexOf(`## ${heading}`)
  if (start < 0) return null
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => l.startsWith("## "))
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim()
}

/** Everything after the first line, trimmed. */
export function afterFirstLine(text: string): string {
  const i = text.indexOf("\n")
  return i < 0 ? "" : text.slice(i + 1).trim()
}

/** Python's fnmatch.fnmatchcase: `*` matches anything, `/` included. */
export function fnmatch(name: string, pattern: string): boolean {
  let re = ""
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!
    if (c === "*") re += ".*"
    else if (c === "?") re += "."
    else if (c === "[") {
      const close = pattern.indexOf("]", i + 2)
      if (close < 0) {
        re += "\\["
        continue
      }
      let body = pattern.slice(i + 1, close).replace(/\\/g, "\\\\")
      if (body.startsWith("!")) body = "^" + body.slice(1)
      re += `[${body}]`
      i = close
    } else re += c.replace(/[.+^${}()|\\\]]/g, "\\$&")
  }
  return new RegExp(`^${re}$`, "s").test(name)
}
