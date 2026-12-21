import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { formatTokens } from "../src/common.ts"
import {
  board,
  boardColumns,
  documentParts,
  elapsed,
  FALLBACK_BG,
  fileLabel,
  flag,
  jobs,
  repoName,
  roundChips,
  sortFiles,
  theme,
  tone,
  totals,
  type Job,
} from "../src/dashboard.ts"

function root() {
  const root = mkdtempSync(join(tmpdir(), "dashboard-test-"))
  const job = join(root, "jobs", "001-x")
  mkdirSync(join(job, "round-1"), { recursive: true })
  writeFileSync(join(job, "job.json"), '{"id":"001-x"}')
  writeFileSync(join(job, "spec.md"), "# Spec\n\nbody")
  writeFileSync(join(job, "round-1", "checks.md"), "GATE: PASS\nCOMMIT: abc")
  writeFileSync(join(job, "round-1", "checks.log"), "log")
  mkdirSync(join(root, "jobs", "stray"))
  return root
}

function job(over: Partial<Job> = {}): Job {
  return {
    id: "001-x",
    title: "X",
    stage: "review",
    round: 1,
    issue: 1,
    tokens: 1_500_000,
    started: "2026-01-01T10:00:00Z",
    files: {},
    ...over,
  }
}

test("reads each job with the first line of its markdown files", () => {
  expect(jobs(root())).toEqual([
    {
      id: "001-x",
      files: { "round-1/checks.md": "GATE: PASS", "spec.md": "# Spec" },
    } as unknown as Job,
  ])
})

test("puts each job in its stage's column, newest first, and reports unknown stages", () => {
  const { columns, problems } = board([
    job({ id: "001-a", stage: "spec" }),
    job({ id: "002-b", stage: "spec" }),
    job({ id: "003-c", stage: "needs-human" }),
    job({ id: "004-d", stage: "lost" }),
  ])
  const ids = Object.fromEntries(
    columns.map((c) => [c.column.label, c.jobs.map((j) => j.id)])
  )
  expect(ids.Spec).toEqual(["002-b", "001-a"])
  expect(ids["Needs human"]).toEqual(["003-c"])
  expect(problems).toEqual(['Job 004-d has unknown stage "lost"'])
})

test("shows a round's reviewers only once its gate passed", () => {
  const reviewers = { code: "sonnet", security: "opus" }
  const failed = job({
    agents: { reviewers },
    files: { "round-1/checks.md": "GATE: FAIL" },
  })
  expect(roundChips(failed, 1)).toEqual([
    { label: "gate", verdict: "FAIL", waiting: false },
  ])

  const reviewing = job({
    agents: { reviewers },
    files: {
      "round-1/checks.md": "GATE: PASS",
      "round-1/review-code.md": "VERDICT: CHANGES",
    },
  })
  expect(roundChips(reviewing, 1)).toEqual([
    { label: "gate", verdict: "PASS", waiting: false },
    { label: "code", verdict: "CHANGES", waiting: true },
    { label: "sec", verdict: "pending", waiting: true },
  ])
})

test("leaves first-review reviewers out of the rounds they sat out", () => {
  const j = job({
    round: 2,
    agents: { reviewers: { code: "sonnet", coderabbit: "sonnet" } },
    reviews: { code: "pending" },
    files: {
      "round-1/checks.md": "GATE: PASS",
      "round-1/review-code.md": "VERDICT: CHANGES",
      "round-1/review-coderabbit.md": "VERDICT: PASS",
      "round-2/checks.md": "GATE: PASS",
    },
  })
  expect(roundChips(j, 1).map((c) => c.label)).toEqual([
    "gate",
    "code",
    "coderabbit",
  ])
  expect(roundChips(j, 2)).toEqual([
    { label: "gate", verdict: "PASS", waiting: false },
    { label: "code", verdict: "pending", waiting: true },
  ])
})

test("marks a verdict line it cannot read as invalid", () => {
  const j = job({
    stage: "gate",
    files: { "round-1/checks.md": "GATE: maybe" },
  })
  expect(roundChips(j, 1)[0]).toEqual({
    label: "gate",
    verdict: "invalid",
    waiting: true,
  })
})

test("counts time until the job ended, or until now", () => {
  expect(elapsed(job({ ended: "2026-01-01T10:42:00Z" }))).toBe("42m")
  expect(elapsed(job(), new Date("2026-01-01T12:05:00Z"))).toBe("2h05m")
})

test("flags the jobs that wait on someone", () => {
  expect(flag(job({ stage: "needs-human" }))).toEqual({
    text: "your call",
    tone: "human",
  })
  expect(flag(job({ stage: "needs-info" }))).toEqual({
    text: "asked author",
    tone: "wait",
  })
  expect(flag(job({ stage: "merged", notice: true }))).toEqual({
    text: "notice",
    tone: "wait",
  })
  expect(flag(job({ stage: "merged" }))).toBeNull()
  expect(flag(job())).toBeNull()
})

test("totals running jobs and tokens", () => {
  expect(totals([job(), job({ stage: "merged", tokens: 2_000_000 })])).toBe(
    "1 running · 3.5M tok"
  )
})

test("a job.json from before tokens counts as 0", () => {
  expect(totals([job({ tokens: undefined })])).toBe("1 running · 0 tok")
})

test("formats tokens compactly", () => {
  expect(formatTokens(340)).toBe("340")
  expect(formatTokens(12_345)).toBe("12k")
  expect(formatTokens(999_600)).toBe("1.0M")
  expect(formatTokens(1_234_567)).toBe("1.2M")
  expect(formatTokens(undefined)).toBe("0")
})

test("fits 7 columns, 4, or a single list to the terminal width", () => {
  expect(boardColumns(180)).toBe(7)
  expect(boardColumns(120)).toBe(4)
  expect(boardColumns(80)).toBe(1)
})

test("orders a job's files as its steps write them", () => {
  expect(
    sortFiles([
      "round-1/decision.md",
      "round-1/build.md",
      "round-2/checks.md",
      "round-1/review-ui.md",
      "feedback-1.md",
      "spec.md",
      "round-1/checks.md",
      "issue.md",
    ])
  ).toEqual([
    "issue.md",
    "spec.md",
    "feedback-1.md",
    "round-1/build.md",
    "round-1/checks.md",
    "round-1/review-ui.md",
    "round-1/decision.md",
    "round-2/checks.md",
  ])
  expect(fileLabel("round-2/review-code.md")).toEqual({
    group: "Round 2",
    name: "R2 code",
  })
  expect(fileLabel("spec.md")).toEqual({ group: "Job", name: "spec.md" })
})

test("gives verdict lines a tone", () => {
  expect(tone("GATE: PASS")).toBe("good")
  expect(tone("VERDICT: CHANGES")).toBe("warn")
  expect(tone("ESCALATE")).toBe("stop")
  expect(tone("# Spec")).toBeNull()
})

test("splits a file into verdict, header, summary and body", () => {
  const src =
    "VERDICT: PASS\nROUND: 2\nCOMMIT: abc\n\n# Review\n\n## Summary\n\n- ok\n\n## Details\n\ntext\n"
  expect(documentParts(src)).toEqual({
    verdict: { text: "VERDICT: PASS", tone: "good" },
    head: "ROUND: 2\nCOMMIT: abc",
    summary: "- ok",
    body: "# Review\n\n## Details\n\ntext",
  })
  expect(documentParts("# Spec\n\nbody")).toEqual({
    verdict: null,
    head: null,
    summary: null,
    body: "# Spec\n\nbody",
  })
})

test("reads the repository's name from a git remote URL", () => {
  expect(repoName("git@github.com:Yago/sfkit.git\n")).toBe("sfkit")
  expect(repoName("https://github.com/Yago/sfkit")).toBe("sfkit")
  expect(repoName("https://github.com/Yago/sfkit.git/")).toBe("sfkit")
  expect(repoName("ssh://git@host:22/team/my-app.git")).toBe("my-app")
  expect(repoName("")).toBeNull()
})

/** The sum of a `#rrggbb` color's channels: enough to tell which of two grays is lighter. */
function lightness(hex: string): number {
  return [1, 3, 5].reduce(
    (sum, i) => sum + parseInt(hex.slice(i, i + 2), 16),
    0
  )
}

test("lets a detected background show through and picks the palette by it", () => {
  const dark = theme("#000000")
  expect(dark.bg).toBeUndefined()
  expect(dark.text).toBe("#e4e5ea")
  expect(lightness(dark.card)).toBeGreaterThan(lightness(dark.panel))
  expect(lightness(dark.line)).toBeGreaterThan(lightness(dark.card))

  const light = theme("#ffffff")
  expect(light.bg).toBeUndefined()
  expect(light.text).toBe("#1f2330")
  expect(lightness(light.card)).toBeLessThan(lightness(light.panel))
  expect(lightness(light.line)).toBeLessThan(lightness(light.card))
})

test("paints its own dark background when the terminal doesn't answer", () => {
  for (const seen of [null, undefined, "", "rgb(1,2,3)"]) {
    const t = theme(seen)
    expect(t.bg).toBe(FALLBACK_BG)
    expect(t.text).toBe("#e4e5ea")
  }
})
