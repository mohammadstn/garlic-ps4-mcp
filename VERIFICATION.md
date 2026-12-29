# Community Edition verification

Automated checks and readiness observations for the v2.2.0 bridge.

The installed plugin was 2.1.1. The source baseline was 2.1.2 with 15 tools. Its SHA-256 was ef64d2187dd078404c2e6aadb8290b647a1f1b69e8e94490b1a4b837a46fc042. All 61 entries matched the working baseline before copying. These build checks used a separate directory and preserved historical evidence.

Version 2.2.0 retains the garlic-ps4 identity and 15 existing names. Two tools add Doctor and preset discovery. Optional presets apply before validation and task ledger hashing. Existing requests need no changes.

## Checks

- Windows, Node.js 22.23.5. Offline regression and targeted checks passed 63/63. The test log is supplied separately. Tests use synthetic settings, local mock endpoints and stdio. No scored benchmark or live generation ran.
- A single live Doctor check reached GET /health and GET /v1/models. The console was idle with zero waiting requests. Qwen3.5-9B was loaded with 32,768 tokens of context. Ternary Bonsai 2.5 27B was listed. Authentication for generation remains unverified.
- Eight presets loaded. Headless Chrome rendered desktop and mobile layouts with masked retained telemetry and a replay of the same readiness observation. Final layout checks showed six charts and 15 diagnostic entries at both sizes. Stored screenshots reflect the replay time. No raw telemetry is included.
- Host and origin rejection, offline behavior, redaction, invalid configuration, supervisor restrictions, legacy routing and explicit overrides have automated coverage. An independent review identified inherited task names and ambiguous bridge readiness. Both were corrected with regression coverage.

## Scope

These checks cover the source and local runtime. They do not establish client-specific activation, generation credentials, preset quality or subscription savings. No benchmark or inference was required for release verification.
