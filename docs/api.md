# Garlic API compatibility

The live Garlic OpenAPI document at /openapi.json describes /health, /v1/models and /v1/chat/completions. The bridge uses these documented paths only. It sends non-streaming chat requests with chat_template_kwargs.enable_thinking and bounded max_tokens. An optional bearer key is sent in the Authorization header.

The documented answer token limit is 1–16384. Garlic describes a separate reasoning limit, with a default of 1024. Do not equate answer tokens with reasoning tokens or context capacity. The models endpoint provides context_length when available. No local tokenizer is installed.

The OpenAPI description says the model field is accepted and ignored by the console, which runs its currently loaded model. The bridge requests the configured model and checks the returned model when exposed. A mismatch is explicit and cannot be accepted as a successful routed result. Model switching may require an operator to select the model on the console. The bridge never changes console settings.

The /health response contains status, busy and waiting. Unknown health data blocks generation. A request can race with other console clients after the health check. Only an explicit model_loading code in a 503 response permits bounded retry. Other failures are not replayed. Uncertain POST failures retain the safety lock until operator recovery.

Garlic documents separate reasoning_content and final message.content. Only the final content is returned. A bare leading think block is ambiguous and withheld. Inline literals and fenced examples are preserved. Length and tool-call finishes are incomplete for this text workflow. No generated tool calls are executed.

Usage fields are copied only when numeric values are exposed. Cached tokens are prompt_tokens_details.cached_tokens and reasoning tokens are completion_tokens_details.reasoning_tokens. Missing measurements are null.
