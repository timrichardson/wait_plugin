export type Status = "idle" | "busy" | "retry"

export type StatusInput = Status | { type: string }

export type WaitPart = {
  type: string
  text?: string
  synthetic?: boolean
}

export type Notice = {
  type: "queued" | "released" | "sent" | "empty" | "paused" | "running" | "done"
  sessionID: string
  id?: number
  size?: number
}

export type Options = {
  timeout?: number
  now?: () => number
  notice?: (notice: Notice) => void
}

export type Info = {
  size: number
  active: number | undefined
  phase: Phase
  paused: boolean
}

type Phase = "idle" | "released" | "running"

type Entry = {
  id: number
  sessionID: string
  created: number
  release: () => void
  reject: (error: WaitError) => void
  promise: Promise<void>
  timer?: ReturnType<typeof setTimeout>
}

type State = {
  items: Entry[]
  paused: boolean
  phase: Phase
  active?: Entry
}

type Command = {
  part: WaitPart & { text: string }
  text: string
}

export class WaitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "WaitError"
  }
}

const cmd = /^\/wait(?:\s+|$)/

export const waiting = (text: string) => cmd.test(text)

export const strip = (text: string) => text.replace(cmd, "")

const norm = (input: StatusInput): Status => {
  const type = typeof input === "string" ? input : input.type
  if (type === "idle") return "idle"
  if (type === "retry") return "retry"
  return "busy"
}

const find = (parts: WaitPart[]): Command | undefined => {
  const part = parts.find((item): item is WaitPart & { text: string } => {
    return item.type === "text" && typeof item.text === "string" && !item.synthetic
  })
  if (!part) return
  if (!waiting(part.text)) return
  return {
    part,
    text: strip(part.text),
  }
}

export class WaitQueue {
  private states = new Map<string, State>()
  private statuses = new Map<string, Status>()
  private seq = 0

  constructor(private opts: Options = {}) {}

  seed(input: Record<string, StatusInput>) {
    for (const [sessionID, status] of Object.entries(input)) {
      this.statuses.set(sessionID, norm(status))
    }
  }

  info(sessionID: string): Info {
    const state = this.states.get(sessionID)
    if (!state) {
      return {
        size: 0,
        active: undefined,
        phase: "idle",
        paused: false,
      }
    }
    return {
      size: state.items.length,
      active: state.active?.id,
      phase: state.phase,
      paused: state.paused,
    }
  }

  async message(sessionID: string, parts: WaitPart[]) {
    const command = find(parts)
    if (!command) return "pass"
    if (!command.text.trim()) {
      this.emit({ type: "empty", sessionID })
      throw new WaitError("Usage: /wait <message>")
    }

    command.part.text = command.text

    const state = this.state(sessionID)
    if (state.paused) {
      this.emit({ type: "paused", sessionID, size: state.items.length })
      throw new WaitError("The wait queue is paused for this session")
    }

    if (this.idle(sessionID) && state.phase === "idle" && state.items.length === 0) {
      this.emit({ type: "sent", sessionID })
      return "sent"
    }

    const entry = this.entry(sessionID)
    state.items.push(entry)
    this.emit({ type: "queued", sessionID, id: entry.id, size: state.items.length })
    this.drain(sessionID)
    await entry.promise
    this.emit({ type: "released", sessionID, id: entry.id, size: state.items.length })
    return "queued"
  }

  status(sessionID: string, input: StatusInput) {
    const status = norm(input)
    this.statuses.set(sessionID, status)

    const state = this.states.get(sessionID)
    if (!state) return

    if (status !== "idle") {
      if (state.phase !== "released") return
      this.clear(state.active)
      state.phase = "running"
      state.paused = false
      this.emit({ type: "running", sessionID, id: state.active?.id, size: state.items.length })
      return
    }

    if (state.phase === "running") {
      const id = state.active?.id
      this.clear(state.active)
      state.active = undefined
      state.phase = "idle"
      this.emit({ type: "done", sessionID, id, size: state.items.length })
    }

    this.drain(sessionID)
  }

  private state(sessionID: string) {
    const found = this.states.get(sessionID)
    if (found) return found
    const state: State = {
      items: [],
      paused: false,
      phase: "idle",
    }
    this.states.set(sessionID, state)
    return state
  }

  private entry(sessionID: string): Entry {
    let release = () => {}
    let reject = (_error: WaitError) => {}
    const promise = new Promise<void>((resolve, fail) => {
      release = resolve
      reject = fail
    })
    return {
      id: ++this.seq,
      sessionID,
      created: this.opts.now?.() ?? Date.now(),
      release,
      reject,
      promise,
    }
  }

  private idle(sessionID: string) {
    return (this.statuses.get(sessionID) ?? "idle") === "idle"
  }

  private drain(sessionID: string) {
    const state = this.states.get(sessionID)
    if (!state) return
    if (state.paused) return
    if (state.phase !== "idle") return
    if (!this.idle(sessionID)) return

    const entry = state.items.shift()
    if (!entry) return

    state.active = entry
    state.phase = "released"
    entry.timer = setTimeout(() => {
      if (state.active?.id !== entry.id) return
      if (state.phase !== "released") return
      state.paused = true
      const error = new WaitError("The wait queue paused before this message was released")
      for (const item of state.items.splice(0)) {
        item.reject(error)
      }
      this.emit({ type: "paused", sessionID, id: entry.id, size: state.items.length })
    }, this.opts.timeout ?? 15_000)
    entry.release()
  }

  private clear(entry: Entry | undefined) {
    if (!entry?.timer) return
    clearTimeout(entry.timer)
    entry.timer = undefined
  }

  private emit(notice: Notice) {
    this.opts.notice?.(notice)
  }
}
