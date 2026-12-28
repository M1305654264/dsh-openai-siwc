import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { createRequire } from 'node:module'

const installDir = process.env.DSH_INSTALL_DIR
if (installDir === undefined) throw new Error('DSH_INSTALL_DIR is required for peer resolution in tests')
const modulesRoot = path.dirname(path.dirname(installDir))
const anchor = pathToFileURL(path.join(installDir, 'src', 'index.ts')).href
const require = createRequire(anchor)

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@earendil-works/pi-ai/')) {
    const subpath = specifier.slice('@earendil-works/pi-ai/'.length)
    const file = subpath === '' ? 'index.js' : `${subpath}.js`
    return {
      url: pathToFileURL(path.join(modulesRoot, '@earendil-works', 'pi-ai', 'dist', file)).href,
      shortCircuit: true,
    }
  }
  if (specifier.startsWith('@deepseek-ai/')) {
    return { url: pathToFileURL(require.resolve(specifier)).href, shortCircuit: true }
  }
  return nextResolve(specifier, context)
}
