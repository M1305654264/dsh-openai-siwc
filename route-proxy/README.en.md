# OpenAI route proxy (optional)

[简体中文](README.md) · English

Install only if you already have an HTTP proxy and want other DSH traffic to connect directly. This router does not supply an upstream service or configure your browser. Follow network policies and service availability rules.

> **Startup recovery:** An earlier example was incorrect. DSH `0.4.0-rc.1` rejects names starting with `DSH_` in `.env`. Remove or comment out all `DSH_OPENAI_ROUTE_PROXY_` entries, including upstream and debug settings. Even `0` or `false` blocks startup. Keep unrelated settings; no reinstall is needed.

## Default ports: four steps

1. Start your upstream proxy and find its unauthenticated HTTP port. The example uses `7890`. Never use the router itself as its upstream.
2. In DSH **Plugins → Add plugin**, choose this `route-proxy` directory and enable **OpenAI route proxy**. Do not install a duplicate. It starts and stops with DSH; no separate script is needed.
3. Back up and edit the user-level `$DSH_HOME/.env` (default `~/.dsh/.env`, usually `%USERPROFILE%\.dsh\.env` on Windows), not a project file. Update only the two entries below. The upstream defaults to `127.0.0.1:7890` and needs no entry. Launch environment variables take precedence.

```dotenv
HTTPS_PROXY=http://127.0.0.1:17890
HTTP_PROXY=http://127.0.0.1:17890
```

4. Fully quit and restart DSH. Check Host logs for `openai-route-proxy: listening`, then sign in and send a test message. If the port is busy, identify the listener first. If your upstream port is not `7890`, use the next section before starting DSH.

## Custom ports and debugging (launch environment only)

These are **PowerShell commands, not `.env` entries**. For example, if the upstream listens on `8080`, fully quit DSH and run both lines in a fresh PowerShell window. Substitute your actual port and executable path. Close the shell and relaunch from your usual shortcut to return to the defaults.

```powershell
$env:DSH_OPENAI_ROUTE_PROXY_UPSTREAM = 'http://127.0.0.1:8080'
& 'Replace with the full path to your DSH executable.exe'
```

Also launch-only: `DSH_OPENAI_ROUTE_PROXY_PORT` changes the local listener port (update both proxy URLs to match). `DSH_OPENAI_ROUTE_PROXY_HOSTS` matches exact comma-separated hostnames, defaulting to `auth.openai.com,api.openai.com`. The router connects directly to other destinations. Check that `NO_PROXY` does not exclude the intended hosts. Only unauthenticated `http://` upstreams are supported. Other local processes can also use the listener.

**Troubleshooting:** For `502`, check the upstream and port. Traffic logging is off by default. For debugging, run `$env:DSH_OPENAI_ROUTE_PROXY_DEBUG = '1'` in the same PowerShell window before launching DSH, never in `.env`. Version 0.2.0 logs anonymous connection IDs, route types, stages, timings, closing side and byte counts without hostnames, ports, raw errors or TLS interception.

Only selected transient upstream CONNECT errors before any response bytes or forwarded application data qualify for one retry after 150 ms within a shared 30-second deadline. This never replays model requests or repairs TLS resets after tunnel establishment.

**Disable:** Restore prior proxy settings and restart before disabling or uninstalling the router. Otherwise DSH may keep using a port with no listener.

Development: run `npm run check` and `npm test` in this directory. Tests use local mock services only. [MIT](LICENSE)
