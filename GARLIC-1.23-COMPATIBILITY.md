# Garlic 1.23 compatibility

Historical private research records describe Garlic 1.23. The runtime advertises OpenAPI 3.1 and a model schema without the live loaded flag. The live models response includes loaded. Qwen reports 32768 context tokens. Bonsai did not report a context length. Upstream context examples are not proof of this console's capacity.

Health and model listing were live verified. Chat completion requires matching response model identity. Thinking is requested with chat_template_kwargs.enable_thinking. max_tokens reserves answer tokens. Reasoning limits are console settings unless independently verified. No console setting is changed by this bridge.

Upstream documents model_loading with Retry-After and an API restart, a 1 MiB request limit, 65536 JSON values, cached prompt usage and separate reasoning usage. Only explicit loading rejections permit retry. Streaming and native tool loops are advertised but disabled here. Authentication enforcement requires a controlled unauthorized test and remains unknown unless recorded separately.
