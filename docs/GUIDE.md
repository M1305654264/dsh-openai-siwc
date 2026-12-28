# 登录排错与开发 / Troubleshooting and development

[中文](#中文) · [English](#english) · [README](../README.md) · [安全 / Security](../SECURITY.md)

## 中文

### 配置冲突

插件不会覆盖已有的 OpenAI API Key 或 OAuth 授权。若要更换，请先确认现有凭据的用途，安全备份后在提供商设置中处理。已有 ChatGPT 授权可通过 **删除本地授权** 移除。检查 `OPENAI_API_KEY`，避免后续请求意外改用 API 计费。

`openai` 路由仅支持 `openai-responses` 和官方 `https://api.openai.com/v1`，不能设置 `apiKeyEnv` 或覆盖 `Authorization`。插件会拒绝不兼容的路由，不会改写它。若还没有该提供商，可在登录后添加；需要当前配置允许编辑 `llm-pi-ai`。

### 按提示排查

| 现象 | 下一步 |
| --- | --- |
| 浏览器已授权，页面仍在等待 | 确认没有其他登录流程占用 `127.0.0.1:1455/auth/callback`。若插件仍在等待，可在插件内手动提交最终跳转地址。登录已结束则重新发起。 |
| `invalid_grant` | 插件在换码前保存颁发的 `client_id`，首次失败后会自动发起一次新授权。打开新链接再次确认，不要重复提交旧地址。 |
| 缺少 `chatgpt.tokens.use.direct` | 当前授权没有套餐用量权限，插件不会保存这份授权。确认账号及工作空间支持该权限后重新登录。 |
| `3p_login_workspace_scope_denied` 或切换账号 | 如有本地 ChatGPT 授权，先删除，再点 **重置应用注册** 并重新登录。重置会取消等待中的登录，仅清除注册记录，保留安装 ID 和 API Key。 |
| 已登录但模型不可用 | 确认已添加提供商并手动选中模型。**刷新状态** 只重读本地状态，不测试推理或查询额度。检查账号权限与当期用量。 |
| 浏览器成功但换码报 403 | 浏览器和 DSH Host 各自联网。检查 Host 网络及 OpenAI 服务地区要求。若报 `unsupported_country_region_territory`，请确认所在地受支持。 |

DSH Host 从启动环境或 `$DSH_HOME/.env` 读取代理设置。`HTTP_PROXY`、`HTTPS_PROXY` 是进程级设置，也会影响其他请求。使用 HTTP(S) 代理时，可设 `NO_PROXY=127.0.0.1,localhost,::1` 保留本地回调。不要依赖浏览器代理、SOCKS 或 PAC。修改后完全退出并重启 DSH，再发起新登录。

### 开发

`client.js` 提供设置页，`index.js` 管理登录状态、凭据和提供商配置，`oauth.js` 处理注册、浏览器回调与换码。提交改动前运行下方[离线检查](#tests)。测试使用模拟授权，不会验证真实套餐或发起模型请求。

## English

### Configuration conflicts

The plugin won’t overwrite an existing OpenAI API key or OAuth grant. Before switching, check what depends on the credential, back it up securely and manage it in provider settings. Use **Delete local grant** for a saved ChatGPT grant. Check `OPENAI_API_KEY` to avoid unexpected API billing afterwards.

The `openai` route requires `openai-responses` and the official `https://api.openai.com/v1` endpoint, without `apiKeyEnv` or an `Authorization` override. The plugin rejects incompatible routes instead of rewriting them. Adding a missing provider after sign-in requires permission to edit the existing `llm-pi-ai` configuration.

### Diagnose by symptom

| Symptom | Next step |
| --- | --- |
| Browser approved, settings still waiting | Check for another sign-in using `127.0.0.1:1455/auth/callback`. Submit the final redirect URL only in the active plugin prompt. Start over if the attempt has ended. |
| `invalid_grant` | The plugin saves the issued `client_id` before exchanging the code and starts one fresh authorization on the first failure. Approve the new link, never reuse the old URL. |
| Missing `chatgpt.tokens.use.direct` | The grant lacks plan usage permission and won’t be saved. Confirm account and workspace eligibility, then sign in again. |
| `3p_login_workspace_scope_denied` or switching accounts | Delete any local ChatGPT grant, select **Reset app registration**, then sign in again. Reset cancels pending sign-in and clears only the registration, keeping the installation ID and API keys. |
| Signed in but model unavailable | Confirm that you added the provider and selected a model. **Refresh status** only rereads local state; it doesn’t test inference or check usage. Check account access and usage limits. |
| Browser succeeds but exchange returns 403 | The browser and DSH Host connect separately. Check Host connectivity and OpenAI availability in your region, especially for `unsupported_country_region_territory`. |

DSH Host reads proxy settings at launch from its environment or `$DSH_HOME/.env`. `HTTP_PROXY` and `HTTPS_PROXY` affect the whole process, including unrelated requests. For an HTTP(S) proxy, use `NO_PROXY=127.0.0.1,localhost,::1` to keep callbacks local. Don’t rely on browser settings, SOCKS or PAC. Fully quit and restart DSH after changes, then start a fresh sign-in.

### Development

`client.js` provides the settings UI, `index.js` manages sign-in state, credentials and provider configuration, and `oauth.js` handles registration, callbacks and code exchange. Run the offline checks below before contributing. Mock authorization does not verify a live subscription or call a model.

## Tests

`DSH_INSTALL_DIR` 必须指向已安装的 `@deepseek-ai/dsh` 包目录，供测试加载器解析依赖。若依赖位于普通文件系统中，运行：

Set `DSH_INSTALL_DIR` to the installed `@deepseek-ai/dsh` package directory for peer resolution. For an unpacked installation, run:

```sh
npm run check
npm test
```

桌面版的依赖若位于 `app.asar`，请在已设置 DSH 环境变量的独立 PowerShell 窗口中使用内置运行时：

For Desktop dependencies inside `app.asar`, use the bundled runtime in a dedicated PowerShell session with the DSH environment variables set:

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
foreach ($file in 'index.js', 'oauth.js', 'client.js') {
  & $env:DSH_NODE_EXECUTABLE --check $file | Out-Host
  if ($LASTEXITCODE) { throw "Syntax check failed: $file" }
}
& $env:DSH_NODE_EXECUTABLE --experimental-loader ./tests/loader.mjs tests/run.mjs | Out-Host
```
