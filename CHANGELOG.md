# Changelog

## 2.2.0 Community Edition

- Add read-only Doctor checks and an opt-in loopback dashboard.
- Introduce eight experimental worker presets for single, batch and file requests.
- Keep discovery and diagnostics available on invalid configuration.
- Retain 2.1.2 response handling, existing settings and all 15 previous tools.

## 2.1.2

- Normalize bounded clarification fields and stop explicitly on unusable questions.
- Classify incomplete JSON, invalid syntax, schema failures and rule violations.
- Add process-local answer fingerprints and structural request telemetry.
- Add boundary regression tests.

## 2.1.1

- Recognize worker protocol types regardless of case and propagate file clarification requests without further inference.

## 2.1.0

- Added schema and rule validation, explicit normalization, one targeted correction and artifact hashes.
- Added sequential batches, file aliases, deterministic chunk provenance and task deduplication.
- Added private-address configuration, context estimates, model verification and bounded recovery.
- Added routing cost estimates and local process resource measurements.
- Preserved V2.0 tool names and shared console lock location.
- Disabled legacy scored execution. Research requires an approved experiment budget.
