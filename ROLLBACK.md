# Rollback and recovery

Stop the dashboard and MCP host. Restore the previous package or server path, remove preset arguments and preserve local settings and queue state. Verify tool discovery before resuming. See [installation](docs/install.md).

If inference is blocked after an uncertain completion, stop all hosts, confirm the console is idle and run `node recover.mjs --confirm-all-hosts-stopped` from the installed plugin directory. The script refuses live owners and non-idle consoles. Missing ownership or admission locks require manual inspection with hosts stopped. Never remove a lock based on age alone.
