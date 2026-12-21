#!/usr/bin/env bun
// sfkit: the software factory's engine and dashboard, for the project around the current directory.
import { existsSync } from "node:fs"
import { join } from "node:path"
import pkg from "../package.json" with { type: "json" }
import {
  Refused,
  checkVersion,
  exitWith,
  findRepo,
  loadConfig,
} from "../src/common.ts"

const USAGE = `sfkit ${pkg.version}: a software factory for Claude Code.

usage:
  sfkit init                    set up factory/ and .claude/ in this project, then print the setup prompt
  sfkit dashboard               the board of jobs, in the terminal
  sfkit job <command> …         the only writer of factory/jobs/<id>/job.json (sfkit job, for its commands)
  sfkit gate <job-id> …         run factory/checks.sh in a job's worktree
  sfkit route <job>             risk + surfaces → the job's reviewers
  sfkit coderabbit <job-id> …   wait for CodeRabbit's review of a job's PR
  sfkit --version`

/**
 * The project's factory/config.json must accept this version. Without a config, a command with
 * arguments is refused; without arguments it prints its own usage.
 */
function guard(args: string[]) {
  let repo: string
  try {
    repo = findRepo()
  } catch (e) {
    if (!args.length) return
    exitWith("sfkit", (e as Error).message, 1)
  }
  const factory = join(repo, "factory")
  if (!existsSync(join(factory, "config.json"))) {
    if (!args.length) return
    exitWith("sfkit", `no factory/config.json in ${repo}: run sfkit init`, 1)
  }
  try {
    const warning = checkVersion(loadConfig(factory), pkg.version)
    if (warning) console.error(`sfkit: ${warning}`)
  } catch (e) {
    if (!(e instanceof Refused)) throw e
    exitWith("sfkit", e.message, 1)
  }
}

const [command, ...args] = process.argv.slice(2)
/** The engine's commands, each loaded only when it runs. */
const ENGINE: Record<
  string,
  () => Promise<{ cli(argv: string[]): void | Promise<void> }>
> = {
  job: () => import("../src/job.ts"),
  gate: () => import("../src/gate.ts"),
  route: () => import("../src/route.ts"),
  coderabbit: () => import("../src/coderabbit.ts"),
}

switch (command) {
  case "job":
  case "gate":
  case "route":
  case "coderabbit":
    guard(args)
    await (await ENGINE[command]!()).cli(args)
    break
  case "dashboard":
    guard(["dashboard"])
    await (await import("../src/dashboard-tui.tsx")).cli()
    break
  case "init":
    ;(await import("../src/init.ts")).cli(args)
    break
  case "--version":
  case "-v":
    console.log(pkg.version)
    break
  case undefined:
  case "help":
  case "--help":
  case "-h":
    console.log(USAGE)
    break
  default:
    exitWith("sfkit", `unknown command '${command}'\n\n${USAGE}`, 2)
}
