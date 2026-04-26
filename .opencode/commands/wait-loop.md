---
description: Start a long-running wait plugin acceptance loop
---
Run a manual `/wait` acceptance loop for this session.

Rules for the loop:
- Do not edit files.
- Do not stop early unless the user explicitly cancels the loop.
- Do not combine checkpoints into one shell command.
- Before checkpoint 1, tell the user to submit `/wait first waiting message` and `/wait second waiting message` while the loop is running.
- Run each checkpoint as a separate Bash tool call, waiting for it to finish before starting the next one.
- After every checkpoint, report only `wait-loop checkpoint N/6 complete` and continue.

Use these exact checkpoint commands:

```sh
node -e "setTimeout(() => console.log('checkpoint 1 ready'), 8000)"
```

```sh
node -e "setTimeout(() => console.log('checkpoint 2 ready'), 8000)"
```

```sh
node -e "setTimeout(() => console.log('checkpoint 3 ready'), 8000)"
```

```sh
node -e "setTimeout(() => console.log('checkpoint 4 ready'), 8000)"
```

```sh
node -e "setTimeout(() => console.log('checkpoint 5 ready'), 8000)"
```

```sh
node -e "setTimeout(() => console.log('checkpoint 6 ready'), 8000)"
```

After checkpoint 6, say `wait-loop finished; the session should now become idle` and stop.
