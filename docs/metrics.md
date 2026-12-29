# Metric definitions

Request metrics are measured by the bridge. Review metrics are explicit supervisor assessments. Missing values are null or N/A.

- Queue time is time waiting for the local inference lock. Elapsed time includes queue, health, inference and retries. Loading delay includes only observed retry waits.
- Prompt, completion, reasoning, cached and total tokens come from actual API usage fields. Missing fields remain null. Telemetry tokens per second uses completion tokens divided by measured inference-request seconds, including loading retries. Benchmark wall time is reported separately.
- Transfer reduction is 1 minus compact JSON bytes divided by raw HTTP response bytes, over the measured window. It is not a cloud token or quota estimate. Artifact metadata transfer excludes later retrieval.
- Median and p95 use nearest-rank elapsed times. Failure rate counts noncompleted requests. Truncation rate counts length finishes.
- First-pass acceptance is accepted original attempts divided by reviewed original attempts. Final acceptance is assessed at task level in the benchmark worksheet. Review acceptance is the fraction of reviewed attempts accepted.
- Accepted worker coverage is final-accepted tasks with an accepted, positively retained worker contribution divided by all recorded tasks in the matched group. Worker retention is accepted worker content retained in the final deliverable divided by the final deliverable using a consistent unit. Record units and reviewer evidence.
- Rework is supervisor repair effort divided by total effort, with the unit recorded. Escalation is the share of reviewed attempts marked escalated.
- Cloud allowance savings is (baseline percentage points minus hybrid percentage points) / baseline percentage points × 100. Calculate separately for five-hour and weekly windows. N/A when baseline is zero, a reset occurs, or readings are unavailable. Rounding can dominate small differences.
- GPU, RAM, temperature, power and context capacity are N/A unless Garlic exposes reliable measurements. Local token counts and filtered bytes do not establish subscription savings.

The historical PS4-Worker-Evaluation.zip reported Qwen thinking 85.00 quality / 83.33% acceptance / 25.75s and Bonsai thinking 76.67 / 75.00% / 43.86s on primary tasks. Across 18 scored thinking trials each, acceptance was 77.78%. The prior hybrid project had 16.67% factually accepted coverage and no measured cloud savings. These are historical observations, not new V2 results.
