// The dashboard's model: read the jobs, then sort them onto the board. Pure, so it is tested
// without a terminal; src/dashboard-tui.tsx only draws what these functions return.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { formatTokens } from "./common.ts"

/** Every .md file under dir, as paths relative to it. */
function markdownFiles(dir: string, prefix = ""): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name)
      if (statSync(path).isDirectory())
        return markdownFiles(path, `${prefix}${name}/`)
      return name.endsWith(".md") ? [prefix + name] : []
    })
}

const firstLine = (path: string) =>
  readFileSync(path, "utf8").split("\n")[0]!.trim()

export interface Job {
  id: string
  title: string
  stage: string
  round: number
  issue: number
  issue_url?: string
  pr?: number
  pr_url?: string
  intake?: { risk?: string }
  agents?: { reviewers?: Record<string, string> }
  tokens?: number
  started: string
  ended?: string
  /** The first line of every .md file in the job's folder. */
  files: Record<string, string>
}

/**
 * Each job's job.json, plus `files`: the first line of every .md file in its
 * folder. First lines carry the verdicts, so the board needs nothing else.
 */
export function jobs(root: string): Job[] {
  const dir = join(root, "jobs")
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((id) => existsSync(join(dir, id, "job.json")))
    .sort()
    .map((id) => {
      const d = join(dir, id)
      const files = Object.fromEntries(
        markdownFiles(d).map((f) => [f, firstLine(join(d, f))])
      )
      return { ...JSON.parse(readFileSync(join(d, "job.json"), "utf8")), files }
    })
}

// ---- Board ---------------------------------------------------------------

export interface Column {
  label: string
  who: string
  stages: string[]
  tone?: "human" | "merged"
}

export const COLUMNS: Column[] = [
  { label: "Intake", who: "intake · opus", stages: ["intake", "needs-info"] },
  { label: "Spec", who: "spec-writer · opus", stages: ["spec"] },
  { label: "Build", who: "builder · gate", stages: ["build", "gate"] },
  { label: "Review", who: "routed reviewers", stages: ["review"] },
  { label: "Approve", who: "approver · merge", stages: ["approve", "merging"] },
  { label: "Needs human", who: "you", stages: ["needs-human"], tone: "human" },
  {
    label: "Done",
    who: "merged · rejected",
    stages: ["merged", "rejected"],
    tone: "merged",
  },
]
const STAGES = new Set(COLUMNS.flatMap((c) => c.stages))
export const LIVE = new Set([
  "intake",
  "spec",
  "build",
  "gate",
  "review",
  "approve",
  "merging",
])
const SHORT: Record<string, string> = {
  code: "code",
  ux: "ux",
  ui: "ui",
  security: "sec",
  content: "txt",
}

export type Verdict = "PASS" | "CHANGES" | "FAIL" | "pending" | "invalid"

export function verdictOf(line: string | undefined): Verdict {
  if (line === undefined) return "pending"
  const m = line.match(/^(?:VERDICT|GATE):\s*(PASS|CHANGES|FAIL)$/)
  return m ? (m[1] as Verdict) : "invalid"
}

/** A verdict chip: `waiting` when its step is running now. */
export interface Chip {
  label: string
  verdict: Verdict
  waiting: boolean
}

/** A round's chips, from its files' first lines: the gate, then each routed reviewer once it passed. */
export function roundChips(job: Job, n: number): Chip[] {
  const dir = `round-${n}/`
  const current = n === job.round
  const gate = verdictOf(job.files[`${dir}checks.md`])
  const chips: Chip[] = [
    { label: "gate", verdict: gate, waiting: current && job.stage === "gate" },
  ]
  if (gate !== "PASS") return chips
  for (const r of Object.keys(job.agents?.reviewers ?? {})) {
    chips.push({
      label: SHORT[r] ?? r,
      verdict: verdictOf(job.files[`${dir}review-${r}.md`]),
      waiting: current && job.stage === "review",
    })
  }
  return chips
}

export function elapsed(job: Job, now = new Date()): string {
  const end = job.ended ? new Date(job.ended) : now
  const min = Math.max(
    0,
    Math.floor((end.getTime() - new Date(job.started).getTime()) / 60000)
  )
  return min >= 60
    ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}m`
    : `${min}m`
}

/** What a card shows next to its number: its stage when it waits on someone. */
export function flag(
  job: Job
): { text: string; tone: "human" | "wait" } | null {
  if (job.stage === "needs-human") return { text: "your call", tone: "human" }
  if (job.stage === "needs-info") return { text: "asked author", tone: "wait" }
  if (job.stage === "rejected") return { text: "rejected", tone: "wait" }
  return null
}

/** The board: each column's jobs, newest first, and the jobs no column takes. */
export function board(all: Job[]): {
  columns: { column: Column; jobs: Job[] }[]
  problems: string[]
} {
  const problems: string[] = []
  const columns = COLUMNS.map((column) => ({ column, jobs: [] as Job[] }))
  for (const job of all) {
    const col = columns.find((c) => c.column.stages.includes(job.stage))
    if (!STAGES.has(job.stage) || !col)
      problems.push(`Job ${job.id} has unknown stage "${job.stage}"`)
    else col.jobs.unshift(job)
  }
  return { columns, problems }
}

export function totals(all: Job[]): string {
  const running = all.filter((j) => LIVE.has(j.stage)).length
  const tokens = all.reduce((sum, j) => sum + (Number(j.tokens) || 0), 0)
  return `${running} running · ${formatTokens(tokens)} tok`
}

/** How many board columns fit a terminal this wide: all 7, 4 that wrap, or a single list. */
export function boardColumns(width: number): 7 | 4 | 1 {
  return width >= 140 ? 7 : width >= 90 ? 4 : 1
}

// ---- Drawer --------------------------------------------------------------

const ORDER = [
  "issue.md",
  "intake.md",
  "spec.md",
  "build.md",
  "decision.md",
  "rejection.md",
]
const ROUND_ORDER = [
  "checks",
  "review-code",
  "review-security",
  "review-content",
  "review-ux",
  "review-ui",
  "merge-checks",
]

function fileRank(path: string): [number, number, string] {
  if (ORDER.includes(path)) return [0, ORDER.indexOf(path), path]
  const round = path.match(/^round-(\d+)\/(.+)\.md$/)
  if (round)
    return [2, Number(round[1]) * 10 + ROUND_ORDER.indexOf(round[2]!), path]
  return [1, 0, path] // intake-<k>.md, feedback-<k>.md, conflict.md
}

/** A job's files in the order its steps write them: job files, extra notes, then each round. */
export function sortFiles(files: string[]): string[] {
  return [...files].sort((a, b) => {
    const [x, y] = [fileRank(a), fileRank(b)]
    return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2])
  })
}

/** A file's name in the drawer's list, and the group it sits under. */
export function fileLabel(path: string): { group: string; name: string } {
  const round = path.match(/^round-(\d+)\/(.+)$/)
  if (!round) return { group: "Job", name: path }
  return {
    group: `Round ${round[1]}`,
    name: `R${round[1]} ${round[2]!.replace(/^review-|\.md$/g, "")}`,
  }
}

export type Tone = "good" | "warn" | "stop"

/** The tone of a file's first line, when that line is a verdict. */
export function tone(first: string | undefined): Tone | null {
  if (first === undefined) return null
  if (
    /^(VERDICT:\s*PASS|GATE:\s*PASS|APPROVE|STATUS:\s*READY|DECISION:\s*ACCEPT)$/.test(
      first
    )
  )
    return "good"
  if (/^(VERDICT:\s*CHANGES|DECISION:\s*NEEDS-INFO)$/.test(first)) return "warn"
  if (
    /^(ESCALATE|REJECTED|STATUS:\s*BLOCKED|GATE:\s*FAIL|DECISION:\s*REJECT)$/.test(
      first
    )
  )
    return "stop"
  return null
}

/**
 * A job file cut into what the drawer shows: its verdict line and KEY: value header when the
 * first line is a verdict, its `## Summary` section, then the rest of its Markdown.
 */
export function documentParts(src: string): {
  verdict: { text: string; tone: Tone } | null
  head: string | null
  summary: string | null
  body: string
} {
  let lines = src.replace(/\r/g, "").split("\n")
  let summary: string | null = null
  const start = lines.findIndex((l) => /^##\s+Summary\s*$/.test(l))
  if (start !== -1) {
    let end = start + 1
    while (end < lines.length && !/^#{1,2}\s/.test(lines[end]!)) end++
    summary = lines
      .slice(start + 1, end)
      .join("\n")
      .trim()
    lines = [...lines.slice(0, start), ...lines.slice(end)]
  }
  const first = (lines[0] ?? "").trim()
  const t = tone(first)
  let verdict = null
  let head = null
  if (t) {
    verdict = { text: first, tone: t }
    let i = 1
    while (i < lines.length && /^[A-Z-]+:\s/.test(lines[i]!)) i++
    if (i > 1) head = lines.slice(1, i).join("\n")
    lines = lines.slice(i)
  }
  return { verdict, head, summary, body: lines.join("\n").trim() }
}

/** The link `o` opens for a job: its PR, else its issue. */
export function primaryUrl(job: Job): string | undefined {
  return job.pr_url ?? job.issue_url
}
