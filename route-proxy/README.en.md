# OpenAI route proxy (optional)

[简体中文](README.md) · English

Install only if you already have an HTTP proxy and want other DSH traffic to connect directly. This router does not supply an upstream service or configure your browser. Follow network policies and service availability rules.

1. Start your upstream proxy and find its unauthenticated HTTP port. The example uses `7890`. Never use the router itself as its upstream.
2. In DSH **Plugins → Add plugin**, choose this `route-proxy` directory and enable **OpenAI route proxy**. Do not install a duplicate. It starts and stops with DSH; no separate script is needed.
3. Back up existing settings. Edit `$DSH_HOME/.env` (default `~/.dsh/.env`), replacing duplicate entries. Launch environment variables take precedence.

```dotenv
HTTPS_PROXY=http://127.0.0.1:17890
HTTP_PROXY=http://127.0.0.1:17890
DSH_OPENAI_ROUTE_PROXY_UPSTREAM=http://127.0.0.1:7890
```

4. Fully quit and restart DSH. Check Host logs for `openai-route-proxy: listening`, then sign in and send a test message. If the port is busy, identify the listener first. To change it, set `DSH_OPENAI_ROUTE_PROXY_PORT` and update both proxy URLs above to match.

**Defaults:** `DSH_OPENAI_ROUTE_PROXY_HOSTS=auth.openai.com,api.openai.com` matches exact comma-separated hostnames. The router connects directly to other destinations. Check that `NO_PROXY` does not exclude the intended hosts. Only unauthenticated `http://` upstreams are supported, not SOCKS or PAC. Other local processes can also use the listener.

**Troubleshooting:** For `502`, check upstream availability and port. A pre-TLS `ECONNRESET` means the connection closed early, not that quota ran out. Temporarily set `DSH_OPENAI_ROUTE_PROXY_DEBUG=1` and restart to inspect routing decisions, not the full TLS exchange. Redact hostnames and ports before sharing logs. Remove the debug setting and restart afterwards.

**Disable:** Restore prior proxy settings and restart before disabling or uninstalling the router. Otherwise DSH may keep using a port with no listener.

Development: run `npm run check` and `npm test` in this directory. Tests use local mock services only. [MIT](LICENSE)
