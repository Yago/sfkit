import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Refused, fnmatch, sfkit } from "../src/common.ts"
import { Gate, GateError, protectedChanges } from "../src/gate.ts"
import { routeReviewers } from "../src/route.ts"
import { CONFIG, FakeRunner } from "./helpers.ts"

describe("fnmatch", () => {
  test("behaves like Python's fnmatchcase", () => {
    expect(fnmatch("factory/bin/job", "factory/*")).toBe(true) // * crosses /
    expect(fnmatch("factory/checks.sh", "factory/checks.sh")).toBe(true)
    expect(fnmatch("factory.json", "factory/*")).toBe(false)
    expect(fnmatch(".claude/agents/builder.md", ".claude/agents/*")).toBe(true)
    expect(fnmatch("a.ts", "?.ts")).toBe(true)
    expect(fnmatch("b.ts", "[!a].ts")).toBe(true)
    expect(fnmatch("a.ts", "[!a].ts")).toBe(false)
    expect(fnmatch("a+b", "a+b")).toBe(true)
  })
})

describe("protectedChanges", () => {
  test("flags every protected path a branch touches, on both sides of a rename", () => {
    // `git diff --name-status -z`: NUL after every field, paths as they are.
    const diff =
      [
        ["M", "factory/checks.sh"],
        ["A", "factory/new-file.ts"],
        ["D", ".claude/agents/approver.md"],
        ["R087", "factory/bin/job", "factory/bin/job2"],
        ["R100", "app/web/src/agent.md", ".claude/agents/agent.md"],
        ["C090", "app/web/a.ts", "app/web/b.ts"],
        ["M", "app/web/src/App.tsx"],
      ]
        .flat()
        .join("\0") + "\0"
    expect(protectedChanges(diff, CONFIG.protected_paths)).toEqual([
      "M factory/checks.sh",
      "A factory/new-file.ts",
      "D .claude/agents/approver.md",
      "R factory/bin/job",
      "R factory/bin/job2",
      "R .claude/agents/agent.md",
    ])
  })

  test("flags a protected path whose name git would quote", () => {
    expect(
      protectedChanges("A\0factory/é tab\there.sh\0", CONFIG.protected_paths)
    ).toEqual(["A factory/é tab\there.sh"])
  })
})

describe("gate", () => {
  const setupGate = (
    checksExit: number,
    diff = "M\tapps/web/src/App.tsx\n"
  ) => {
    const repo = mkdtempSync(join(tmpdir(), "gate-test-"))
    const jobDir = join(repo, "factory", "jobs", "001-x")
    mkdirSync(join(jobDir, "round-2"), { recursive: true })
    writeFileSync(
      join(jobDir, "job.json"),
      JSON.stringify({ id: "001-x", round: 2, worktree: "/wt" })
    )
    const fake = new FakeRunner()
      .on("git rev-parse HEAD", { stdout: "abcdef1234\n" })
      .on("git diff --name-status -z origin/main...HEAD", { stdout: diff })
      .on("bash", {
        code: checksExit,
        stdout: "lint ok\n",
        stderr: checksExit ? "test failed\n" : "",
      })
    return {
      gate: new Gate({ repo, config: CONFIG, run: fake.runner }),
      jobDir,
      fake,
    }
  }

  test("PASS writes checks.md for the commit", () => {
    const { gate, jobDir, fake } = setupGate(0)
    const res = gate.gate("001-x", false)
    expect(res.verdict).toBe("PASS")
    expect(res.line).toMatch(
      /^GATE: PASS \(001-x round 2, checks.sh exit 0 in \d+s\)$/
    )
    const md = readFileSync(join(jobDir, "round-2", "checks.md"), "utf8")
    expect(
      md.startsWith("GATE: PASS\nCOMMIT: abcdef1234\n\n## Summary\n")
    ).toBe(true)
    expect(readFileSync(join(jobDir, "round-2", "checks.log"), "utf8")).toBe(
      "lint ok\n"
    )
    expect(fake.calls.find((c) => c.startsWith("bash"))).toEndWith(
      "factory/checks.sh"
    )
  })

  test("a failing checks.sh or a protected change fails, as merge-checks with --merge", () => {
    expect(setupGate(1).gate.gate("001-x", false).verdict).toBe("FAIL")
    const { gate, jobDir } = setupGate(0, "M\0factory/config.json\0")
    const res = gate.gate("001-x", true)
    expect(res.verdict).toBe("FAIL")
    expect(res.line).toContain("protected paths changed: M factory/config.json")
    expect(
      readFileSync(join(jobDir, "round-2", "merge-checks.md"), "utf8")
    ).toContain("synced with the latest main before merging")
  })

  test("the hook nudges the builder once when checks fail", () => {
    const { gate, jobDir } = setupGate(1)
    const transcript = join(jobDir, "transcript.jsonl")
    writeFileSync(
      transcript,
      JSON.stringify({
        message: {
          content: [{ type: "text", text: "Job: 001-x. Job folder: …" }],
        },
      }) + "\n"
    )
    const errs: string[] = []
    expect(
      gate.hook(JSON.stringify({ agent_transcript_path: transcript }), (e) =>
        errs.push(e)
      )
    ).toBe(2)
    expect(errs[0]).toContain(
      "factory/checks.sh fails in your worktree (exit 1)"
    )
    expect(
      gate.hook(
        JSON.stringify({
          agent_transcript_path: transcript,
          stop_hook_active: true,
        }),
        () => {}
      )
    ).toBe(0)
  })

  test("an unexpected hook failure is a crash, not the gate's own exit 2", () => {
    const { gate, jobDir } = setupGate(1)
    const transcript = join(jobDir, "transcript.jsonl")
    writeFileSync(
      transcript,
      JSON.stringify({ message: { content: "no job header here" } }) + "\n"
    )
    let error: unknown
    try {
      gate.hook(JSON.stringify({ agent_transcript_path: transcript }), () => {})
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(GateError)
  })

  test("the CLI exits 2 on bad usage and 1 on an unexpected error", () => {
    // A project: a git repository with a factory/config.json this version accepts.
    const cwd = mkdtempSync(join(tmpdir(), "gate-cli-"))
    Bun.spawnSync(["git", "init", "-q"], { cwd })
    mkdirSync(join(cwd, "factory"))
    writeFileSync(
      join(cwd, "factory/config.json"),
      JSON.stringify({ ...CONFIG, sfkit: "*" })
    )
    const usage = Bun.spawnSync(sfkit("gate"), { cwd, stderr: "pipe" })
    expect(usage.exitCode).toBe(2)
    expect(usage.stderr.toString()).toStartWith("gate: The deterministic gate")
    expect(
      Bun.spawnSync(sfkit("gate", "999-no-such-job"), {
        cwd,
        stderr: "pipe",
      }).exitCode
    ).toBe(1)
  })

  test("job and gate print their usage without a factory/config.json", () => {
    const cwd = mkdtempSync(join(tmpdir(), "no-config-"))
    Bun.spawnSync(["git", "init", "-q"], { cwd })
    const job = Bun.spawnSync(sfkit("job"), { cwd, stdout: "pipe" })
    expect(job.exitCode).toBe(0)
    expect(job.stdout.toString()).toStartWith("The only writer of")
    const gate = Bun.spawnSync(sfkit("gate"), { cwd, stderr: "pipe" })
    expect(gate.exitCode).toBe(2)
    expect(gate.stderr.toString()).toStartWith("gate: The deterministic gate")
  })
})

describe("route", () => {
  test("refuses a risk or surface that only exists on Object.prototype", () => {
    expect(() =>
      routeReviewers({ risk: "toString", surfaces: [] }, CONFIG)
    ).toThrow(Refused)
    expect(() =>
      routeReviewers({ risk: "low", surfaces: ["toString"] }, CONFIG)
    ).toThrow(Refused)
  })

  test("adds surface reviewers to the risk's reviewers", () => {
    expect(routeReviewers({ risk: "low", surfaces: [] }, CONFIG)).toEqual({
      code: "sonnet",
    })
    expect(
      routeReviewers({ risk: "low", surfaces: ["security"] }, CONFIG)
    ).toEqual({
      code: "sonnet",
      security: "opus",
    })
    expect(
      routeReviewers({ risk: "medium", surfaces: ["ui", "security"] }, CONFIG)
    ).toEqual({
      code: "sonnet",
      ux: "sonnet",
      ui: "haiku",
      security: "opus",
    })
  })

  test("refuses unknown risks and surfaces", () => {
    expect(() =>
      routeReviewers({ risk: "huge", surfaces: [] }, CONFIG)
    ).toThrow("risk 'huge' isn't in config.json routing")
    expect(() =>
      routeReviewers({ risk: "low", surfaces: ["db"] }, CONFIG)
    ).toThrow("surface 'db' isn't in")
    expect(() => routeReviewers({ risk: null, surfaces: [] }, CONFIG)).toThrow(
      "risk None isn't in config.json routing"
    )
  })
})
