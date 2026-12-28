# 在 DeepSeek Harness 中使用 GPT

**简体中文** · [English](README.en.md)　|　[安装](#安装与登录) · [代理配置](#代理配置) · [常见问题](docs/GUIDE.md#中文) · [安全](SECURITY.md#中文)

用 ChatGPT 账号登录，在 DeepSeek Harness（DSH）的模型选择器里直接选 GPT。

<img src="docs/images/model-picker.png" title="" alt="在 DSH 对话输入框右下角选择 OpenAI 模型" data-align="center">

## 安装与登录

需要 DSH `0.4.0-rc.1`、Node.js `>=24.22.3` 和允许第三方应用使用套餐额度的 ChatGPT 账号。已有 OpenAI 密钥或自定义端点？先看[配置冲突](docs/GUIDE.md#中文)。

1. **安装：** 在 GitHub 点 **Code → Download ZIP** 并解压。在 DSH 点 **插件 → 添加插件**，选择包含 `oauth.js` 和 `package.json` 的根目录并启用。无需 `npm install`。
2. **检查网络：** 如果浏览器和 DSH 都能直连 OpenAI，直接进入第 3 步。否则先按[代理配置](#代理配置)选择一种方案，再回来登录。
3. **登录：** 打开 **设置 → ChatGPT 登录 → 使用 ChatGPT 登录 → 打开 ChatGPT 登录页**，在浏览器中确认授权。
4. **验证：** 看到 **登录完成** 后，若有 **添加 OpenAI 提供商** 按钮就点击。回到对话，在输入框右下角选 `openai` 下的模型，发送一条简短消息。收到回复才说明模型请求也已成功。

<img src="docs/images/sign-in.png" title="" alt="设置页显示登录完成和 OpenAI 提供商已启用" data-align="center">

## 为什么在 DSH 里用 GPT？

**把 Plus 额度留给难题。** Plus 套餐的 5 小时用量限制经常打断我的工作节奏，Pro 的额度我又用不完。我会先用 DeepSeek 等常规模型整理报错和相关代码，切到 GPT 攻克难点，再切回常规模型补回归测试。

**我喜欢 DSH 的简洁。** 对我来说，ChatGPT 应用里的虚拟伙伴、键盘设置和家长控制等功能，平时很少用到。我更喜欢 DSH 的极简界面。工具调用出了问题，点开「轨迹」就能查看参数、输出和耗时，排查起来很方便。

<img src="docs/images/trajectory.png" title="" alt="轨迹页：左侧选择工具调用，右侧查看参数、输出与耗时；本机信息已遮盖" data-align="center">

## 代理配置

> **旧版配置修正：** 若照旧说明配置后 DSH 无法启动，请先从用户级 `.env` 中删除或注释所有 `DSH_OPENAI_ROUTE_PROXY_` 开头的行，再启动 DSH。改成 `0` 也无效。默认端口只需保留 `HTTP_PROXY` 和 `HTTPS_PROXY` 两项代理设置。

DSH 的代理环境变量按进程生效，不能直接为单个模型选择代理。只想让 OpenAI 走代理、其他模型直连？选 A。已有代理能满足需求？选 B。`route-proxy` 是独立的可选插件，不会随登录插件自动启用。

**A · 只转发 OpenAI（可选）** 在 **插件 → 添加插件** 里另选仓库内的 `route-proxy` 文件夹，按[分流插件四步配置](route-proxy/README.md)操作。它随 DSH 启停，默认把 `auth.openai.com` 和 `api.openai.com` 交给你已有的 HTTP 上游代理，其他目标直连。它不提供上游服务。完成后直接回到登录步骤。

**B · 直接使用已有代理** 启动可信的 HTTP 代理客户端，确认其 **HTTP 或混合端口**，再编辑 `$DSH_HOME/.env`（默认 `~/.dsh/.env`，Windows 通常为 `%USERPROFILE%\.dsh\.env`）。保留其他配置，不要写进项目目录。以下 `7890` 只是示例，替换为自己的端口：

```dotenv
HTTPS_PROXY=http://127.0.0.1:7890
HTTP_PROXY=http://127.0.0.1:7890
```

完全退出并重新启动 DSH，再发起登录。使用期间保持代理在线。启动环境中的同名变量优先于该文件。不要填 SOCKS 端口、PAC 地址或登录回调端口 `1455`；本机回调默认直连。

独立社区插件，非 OpenAI 或 DeepSeek 官方产品。

[排错与开发](docs/GUIDE.md#中文) · [隐私与漏洞报告](SECURITY.md#中文) · [MIT 许可](LICENSE)
