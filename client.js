window.__ModuleLoader__.load({
  id: '@local/dsh-openai-siwc',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React
    const NS = 'openai-siwc'

    const zh = {
      title: 'ChatGPT 登录',
      intro: '通过 OpenAI 官方 Sign in with ChatGPT，把授权凭据保存到 DSH 现有的 OpenAI 提供商。模型请求仍由 DSH 自己发送。',
      eligibility: '需要支持套餐用量的 ChatGPT 账号。身份登录成功不代表套餐或 GPT‑6.3 一定可用，最终以账号权限为准。',
      connected: '已保存 ChatGPT 授权',
      disconnected: '尚未登录',
      waiting: '登录进行中',
      success: '登录完成',
      cancelled: '已取消登录',
      error: '登录失败',
      signIn: '使用 ChatGPT 登录',
      cancel: '取消登录',
      signOut: '删除本地授权',
      refresh: '刷新状态',
      refreshing: '正在刷新…',
      openPage: '打开 ChatGPT 登录页',
      openHint: '请在浏览器中登录并允许此开源应用使用你的套餐。浏览器回到本机后，本页会自动更新。',
      promptSubmit: '继续登录',
      promptHint: '如果浏览器没有自动返回，请把最终跳转地址完整粘贴到这里。',
      addProvider: '添加 OpenAI 提供商',
      providerTitle: 'OpenAI 提供商',
      providerReady: 'OpenAI 提供商已启用',
      providerHint: '登录成功后，可点击下方按钮把 OpenAI 添加到现有提供商（API 密钥可留空），再在模型选择器中选择模型。此操作不会更改当前模型。',
      routeAdded: '已添加 OpenAI 提供商；请在模型选择器中选择所需模型。',
      signOutHint: '只删除本机 DSH 中的授权记录，不会吊销 OpenAI 服务端授权，也不会删除其他 API Key。若环境变量里有 OPENAI_API_KEY，后续请求可能改用该密钥计费。',
      signOutConfirm: '确定删除本机保存的 ChatGPT 授权吗？',
      confirmDelete: '确认删除',
      keepGrant: '保留授权',
      scope: '网络目的地仅限 OpenAI 官方登录和 API 域名；无 Codex、无自动更新、无其他订阅线路。长期 access/refresh token 只写入 DSH 凭据库，不进入本页；手动回调 URL 仅用于本次授权，提交、取消或结束后立即清空。',
      credentialConflict: '检测到已有的 OpenAI API Key 或其他凭据。插件不会覆盖或删除它；请先备份并在提供商设置中处理。',
      regionBlocked: 'OpenAI 拒绝换取令牌：DSH 后台的请求来自不受支持的国家或地区。浏览器使用代理不代表 DSH 后台也使用代理；DSH 代理是进程级设置，只读取启动环境或 DSH_HOME/.env 中的 HTTP(S) 代理（不支持 SOCKS/PAC）。请设置 HTTPS_PROXY/HTTP_PROXY，并让代理客户端按规则只将 OpenAI 域名走上游；完全退出并重启 DSH 后重新登录。',
      invalidGrant: 'OpenAI 拒绝了授权码交换（invalid_grant）。这通常表示授权码已被使用或过期。插件会保存颁发的客户端 ID，并自动重新发起一次授权；请按页面新出现的登录链接完成新的授权，不要复用旧的回调地址。',
      planScopeMissing: 'OpenAI 返回的有效授权中没有 chatgpt.tokens.use.direct 权限，因此 ChatGPT 套餐用量不可用。该权限通常需要符合资格的 Plus/Pro 等账号；插件不会保存这份不含套餐权限的授权。',
      resetRegistrationTitle: '切换账号或工作空间',
      resetRegistration: '重置应用注册',
      resetRegistrationHint: '如果登录页提示“此账户无法访问此应用”或“此应用仅对其工作空间成员可用（3p_login_workspace_scope_denied）”，或你在升级 Plus 后切换了 ChatGPT 账号/工作空间，请重置插件保存的 OAuth 应用注册，然后用有 Plus 的账号和工作空间重新登录。如果 DSH 正在等待一次登录，重置会自动取消这次等待。重置只删除本机保存的 OpenAI OAuth 应用注册（client_id），不会删除 ChatGPT 授权、API Key 或安装 ID。',
      resetRegistrationConfirm: '要删除本机保存的 OpenAI OAuth 应用注册并重新注册吗？如果当前正在等待登录，也会先取消该登录。ChatGPT 授权和 API Key 不会被删除。',
      confirmReset: '确认重置',
      keepRegistration: '暂不重置',
      loading: '正在读取状态…',
      retry: '重试',
    }
    const en = {
      title: 'ChatGPT sign-in',
      intro: 'Use OpenAI’s official Sign in with ChatGPT to store a grant for DSH’s existing OpenAI provider. DSH still owns every model request.',
      eligibility: 'You need a ChatGPT account eligible for plan usage. Signing in does not guarantee access to a plan or GPT‑6.3; your account’s entitlements decide that.',
      connected: 'ChatGPT grant saved',
      disconnected: 'Not signed in',
      waiting: 'Sign-in in progress',
      success: 'Signed in',
      cancelled: 'Sign-in cancelled',
      error: 'Sign-in failed',
      signIn: 'Sign in with ChatGPT',
      cancel: 'Cancel sign-in',
      signOut: 'Delete local grant',
      refresh: 'Refresh status',
      refreshing: 'Refreshing…',
      openPage: 'Open ChatGPT sign-in page',
      openHint: 'Sign in in your browser and allow this open-source app to use your plan. This page updates when the browser returns.',
      promptSubmit: 'Continue sign-in',
      promptHint: 'If the browser did not return automatically, paste the complete final redirect URL here.',
      addProvider: 'Add OpenAI provider',
      providerTitle: 'OpenAI provider',
      providerReady: 'OpenAI provider is active',
      providerHint: 'After signing in, use the button below to add OpenAI to the existing providers (leave its API key blank), then choose a model. This does not change the current model.',
      routeAdded: 'OpenAI provider added. Choose your model in the model selector.',
      signOutHint: 'Deletes only the grant in this machine’s DSH credential store. It does not revoke access at OpenAI or remove other API keys. If OPENAI_API_KEY exists in the environment, later requests may use that key instead.',
      signOutConfirm: 'Delete the ChatGPT grant saved on this machine?',
      confirmDelete: 'Delete grant',
      keepGrant: 'Keep grant',
      scope: 'Network access is limited to OpenAI’s official sign-in and API domains. No Codex, auto-updates, or other subscription lines. Long-lived access/refresh tokens go only to the DSH credential store, never this page. A manual redirect URL is used only for this sign-in and is cleared on submit, cancellation, or completion.',
      credentialConflict: 'An OpenAI API key or another credential already exists. This plugin will not overwrite or delete it; back it up and handle it in provider settings first.',
      regionBlocked: 'OpenAI refused the token exchange because the DSH Host request came from an unsupported country or region. A browser proxy does not cover the DSH Host. DSH proxy settings are process-wide and are read only from its launch environment or DSH_HOME/.env (HTTP/HTTPS proxies only; SOCKS and PAC are not supported). Set HTTPS_PROXY/HTTP_PROXY and configure your proxy client to route only OpenAI domains upstream; fully quit and restart DSH, then sign in again.',
      invalidGrant: 'OpenAI refused the authorization-code exchange (invalid_grant). The code may have been used already or expired. The plugin saves the issued client ID and automatically starts one fresh authorization; complete the new sign-in link on this page and do not reuse an old callback URL.',
      planScopeMissing: 'The valid OAuth result from OpenAI does not include the chatgpt.tokens.use.direct permission, so ChatGPT plan usage is unavailable. That permission generally requires an eligible Plus/Pro account; this plugin does not save a grant without plan permission.',
      resetRegistrationTitle: 'Switch account or workspace',
      resetRegistration: 'Reset app registration',
      resetRegistrationHint: 'If the sign-in page says “This account cannot access this app” or “This app is only available to members of its workspace (3p_login_workspace_scope_denied)”, or you switched ChatGPT account or workspace after upgrading to Plus, reset the plugin’s saved OAuth app registration. Then sign in again with the account and workspace that has Plus. If DSH is waiting for a login, reset automatically cancels that wait. This removes only this machine’s OpenAI OAuth app registration (client_id); it does not delete ChatGPT grants, API keys, or the installation ID.',
      resetRegistrationConfirm: 'Delete this machine’s OpenAI OAuth app registration and register again? If a login is currently waiting, it will be cancelled first. ChatGPT grants and API keys will not be deleted.',
      confirmReset: 'Reset registration',
      keepRegistration: 'Keep registration',
      loading: 'Reading status…',
      retry: 'Retry',
    }

    const CSS = `
      .osi-page { max-width: 680px; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.6; }
      .osi-page h2 { margin: 0 0 12px; font-size: 18px; font-weight: 600; }
      .osi-page h3 { margin: 22px 0 8px; font-size: 14px; font-weight: 600; }
      .osi-page p { margin: 8px 0; color: var(--dsw-alias-label-secondary); }
      .osi-card { margin-top: 14px; padding: 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
      .osi-status { display: flex; align-items: center; gap: 8px; margin: 12px 0; font-weight: 500; }
      .osi-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
      .osi-dot.ok { background: var(--dsw-alias-state-success-primary); }
      .osi-dot.warn { background: var(--dsw-alias-state-warn-primary); }
      .osi-dot.error { background: var(--dsw-alias-state-error-primary); }
      .osi-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
      .osi-button { min-height: 32px; padding: 5px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); cursor: pointer; font: inherit; }
      .osi-button:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); }
      .osi-button:focus-visible, .osi-input:focus-visible, .osi-link:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .osi-button:disabled { opacity: .55; cursor: default; }
      .osi-button.primary { background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); border-color: transparent; }
      .osi-link { display: inline-block; margin-top: 10px; color: var(--dsw-alias-brand-primary); }
      .osi-form { display: flex; gap: 8px; margin-top: 10px; }
      .osi-input { flex: 1; min-width: 0; padding: 7px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; }
      .osi-notice { margin-top: 12px; padding: 10px 12px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); white-space: pre-wrap; overflow-wrap: anywhere; }
      .osi-error { color: var(--dsw-alias-state-error-primary); }
      .osi-small { font-size: 12px; }
      @media (max-width: 520px) { .osi-form { flex-direction: column; } .osi-button { min-height: 36px; } }
    `

    const REGION_BLOCKED = /unsupported_country_region_territory|Country,\s*region,\s*or territory not supported/i
    const INVALID_GRANT = /invalid_grant/i
    const PLAN_SCOPE_MISSING = /did not include chatgpt\.tokens\.use\.direct/i

    async function api(path, options = {}) {
      const response = await fetch(`/api/dsh-openai-siwc/${path}`, {
        credentials: 'same-origin',
        ...options,
        headers: {
          ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
          ...options.headers,
        },
      })
      const body = await response.json().catch(() => undefined)
      if (!response.ok || body?.ok === false) {
        throw new Error(body?.error?.message ?? `Request failed (${response.status})`)
      }
      return body?.value ?? body
    }

    function phaseText(status, t) {
      if (status.inFlight) return t('waiting')
      switch (status.login?.phase) {
        case 'success': return t('success')
        case 'cancelled': return t('cancelled')
        case 'error': return t('error')
        default: return status.connected ? t('connected') : t('disconnected')
      }
    }

    function SettingsPage({ t }) {
      const [status, setStatus] = useState(undefined)
      const [statusError, setStatusError] = useState('')
      const [actionError, setActionError] = useState('')
      const [busy, setBusy] = useState('')
      const [refreshing, setRefreshing] = useState(false)
      const [answer, setAnswer] = useState('')
      const [confirmingLogout, setConfirmingLogout] = useState(false)
      const [confirmingReset, setConfirmingReset] = useState(false)
      const mounted = useRef(true)
      const pending = useRef(null)
      const prompt = status?.login?.prompt
      const notice = status?.login?.notice
      const connected = status?.connected === true
      const inFlight = status?.inFlight === true
      const routeActive = status?.routeActive === true
      const routeProblem = status?.routeProblem
      const credentialConflict = status?.credentialConflict === true
      const canSignIn = !inFlight && !connected && !credentialConflict && !routeProblem
      const regionBlocked = REGION_BLOCKED.test(status?.login?.error ?? '')
      const invalidGrant = INVALID_GRANT.test(status?.login?.error ?? '')
      const planScopeMissing = PLAN_SCOPE_MISSING.test(status?.login?.error ?? '')
      const hasRegistration = status?.hasRegistration === true
      const canResetRegistration = hasRegistration && !connected && !credentialConflict

      const refresh = () => {
        if (pending.current !== null) return pending.current
        const task = (async () => {
          try {
            const next = await api('status')
            if (mounted.current) {
              setStatus(next)
              setStatusError('')
            }
          } catch (error) {
            if (mounted.current) setStatusError(error instanceof Error ? error.message : String(error))
          } finally {
            pending.current = null
          }
        })()
        pending.current = task
        return task
      }

      const manualRefresh = async () => {
        if (refreshing) return
        setRefreshing(true)
        try {
          await refresh()
        } finally {
          if (mounted.current) setRefreshing(false)
        }
      }

      useEffect(() => {
        mounted.current = true
        void refresh()
        const timer = setInterval(() => { void refresh() }, 1500)
        return () => {
          mounted.current = false
          clearInterval(timer)
        }
      }, [])

      useEffect(() => {
        // Redirect URLs contain a one-time authorization code: never carry a
        // draft into another prompt or a later sign-in attempt.
        setAnswer('')
      }, [prompt?.id, status?.login?.phase])

      const run = async (name, path, input) => {
        setBusy(name)
        setActionError('')
        try {
          await api(path, { method: 'POST', body: JSON.stringify(input ?? {}) })
          if (name === 'answer') setAnswer('')
          await refresh()
          return true
        } catch (error) {
          if (mounted.current) setActionError(error instanceof Error ? error.message : String(error))
          return false
        } finally {
          if (mounted.current) setBusy('')
        }
      }

      return h('section', { className: 'osi-page' },
        h('style', null, CSS),
        h('h2', null, t('title')),
        h('p', null, t('intro')),
        h('p', { className: 'osi-small' }, t('eligibility')),
        h('div', { className: 'osi-card' },
          h('div', { className: 'osi-status', role: 'status' },
            h('span', { className: `osi-dot ${connected ? 'ok' : status?.login?.phase === 'error' ? 'error' : inFlight ? 'warn' : ''}` }),
            h('span', null, status === undefined ? t('loading') : phaseText(status, t)),
          ),
          h('div', { className: 'osi-actions' },
            canSignIn && h('button', {
              type: 'button', className: 'osi-button primary', disabled: busy !== '',
              onClick: () => { void run('login', 'login') },
            }, t('signIn')),
            inFlight && h('button', {
              type: 'button', className: 'osi-button', disabled: busy !== '',
              onClick: () => { void run('cancel', 'cancel') },
            }, t('cancel')),
            h('button', {
              type: 'button', className: 'osi-button', disabled: busy !== '' || refreshing,
              onClick: () => { void manualRefresh() },
            }, refreshing ? t('refreshing') : t('refresh')),
            connected && !inFlight && h('button', {
              type: 'button', className: 'osi-button', disabled: busy !== '',
              onClick: () => { setConfirmingLogout(true) },
            }, t('signOut')),
          ),
          confirmingLogout && connected && h('div', { className: 'osi-notice', role: 'alert' },
            h('div', null, t('signOutConfirm')),
            h('div', { className: 'osi-actions' },
              h('button', {
                type: 'button', className: 'osi-button', disabled: busy !== '',
                onClick: async () => {
                  await run('logout', 'logout')
                  if (mounted.current) setConfirmingLogout(false)
                },
              }, t('confirmDelete')),
              h('button', {
                type: 'button', className: 'osi-button', disabled: busy !== '',
                onClick: () => { setConfirmingLogout(false) },
              }, t('keepGrant')),
            ),
          ),
          notice?.url && h('a', {
            className: 'osi-link', href: notice.url, target: '_blank', rel: 'noreferrer',
          }, t('openPage')),
          notice?.message && h('div', { className: 'osi-notice' }, notice.message),
          notice?.code && h('div', { className: 'osi-notice' }, h('strong', null, notice.code)),
          notice?.url && h('p', { className: 'osi-small' }, t('openHint')),
          prompt && h('form', {
            onSubmit: event => {
              event.preventDefault()
              void run('answer', 'answer', { id: prompt.id, value: answer })
            },
          },
            h('label', { htmlFor: 'osi-answer' }, prompt.message),
            h('div', { className: 'osi-form' },
              h('input', {
                id: 'osi-answer', className: 'osi-input', value: answer,
                type: prompt.kind === 'secret' ? 'password' : 'text',
                placeholder: prompt.placeholder ?? '', autoComplete: 'off',
                onChange: event => setAnswer(event.target.value),
              }),
              h('button', {
                type: 'submit', className: 'osi-button primary',
                disabled: busy !== '' || answer.trim() === '',
              }, t('promptSubmit')),
            ),
            h('p', { className: 'osi-small' }, t('promptHint')),
          ),
          status?.login?.error && h('p', { className: 'osi-error', role: 'alert' }, status.login.error),
          regionBlocked && h('p', { className: 'osi-notice osi-small' }, t('regionBlocked')),
          invalidGrant && h('p', { className: 'osi-notice osi-small' }, t('invalidGrant')),
          planScopeMissing && h('p', { className: 'osi-notice osi-small' }, t('planScopeMissing')),
          routeProblem && h('p', { className: 'osi-error', role: 'alert' }, routeProblem),
          credentialConflict && h('p', { className: 'osi-error', role: 'alert' }, t('credentialConflict')),
          statusError && h('p', { className: 'osi-error', role: 'alert' }, statusError),
          actionError && h('p', { className: 'osi-error', role: 'alert' }, actionError),
        ),
        h('div', { className: 'osi-card' },
          h('h3', null, routeActive ? t('providerReady') : t('providerTitle')),
          h('p', null, routeActive ? t('routeAdded') : t('providerHint')),
          connected && !routeActive && !routeProblem && h('button', {
            type: 'button', className: 'osi-button', disabled: busy !== '' || inFlight,
            onClick: () => { void run('configure', 'configure-openai') },
          }, t('addProvider')),
          connected && h('p', { className: 'osi-small' }, t('signOutHint')),
        ),
        canResetRegistration && h('div', { className: 'osi-card' },
          h('h3', null, t('resetRegistrationTitle')),
          h('p', { className: 'osi-small' }, t('resetRegistrationHint')),
          !confirmingReset
            ? h('div', { className: 'osi-actions' },
              h('button', {
                type: 'button', className: 'osi-button', disabled: busy !== '',
                onClick: () => { setConfirmingReset(true) },
              }, t('resetRegistration')),
            )
            : h('div', { className: 'osi-notice', role: 'alert' },
              h('div', null, t('resetRegistrationConfirm')),
              h('div', { className: 'osi-actions' },
                h('button', {
                  type: 'button', className: 'osi-button', disabled: busy !== '',
                  onClick: async () => {
                    const ok = await run('reset', 'reset-registration')
                    if (ok && mounted.current) setConfirmingReset(false)
                  },
                }, t('confirmReset')),
                h('button', {
                  type: 'button', className: 'osi-button', disabled: busy !== '',
                  onClick: () => { setConfirmingReset(false) },
                }, t('keepRegistration')),
              ),
            ),
        ),
        h('p', { className: 'osi-small' }, t('scope')),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-openai-siwc: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'openai-siwc',
          order: 30,
          label: () => t('title'),
          locale: NS,
          inject: () => ({ t }),
        }, SettingsPage))
      },
    }
  },
})
