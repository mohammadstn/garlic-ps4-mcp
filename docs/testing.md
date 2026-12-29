# Historical verification results

For 2.2.0 run node --test --test-concurrency=1 from the repository root with an empty LOCALAPPDATA test directory. See the [verification report](../VERIFICATION.md).

## Offline

The original V1 baseline passed 6 of 6 tests before changes. The V2 run of `node --test test.mjs v2.test.mjs` passed 16 of 16 tests. These include stdio discovery and legacy names, mocked HTTP authentication and loading retries, strict 503 handling, cancellation, cross-instance FIFO, uncertain completion protection, breaker recovery, artifacts, sessions, routing, review records and synthetic benchmark validation.

Mocked HTTP and synthetic quota data do not establish live PS4 inference or subscription savings. The full benchmark has not run.

See [release verification](../VERIFICATION.md) for the read-only live check.
