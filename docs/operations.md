# Operating Garlic PS4

## Activation

Select the desired supervisor model and reasoning setting in the host's supported model picker. Invoke the garlic-supervisor skill explicitly in Codex or ask the host to use it. Availability and persistence depend on the host. Instructions cannot force a model or override host policy.

Use ps4_submit_task with task_id, task_type, objective, constraints and acceptance_criteria. Add source_facts and relevant_context only as needed. Optional session_id continues an isolated model session. A model change requires a new session. Use ps4_session_status and ps4_session_reset to inspect or clear it. Sessions expire after one hour and are limited to 32 sessions, 12 messages and 64,000 characters each. Overflow is rejected without silently dropping history.

A result carries an attempt_id and status. A clarification_required result carries questions when supplied. Continue with the missing facts using the same session. A targeted ps4_revise_task uses the original attempt_id as revision_of and supplies defective_portion, failure and expected. One correction is allowed without additional_justification. Record the supervisor verdict with ps4_telemetry review. An accepted review represents FINAL_DELIVERABLE. The submit and revise calls represent TASK_ASSIGNMENT and REVISION_REQUEST. BLOCKED and ERROR are explicit statuses or tool errors. No worker can initiate a message.

Set artifact=true to store a complete answer locally and return its ID, hash and size. Retrieve it with ps4_get_artifact, optionally using inclusive line numbers. Verify the content before acceptance. Diagnostic mode reports reasoning presence and counts where available, never a reasoning transcript. A length finish, missing answer or ambiguous reasoning boundary is an explicit failure. Suggested budgets are bounded and require supervisor approval before retry.

## Configuration

The original API key and model settings remain supported in %LOCALAPPDATA%\GarlicPS4\config.json or environment variables. Environment values take precedence. Optional routing overrides go in %LOCALAPPDATA%\GarlicPS4\routing.json using the packaged routing.json as a template. Adaptive selection is disabled by default. Enabling it requires at least 20 reviewed samples per candidate by default, a 0.15 acceptance gain, no lower mean quality and no higher mean rework. Missing assessments prevent adaptation. Protected categories stay with the supervisor unless explicitly overridden with a worker model, thinking mode and token budget.

Review quality is 0–100. Retained and rework fractions are 0–1, assessed independently by the supervisor. Use ps4_telemetry with routing=true for observed profiles, or format=json/csv and limit for exports. Retention and accepted delegation cannot be inferred from generated length. For project-wide coverage use the benchmark worksheet's total task denominator.

## Reload and rollback

The plugin keeps its existing identity. After an update, restart or refresh the installed plugin in the desktop host and verify its version and tool list. The account release and local process may refresh at different times. Do not edit the plugin cache directly. For long calls, the host may enforce its own tool timeout. A standalone Codex configuration can set tool_timeout_sec, but disable the bundled server first to avoid duplicates.

Follow the [installation and rollback guide](install.md) for Community Edition.
