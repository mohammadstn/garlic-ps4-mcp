# Installation on Windows

Use Node.js 22 or newer on PATH, a compatible MCP client and a console already running Garlic LLM 1.23. Use the private IPv4 address and API port shown on the console. No npm install, PC inference engine or administrator access is needed for the bridge.

## Install

1. Compare `Get-FileHash .\garlic-ps4-mcp-2.2.0-plugin.zip -Algorithm SHA256` with the supplied manifest. Extract into a fresh user-owned directory.
2. Open PowerShell in that directory. For new installations only, copy the [template](../examples/config-v2.1.example.json) as follows.

```powershell
$dir = Join-Path $env:LOCALAPPDATA GarlicPS4
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$file = Join-Path $dir config-v2.1.json
if (!(Test-Path $file)) { Copy-Item ./examples/config-v2.1.example.json $file }
notepad $file
```

3. Replace the placeholders. Use only a private IP literal with HTTP or HTTPS, without a path. Set GARLIC_API_KEY locally only if required. The bearer value is plaintext on disk. Keep access private. Environment settings override config-v2.1.json, which overrides config.json. Restart long-running processes after changes.
4. Run `node doctor.mjs`. JSON mode returns exit code 1 on FAIL. Unused storage can be UNKNOWN until first use.
5. For a local plugin host supporting ZIP import, select the plugin archive and enable Garlic PS4. For directory-based hosts choose the extracted folder containing plugin.json. For other clients merge [this stdio entry](../examples/client.json) into the client's MCP configuration, replacing the placeholder with an absolute path using forward slashes. Enable one integration only. Restart the host. Check `ps4_list_presets` and `ps4_doctor`.
6. In another terminal, run `node dashboard.mjs` and open the printed URL. To select a different port, run `$env:GARLIC_DASHBOARD_PORT = '8877'` first. Use the numeric loopback URL exactly.

## Customize a preset

Keep the bundled [presets.json](../presets.json) intact. Save a partial override as `%LOCALAPPDATA%\GarlicPS4\presets.json`.

```json
{"custom":{"model":"qwen9b","thinking":true,"max_tokens":1024,"output_format":"text"}}
```

The eight names are fixed. Only these four default fields are accepted. Supply session_id, output_schema, validation_rules and normalization per request. Omit output_format or select json when using schemas. User settings cannot grant supervisor overrides. A file task needs GARLIC_INPUT_ALIASES, an authorized local text file and a schema with type array and items. Review [configuration](../CONFIGURATION.md) first.

## Troubleshooting

| Symptom | Action |
|---|---|
| Configuration FAIL | Check both JSON files for invalid keys or malformed values. Check the URL scheme and port. |
| Health or models FAIL | Check the console API and local network. HTTP 401 or 403 requires checking credentials or access policy. |
| Unexpected model or capacity | Check exact IDs with ps4_list_models. Shorten the prompt or answer budget. An unknown context uses an 8192-token planning fallback. |
| Busy or uncertain queue | Wait for active work. Stop hosts and verify idle state before [manual recovery](../ROLLBACK.md). Never clear a lock based on age. |
| Missing tools | Verify 2.2.0 in initialize and 17 entries in tools/list. Disable duplicate integrations and restart the host. |
| Empty history | Confirm the dashboard and MCP use the same Windows account. Historical telemetry rotates. Stop and restart the dashboard after configuration changes. |
| Missing session | Sessions live only inside one bridge process. Use ps4_session_status there. |

## Upgrade, rollback and removal

Stop clients and dashboard. Back up the current package and settings privately. Extract into a separate directory and update the client path or use the host's supported update mechanism. Keep the existing identity and per-user settings. Never edit a managed plugin cache. To roll back, reselect the previous package or server path and omit preset arguments. In-memory sessions end on restart.

To uninstall, stop the dashboard and remove the client entry or disable the plugin. Remove only the extracted program directory. Keep the local data directory until you decide whether to retain its configuration, artifacts, telemetry and lock state. Do not remove active queue files.
