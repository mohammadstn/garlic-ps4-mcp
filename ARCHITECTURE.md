# Architecture

```mermaid
flowchart LR
 S[Cloud supervisor] --> M[Local stdio MCP]
 M --> V[Contracts and validation]
 V --> Q[Shared FIFO queue]
 Q --> G[Garlic private API]
 G --> Q
 Q --> V
 V --> A[Local artifacts]
 V --> T[Local telemetry]
 F[Authorized file aliases] --> V
```

The bridge sends full conversation prefixes for session reuse. Garlic controls its own cache. A successful response must identify the requested model. The shared V2 lock serializes inference across versions. The worker receives data as user content. No native tool loop or code execution is enabled.
