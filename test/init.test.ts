import { expect, test } from "bun:test"
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { checkVersion, Refused } from "../src/common.ts"
import { baseBranch, init } from "../src/init.ts"
import { FakeRunner } from "./helpers.ts"

const develop = () =>
  new FakeRunner().on("git symbolic-ref", { stdout: "origin/develop\n" }).runner

test("copies every template, fills config.json, and ignores the factory's own files", () => {
  const repo = mkdtempSync(join(tmpdir(), "init-test-"))
  writeFileSync(join(repo, ".gitignore"), "node_modules/\n.worktrees/")
  const r = init({ repo, version: "1.2.3", run: develop() })
  expect(r.skipped).toEqual([])
  expect(r.created).toContain("factory/config.json")
  expect(r.created).toContain(".claude/agents/builder.md")
  expect(r.created).toContain(".claude/skills/factory/SKILL.md")
  expect(r.created.filter((f) => f.startsWith("optional/"))).toEqual([])
  expect(existsSync(join(repo, "optional"))).toBe(false)
  const config = JSON.parse(
    readFileSync(join(repo, "factory/config.json"), "utf8")
  )
  expect(config.sfkit).toBe("^1.2.3")
  expect(config.base_branch).toBe("develop")
  expect(statSync(join(repo, "factory/checks.sh")).mode & 0o111).toBeTruthy()
  expect(readFileSync(join(repo, ".gitignore"), "utf8")).toBe(
    "node_modules/\n.worktrees/\n\n# sfkit\nfactory/jobs/\nfactory/SETUP.md\n"
  )
  expect(readFileSync(join(repo, "factory/SETUP.md"), "utf8")).toBe(r.prompt)
  expect(r.prompt).toContain("`base_branch` was detected as `develop`")
})

test("never overwrites a file the project already has, and lists it", () => {
  const repo = mkdtempSync(join(tmpdir(), "init-test-"))
  mkdirSync(join(repo, ".claude/agents"), { recursive: true })
  writeFileSync(join(repo, ".claude/agents/builder.md"), "mine")
  const r = init({ repo, version: "1.0.0", run: develop() })
  expect(r.skipped).toEqual([".claude/agents/builder.md"])
  expect(readFileSync(join(repo, ".claude/agents/builder.md"), "utf8")).toBe(
    "mine"
  )
  expect(r.prompt).toContain("- `.claude/agents/builder.md`")
  const again = init({ repo, version: "1.0.0", run: develop() })
  expect(again.created).toEqual([])
  expect(again.ignored).toEqual([])
  expect(existsSync(join(repo, "factory/SETUP.md"))).toBe(true)
})

test("falls back to the current branch, then main", () => {
  const none = new FakeRunner().on("git symbolic-ref", { code: 1 })
  expect(
    baseBranch("/x", none.on("git branch", { stdout: "trunk\n" }).runner)
  ).toBe("trunk")
  expect(baseBranch("/x", new FakeRunner().on("git", { code: 1 }).runner)).toBe(
    "main"
  )
})

test("refuses a version outside the project's range, and warns without one", () => {
  expect(checkVersion({ sfkit: "^1.2.0" }, "1.4.0")).toBeNull()
  expect(() => checkVersion({ sfkit: "^1.2.0" }, "2.0.0")).toThrow(Refused)
  expect(checkVersion({}, "1.4.0")).toContain('"sfkit": "^1.4.0"')
})
