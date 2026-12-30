import { channel } from 'node:diagnostics_channel'
import { createSplitProxy, resolveConfig } from './server.mjs'

export function apply(ctx) {
  let config
  try {
    config = resolveConfig()
  } catch {
    ctx.logger.error('openai-route-proxy: invalid configuration; check listener, upstream and allowed hosts')
    return
  }

  const log = message => { ctx.logger.info(`openai-route-proxy: ${message}`) }
  const server = createSplitProxy({
    upstream: config.upstream,
    allowedHosts: config.allowedHosts,
    debug: config.debug,
    log,
  })
  let disposed = false

  ctx.effect(() => {
    const diagnostics = channel('dsh-openai-siwc.router.v1')
    function describeRoute(query) {
      if (disposed || !server.listening || !config.allowedHosts.has('api.openai.com')) return
      // Messages are in-process only. Never publish any proxy configuration over HTTP.
      try {
        if (query?.port === config.port) {
          query.upstream = { host: config.upstream.host, port: config.upstream.port }
        }
      } catch { /* An invalid or frozen query is not a Host error. */ }
    }
    server.on('error', error => {
      if (disposed) return
      if (error.code === 'EADDRINUSE') {
        ctx.logger.warn('openai-route-proxy: listener address in use; check for another local proxy')
        return
      }
      ctx.logger.error('openai-route-proxy: listener failed')
    })
    server.once('listening', () => {
      if (disposed) {
        server.shutdown()
        return
      }
      diagnostics.subscribe(describeRoute)
      ctx.logger.info('openai-route-proxy: listening on loopback')
    })
    server.listen(config.port, '127.0.0.1')
    return () => {
      disposed = true
      diagnostics.unsubscribe(describeRoute)
      if (server.listening) server.shutdown()
    }
  }, 'openai-route-proxy: local loopback listener')
}
