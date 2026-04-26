/** @jsxImportSource @opentui/solid */
import type { TuiPluginApi, TuiPluginModule, TuiPromptInfo, TuiPromptRef, TuiSlotPlugin } from "@opencode-ai/plugin/tui"
import { createMemo, createSignal, For, Show } from "solid-js"
import { strip, waiting } from "./core.js"

type Item = {
  id: number
  text: string
}

type State = {
  items: Item[]
}

const text = (value: string) => `/wait ${value}`

const part = (value: string): TuiPromptInfo["parts"][number] => ({
  type: "text",
  text: value,
  source: {
    text: {
      start: 0,
      end: value.length,
      value,
    },
  },
})

const current = (ref: TuiPromptRef | undefined) => ref?.current.input.trim() ?? ""

const session = (api: TuiPluginApi) => {
  const route = api.route.current
  if (route.name !== "session") return
  if (!route.params) return
  if (typeof route.params.sessionID !== "string") return
  return route.params.sessionID
}

function Panel(props: { api: TuiPluginApi; session_id: string; list: (sessionID: string) => Item[] }) {
  const theme = () => props.api.theme.current
  const items = createMemo(() => props.list(props.session_id))

  return (
    <Show when={items().length > 0}>
      <box gap={1}>
        <box flexDirection="row" gap={1}>
          <text fg={theme().warning}>
            <b>Waiting</b>
          </text>
          <text fg={theme().textMuted}>{items().length}</text>
        </box>
        <For each={items()}>
          {(item) => (
            <box flexDirection="row" gap={1}>
              <text fg={theme().textMuted}>#{item.id}</text>
              <text fg={theme().text} wrapMode="none">
                {item.text}
              </text>
            </box>
          )}
        </For>
      </box>
    </Show>
  )
}

const slots = (
  refs: Map<string, TuiPromptRef>,
  api: TuiPluginApi,
  list: (sessionID: string) => Item[],
): TuiSlotPlugin => ({
  slots: {
    session_prompt(ctx, props) {
      const Prompt = api.ui.Prompt
      const Slot = api.ui.Slot
      const count = createMemo(() => list(props.session_id).length)
      return (
        <Prompt
          sessionID={props.session_id}
          visible={props.visible}
          disabled={props.disabled}
          onSubmit={props.on_submit}
          ref={(ref) => {
            if (ref) refs.set(props.session_id, ref)
            else refs.delete(props.session_id)
            props.ref?.(ref)
          }}
          right={
            <box flexDirection="row" gap={1}>
              <Slot name="session_prompt_right" session_id={props.session_id} />
              <Show when={count() > 0} fallback={<text fg={ctx.theme.current.textMuted}>/wait</text>}>
                <text fg={ctx.theme.current.warning}>WAITING {count()}</text>
              </Show>
            </box>
          }
        />
      )
    },
    sidebar_content(_ctx, props) {
      return <Panel api={api} session_id={props.session_id} list={list} />
    },
  },
})

const submit = async (api: TuiPluginApi, sessionID: string, value: string) => {
  await api.client.session.promptAsync({
    sessionID,
    parts: [
      {
        type: "text",
        text: text(value),
      },
    ],
  })
}

const dialog = (
  api: TuiPluginApi,
  sessionID: string,
  add: (sessionID: string, value: string) => Item,
  remove: (sessionID: string, value: string) => void,
) => {
  const DialogPrompt = api.ui.DialogPrompt
  api.ui.dialog.setSize("medium")
  api.ui.dialog.replace(() => (
    <DialogPrompt
      title="Wait for idle"
      placeholder="Message to send after the current turn finishes"
      onConfirm={(value) => {
        const body = value.trim()
        if (!body) {
          api.ui.toast({ message: "Usage: /wait <message>", variant: "error" })
          return
        }
        api.ui.dialog.clear()
        const item = add(sessionID, body)
        void submit(api, sessionID, body).catch(() => {
          remove(sessionID, item.text)
          api.ui.toast({ message: "Failed to submit waiting message", variant: "error" })
        })
      }}
      onCancel={() => {
        api.ui.dialog.clear()
      }}
    />
  ))
}

const plugin: TuiPluginModule & { id: string } = {
  id: "wait.plugin.tui",
  tui: async (api, options) => {
    if (options?.enabled === false) return

    const refs = new Map<string, TuiPromptRef>()
    const states = new Map<string, State>()
    const [tick, setTick] = createSignal(0)
    let seq = 0

    const state = (sessionID: string) => {
      const found = states.get(sessionID)
      if (found) return found
      const next = { items: [] }
      states.set(sessionID, next)
      return next
    }

    const bump = () => setTick((value) => value + 1)

    const list = (sessionID: string) => {
      tick()
      return state(sessionID).items
    }

    const add = (sessionID: string, value: string) => {
      const item = {
        id: ++seq,
        text: value,
      }
      state(sessionID).items.push(item)
      bump()
      api.ui.toast({ message: `Waiting message #${item.id} held until idle`, variant: "info", duration: 2500 })
      return item
    }

    const remove = (sessionID: string, value: string) => {
      const items = state(sessionID).items
      const index = items.findIndex((item) => item.text === value)
      if (index === -1) return
      items.splice(index, 1)
      bump()
    }

    api.event.on("message.part.updated", (event) => {
      const part = event.properties.part
      if (part.type !== "text") return
      remove(event.properties.sessionID, part.text)
    })

    api.slots.register(slots(refs, api, list))
    api.command.register(() => [
      {
        title: "Wait until idle",
        value: "wait.add",
        description: "Hold a message outside the transcript until the session is idle",
        category: "Plugin",
        slash: {
          name: "wait",
        },
        onSelect: () => {
          const sessionID = session(api)
          if (!sessionID) {
            api.ui.toast({ message: "/wait is only available inside a session", variant: "warning" })
            return
          }

          const ref = refs.get(sessionID)
          const value = current(ref)

          if (!value) {
            dialog(api, sessionID, add, remove)
            return
          }

          if (waiting(value)) {
            const body = strip(value).trim()
            if (!body) {
              dialog(api, sessionID, add, remove)
              return
            }
            add(sessionID, body)
            ref?.submit()
            return
          }

          if (!ref) {
            const item = add(sessionID, value)
            void submit(api, sessionID, value).catch(() => {
              remove(sessionID, item.text)
              api.ui.toast({ message: "Failed to submit waiting message", variant: "error" })
            })
            return
          }

          const input = text(value)
          add(sessionID, value)
          ref.set({
            input,
            mode: "normal",
            parts: [part(input)],
          })
          ref.submit()
        },
      },
    ])
  },
}

export default plugin
