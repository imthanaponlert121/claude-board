# Troubleshooting: Common errors

Reference only. Not loaded automatically.

## `claude -p` says not logged in
- Cause: login dir not mounted into the container, or token expired
- Fix: mount the host `claude` config dir, run `claude login` on the host

## Connectors (Docs/Drive) unavailable in a run
- Cause: running on an API key, or the connector is disabled on the card
- Fix: use the account login and enable the connector in card settings

## Run never ends
- Cause: missing timeout, or Claude waiting on a permission prompt
- Fix: set the timeout and a permission mode with explicit allowed tools
