import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { join } from 'node:path'

// The installer's PATH changes end when it exits. Prefer its runtime even
// when the npm command was launched by an older system Node.
const { optionalDependencies } = JSON.parse(readFileSync('package.json', 'utf8'))
const windows = process.platform === 'win32'
const platform = windows ? 'win' : process.platform
const arch = windows && process.env.PROCESSOR_ARCHITEW6432 === 'ARM64' ? 'arm64' : process.arch
const folder = 'node-v' + optionalDependencies.node + '-' + platform + '-' + arch
const local = join('.runtime', folder, windows ? 'node.exe' : 'bin/node')

if (existsSync(local)) {
  const result = spawnSync(local, process.argv.slice(2), { stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} else if (isBuiltin('node:sqlite')) {
  await import('./' + process.argv[2])
} else {
  console.error('MEGA requires Node.js with SQLite. Run ' + (windows ? '.\\install.cmd' : './install.sh') + ' first.')
  process.exitCode = 1
}
