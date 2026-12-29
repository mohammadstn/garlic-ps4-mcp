# Configuration

User settings live under LOCALAPPDATA/GarlicPS4. Existing config.json remains V2.0 compatible. New settings go in config-v2.1.json. Environment values override file values. Never commit keys.

| Setting | Purpose |
|---|---|
| GARLIC_BASE_URL | Private IP literal HTTP or HTTPS origin |
| GARLIC_API_KEY | Optional bearer key |
| GARLIC_MODEL_9B, GARLIC_MODEL_27B | Exact model IDs |
| GARLIC_TIMEOUT_MS, GARLIC_RETRIES | Request deadline and loading retry count |
| GARLIC_INPUT_ALIASES | JSON object mapping opaque aliases to absolute authorized files |
| GARLIC_ARTIFACT_DIRS | JSON object mapping aliases to authorized output directories |
| GARLIC_INPUT_MAX_BYTES | Maximum file size, up to 1 MiB |
| GARLIC_BATCH_MAX | Maximum tasks per batch, up to eight |
| GARLIC_CONTEXT_MARGIN | Planning safety margin |
| GARLIC_REASONING_RESERVE | Planning reserve for thinking |
| GARLIC_ARTIFACT_MAX_FILES, GARLIC_ARTIFACT_MAX_BYTES, GARLIC_ARTIFACT_TTL_HOURS | Artifact retention limits |

Example settings use placeholders. Replace the origin with your console's private address.

```json
{"GARLIC_BASE_URL":"http://127.0.0.1:8080","GARLIC_INPUT_ALIASES":{},"GARLIC_ARTIFACT_DIRS":{}}
```

Only authorize dedicated, non-sensitive files. A file task uses an alias and an array output schema. Chunks retain byte and line offsets. Each chunk must satisfy the schema and the combined array is checked again. Destination aliases produce opaque JSON files.
