# Garlic PS4 MCP 2.2.0 — Community Edition

**Draft only. Hold publication for ownership and license approval.**

A lightweight MCP bridge for PlayStation 4 running Garlic LLM, with local AI task delegation, model routing, diagnostics, live monitoring, worker presets and telemetry.

- Run `node doctor.mjs` for connection and local readiness checks.
- Start `node dashboard.mjs` for an optional read-only local monitor.
- Discover eight experimental worker profiles with `ps4_list_presets`.

Windows and Node.js 22+ are required. The console runs Garlic LLM 1.23 separately. All 15 older tools remain available. Upgrading preserves existing configuration. See the [installation guide](docs/install.md) and [research notes](RESEARCH.md).

Use the plugin ZIP for installation or the GitHub source ZIP for review. Check SHA256SUMS.txt before extracting. No console software or model files are included. No subscription savings are established.
