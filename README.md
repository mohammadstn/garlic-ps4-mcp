# Garlic PS4 MCP · Community Edition

**v2.2.0** · Windows · Node.js 22+ · No npm dependencies

Use a PlayStation 4 running Garlic LLM 1.23 as a supervised local worker. An existing console can handle bounded tasks while the PC manages requests, validates results and stores artifacts. All local model inference runs on the PS4. The PC runs lightweight middleware.

This independent community integration is not officially endorsed by Sony or Garlic LLM. ChatGPT subscription savings have not been demonstrated.

The **17 MCP tools** include model and thinking control, task batching and eight configurable presets. Garlic manages native prompt caching. The bridge reports cache usage when returned by the API. PS4 hardware utilization remains unavailable without direct measurements.

![Desktop dashboard with masked task IDs and a historical telemetry window](screenshots/desktop.png)

*Desktop and mobile screenshots show replayed console readiness and masked historical telemetry. Both layouts include six charts.*

## How it works

```mermaid
flowchart LR
  A[MCP client] <-->|stdio| B[Node bridge]
  B --> C[Routing and queue]
  C <-->|Private HTTP or HTTPS| D[Garlic LLM on PS4]
  B --> E[Local artifacts and telemetry]
  F[Loopback dashboard] -->|Read metrics| E
  F --> G[Garlic Doctor]
  G -->|Health and models only| D
```

The bridge supports **Qwen3.5-9B** and **Ternary Bonsai 2.5 27B**. It serializes generation, checks model identity and context budgets, manages short-lived sessions and validates structured results. File tasks require operator-defined aliases. Large answers can be retrieved by verified artifact ID.

## Quick start

Extract the plugin ZIP into a new directory. Open PowerShell there. Replace both placeholders with the address and port displayed by Garlic.

```powershell
node --version
$env:GARLIC_BASE_URL = "http://<PRIVATE-IP>:<PORT>"
node doctor.mjs
node dashboard.mjs
```

Open [the local dashboard](http://127.0.0.1:8765). Stop it with Ctrl+C. For a persistent setup, edit a copy of [the template](examples/config-v2.1.example.json) under `%LOCALAPPDATA%\GarlicPS4\config-v2.1.json`. Set an optional bearer key locally. A separately launched client may not inherit PowerShell variables.

Import the plugin ZIP in a compatible host or point a stdio client at `node` and the absolute path to `server.mjs`. Restart the client and check for 17 tools. See [installation, upgrades and removal](docs/install.md), [client JSON](examples/client.json) and [configuration](CONFIGURATION.md).

## Garlic Doctor

Run `node doctor.mjs --json` or call `ps4_doctor`. PASS means a check succeeded, WARNING needs attention, FAIL indicates a detected problem and UNKNOWN means insufficient evidence. Read endpoints can reject credentials but success does not prove generation access. Doctor never sends inference or repair requests.

## Live Dashboard

Launch `node dashboard.mjs` separately. Set `GARLIC_DASHBOARD_PORT` to change the port. The monitor polls on demand, with a 20-second cache and 90 seconds when busy or offline. Pause stops browser refresh. History remains available offline. See [mobile layout](screenshots/mobile.png).

Live status and retained request history have different time windows. Requests include blocked attempts. Completed means protocol completion after any recorded validation, without independent semantic review. Clarifications and unknown statuses count as other. Stars mark partial sums. Cache share uses cached tokens divided by prompt tokens for paired observations. Switch estimates count differences between pre-request and returned model IDs where both exist. No console hardware measurements are inferred. IDs are masked for each dashboard process.

## Worker presets

Discover experimental defaults with `ps4_list_presets`. Add `preset` to a single task, each batch task or a file task. Omit it for legacy behavior. Direct settings take priority. Supervisor restrictions still apply.

| Preset | Intended use and rationale |
|---|---|
| `auto` | Keep a recognized loaded model when possible and use routing for remaining choices. |
| `fast_extraction` | Qwen, thinking off for simple labels. Verify every result given weak historical off-mode scores. |
| `balanced_worker` | Qwen with the task profile's thinking mode for routine writing. |
| `coding_worker` | Qwen, thinking on. Supply a signature, typed examples and tests. Omit session_id for fresh context. |
| `deep_analysis` | Thinking on with a discovered model. No universal model ranking is assumed. |
| `structured_json` | Supply output_schema for deterministic checks and at most one automatic correction. |
| `document_worker` | Use ps4_file_task for authorized text chunks and an array schema. No general PDF or binary reader. |
| `custom` | Choose model, thinking, max_tokens, session_id, output_format and validation options in the request. |

Example arguments for `ps4_submit_task`. Sending this example starts inference.

```json
{
  "preset": "coding_worker",
  "task_id": "count-lines",
  "task_type": "code_generation",
  "objective": "Implement def count_lines(text: str) -> int using splitlines semantics.",
  "constraints": ["Return only Python code", "No imports"],
  "acceptance_criteria": ["Empty string returns 0", "A single line returns 1"]
}
```

Set model to `qwen9b` or `bonsai27b`. Exact API identifiers can be pinned in configuration. Reuse session_id only for related work. Schema tasks require JSON. See [preset overrides](docs/install.md#customize-a-preset) and [operations](docs/operations.md).

File-aware verification covered small synthetic text inputs. Large documents, cross-chunk consistency and equivalent results on both models remain unverified. Historical tests include negative and inconclusive results. The partial coding diagnostic did not complete Bonsai evaluation.

## All MCP tools

| Purpose | Tools |
|---|---|
| Readiness | `ps4_doctor`, `ps4_health`, `ps4_list_models`, `ps4_list_presets` |
| Task workflow | `ps4_route_task`, `ps4_submit_task`, `ps4_submit_batch`, `ps4_file_task`, `ps4_revise_task` |
| Local state | `ps4_session_status`, `ps4_session_reset`, `ps4_get_artifact`, `ps4_telemetry` |
| Direct generation | `ps4_chat_9b`, `ps4_chat_27b`, `ps4_thinking`, `ps4_benchmark` |

## Safety, limitations and troubleshooting

Use a trusted private network and protect local state. Never execute worker output without independent review. Avoid secrets. Read [SECURITY.md](SECURITY.md) before authorizing files. Cloud clients may receive returned text.

Worker effectiveness depends on task type, model and settings. Context planning estimates prompt size conservatively. `max_tokens` limits answers. Console reasoning settings are separate. A missing capacity can trigger early rejection. If the console is offline, verify its IP and port. If tools are missing, check the selected server path. For stalled queues, see [troubleshooting](docs/install.md#troubleshooting).

[Research findings](RESEARCH.md) include failures, partial evaluations and supervision costs. Earlier reports describe historical builds. See [verification](VERIFICATION.md), [changes](CHANGELOG.md) and [contributing](CONTRIBUTING.md).

## Attribution and rights

Thanks to the [Garlic LLM project](https://github.com/leonardo-alegria/garlic-llm) and model authors. This repository contains bridge code and original interface assets. No console software or weights are included. Original project material is available under the [MIT License](LICENSE), copyright 2026 Personal. Garlic and the models retain their separate licenses. See [third-party notices](THIRD-PARTY-NOTICES.md).
