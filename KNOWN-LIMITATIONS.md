# Known limitations

Cloud allowance savings have not been demonstrated. See RESEARCH.md. The pilot is small and historical. Model quality and thinking choices require live calibration and held-out evaluation.

Token budgeting uses a conservative UTF-8 byte estimate. Unknown model context uses an 8192-token planning cap. The console may reject requests despite the estimate. Reasoning reserves are planning values and do not change console settings.

The schema validator supports a restricted, fail-closed subset. Objects require additionalProperties false. References, patterns, unions and arbitrary executable rules are unsupported. Semantic rules cover equals, unique and sorted.

A failed or ambiguous POST may require operator recovery. No console reboot is attempted. A session is local bridge history, and cache reuse is controlled by Garlic. GPU, console memory, temperature and power are unavailable. PC process CPU and RSS do not measure total machine utilization.

A single run ledger prevents duplicate schema tasks with the same run and task IDs. Failed in-flight entries require inspection. No automatic cleanup of the ledger is performed. Retain or remove entries only with hosts stopped and after checking the console.
