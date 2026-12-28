# OpenAI 分流代理（可选）

简体中文 · [English](README.en.md)

只有在你已有 HTTP 上游代理、且希望其他 DSH 流量直连时才需要安装。它不是网络服务，不提供上游，也不改变浏览器设置。请遵守网络策略和服务地区要求。

> **启动失败修复：** 旧版示例有误。DSH `0.4.0-rc.1` 会拒绝在 `.env` 中声明 `DSH_` 开头的变量。请先删除或注释所有 `DSH_OPENAI_ROUTE_PROXY_` 开头的行，包括上游地址和调试开关。改成 `0` 或 `false` 仍会阻止启动。无需删除其他配置或重装插件。

## 默认端口：四步启用

1. 启动上游代理，确认它提供无需认证的 HTTP 端口。以下假设为 `7890`。不要把分流器自身当作上游。
2. 在 DSH **插件 → 添加插件** 中选择本目录 `route-proxy`，启用 **OpenAI 分流代理**。已有同名插件不要重复安装。分流器随 DSH 启停，不需再运行独立脚本。
3. 备份并编辑用户级 `$DSH_HOME/.env`（默认 `~/.dsh/.env`，Windows 通常为 `%USERPROFILE%\.dsh\.env`），不要写进项目目录。只更新下面两项，不要覆盖其他设置。上游默认是 `127.0.0.1:7890`，无需填写。启动环境中的同名变量优先。

```dotenv
HTTPS_PROXY=http://127.0.0.1:17890
HTTP_PROXY=http://127.0.0.1:17890
```

4. 完全退出并重启 DSH。检查 Host 日志出现 `openai-route-proxy: listening`，再登录并发一条测试消息。如果端口被占用，先确认占用者。如果上游不是 `7890`，按下节指定上游后再启动。

## 自定义端口与调试（仅限启动环境）

以下是 **PowerShell 命令，不是 `.env` 内容**。例如，上游实际端口为 `8080` 时，先完全退出 DSH，在新开的 PowerShell 窗口运行下面两行。按实际情况替换端口和程序路径。仅本次启动继承设置；关闭窗口后从原快捷方式启动将恢复默认值。

```powershell
$env:DSH_OPENAI_ROUTE_PROXY_UPSTREAM = 'http://127.0.0.1:8080'
& '替换为你的 DSH 可执行文件完整路径.exe'
```

同样只可在启动环境设置：`DSH_OPENAI_ROUTE_PROXY_PORT` 修改本地监听端口（须同步更新两项代理地址）；`DSH_OPENAI_ROUTE_PROXY_HOSTS` 按逗号分隔的完整域名匹配，默认为 `auth.openai.com,api.openai.com`。其余经过分流器的目标直连。检查 `NO_PROXY` 是否排除了所需域名。上游仅支持无认证的 `http://` 代理。其他本机进程也可连接监听端口。

**排查：** `502` 先查上游和端口。TLS 握手前 `ECONNRESET` 并非额度提示。先对照上游日志和故障转移时间。若需查看分流方向，可在同一 PowerShell 窗口启动 DSH 前执行 `$env:DSH_OPENAI_ROUTE_PROXY_DEBUG = '1'`，不要写入任何 `.env`。日志不包含完整 TLS 过程，分享前请遮盖主机名和端口。

**停用：** 先恢复原代理变量并重启，再禁用或卸载分流器。否则 DSH 可能继续连接无人监听的端口。

开发测试：在本目录运行 `npm run check` 和 `npm test`。测试只使用本机模拟服务。 [MIT](LICENSE)
