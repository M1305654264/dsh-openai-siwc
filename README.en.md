# Use GPT in DeepSeek Harness

[简体中文](README.md) · **English**　|　[Install](#install-and-sign-in) · [Proxy setup](#proxy-setup) · [Troubleshooting](docs/GUIDE.md#english) · [Security](SECURITY.md#english)

Sign in with ChatGPT and select GPT in DeepSeek Harness (DSH). **Switch models, keep your workspace.** Use the same tools, permissions and Trajectory view without entering an API key for this subscription route.

![OpenAI models in the picker at the bottom right of the DSH composer](docs/images/model-picker.png)

## Why use GPT in DSH?

**See what actually failed.** When GPT reports a failed test, open **Trajectory** next to the conversation. Find the turn, expand the tool call and its subcalls, and inspect the command, output and duration. Did the test runner even start, or did an assertion fail? Check the timeline and recorded token usage to decide where to look next.

**Save Plus usage for harder problems.** Use DeepSeek or another everyday model to collect errors and relevant code. Switch to GPT to reason about a race condition, then switch back to write regression tests. If your plan has a five-hour usage window, you can manually select another provider when you hit the limit. Its pricing and data policies apply. Check what context you can share before switching.

**The plugin handles sign-in only.** Trajectory, file operations and model selection belong to DSH. The plugin saves the grant in the DSH credential store. The existing OpenAI provider and pi-ai handle requests and token refresh. The plugin does not track usage, switch automatically, or increase or reset OpenAI limits.

## Install and sign in

- **Versions:** DSH `0.4.0-rc.1` (exact version declared by this release), Node.js `>=24.22.3`.
- **Account:** Your ChatGPT account must allow third-party apps to use your plan. Screenshots are illustrative; model access depends on your account. Already using an OpenAI key or custom endpoint? Check [configuration conflicts](docs/GUIDE.md#english) first.
- **Network:** Both your browser and DSH Host need access to OpenAI. **If your network requires a proxy, follow [Proxy setup](#proxy-setup) first. This repository does not include a proxy or background daemon.**

1. On GitHub, select **Code → Download ZIP** and extract it, or clone this repository.
2. In DSH **Plugins**, add a local plugin directory. Select the folder directly containing `package.json` and `cordis.patch.yml`, then enable it. No `npm install` is required.
3. Open **Settings → ChatGPT sign-in → Sign in with ChatGPT → Open ChatGPT sign-in page**. Approve access in your browser.
4. If the browser does not return automatically, paste the complete final redirect URL only into the plugin prompt and select **Continue sign-in**. Never share it: it may contain a one-time code.
5. Once signed in, select **Add OpenAI provider** if shown. Back in the conversation, choose a model under `openai` at the bottom right of the composer. Send a short message to verify access. A successful sign-in alone does not test inference.

![Settings showing a saved ChatGPT grant and an active OpenAI provider](docs/images/sign-in.png)

## Proxy setup

**Skip this if direct access works.** Your browser handles consent, DSH Host exchanges the code at `auth.openai.com`, and the provider sends model requests to `api.openai.com`. Loading the sign-in page only tests the browser. DSH does not automatically pick up the operating system’s proxy switch.

If your network requires a proxy, start a trusted HTTP proxy client and find its **HTTP or mixed port**. Edit `$DSH_HOME/.env` (default `~/.dsh/.env`, usually `%USERPROFILE%\.dsh\.env` on Windows). Preserve existing settings. Do not use the project directory. Replace the example port `7890` with your own:

```dotenv
HTTPS_PROXY=http://127.0.0.1:7890
HTTP_PROXY=http://127.0.0.1:7890
```

Fully quit and restart DSH, then start a fresh sign-in. Keep the proxy running while using it. Variables set in the launch environment take precedence over the file. Do not use a SOCKS port, PAC URL or the sign-in callback port `1455`. Loopback connections already bypass the proxy.

| Symptom | What to check |
| --- | --- |
| Browser succeeds but the plugin times out or reports a refused connection | Check the proxy process and port. After restarting DSH, look for `auth.openai.com` in the proxy connection log. |
| Signed in but messages fail | Check connectivity to `api.openai.com`, model access and quota. For a region error, check OpenAI service availability. |
| Only OpenAI should use the proxy | These variables also affect other providers, search and some child processes. Configure domain rules in your proxy client or provide a trusted local routing proxy separately. The plugin starts no such service; the configured port must have a listener. |

**Sign-out and billing:** **Delete local grant** neither revokes access at OpenAI nor deletes API keys. If `OPENAI_API_KEY` is set, subsequent requests may be billed to that key.

Independent community plugin, not an official OpenAI or DeepSeek product. [Troubleshooting and development](docs/GUIDE.md#english) · [Privacy and reporting](SECURITY.md#english) · [MIT license](LICENSE)
