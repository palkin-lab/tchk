import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

for (const path of ['public/servers.json', 'dist/servers.json']) {
  const config = JSON.parse(readFileSync(path, 'utf8'))
  assert.ok(Object.keys(config).length === 1 && Array.isArray(config.servers) &&
    config.servers.length === 0, 'Unexpected server configuration in ' + path)
}

function check(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = entry.name
    if (dir === '.' && ['.git', 'node_modules', 'out'].includes(name)) continue
    const path = join(dir, name)
    assert.ok(!entry.isSymbolicLink(), 'Unexpected symlink in ' + dir)
    assert.ok(!/^(?:\.env(?:\..*)?|\.npmrc|\.ssh|id_ed25519|id_rsa)$|\.(?:key|p12|pem|pfx|log|map|sqlite|bak|zip)$/i.test(name),
      'Unexpected private or generated file in ' + dir)
    if (entry.isDirectory()) {
      check(path)
      continue
    }
    // Only report the path. Never print matching content into CI logs.
    const text = readFileSync(path, 'utf8')
    assert.ok(!/![\w-]{15,}:[\w.-]+\.[a-z]{2,}/i.test(text), 'Check Matrix room ID in ' + path)
    assert.ok(!/(?:\/home\/[^/\s]+\/|\/Users\/[^/\s]+\/|[a-z]:\\+Users\\+[^\\]+\\+)/i.test(text),
      'Check local path in ' + path)
  }
}
check('.')
console.log('PASS distribution checks')
