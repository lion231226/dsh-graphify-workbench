/**
 * Resolve how to launch the DSH CLI from Node on Windows/macOS/Linux.
 *
 * On Windows `dsh` is a .cmd shim that re-launches the Electron binary with
 * ELECTRON_RUN_AS_NODE=1. Node's spawn cannot execute a .cmd path containing
 * spaces directly, so we read the shim and launch the Electron binary with the
 * same CLI entry. On other platforms the `dsh` executable is used directly.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'

export function resolveDsh(bin = process.env.DSH_BIN || 'dsh') {
  if (process.platform === 'win32') {
    const where = spawnSync('where.exe', [bin], { encoding: 'utf8' })
    const cmdPath = (where.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean)
    if (cmdPath && /\.cmd$/i.test(cmdPath)) {
      let text = ''
      try {
        text = fs.readFileSync(cmdPath, 'utf8')
      } catch {
        // fall through
      }
      if (text.includes('ELECTRON_RUN_AS_NODE=1') && text.includes('app.asar')) {
        const dir = path.dirname(cmdPath)
        const exe = path.resolve(dir, '..', '..', '..', '..', 'DeepSeek Harness.exe')
        const cli = path.resolve(
          dir, '..', '..', '..', 'app.asar', 'dsh', 'node_modules',
          '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js',
        )
        // The CLI entry lives inside app.asar, which only Electron can read,
        // so only the executable can be checked on disk here.
        if (fs.existsSync(exe)) {
          return {
            cmd: exe,
            prefix: ['--expose-internals', cli],
            baseEnv: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
            display: cmdPath,
          }
        }
      }
    }
    return { cmd: bin, prefix: [], baseEnv: { ...process.env }, display: bin }
  }
  return { cmd: bin, prefix: [], baseEnv: { ...process.env }, display: bin }
}

export function runDshSync(runner, args, options = {}) {
  const result = spawnSync(runner.cmd, [...runner.prefix, ...args], {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    ...options,
    env: { ...runner.baseEnv, ...(options.env || {}) },
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`dsh ${args.join(' ')} failed (${result.status}): ${(result.stderr || result.stdout || '').slice(-1600)}`)
  }
  return result.stdout || ''
}

export function spawnDsh(runner, args, options = {}) {
  return spawn(runner.cmd, [...runner.prefix, ...args], {
    ...options,
    env: { ...runner.baseEnv, ...(options.env || {}) },
    windowsHide: true,
  })
}
