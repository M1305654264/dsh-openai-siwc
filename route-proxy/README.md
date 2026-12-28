# OpenAI 分流代理（可选）

简体中文 · [English](README.en.md)

只有在你已有 HTTP 上游代理、且希望其他 DSH 流量直连时才需要安装。它不是网络服务，不提供上游，也不改变浏览器设置。请遵守网络策略和服务地区要求。

1. 启动上游代理，确认它提供无需认证的 HTTP 端口。以下假设为 `7890`。不要把分流器自身当作上游。
2. 在 DSH **插件 → 添加插件** 中选择本目录 `route-proxy`，启用 **OpenAI 分流代理**。已有同名插件不要重复安装。分流器随 DSH 启停，不需再运行独立脚本。
3. 备份原设置，再编辑 `$DSH_HOME/.env`（默认 `~/.dsh/.env`），更新同名项而非重复追加。启动环境中的同名变量优先。

```dotenv
HTTPS_PROXY=http://127.0.0.1:17890
HTTP_PROXY=http://127.0.0.1:17890
DSH_OPENAI_ROUTE_PROXY_UPSTREAM=http://127.0.0.1:7890
```

4. 完全退出并重启 DSH。检查 Host 日志出现 `openai-route-proxy: listening`，再登录并发一条测试消息。如果端口被占用，先确认占用者；可设置 `DSH_OPENAI_ROUTE_PROXY_PORT` 并同步修改上面前两行的端口。

**默认规则：** `DSH_OPENAI_ROUTE_PROXY_HOSTS=auth.openai.com,api.openai.com`，按逗号分隔的完整域名匹配。其余经过分流器的目标直连。检查 `NO_PROXY` 是否把所需域名排除。仅支持 `http://` 上游，不支持 SOCKS、PAC 或带账号密码的代理。其他本机进程也可连接该监听端口。

**排查：** `502` 先查上游连接和端口。TLS 握手前 `ECONNRESET` 表示连接提前断开，不等于额度耗尽。可短时设置 `DSH_OPENAI_ROUTE_PROXY_DEBUG=1` 并重启，核对目标走向；它不记录完整 TLS 过程。日志含主机名和端口，分享前脱敏，排查后移除调试配置并重启。

**停用：** 先恢复原代理变量并重启，再禁用或卸载分流器。否则 DSH 可能继续连接无人监听的端口。

开发测试：在本目录运行 `npm run check` 和 `npm test`。测试只使用本机模拟服务。 [MIT](LICENSE)
