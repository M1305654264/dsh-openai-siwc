import { createSplitProxy, resolveConfig } from './server.mjs'

export function apply(ctx) {
  let config
  try {
    config = resolveConfig()
  } catch (error) {
    ctx.logger.error(`openai-route-proxy: ${error instanceof Error ? error.message : String(error)}`)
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
    server.on('error', error => {
      if (disposed) return
      if (error.code === 'EADDRINUSE') {
        ctx.logger.warn(
          `openai-route-proxy: 127.0.0.1:${config.port} is already in use; another local proxy may already be serving it`,
        )
        return
      }
      ctx.logger.error(`openai-route-proxy: ${error.message}`)
    })
    server.once('listening', () => {
      if (disposed) {
        server.close()
        return
      }
      ctx.logger.info(
        `openai-route-proxy: listening on http://127.0.0.1:${config.port}; upstream ${config.upstream.host}:${config.upstream.port};`
        + ` upstream hosts: ${[...config.allowedHosts].join(', ')}`,
      )
    })
    server.listen(config.port, '127.0.0.1')
    return () => {
      disposed = true
      if (server.listening) {
        server.closeAllConnections?.()
        server.close()
      }
    }
  }, 'openai-route-proxy: local loopback listener')
}
