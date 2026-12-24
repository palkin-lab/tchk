import fs from 'node:fs'
import { proxyServer } from './src/matrix-route.js'
import { createHash } from 'node:crypto'

const version = process.env.BUILD || process.env.npm_package_version || 'dev'
const sha = (data) => createHash('sha256').update(data).digest('base64')
const assets = fs.readdirSync('dist/assets').map((f) => 'assets/' + f)
const files = [
  '',
  'theme.js',
  ...fs.readdirSync('dist').filter((f) => f.endsWith('.webmanifest')).sort(),
  'icon.svg',
  'icon-dark.svg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
  ...assets,
]
const cache =
  'tchk-matrix-' +
  sha(
    files
      .map((f) => sha(fs.readFileSync('dist/' + (f || 'index.html'))))
      .join(' '),
  )
fs.writeFileSync('dist/version.json', JSON.stringify({ version }))
fs.writeFileSync(
  'dist/sw.js',
  'const cache=' +
    JSON.stringify(cache) +
    ',files=' +
    JSON.stringify(files.map((f) => '/chat/' + f)) +
    ';\n' +
    proxyServer.toString() + '\n' +
    fs.readFileSync('sw.js', 'utf8'),
)


// Keep notices with the site, including when only dist/ is deployed.
fs.copyFileSync('LICENSE', 'dist/LICENSE.txt')
fs.copyFileSync('BRAND.md', 'dist/BRAND.md')

// The standalone video worker is built separately from the main license report.
const notices = 'dist/third-party.md'
const lib = JSON.parse(fs.readFileSync('node_modules/mediabunny/package.json', 'utf8'))
if (!fs.readFileSync(notices, 'utf8').includes('## mediabunny - ')) {
  fs.appendFileSync(notices,
    '\n## mediabunny - ' + lib.version + ' (MPL-2.0)\n\n' +
    'Author: ' + lib.author + '\n\n[Unmodified source distribution](https://registry.npmjs.org/mediabunny/-/mediabunny-' +
    lib.version + '.tgz)\n\n' + fs.readFileSync('node_modules/mediabunny/LICENSE', 'utf8'))
}
