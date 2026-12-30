import { probe } from '../network.js'

// Explicit loopback ports for a side-by-side check without installing either plugin.
const args = process.argv.slice(2)
if (args.length === 0 || args.length > 2 || args.some(p => !/^\d{1,5}$/.test(p) || +p < 1 || +p > 65535) || (args.length === 2 && +args[0] === +args[1])) {
  console.error('Usage: node tools/diagnose-network.mjs <local HTTP proxy port> [local upstream port]')
  process.exitCode = 2
} else {
  const routes = args.map((port, i) => ({ kind: i ? 'upstream' : args.length === 2 ? 'router' : 'proxy', host: '127.0.0.1', port: Number(port) }))
  const rounds = []
  for (let i = 0; i < 3; i++) rounds.push(await Promise.all(routes.map(route => probe(route))))
  const summary = routes.map(({ kind }, i) => ({ kind, passed: rounds.filter(r => r[i].code === 'OK').length, total: rounds.length }))
  console.log(JSON.stringify({ version: 1, summary, rounds }, null, 2))
  if (summary.some(row => row.passed < row.total)) process.exitCode = 1
}
