// The factory's dashboard, in the terminal: the board of jobs, and a drawer that slides over it
// from the right with a job's files. Keyboard first; the mouse does the same where the terminal
// passes it on. Everything it shows comes from src/dashboard.ts.
import {
  createCliRenderer,
  SyntaxStyle,
  type CliRenderer,
  type ScrollBoxRenderable,
} from "@opentui/core"
import {
  createRoot,
  useKeyboard,
  useRenderer,
  useTerminalDimensions,
} from "@opentui/react"
import { existsSync, readFileSync, watch } from "node:fs"
import { join } from "node:path"
import { useEffect, useMemo, useRef, useState } from "react"
import { findRepo, formatTokens } from "./common.ts"
import {
  board,
  boardColumns,
  documentParts,
  elapsed,
  fileLabel,
  flag,
  jobs as readJobs,
  LIVE,
  primaryUrl,
  roundChips,
  sortFiles,
  tone,
  totals,
  type Chip,
  type Column,
  type Job,
  type Tone,
} from "./dashboard.ts"

/** The project's factory/ folder, set by cli() before the first render. */
let ROOT = ""
const DEBOUNCE_MS = 200
const FALLBACK_MS = 10_000

const C = {
  bg: "#14151b",
  panel: "#1a1c24",
  card: "#20222c",
  line: "#2b2e3b",
  text: "#e4e5ea",
  muted: "#868ba0",
  faint: "#5b6075",
  active: "#8be9fd",
  pass: "#50fa7b",
  changes: "#ffb86c",
  human: "#ff5555",
  merged: "#bd93f9",
}

const TONE: Record<Tone, string> = {
  good: C.pass,
  warn: C.changes,
  stop: C.human,
}

function chipColor(chip: Chip): string {
  if (chip.verdict === "PASS") return C.pass
  if (chip.verdict === "CHANGES") return C.changes
  if (chip.verdict === "FAIL" || chip.verdict === "invalid") return C.human
  return chip.waiting ? C.active : C.faint
}

// ---- Data ----------------------------------------------------------------

/** The jobs, read again a moment after anything under jobs/ changes, and every 10 s in case a change was missed. */
function useJobs(): {
  jobs: Job[]
  status: { ok: boolean; text: string }
  version: number
} {
  const read = () => {
    try {
      return {
        jobs: readJobs(ROOT),
        status: {
          ok: true,
          text: `jobs/ · ${new Date().toLocaleTimeString()}`,
        },
      }
    } catch (err) {
      return { jobs: null, status: { ok: false, text: (err as Error).message } }
    }
  }
  const [state, setState] = useState(() => {
    const r = read()
    return { jobs: r.jobs ?? [], status: r.status, version: 0 }
  })
  useEffect(() => {
    const refresh = () => {
      const r = read()
      setState((s) => ({
        jobs: r.jobs ?? s.jobs,
        status: r.status,
        version: s.version + 1,
      }))
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(refresh, DEBOUNCE_MS)
    }
    const dir = join(ROOT, "jobs")
    const watcher = existsSync(dir)
      ? watch(dir, { recursive: true }, soon)
      : null
    const interval = setInterval(refresh, FALLBACK_MS)
    return () => {
      watcher?.close()
      clearInterval(interval)
      clearTimeout(timer)
    }
  }, [])
  return state
}

function openUrl(url: string | undefined) {
  if (!url) return
  const cmd = process.platform === "darwin" ? "open" : "xdg-open"
  Bun.spawn([cmd, url], { stdout: "ignore", stderr: "ignore" })
}

/** A click: OpenTUI reports a press and a release, never a click. */
const onClick = (fn: () => void) => ({
  onMouseUp: (e: { button: number; stopPropagation: () => void }) => {
    if (e.button !== 0) return
    e.stopPropagation()
    fn()
  },
})

// ---- Board ---------------------------------------------------------------

function Links({ job }: { job: Job }) {
  return (
    <text fg={C.muted}>
      {job.issue_url ? (
        <a href={job.issue_url}>issue #{job.issue}</a>
      ) : (
        <span>issue #{job.issue}</span>
      )}
      {job.pr ? (
        <>
          <span>{"  "}</span>
          {job.pr_url ? (
            <a href={job.pr_url}>PR #{job.pr}</a>
          ) : (
            <span>PR #{job.pr}</span>
          )}
        </>
      ) : null}
    </text>
  )
}

function Chips({ chips, round }: { chips: Chip[]; round: number }) {
  return (
    <text>
      <span fg={C.faint}>R{round} </span>
      {chips.map((chip, i) => (
        <span key={i} fg={chipColor(chip)}>
          {chip.verdict === "PASS"
            ? "✓"
            : chip.verdict === "pending"
              ? "·"
              : "✗"}
          {chip.label}{" "}
        </span>
      ))}
    </text>
  )
}

function Card({
  job,
  selected,
  onOpen,
}: {
  job: Job
  selected: boolean
  onOpen: () => void
}) {
  const live = LIVE.has(job.stage)
  const human = job.stage === "needs-human"
  const done = job.stage === "merged" || job.stage === "rejected"
  const [num, ...slug] = job.id.split("-")
  const f = flag(job)
  const risk = job.intake?.risk
  const rounds = Array.from({ length: job.round }, (_, i) => i + 1)
  return (
    <box
      id={`card-${job.id}`}
      border
      borderStyle="rounded"
      borderColor={selected ? C.active : human ? C.human : C.line}
      backgroundColor={C.card}
      paddingX={1}
      marginBottom={1}
      flexDirection="column"
      {...onClick(onOpen)}
    >
      <text fg={C.faint}>
        {live ? <span fg={C.active}>● </span> : null}
        <span>
          {num} · {slug.join("-")}
        </span>
        {f ? (
          <span fg={f.tone === "human" ? C.human : C.changes}>
            {" "}
            {f.text.toUpperCase()}
          </span>
        ) : null}
      </text>
      <text fg={done ? C.muted : C.text}>
        <strong>{job.title}</strong>
      </text>
      <Links job={job} />
      {rounds.map((n) => (
        <Chips key={n} round={n} chips={roundChips(job, n)} />
      ))}
      <text fg={C.muted}>
        {risk ? (
          <span
            fg={
              risk === "high"
                ? C.human
                : risk === "medium"
                  ? C.changes
                  : C.muted
            }
          >
            {risk}{" "}
          </span>
        ) : null}
        <span>{formatTokens(job.tokens)} tok </span>
        <span>{elapsed(job)}</span>
      </text>
      {human ? (
        <text fg={C.faint}>
          {job.pr ? `merge PR #${job.pr} to approve, ` : ""}or give feedback:
          /factory {"<anything>"}
        </text>
      ) : null}
    </box>
  )
}

function ColumnView(props: {
  column: Column
  jobs: Job[]
  selected: string | null
  onOpen: (id: string) => void
}) {
  const { column, jobs, selected, onOpen } = props
  const color =
    column.tone === "human"
      ? C.human
      : column.tone === "merged"
        ? C.merged
        : C.text
  return (
    <box flexGrow={1} flexBasis={0} minWidth={0} flexDirection="column">
      <box
        flexDirection="row"
        border={["bottom"]}
        borderColor={column.tone === "human" ? C.human : C.line}
        marginBottom={1}
      >
        <text fg={color} flexShrink={0}>
          <strong>{column.label}</strong>
        </text>
        <text
          fg={C.faint}
          flexGrow={1}
          flexShrink={1}
          height={1}
          paddingLeft={1}
          wrapMode="none"
        >
          {column.who}
        </text>
        <text fg={C.muted} flexShrink={0} paddingLeft={1}>
          {jobs.length || ""}
        </text>
      </box>
      {jobs.length ? (
        jobs.map((job) => (
          <Card
            key={job.id}
            job={job}
            selected={job.id === selected}
            onOpen={() => onOpen(job.id)}
          />
        ))
      ) : (
        <text fg={C.faint}>—</text>
      )}
    </box>
  )
}

// ---- Drawer --------------------------------------------------------------

function Document({
  text,
  syntax,
}: {
  text: string | null
  syntax: SyntaxStyle
}) {
  if (text === null)
    return <text fg={C.muted}>Intake hasn’t written anything yet.</text>
  const doc = documentParts(text)
  return (
    <box flexDirection="column">
      {doc.verdict ? (
        <box
          border
          borderColor={TONE[doc.verdict.tone]}
          paddingX={1}
          marginBottom={doc.head ? 0 : 1}
        >
          <text fg={TONE[doc.verdict.tone]}>
            <strong>{doc.verdict.text}</strong>
          </text>
        </box>
      ) : null}
      {doc.head ? (
        <box paddingX={1} marginBottom={1}>
          <text fg={C.muted}>{doc.head}</text>
        </box>
      ) : null}
      {doc.summary ? (
        <box
          border
          borderColor={C.line}
          title=" Summary "
          titleColor={C.active}
          paddingX={1}
          marginBottom={1}
        >
          <markdown content={doc.summary} syntaxStyle={syntax} conceal />
        </box>
      ) : null}
      <markdown content={doc.body} syntaxStyle={syntax} conceal />
    </box>
  )
}

function Drawer(props: {
  job: Job
  files: string[]
  path: string | null
  text: string | null
  narrow: boolean
  syntax: SyntaxStyle
  onFile: (path: string) => void
  onClose: () => void
}) {
  const { job, files, path, text, narrow, syntax, onFile, onClose } = props
  let group: string | null = null
  const list = files.map((f) => {
    const { group: g, name } = fileLabel(f)
    const head = g !== group && !narrow ? g : null
    group = g
    const t = tone(job.files[f])
    return (
      <box key={f} flexDirection="column" {...onClick(() => onFile(f))}>
        {head ? (
          <text fg={C.faint} marginTop={head === "Job" ? 0 : 1}>
            {head.toUpperCase()}
          </text>
        ) : null}
        <text
          fg={f === path ? C.text : C.muted}
          bg={f === path ? C.card : undefined}
          wrapMode="none"
        >
          <span fg={t ? TONE[t] : C.faint}>● </span>
          {name}
        </text>
      </box>
    )
  })
  return (
    <box
      position="absolute"
      top={0}
      right={0}
      bottom={0}
      width={narrow ? "100%" : "62%"}
      zIndex={10}
      backgroundColor={C.panel}
      border={narrow ? false : ["left"]}
      borderColor={C.line}
      flexDirection="column"
      onMouseUp={(e) => e.stopPropagation()}
    >
      <box
        flexDirection="row"
        flexShrink={0}
        paddingX={2}
        paddingTop={1}
        border={["bottom"]}
        borderColor={C.line}
      >
        <box flexDirection="column" flexGrow={1} flexShrink={1}>
          <text fg={C.faint}>
            {job.id} · {job.stage}
            {job.round ? ` · round ${job.round}` : ""} ·{" "}
            {formatTokens(job.tokens)} tok · {elapsed(job)}
          </text>
          <text fg={C.text}>
            <strong>{job.title}</strong>
          </text>
          <Links job={job} />
        </box>
        <text fg={C.muted} {...onClick(onClose)}>
          esc ×
        </text>
      </box>
      <box flexDirection={narrow ? "column" : "row"} flexGrow={1} minHeight={0}>
        <scrollbox
          width={narrow ? "100%" : 24}
          height={narrow ? Math.min(files.length + 1, 6) : undefined}
          flexShrink={0}
          border={narrow ? ["bottom"] : ["right"]}
          borderColor={C.line}
          paddingX={1}
          paddingTop={1}
        >
          {list.length ? list : <text fg={C.faint}>No files yet.</text>}
        </scrollbox>
        <scrollbox
          key={`${job.id}/${path}`}
          flexGrow={1}
          paddingX={2}
          paddingTop={1}
          focused
        >
          <Document text={text} syntax={syntax} />
        </scrollbox>
      </box>
    </box>
  )
}

// ---- App -----------------------------------------------------------------

export function App() {
  const renderer = useRenderer()
  const { width } = useTerminalDimensions()
  const { jobs, status, version } = useJobs()
  const { columns, problems } = useMemo(() => board(jobs), [jobs])
  const [selected, setSelected] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [path, setPath] = useState<string | null>(null)
  const boardRef = useRef<ScrollBoxRenderable>(null)
  const syntax = useMemo(() => markdownStyle(renderer), [renderer])

  // Cards in reading order, for the keyboard.
  const order = columns.flatMap((c, col) =>
    c.jobs.map((job, row) => ({ id: job.id, col, row }))
  )
  const current = order.find((o) => o.id === selected) ?? order[0]
  useEffect(() => {
    if (current && current.id !== selected) setSelected(current.id)
  }, [current, selected])
  useEffect(() => {
    if (selected) boardRef.current?.scrollChildIntoView(`card-${selected}`)
  }, [selected])

  const open = jobs.find((j) => j.id === openId) ?? null
  const files = open ? sortFiles(Object.keys(open.files)) : []
  const shown = path && files.includes(path) ? path : (files[0] ?? null)
  // Read again whenever the jobs change, so the open file follows its job.
  const text = useMemo(() => {
    if (!open || !shown) return null
    try {
      return readFileSync(join(ROOT, "jobs", open.id, shown), "utf8")
    } catch (err) {
      return `> ${(err as Error).message}`
    }
  }, [open?.id, shown, version])

  const openJob = (id: string) => {
    setSelected(id)
    setOpenId(id)
    setPath(null)
  }
  const close = () => setOpenId(null)

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") return renderer.destroy()
    if (open) {
      const i = shown ? files.indexOf(shown) : -1
      if (key.name === "escape" || key.name === "q") return close()
      if (key.name === "o") return openUrl(primaryUrl(open))
      if (["j", "tab"].includes(key.name) && !key.shift)
        return setPath(files[Math.min(i + 1, files.length - 1)] ?? null)
      if (key.name === "k" || (key.name === "tab" && key.shift))
        return setPath(files[Math.max(i - 1, 0)] ?? null)
      return // arrows and page keys scroll the document
    }
    if (key.name === "q" || key.name === "escape") return renderer.destroy()
    if (!current) return
    const at = order.indexOf(current)
    if (key.name === "return" || key.name === "space")
      return openJob(current.id)
    if (key.name === "o")
      return openUrl(primaryUrl(jobs.find((j) => j.id === current.id)!))
    if (key.name === "down" || key.name === "j")
      return setSelected(order[Math.min(at + 1, order.length - 1)]!.id)
    if (key.name === "up" || key.name === "k")
      return setSelected(order[Math.max(at - 1, 0)]!.id)
    const step =
      key.name === "right" || key.name === "l"
        ? 1
        : key.name === "left" || key.name === "h"
          ? -1
          : 0
    if (step) {
      // The nearest card in the next column that has any, on the same row if it can.
      for (
        let col = current.col + step;
        col >= 0 && col < columns.length;
        col += step
      ) {
        const target = columns[col]!.jobs
        if (target.length)
          return setSelected(
            target[Math.min(current.row, target.length - 1)]!.id
          )
      }
    }
  })

  const per = boardColumns(width)
  // As a single list, empty columns would only push the cards down.
  const shownColumns =
    per === 1 ? columns.filter((c) => c.jobs.length) : columns
  const rows: (typeof columns)[] = []
  for (let i = 0; i < shownColumns.length; i += per)
    rows.push(shownColumns.slice(i, i + per))

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor={C.bg}
    >
      <box
        flexDirection="row"
        flexShrink={0}
        paddingX={2}
        paddingTop={1}
        justifyContent="space-between"
      >
        <text fg={C.text}>
          <strong>Software factory</strong>
        </text>
        <text fg={status.ok ? C.muted : C.human}>
          <span fg={status.ok ? C.pass : C.human}>● </span>
          {status.text}
        </text>
      </box>
      {problems.map((p) => (
        <box
          key={p}
          flexShrink={0}
          border
          borderColor={C.human}
          marginX={2}
          marginTop={1}
          paddingX={1}
        >
          <text fg={C.human}>{p}</text>
        </box>
      ))}
      <scrollbox
        ref={boardRef}
        flexGrow={1}
        paddingX={2}
        paddingTop={1}
        focused={!open}
      >
        {rows.map((row, r) => (
          <box
            key={r}
            flexDirection="row"
            gap={2}
            marginBottom={per === 7 ? 0 : 1}
          >
            {row.map((c) => (
              <ColumnView
                key={c.column.label}
                column={c.column}
                jobs={c.jobs}
                selected={selected}
                onOpen={openJob}
              />
            ))}
            {Array.from({ length: per - row.length }, (_, i) => (
              <box key={`pad-${i}`} flexGrow={1} flexBasis={0} />
            ))}
          </box>
        ))}
      </scrollbox>
      <box
        flexDirection="row"
        flexShrink={0}
        paddingX={2}
        gap={3}
        border={["top"]}
        borderColor={C.line}
      >
        {width >= 140 ? <text fg={C.faint}>/factory run</text> : null}
        {width >= 140 ? <text fg={C.faint}>/factory run {"<n>"}</text> : null}
        {width >= 140 ? (
          <text fg={C.faint}>/factory {"<anything>"}</text>
        ) : null}
        <text fg={C.muted} flexGrow={1} flexShrink={1} wrapMode="none">
          {totals(jobs)}
        </text>
        <text fg={C.faint} flexShrink={0}>
          {open
            ? "j/k file · ↑↓ scroll · o PR · esc"
            : "←↓↑→ · ⏎ open · o PR · q"}
        </text>
      </box>
      {open ? (
        <>
          <box
            position="absolute"
            top={0}
            left={0}
            right={0}
            bottom={0}
            zIndex={5}
            {...onClick(close)}
          />
          <Drawer
            job={open}
            files={files}
            path={shown}
            text={text}
            narrow={width < 100}
            syntax={syntax}
            onFile={setPath}
            onClose={close}
          />
        </>
      ) : null}
    </box>
  )
}

function markdownStyle(renderer: CliRenderer): SyntaxStyle {
  return SyntaxStyle.fromStyles(
    {
      default: { fg: C.text },
      conceal: { fg: C.faint },
      "markup.heading": { fg: C.active, bold: true },
      "markup.strong": { bold: true },
      "markup.italic": { italic: true },
      "markup.list": { fg: C.muted },
      "markup.quote": { fg: C.muted, italic: true },
      "markup.raw": { fg: C.changes },
      "markup.link.label": { fg: C.active, underline: true },
      "markup.link.url": { fg: C.faint },
    },
    renderer.nativeScene
  )
}

export async function cli(_argv: string[]) {
  ROOT = join(findRepo(), "factory")
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    useMouse: true,
  })
  renderer.on("destroy", () => process.exit(0))
  createRoot(renderer).render(<App />)
}
