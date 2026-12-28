# Use GPT in DeepSeek Harness

[简体中文](README.md) · **English**　|　[Install](#install-and-sign-in) · [Proxy setup](#proxy-setup) · [Troubleshooting](docs/GUIDE.md#english) · [Security](SECURITY.md#english)

Sign in with your ChatGPT account and select GPT directly from the model picker in DeepSeek Harness (DSH).

![Choose an OpenAI model at the bottom right of the DSH composer](docs/images/model-picker.png)

## Install and sign in

You need DSH `0.4.0-rc.1`, Node.js `>=24.22.3` and a ChatGPT account that allows third-party apps to use your plan. Already using an OpenAI key or a custom endpoint? Check [configuration conflicts](docs/GUIDE.md#english) first.

1. **Install.** On GitHub, choose **Code → Download ZIP** and extract the archive. In DSH, open **Plugins → Add plugin**, select the root folder containing `oauth.js` and `package.json`, and enable the plugin. No `npm install` is needed.
2. **Check connectivity.** If both your browser and DSH can reach OpenAI directly, go to step 3. Otherwise, choose one of the [proxy options](#proxy-setup) before signing in.
3. **Sign in.** Go to **Settings → ChatGPT sign-in → Sign in with ChatGPT → Open ChatGPT sign-in page** and approve access in your browser.
4. **Verify.** Once signed in, select **Add OpenAI provider** if shown. Return to the conversation, choose a model under `openai` at the bottom right of the composer and send a short message. A reply confirms that model requests work, too.

![Settings showing a successful sign-in and an active OpenAI provider](docs/images/sign-in.png)

## Why I use GPT in DSH

**I save my Plus allowance for the hard parts.** I often hit the five-hour Plus limit in the middle of a task, but I wouldn’t use all the capacity that comes with Pro. I start with DeepSeek or another everyday model to gather error messages and relevant code, switch to GPT for the tricky part, then switch back to write regression tests.

**I like how simple DSH is.** I rarely use features like virtual companions, keyboard settings or parental controls in the ChatGPT app. I prefer DSH’s minimal interface. When a tool call goes wrong, I can open **Trajectory** and see the arguments, output and duration in one place.

![Select a tool call on the left to inspect arguments, output and duration on the right. Local details are redacted.](docs/images/trajectory.png)

## Proxy setup

> **Correction for earlier instructions:** If DSH fails to start, remove or comment out every `DSH_OPENAI_ROUTE_PROXY_` entry in the user-level `.env` before relaunching. Setting a value to `0` does not help. With the default ports, the only proxy settings needed there are `HTTP_PROXY` and `HTTPS_PROXY`.

DSH’s proxy environment variables apply to the whole process, not to individual models. Want only OpenAI traffic to use the proxy while other models connect directly? Choose A. If your existing proxy already meets your needs, choose B. The separate `route-proxy` plugin is optional and does not start when you enable the sign-in plugin.

**A · Route only OpenAI through a proxy (optional).** In **Plugins → Add plugin**, select the `route-proxy` folder inside this repository and follow the [four-step routing guide](route-proxy/README.en.md). The router starts and stops with DSH. By default, it forwards `auth.openai.com` and `api.openai.com` to your existing HTTP proxy and connects directly to other destinations. It does not provide an upstream proxy. When done, return to the sign-in step.

**B · Use your existing proxy directly.** Start a trusted HTTP proxy client and check its **HTTP or mixed port**. Edit `$DSH_HOME/.env` (default `~/.dsh/.env`, usually `%USERPROFILE%\.dsh\.env` on Windows). Preserve other settings and don’t put the file in the project directory. Replace the example port `7890` with your own:

```dotenv
HTTPS_PROXY=http://127.0.0.1:7890
HTTP_PROXY=http://127.0.0.1:7890
```

Fully quit and restart DSH before signing in. Keep the proxy running while you use it. Variables set in the launch environment take precedence over the file. Don’t use a SOCKS port, a PAC URL or the sign-in callback port `1455`. Loopback connections bypass the proxy by default.

This is an independent community plugin, not an official OpenAI or DeepSeek product.

[Troubleshooting and development](docs/GUIDE.md#english) · [Privacy and reporting](SECURITY.md#english) · [MIT license](LICENSE)
