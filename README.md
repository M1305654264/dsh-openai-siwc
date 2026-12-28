# Sign in with ChatGPT for DeepSeek Harness

[中文](#中文) · [English](#english) · [排错 / Troubleshooting](docs/GUIDE.md) · [安全 / Security](SECURITY.md) · [MIT](LICENSE)

**在 DeepSeek Harness 里用 GPT，把 Plus 额度留给难题。** 直接用 ChatGPT 账号登录，在 DSH 原有的模型选择器里切换模型，无需为这条订阅路径填写 API Key。

**Use GPT in DeepSeek Harness and save your Plus usage for the hard parts.** Sign in with ChatGPT and switch models in DSH’s own model picker. No API key is needed for this subscription route.

![DSH 对话中的 OpenAI 模型选择器 / OpenAI models in the DSH conversation view](docs/images/model-picker.png)

## 中文

### 一次代码审查，两种模型

假设你要排查一次偶发的重复扣款。先用 DSH 里已配置的常规模型梳理调用链、整理日志和现有测试，再切到 GPT 分析并发时序、找出可能重复提交的分支。确定修复方案后，切回常规模型补测试、更新文档。整个过程都在 DSH 的工作区里完成，文件操作、工具调用和权限管理仍由 DSH 负责。

如果你的 Plus 账号有 **5 小时用量窗口**，快到限额或额度用完时，可以手动切到另一家提供商的模型继续工作。发给其他提供商的请求不占用 ChatGPT 额度，但受对方的价格、配额和数据政策约束。切换前请确认可以向该提供商发送相关上下文。

插件不监控余量、不自动切换，也不会重置或绕过 OpenAI 的限制。截图仅为示例，登录成功不保证可用某个模型。

### 安装与登录

需要 **DSH `0.4.0-rc.1`**（当前声明仅支持此版本）、Node.js `>=24.22.3` 和允许第三方应用使用套餐额度的 ChatGPT 账号。已有 OpenAI 密钥或自定义端点？请先看[配置冲突](docs/GUIDE.md#中文)，不要直接删除现有配置。

1. 在 GitHub 选择 **Code → Download ZIP** 并解压，或用 **Code → HTTPS** 提供的地址克隆仓库。
2. 在 DSH **插件** 中添加本地插件目录，选择直接包含 `package.json` 和 `cordis.patch.yml` 的文件夹，启用插件。无需发布或安装 npm 包。
3. 打开 **设置 → ChatGPT 登录 → 使用 ChatGPT 登录 → 打开 ChatGPT 登录页**，在浏览器中确认授权。
4. 如果没有自动返回，只在插件的输入框中粘贴浏览器最终跳转的完整地址，点击 **继续登录**。该地址可能含一次性授权码，请勿分享。
5. 看到 **登录完成** 后，如果出现 **添加 OpenAI 提供商**，点击它。回到对话，打开输入框右下角的模型选择器，在 `openai` 下选择模型。添加提供商不会自动切换当前模型。

![登录完成，OpenAI 提供商已启用 / Signed in with the OpenAI provider active](docs/images/sign-in.png)

**退出与计费：** **删除本地授权** 只移除本机 DSH 保存的 ChatGPT 授权，不会撤销服务端授权或删除 API Key。若设置了 `OPENAI_API_KEY`，后续 OpenAI 请求可能改用该密钥计费。

`dsh-openai-siwc` 是独立社区插件，非 DeepSeek 或 OpenAI 官方产品。插件实现 Sign in with ChatGPT（SIWC），授权保存在 DSH 凭据库。模型请求和令牌刷新仍由 DSH 现有的 OpenAI 提供商及 pi-ai 负责。

[登录排错与离线测试](docs/GUIDE.md#中文) · [隐私与安全报告](SECURITY.md#中文)

## English

### One code review, two models

Imagine you’re investigating an intermittent double charge. Start with your usual DSH model to trace calls, summarize logs and list existing tests. Switch to GPT to reason through concurrent requests and identify where a payment could be submitted twice. Once you have a fix, switch back to write regression tests and update the docs. DSH still manages the workspace, tools and permissions.

If your Plus account has a **five-hour usage window**, you can manually select a model from another provider as you approach or reach the limit. Requests sent to that provider don’t use your ChatGPT allowance. Its own pricing, limits and data policies apply, so check what context you can share before switching.

The plugin doesn’t track usage, switch automatically, or reset or bypass OpenAI limits. The screenshots are examples. Signing in doesn’t guarantee access to a particular model.

### Install and sign in

You need **DSH `0.4.0-rc.1`** (the exact supported version), Node.js `>=24.22.3` and a ChatGPT account that allows third-party apps to use your plan. Already using an OpenAI key or custom endpoint? Read about [configuration conflicts](docs/GUIDE.md#english) before changing anything.

1. On GitHub, choose **Code → Download ZIP** and extract it, or clone the URL under **Code → HTTPS**.
2. In DSH **Plugins**, add a local plugin directory. Select the folder directly containing `package.json` and `cordis.patch.yml`, then enable the plugin. No npm installation is needed.
3. Go to **Settings → ChatGPT sign-in → Sign in with ChatGPT → Open ChatGPT sign-in page**. Approve access in your browser.
4. If the browser doesn’t return automatically, paste the complete final redirect URL only into the plugin’s prompt and select **Continue sign-in**. Never share this URL: it may contain a one-time code.
5. Once signed in, select **Add OpenAI provider** if shown. Open the model picker at the bottom right of the composer and choose a model under `openai`. Adding the provider leaves your current selection unchanged.

**Sign-out and billing:** **Delete local grant** removes only the ChatGPT grant stored by DSH on this machine. It neither revokes access at OpenAI nor deletes API keys. If `OPENAI_API_KEY` is set, subsequent OpenAI requests may be billed to that key.

`dsh-openai-siwc` is an independent community plugin, not an official DeepSeek or OpenAI product. It implements Sign in with ChatGPT (SIWC) and stores the grant in DSH’s credential store. DSH’s existing OpenAI provider and pi-ai handle model requests and token refresh.

[Troubleshooting and offline tests](docs/GUIDE.md#english) · [Privacy and security reports](SECURITY.md#english)
