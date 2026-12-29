# Architecture and privacy

```text
Supervisor in Codex
        | stdio MCP
        v
Node bridge on Windows
  contracts / routing / compact results
  bounded sessions / artifacts / telemetry
        | per-user FIFO + inference lock
        | HTTP on private LAN
        v
Garlic LLM on PS4
```

The bridge performs HTTP and local state management only. It never runs model-generated code or commands. The separate dashboard has a loopback listener only while explicitly running. The supervisor chooses tasks and independently reviews results. The bridge cannot initiate a conversation.

Only the fixed Garlic address is contacted, using direct Node HTTP with no redirect following. The optional bearer key is used only in HTTP headers. HTTP on the LAN is unencrypted, so use a trusted network. Prompts and supplied source facts reach the PS4. Do not submit secrets or unnecessary personal data. Worker text is untrusted. The bridge does not interpret worker text as instructions to the host.

Per-user data lives under %LOCALAPPDATA%\GarlicPS4\bridge-v2. Sessions and recent task references are bounded in process memory and disappear on restart. Artifacts contain exact filtered final answers and provenance, with SHA-256 verification, a 64-file limit, 8 MiB per file and seven-day retention. Access is by opaque ID. Telemetry contains allowlisted metadata, not prompts or reasoning, and rotates at 2 MiB. Protect the directory using Windows account permissions. The optional configuration key is plaintext at %LOCALAPPDATA%\GarlicPS4\config.json.

The documented /health response supplies busy and waiting. Every generation checks it while holding the cross-process lock. Other clients can still submit work between the check and the request. After a transport failure or ambiguous timeout the bridge leaves its lock and queue ticket in place. Stop all bridge processes, verify the console is idle using /health, and follow [operator recovery](../ROLLBACK.md). Never clear an active lock or assume client cancellation stopped PS4 inference. An orphaned admission.lock or ticket after a crash also requires operator inspection with all bridge processes stopped. No automatic console restart or memory changes occur.

An open circuit temporarily withholds work after repeated transport or server failures. Once cooldown expires, the next request checks health before attempting inference. Only explicit model_loading HTTP 503 responses are retried. Other ambiguous responses are never replayed automatically.
