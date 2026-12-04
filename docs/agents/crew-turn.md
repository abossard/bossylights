# Run one Freehand turn

| Requirement | What to do |
|---|---|
| Exact place | Run in the named tuios pane, from the Freehand session's working directory. |
| Exact session | Pass the full ID that the launcher or an explicit hand-over bound to this pane. A shared working directory is not ownership. |
| One prompt | Pass it from a file or pipe on standard input. Do not use a terminal or a prompt that exceeds 256,000 bytes. |
| Result | Expect `working`, then `done` or `errored`. Read the private result before deciding what to do next. |

```sh
scripts/agents/crew-turn "$FULL_FREEHAND_SESSION_ID" < "$PRIVATE_PROMPT_FILE"
```

The command starts one new turn in the existing session. It does not start a new worker, change checkout, replace a pane, or wait for unread mail. Use only a pane that reports `idle` or `done`, with no draft, queued input, blocker, or active subagent. It must not need a person. Do not run the wrapper inside an active Freehand conversation.

The command does not create or change a pane's session binding. The launcher may bind the full session ID after it starts that session in this pane. To use a different session, stop the old owner and complete an explicit hand-over before the launcher binds the new ID. Inspect `tuios get-agent-state --json` for both `harness_id: freehand` and the exact `agent_session_id`. An unbound or differently bound pane cannot submit a prompt through this command.

| Private record under `.state/crew-turns/` in the Freehand session | Contents |
|---|---|
| `latest.json` | The current or last attempt and whether tuios accepted its terminal report. |
| `turn-*/progress.json` | The observed phase, active tool count, and model output time in epoch nanoseconds. Tool activity does not count as model output. |
| `turn-*/result.json` | The observed outcome and whether tuios accepted it. |
| `turn-*/events.jsonl`, `turn-*/stderr.log` | Raw events and diagnostics. Do not copy these to public reports. |

A nonzero exit may mean that no turn started or that a turn did not finish successfully. Do not send the prompt again based on the exit code alone. If the outcome is missing, failed or unconfirmed, preserve the records and inspect the session. The wrapper refuses automatic retry of that session. A person can recover it separately or choose a new session from a pane at rest.

This command is not wired to `crew-watch` or `crew-start`. The watcher still reports only. The wrapper does not impose a turn timer or infer a stall. An observer can read the private progress file. A later wake command must check that the pane is at rest, keep the ten-minute limit, and use this wrapper rather than type keys.
