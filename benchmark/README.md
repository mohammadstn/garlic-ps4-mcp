# Controlled benchmark V2

The suite contains 18 frozen cases in nine categories. tasks.json, answer-key.json, project-rubrics.json and the preserved V1 transport are hashed in freeze.json. Keep scoring keys away from workers. No full benchmark or cloud model runs automatically.

1. Use `node benchmark/run.mjs plan` to list cases and `node benchmark/run.mjs plan E01` for one contract. Use matched cases and requirements in isolated supervisor conversations for A (supervisor only), B (V1 hybrid) and C (V2 hybrid). Use the same cloud model and reasoning settings. Randomize track order between repeated matched groups.
2. For C use the MCP task tools. For B use the preserved V1 plugin in an isolated test context, or `node benchmark/run.mjs worker B E01 --execute` for one guarded V1 transport reproduction. The latter disables V1 automatic retries and filters displayed output for safety. It cannot reproduce the original retry or raw-response context cost. Record that limitation. The C CLI equivalent is `worker C E01 --execute`. Protected integration tasks remain with the supervisor in C.
3. Save each final deliverable separately. Use `node benchmark/run.mjs score E01 answer.txt` for deterministic JSON checks or independent review hints. Review factual correctness and formatting separately. For projects use project-rubrics.json and separately authorized isolated acceptance tests. The production bridge never executes generated code. Include integration, review and repair time.
4. Record outcomes with `node benchmark/run.mjs record trial.json`. See trial-example.json for fields. Replace every placeholder with actual observations. Record worker acceptance and retained contribution separately from final acceptance. Record effort units and evidence. Keep setup costs separate.
5. Before and after each matched group, manually record ChatGPT Settings → Usage readings in quota-example.json format. Record five-hour and weekly windows separately, timestamps, reset time, display rounding and unrelated activity. Avoid unrelated activity and reject reset-crossing windows. Never infer quota from local tokens or bytes.
6. Run `node benchmark/run.mjs report`. Savings are N/A without matched accepted quality and valid readings. Baseline differences at or below twice the display rounding are rejected. Repeat comparable trials where feasible. Complete docs/report-template.md.

Records are under %LOCALAPPDATA%\GarlicPS4\bridge-v2\benchmark-v2. Example files are placeholders, not measurements. Preserve an audit copy before correcting a mistaken record. The 50–67% target is experimental. Stop before the full benchmark until the user records current usage.

## Host usage measurements

When available, the supervisor can use the read-only Codex get_usage_limits host tool at each measurement boundary. Prefer rateLimitsByLimitId.codex and record usedPercent, windowDurationMins and resetsAt for the 300-minute and 10080-minute windows. Convert resetsAt from Unix seconds to a timestamp. Record the observation time separately. Do not store account identifiers. Missing values are N/A. This tool is host-side and cannot be called by the local bridge.

If the host interface is unavailable, record ChatGPT Settings → Usage manually. Enter consumed percentages in the worksheet. If the display shows remaining percentages, convert to used percentages with 100 minus remaining. Record display precision and reject reset-crossing windows. Readings collected during setup are not benchmark baselines.
