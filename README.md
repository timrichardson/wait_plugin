# OpenCode Wait Plugin

`opencode-wait-plugin` adds a server-side `/wait <message>` command for OpenCode. A waiting message is held outside the transcript while the session is busy, then released only after the current assistant turn reaches idle.

This is intentionally different from OpenCode's built-in `QUEUED` display. `QUEUED` messages are already saved and can be picked up by the next backend loop step. `/wait` messages are not saved until the plugin releases the original prompt request.

## Behavior

- `/wait <message>` while idle sends `<message>` immediately.
- `/wait <message>` while busy stores the prompt in an in-memory FIFO for that session.
- Only one waiting prompt is released per full assistant turn.
- The server entrypoint is authoritative; the TUI entrypoint adds autocomplete, a dialog, and a local `WAITING` display for prompts submitted through the TUI helper.
- The server refreshes current session status when a `/wait` prompt is submitted, so it still waits correctly if it missed an earlier busy event.
- Waiting messages are not persisted. Restarting OpenCode drops in-memory waiting state.

## Install From This Checkout

Build the package first:

```sh
bun install
bun run build
```

Then install it into an OpenCode project:

```sh
opencode plugin /home/tim/projects/wait_plugin
```

Equivalent manual config:

```jsonc
// .opencode/opencode.jsonc
{
  "plugin": [["/home/tim/projects/wait_plugin", { "enabled": true, "releaseTimeout": 15000 }]]
}
```

```jsonc
// .opencode/tui.jsonc
{
  "plugin": [["/home/tim/projects/wait_plugin", { "enabled": true }]],
  "plugin_enabled": {
    "wait.plugin.tui": true
  }
}
```

## Usage

In a session prompt:

```text
/wait summarize the result after this turn finishes
```

You can also select `/wait` from TUI slash autocomplete. If the prompt is empty, the TUI plugin opens a small dialog. If the prompt already contains text, it prefixes that text with `/wait` and submits it. Prompts submitted this way are shown in the sidebar under `Waiting` and as `WAITING N` beside the prompt until the saved text part appears in the transcript.

## Development

```sh
bun install
bun test
bun run typecheck
bun run build
```

This repo includes `.opencode/opencode.jsonc` and `.opencode/tui.json` for local testing. They load the built files in `dist`, so run `bun run build` before starting `opencode` from `/home/tim/projects/wait_plugin` after source changes.

It also includes `.opencode/commands/wait-loop.md`, which adds a `/wait-loop` command for manual acceptance testing. The command keeps the assistant turn busy across six separate tool-call checkpoints so normal queued messages would have chances to enter the loop.

Manual acceptance flow:

1. Start `/wait-loop` in OpenCode.
2. Submit `/wait first waiting message`.
3. Submit `/wait second waiting message`.
4. Confirm neither message appears in the transcript while the current turn is busy.
5. Confirm the first appears only after the current turn becomes idle.
6. Confirm the second appears only after the first waiting prompt's assistant turn finishes.

## Limits

- The queue is process-local and in-memory.
- The TUI `Waiting` display is local to prompts submitted through the plugin helper. Directly typing `/wait <message>` and pressing Enter still uses the reliable server queue, but OpenCode does not expose a plugin pre-submit hook for the TUI to mark that raw submission before it leaves the prompt.
- The TUI helper cannot preserve every prompt detail in dialog/fallback submissions; direct prompt submissions through the normal prompt preserve the current prompt context.
