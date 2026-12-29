# Security

The MCP server uses local stdio. Network requests target only the configured private IP literal and fixed API paths. Redirects are not followed. No tool accepts a URL, shell command or arbitrary filesystem path.

File access is disabled until the operator configures exact aliases. Linked paths, hardlinks, unsupported types, binary data, oversized files and common credential patterns are rejected. Credential detection is heuristic. Review authorized files for secrets and malicious instructions before enabling access. Files are supplied as untrusted user data. Model output remains untrusted.

Artifacts use generated IDs, hashes and temporary-file renames. The bridge never executes worker output. Windows ACLs depend on the user's local account and directory permissions. Keep configuration and data directories private. File checks reduce race exposure but cannot fully eliminate hostile concurrent filesystem changes on Windows. Use directories controlled by the operator.

Telemetry excludes prompts, answer content and reasoning transcripts. Artifacts and task-ledger results can contain sensitive content. Protect and prune them locally. Native worker tool loops remain disabled.

## Local monitoring

Start the optional dashboard only on a trusted PC. Any local process can read its loopback endpoint. Never forward the port or put it behind a proxy. The server requires its exact IPv4 loopback Host, rejects foreign origins, uses fixed GET routes and has no action endpoint. It never needs a browser API key. Model labels are restricted to recognized names. Task IDs are masked per process. Health checks and history are cached in memory. Stop it with Ctrl+C.

Use a trusted private network. Plain HTTP exposes bearer headers and task data to network observers. Prefer HTTPS with a trusted certificate where supported. Protect local files and avoid sensitive identifiers even in telemetry. An upstream model may mix private text into its answer. Inspect artifacts before sharing. The historical benchmark fixtures are for offline regression use. Do not run legacy transports against untrusted endpoints.

Report security problems privately to the repository owner before posting details. Include the version and minimal synthetic reproduction. Omit configuration, keys, prompts, addresses and raw logs.
