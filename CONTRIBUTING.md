# Contributing

Submit original changes under the [MIT License](LICENSE). For local changes use Node.js 22+ and preserve the existing stdio identity, configuration precedence and tool contracts.

Use a fresh shell with no Garlic environment overrides. Run tests against isolated temporary settings.

```powershell
$env:LOCALAPPDATA = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
node --test --test-concurrency=1
```

Use mocked endpoints and synthetic fixtures. Cover error states and explicit overrides. Keep live requests out of CI. Do not include private configuration, credentials, raw telemetry or user files. Review [security guidance](SECURITY.md) before reporting issues.
