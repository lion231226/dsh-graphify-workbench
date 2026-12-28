import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

interface Manifest {
  name: string
  version: string
  exports: Record<string, unknown>
  files: string[]
  engines?: { dsh?: string; node?: string }
  dsh?: {
    bundle?: { patch?: string }
    client?: { platform?: string; inject?: string[] }
  }
}

describe('DSH plugin manifest', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8')
  ) as Manifest

  it('declares the workbench identity, DSH support and bundle patch', () => {
    assert.equal(manifest.name, 'dsh-graphify-workbench')
    assert.match(manifest.version, /^\d+\.\d+\.\d+/)
    assert.equal(manifest.exports['./package.json'], './package.json')
    assert.equal(manifest.exports['./client'], './client.js')
    assert.equal(manifest.exports['./icon'], './icon.svg')
    assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml')
    assert.equal(manifest.dsh?.client?.platform, 'web')
    assert.ok(manifest.engines?.dsh, 'engines.dsh must declare the supported DSH line')
    assert.match(manifest.engines.dsh, /0\.4\.0/)
    assert.equal(manifest.engines?.node, '>=22.18.0')
    for (const expected of ['lib', 'client.js', 'locale', 'skills', 'docs', 'LICENSE', 'LICENSE-APACHE-2.0', 'LICENSE-MIT', 'NOTICE']) {
      assert.ok(manifest.files.includes(expected), `files must include ${expected}`)
    }
  })

  it('ships a self-contained Web client (no host Client package imports)', () => {
    const clientPath = path.join(repositoryRoot, 'client.js')
    assert.ok(fs.existsSync(clientPath), 'client.js must exist at the package root')
    const client = fs.readFileSync(clientPath, 'utf8')
    assert.match(client, /window\.__ModuleLoader__\.load\s*\(\s*\{/)
    assert.match(client, /id:\s*['"]dsh-graphify-workbench['"]/)
    assert.match(client, /\/graphify-workbench/)
    assert.match(client, /require\(\s*['"]react['"]\s*\)/)
    assert.doesNotMatch(client, /require\(\s*['"]@deepseek-ai\//)
    assert.doesNotMatch(client, /from\s+['"]@deepseek-ai\//)
    assert.doesNotMatch(client, /@deepseek-ai\/dsh-client-ui-primitives/)
  })

  it('bundle patch inserts exactly our plugin row', () => {
    const patch = fs.readFileSync(path.join(repositoryRoot, 'cordis.patch.yml'), 'utf8')
    assert.match(patch, /-\s*insert:/)
    assert.match(patch, /name:\s*dsh-graphify-workbench/)
    assert.match(patch, /id:\s*dsh-graphify-workbench/)
  })
})
