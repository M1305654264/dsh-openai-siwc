# 安全政策 / Security policy

[中文](#中文) · [English](#english) · [README](README.md)

## 中文

### 私下报告漏洞

请优先使用本仓库 **Security** 页的私密漏洞报告功能。如果该功能未开启，可以在公开 issue 中只询问私密联系方式，不要描述漏洞。私下报告请附插件版本或提交号、DSH 版本、影响、使用测试账号与虚构数据的复现步骤，以及可选的修复建议。

不要在报告、截图、日志、提交或讨论中附上真实令牌、授权码、完整回调地址、OAuth 客户端 ID、安装 ID、个人信息、凭据库、`.env` 或 `$DSH_HOME` 内容。适用范围仅限本仓库代码；DSH、pi-ai、OpenAI 或代理服务的问题请联系对应维护者。

### 本地数据与信任边界

可选分流器仅监听本机回环地址，但其他本机进程也能使用它。它按域名决定走上游还是直连，不是防火墙。HTTPS 使用 CONNECT 隧道，不解密 TLS；普通 HTTP 不加密。v0.2.0 分流器调试日志省略地址和原始错误。诊断仅手动触发，导出内容限于版本、轮次、路径类别、耗时和结果，不含账号、主机名、端口或请求正文。不要公开完整 Host 日志。

插件没有遥测。安装标识、应用注册和 OpenAI 授权分别存入 DSH 凭据库的 `openai-siwc/installation`、`openai-siwc/registration`、`llm-pi-ai/openai`，不写入插件目录。设置页不接收长期访问令牌或刷新令牌。删除本地授权不等于撤销 OpenAI 服务端授权。

登录使用 PKCE（S256），检查 `state`、回调路径、手动回调来源和客户端 ID 绑定。插件只要求返回 ID token，不保存它，也不校验其签名、签发方、受众或 nonce。请勿将插件状态作为用户身份凭证。

## English

### Local data and trust boundaries

The optional router binds to loopback, but other local processes can use it. Its host list selects routes, not access permissions. HTTPS uses CONNECT without TLS interception; plain HTTP is unencrypted. Router v0.2.0 debug logs omit addresses and raw errors. Diagnostics are manual. Reports contain version, rounds, route types, timings and outcomes, not account data, hostnames, ports or request bodies. Never publish full Host logs.

The plugin has no telemetry. DSH stores the installation ID, app registration and OpenAI grant under `openai-siwc/installation`, `openai-siwc/registration` and `llm-pi-ai/openai` respectively, outside the plugin directory. The settings page never receives long-lived access or refresh tokens. Deleting a local grant does not revoke access at OpenAI.

Sign-in uses PKCE (S256) and checks `state`, the callback path, the manual redirect origin and client ID binding. The plugin requires an ID token but does not store it or verify its signature, issuer, audience or nonce. Do not use plugin status as proof of identity.

### Reporting a vulnerability

Please do not open a public issue for a vulnerability or include live credentials in any issue, pull request, discussion, or commit.

Use GitHub's private vulnerability reporting in the repository's **Security** tab when it is available. Otherwise, open a minimal public issue asking for a private contact channel without describing the vulnerability or including any sensitive details.

When reporting privately, include:

- the affected plugin version or commit and your DeepSeek Harness version;
- the impact and reproduction steps, using dummy tokens and test accounts;
- a suggested fix if you have one.

Never include:

- access tokens, refresh tokens, ID tokens, authorization codes, or full callback URLs;
- the contents of a DSH credential store, `.env` file, or `$DSH_HOME`;
- issued OAuth client IDs, installation IDs, or other users' personal information.

### Scope

This policy covers the plugin code in this repository. Report vulnerabilities in DeepSeek Harness, pi-ai, OpenAI services, or third-party proxies to their respective maintainers.
