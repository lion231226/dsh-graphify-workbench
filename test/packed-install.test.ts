import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8')) as {
  name: string
  version: string
}

describe('packed package contents', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-graphify-wb-pack-'))

  before(() => {
    execSync('pnpm run build', { cwd: repositoryRoot, stdio: 'pipe' })
  })

  it('packs the required runtime files and excludes tests/node_modules', () => {
    const packOut = execSync(`pnpm pack --pack-destination "${tempDir}"`, {
      cwd: repositoryRoot,
      encoding: 'utf8',
    })
    const tarballName = `${manifest.name}-${manifest.version}.tgz`
    const tarball = path.join(tempDir, tarballName)
    assert.ok(fs.existsSync(tarball), `tarball ${tarball} must exist; pack output: ${packOut}`)

    const extractDir = path.join(tempDir, 'extract')
    fs.mkdirSync(extractDir, { recursive: true })
    execSync(`tar -xzf "${tarball}" -C "${extractDir}"`, { stdio: 'pipe' })
    const pkgDir = path.join(extractDir, 'package')
    const files = fs.readdirSync(pkgDir)
    assert.ok(files.includes('package.json'))
    assert.ok(files.includes('client.js'))
    assert.ok(files.includes('cordis.patch.yml'))
    assert.ok(files.includes('icon.svg'))
    assert.ok(files.includes('LICENSE'))
    assert.ok(files.includes('LICENSE-MIT'))
    assert.ok(files.includes('NOTICE'))
    assert.ok(files.includes('README.md'))
    assert.ok(files.includes('locale'))
    assert.ok(files.includes('skills'))
    assert.ok(files.includes('lib'))

    for (const required of [
      'index.js',
      'cli-ops.js',
      'cli-tools.js',
      'guard.js',
      'web-routes.js',
      'auto-index.js',
      'skill-provider.js',
    ]) {
      assert.ok(
        fs.existsSync(path.join(pkgDir, 'lib', required)),
        `lib/${required} must be packed`
      )
    }
    assert.ok(
      fs.existsSync(path.join(pkgDir, 'skills', 'graphify', 'SKILL.md')),
      'skill must be packed'
    )
    assert.ok(!fs.existsSync(path.join(pkgDir, 'test')), 'tests must not be packed')
    assert.ok(!fs.existsSync(path.join(pkgDir, 'node_modules')), 'node_modules must not be packed')
    assert.ok(!fs.existsSync(path.join(pkgDir, 'src')), 'TypeScript sources need not be packed')
  })

  it('built host module exports the plugin contract', async () => {
    const built = path.join(repositoryRoot, 'lib', 'index.js')
    assert.ok(fs.existsSync(built), 'lib/index.js must exist after build')
    const hostModule = (await import(`file://${built.replaceAll('\\', '/')}`)) as Record<string, unknown>
    assert.equal(typeof hostModule.apply, 'function')
    const config = hostModule.Config as ((value: unknown) => unknown) | undefined
    assert.equal(typeof config, 'function')
    assert.equal(hostModule.DEFAULT_GRAPHIFY_VERSION, '0.9.133')
    assert.equal(typeof hostModule.registerCliTools, 'function')
    assert.equal(typeof hostModule.registerGraphifyGuard, 'function')
    assert.equal(typeof hostModule.registerGraphifyWebRoutes, 'function')
    const defaults = config?.({}) as Record<string, unknown>
    assert.ok(defaults && typeof defaults === 'object')
    assert.equal((defaults.web as { enabled?: boolean } | undefined)?.enabled, true)
    assert.equal((defaults.guard as { mode?: string } | undefined)?.mode, 'soft')
    assert.equal((defaults.autoIndex as { mode?: string } | undefined)?.mode, 'auto')
  })
})
