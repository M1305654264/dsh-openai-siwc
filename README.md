# dsh-openai-siwc

为 DeepSeek Harness（DSH）提供 OpenAI 官方 **Sign in with ChatGPT（SIWC，面向开源应用的 ChatGPT 登录）** 支持的小型插件，MIT 许可。

插件只负责登录和授权保存；模型请求仍由 DSH 的 `openai` 提供商负责，不另起一套推理链路。

本项目是独立的社区插件，不是 OpenAI 或 DeepSeek 的官方项目。

## 功能

- 按 OpenAI 官方 SIWC 协议实现首次动态注册、PKCE、颁发 `client_id` 持久化、授权码交换和 `invalid_grant` 恢复；应用名为 `DeepSeek Harness`。登录结果仍由 pi-ai 的 OpenAI 提供商保存并用于刷新。
- 将得到的 OAuth 授权保存到 DSH 自己的凭据库，键为 `llm-pi-ai/openai`，供现有 OpenAI 提供商及其令牌刷新逻辑使用。
- 在 **设置 → ChatGPT 登录** 中提供：浏览器登录、手动粘贴回调 URL、取消登录、刷新状态、本地退出授权、切换账号或工作空间时重置应用注册，以及按需添加 OpenAI 提供商。插件详情页中也会显示同一个设置页。
- 需要时可将 `openai` 加入现有提供商；不会更改当前模型，也不会修改其他提供商。

## 隐私与凭据

- 本仓库不包含任何用户的安装 ID、OAuth 应用注册、访问令牌、刷新令牌或 API Key。
- 安装后才会在 DSH 凭据库中创建 `openai-siwc/installation`、`openai-siwc/registration` 和 `llm-pi-ai/openai`；这些记录不会写入插件目录。
- 插件不包含遥测，也不会把凭据发送给 OpenAI 之外的任何服务。手动回调 URL 可能含一次性授权码，请勿粘贴到 issue、日志或公开聊天中。
- 安全问题的披露方式见 [SECURITY.md](SECURITY.md)。

## 环境要求

- DSH `0.4.0-rc.1`（精确版本）。
- Node.js `>=24.22.3`。
- 具有支持套餐用量的 ChatGPT 账号（通常需要符合资格的 Plus/Pro 等套餐）。没有该权限时，OpenAI 的有效授权可能不包含 `chatgpt.tokens.use.direct`，本插件会拒绝保存，agent 也无法通过该路由调用模型。
- 身份授权成功不代表特定模型可用；最终以账号权限为准。

## 安装

本仓库通过 DSH 的本地插件目录方式安装，不依赖 npm 发布。

1. 克隆或下载本仓库到本机，例如：

   ```sh
   git clone https://github.com/OWNER/dsh-openai-siwc.git dsh-openai-siwc
   ```

   将 `OWNER` 替换为仓库所属的 GitHub 用户名或组织名。

2. 在 DSH 的插件管理中选择添加本地插件目录，指向克隆或下载后的文件夹，并启用该插件。
3. 安装或更新后，如果设置页仍显示旧界面，请刷新 DSH 页面，或重新打开 DSH。

## 使用

1. 打开 **设置 → ChatGPT 登录**；也可以从 **插件** 页打开本插件详情，使用其中的同一设置页。
2. 点击 **使用 ChatGPT 登录**，然后点击 **打开 ChatGPT 登录页**。
3. 在浏览器中登录，并允许此开源应用使用你的套餐。
4. 如果浏览器没有自动返回本机，请把最终跳转地址完整粘贴到页面输入框，再点击 **继续登录**。
5. 授权保存成功后，如页面显示 **添加 OpenAI 提供商**，点击它即可将 `openai` 加入现有提供商；随后在 DSH 常规的模型选择器中选择所需模型。

首次注册时，如果 OpenAI 返回 `invalid_grant`，插件会保存回调颁发的 `client_id`，并自动生成新的登录链接，要求你再完成一次授权。看到页面提示需要新的授权步骤时，请打开新出现的链接继续；旧回调 URL 已失效，不要复用。

“刷新状态”只重新读取当前状态；如果状态没有变化，页面不会发生其他改变。添加提供商操作不会改变当前已选模型。

## 安全约束

- OpenAI 路由必须使用 `openai-responses`，且不能配置 `apiKeyEnv` 或 `Authorization` 覆盖。
- 为保护令牌，只允许登录到官方 `https://api.openai.com/v1`。如果现有 OpenAI 路由使用自定义端点或密钥引用，登录会被阻止并显示原因；插件不会静默修复该路由。
- 登录不会覆盖已有 OpenAI 凭据。如果已经存在 API Key 或 OAuth 授权，插件会拒绝开始登录。请先自行备份并显式移除旧凭据，再重新登录。
- 本插件不会删除 API Key。退出操作只会删除本机 DSH 中的 ChatGPT 授权；如果检测到的是 API Key，则拒绝删除，请到提供商设置中处理。
- 手动回调 URL 含有一次性授权码。页面会在输入提示变化、取消、登录成功或失败时清空该草稿；长期 access/refresh token 不会进入设置页。后台轮询不会清除操作错误提示。
- **删除本地授权** 不会吊销 OpenAI 服务端的授权。如果环境中存在 `OPENAI_API_KEY`，退出后后续请求可能改用该密钥计费，请在发起请求前确认环境变量。

## 网络与代理（登录失败时）

OpenAI 登录分为两步：浏览器打开授权页并完成授权；随后由 DSH Host 的后台 Node 进程向 OpenAI 换取令牌。只给浏览器配置代理时，DSH Host 仍可能直连，从而出现授权页显示成功、但插件页面显示失败的情况。常见错误为：

`OpenAI OAuth token request failed (403): {"error":{"code":"unsupported_country_region_territory", ...}}`

DSH 的代理支持只读取启动器快照，不读取 Windows/macOS 系统代理或 PAC。它接受 `http_proxy`、`https_proxy`、`all_proxy`、`no_proxy` 环境变量，以及 `$DSH_HOME/.env`；且只支持 `http://`/`https://` 代理，SOCKS 与 PAC 会被忽略。

需要特别注意的是：**DSH 的代理变量是进程级的，没有“只有 OpenAI 走代理”的白名单。** 设置 `HTTPS_PROXY` 后，DSH 的其他 HTTPS 请求也会先发往该本地代理端口。若只希望必要流量走上游代理，应让代理客户端使用**规则模式**，仅把 `auth.openai.com`、`api.openai.com` 及实际需要的 OpenAI 域名路由到出站节点，其余域名设为 DIRECT；不要使用全局模式。`NO_PROXY` 只能排除特定域名，无法实现白名单。若代理客户端不能按域名分流，DSH 自带的全局代理就无法满足“仅必要请求走上游代理”，需要额外的本地选择性转发器。

如果你的代理客户端不能按域名分流，又只希望 OpenAI 流量经过代理，可以在 DSH 之外使用一个自行审计过的本地选择性转发器，并把 DSH 的进程级代理指向该转发器。此类转发器不属于本仓库，请自行确认其来源和行为。

在代理客户端已按域名分流的前提下，可在 `$DSH_HOME/.env` 中写入（端口替换为你的 HTTP 或 mixed 代理端口）：

```dotenv
HTTPS_PROXY=http://127.0.0.1:7890
HTTP_PROXY=http://127.0.0.1:7890
NO_PROXY=127.0.0.1,localhost,::1
```

修改后必须**完全退出并重启 DSH**，只刷新页面或关闭窗口通常不够。请确保 `auth.openai.com` 和 `api.openai.com` 都经由符合 OpenAI 地区要求的出口访问；如果代理客户端只提供 SOCKS，或出口本身位于不受支持的地区，错误可能继续出现。请遵守 OpenAI 的服务条款和地区可用性限制；本插件不会绕过这些限制。

如果自动恢复后令牌交换仍然失败，或当前登录因报错而结束，请重新点击 **使用 ChatGPT 登录** 发起新的授权，不要复用旧的回调地址。

## 认证错误

- **`invalid_grant`**：OpenAI 拒绝授权码交换。官方 SIWC 恢复流程要求丢弃该授权码，并用本次回调颁发的 `client_id` 重新发起授权。插件会在交换前把该 `client_id` 保存到 DSH 凭据库的 `openai-siwc/registration` 记录中，并自动执行一次重新授权。首次注册时可能需要你在浏览器中完成两次授权，这一点由 OpenAI 的注册流程决定。
- **缺少 `chatgpt.tokens.use.direct`**：OpenAI 的授权交换成功，但账号没有 ChatGPT 套餐用量权限。插件会拒绝保存这份授权。请使用符合资格的账号；升级套餐后重新登录。没有该权限时，本插件无法提供可供 agent 使用的 ChatGPT 模型 API，也不应把身份登录成功理解为模型调用可用。
- **`3p_login_workspace_scope_denied`（“此应用仅对其工作空间成员可用”）**：本机的 OAuth 应用注册绑定的是注册时选定的 ChatGPT 账号/工作空间；升级到 Plus 后如果账号或工作空间改变，继续复用旧 `client_id` 会被 OpenAI 拒绝。点击 **重置应用注册** 并确认即可，如果 DSH 正在等待一次登录，重置会自动取消这次等待；随后用有 Plus 权限的账号和工作空间重新登录。重置只删除 `openai-siwc/registration`，保留安装 ID、现有 ChatGPT 授权和 API Key；如果已有 ChatGPT 授权，Host 会拒绝重置，需要先退出该本地授权。
- 退出登录只删除 OpenAI 授权记录，不删除 `openai-siwc/registration`；后续登录继续复用已注册的 `client_id`。要切换 ChatGPT 账号或工作空间，请使用 **重置应用注册**，它会要求下一次登录重新注册应用。

## 已知限制

- SIWC 回调监听在 `127.0.0.1:1455/auth/callback`。如果 Codex 或其他尚未完成的登录占用了该端口，登录会因端口冲突失败。
- OpenAI OAuth 登录步骤由本插件实现，因为 pi-ai 1.11.0 的登录流程既不会在首次交换失败前保存颁发的 `client_id`，也不会在 `invalid_grant` 后按官方流程重新授权。令牌刷新与 DSH 的 OpenAI 提供商仍使用 pi-ai 的刷新逻辑。
- 插件会校验 OAuth `state`、回调路径、手动粘贴回调的源、颁发的 `client_id` 绑定，并使用 PKCE（S256）提交交换。插件只检查 ID token 是否存在，不验证 ID token 的签名、issuer、audience 或 nonce；本插件不额外添加身份声明，也不使用 ID token 显示账号信息，且不保存 ID token。
- 刷新令牌由 DSH/pi-ai 现有的凭据存储路径保存和轮换，本插件不实现第二套刷新逻辑。
- 本插件不吊销服务端授权，也无法代替有资格的账号验证付费套餐或模型推理是否可用。

## 开发与测试

运行时不下载额外依赖；DSH 提供的库声明为 peerDependencies。离线测试只使用本地假实现，不会启动 OAuth，也不会调用模型。

```sh
npm run check
npm test
```

测试加载器会从当前 DSH 安装目录解析 peer 依赖。`DSH_INSTALL_DIR` 必须指向已安装的 `@deepseek-ai/dsh` 包目录。

测试覆盖：安装 UUID 稳定性、DSH 实际 Loader 条目结构下的配置查找、颁发的 `client_id` 在换码前持久化、`invalid_grant` 后的重新授权、后续登录复用 `client_id`、手动回调、并行登录保护、取消与竞态、退出授权、重置应用注册时取消等待中的登录并保留安装 ID、重置与已有 ChatGPT 授权的互斥、配置保留与幂等、端点和协议安全检查、已有凭据防覆盖，以及 Host 路由的注册和清理。

## 许可

MIT。参见 [LICENSE](LICENSE)。

欢迎提交 issue 和 pull request。提交前请运行 [开发与测试](#开发与测试) 中的检查，并确保 issue 或提交内容不包含任何凭据或回调地址。
