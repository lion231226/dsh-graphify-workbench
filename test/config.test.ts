import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Config, validateConfig } from '../src/config.ts'

describe('Configuration Validation', () => {
  it('validates default config successfully', () => {
    const config = Config({})
    assert.doesNotThrow(() => validateConfig(config))
    assert.equal(config.timeoutMs, 60000)
    assert.equal(config.toolMode, 'full')
    assert.equal(config.freshness.mode, 'warn')
    assert.equal(config.freshness.updateTimeoutMs, 120000)
    assert.equal(config.reconnect.enabled, true)
    assert.equal(config.reconnect.initialDelayMs, 500)
    assert.equal(config.reconnect.maxDelayMs, 30000)
    assert.equal(config.reconnect.maxAttempts, 10)
    assert.equal(config.toolPrefix, 'graphify_')
    assert.deepEqual(config.guard, { mode: 'soft', nudgeCap: 3 })
    assert.deepEqual(config.autoIndex, {
      mode: 'auto',
      debounceMs: 5000,
      minIntervalMs: 15000,
      autoBuild: true,
      autoBuildDelayMs: 1500,
      maxConcurrentRuns: 1,
      maxAutoBuildFiles: 30000,
      discoverIntervalMs: 5000,
    })
    assert.deepEqual(config.web, { enabled: true })
    assert.equal(config.autoProvision, false)
    assert.equal(config.scope.enabled, true)
    assert.equal(config.scope.ai, true)
    assert.equal(config.scope.aiModel, 'deepseek-chat')
    assert.equal(config.scope.aiApiKeyEnv, 'DEEPSEEK_API_KEY')
    assert.equal(config.scope.aiTimeoutMs, 20000)
  })

  it('fills nested defaults for partially specified new sections', () => {
    const guardOnly = Config({ guard: { mode: 'strict' } })
    assert.deepEqual(guardOnly.guard, { mode: 'strict', nudgeCap: 3 })
    const watchOnly = Config({ autoIndex: { mode: 'watch' } })
    assert.deepEqual(watchOnly.autoIndex, {
      mode: 'watch',
      debounceMs: 5000,
      minIntervalMs: 15000,
      autoBuild: true,
      autoBuildDelayMs: 1500,
      maxConcurrentRuns: 1,
      maxAutoBuildFiles: 30000,
      discoverIntervalMs: 5000,
    })
    const autoOnly = Config({ autoIndex: { autoBuild: false, maxConcurrentRuns: 2 } })
    assert.equal(autoOnly.autoIndex.mode, 'auto')
    assert.equal(autoOnly.autoIndex.autoBuild, false)
    assert.equal(autoOnly.autoIndex.maxConcurrentRuns, 2)
    const webOff = Config({ web: { enabled: false } })
    assert.equal(webOff.web.enabled, false)
    assert.equal(webOff.guard.mode, 'soft')
  })

  it('rejects invalid guard settings', () => {
    const badMode = Config({})
    ;(badMode.guard as { mode: unknown }).mode = 'paranoid'
    assert.throws(() => validateConfig(badMode), /guard\.mode must be 'off', 'soft', or 'strict'/)

    const negativeCap = Config({})
    negativeCap.guard.nudgeCap = -1
    assert.throws(() => validateConfig(negativeCap), /guard\.nudgeCap must be a non-negative integer/)

    const floatCap = Config({})
    floatCap.guard.nudgeCap = 1.5
    assert.throws(() => validateConfig(floatCap), /guard\.nudgeCap must be a non-negative integer/)
  })

  it('rejects invalid autoIndex settings', () => {
    const badMode = Config({})
    ;(badMode.autoIndex as { mode: unknown }).mode = 'poll'
    assert.throws(() => validateConfig(badMode), /autoIndex\.mode must be 'off', 'watch', or 'auto'/)

    const negativeDebounce = Config({})
    negativeDebounce.autoIndex.debounceMs = -1
    assert.throws(() => validateConfig(negativeDebounce), /autoIndex\.debounceMs must be a non-negative number/)

    const negativeInterval = Config({})
    negativeInterval.autoIndex.minIntervalMs = Number.NaN
    assert.throws(() => validateConfig(negativeInterval), /autoIndex\.minIntervalMs must be a non-negative number/)

    const badBuild = Config({})
    ;(badBuild.autoIndex as { autoBuild: unknown }).autoBuild = 'yes'
    assert.throws(() => validateConfig(badBuild), /autoIndex\.autoBuild must be a boolean/)

    const badConcurrency = Config({})
    badConcurrency.autoIndex.maxConcurrentRuns = 0
    assert.throws(() => validateConfig(badConcurrency), /autoIndex\.maxConcurrentRuns must be a positive integer/)

    const badDelay = Config({})
    badDelay.autoIndex.autoBuildDelayMs = -1
    assert.throws(() => validateConfig(badDelay), /autoIndex\.autoBuildDelayMs must be a non-negative number/)

    const badDiscover = Config({})
    badDiscover.autoIndex.discoverIntervalMs = -1
    assert.throws(() => validateConfig(badDiscover), /autoIndex\.discoverIntervalMs must be a non-negative number/)

    const badMaxFiles = Config({})
    badMaxFiles.autoIndex.maxAutoBuildFiles = -1
    assert.throws(() => validateConfig(badMaxFiles), /autoIndex\.maxAutoBuildFiles must be a non-negative number/)
  })

  it('rejects non-boolean web.enabled, autoProvision, or non-string toolPrefix', () => {
    const badWeb = Config({})
    ;(badWeb.web as { enabled: unknown }).enabled = 'yes'
    assert.throws(() => validateConfig(badWeb), /web\.enabled must be a boolean/)

    const badProvision = Config({})
    ;(badProvision as { autoProvision: unknown }).autoProvision = 'yes'
    assert.throws(() => validateConfig(badProvision), /autoProvision must be a boolean/)

    const badPrefix = Config({})
    ;(badPrefix as { toolPrefix: unknown }).toolPrefix = 42
    assert.throws(() => validateConfig(badPrefix), /toolPrefix must be a string/)
  })

  it('rejects non-positive or invalid timeoutMs', () => {
    const configZero = Config({ timeoutMs: 0 })
    assert.throws(() => validateConfig(configZero), /timeoutMs must be a positive number/)

    const configNegative = Config({ timeoutMs: -100 })
    assert.throws(() => validateConfig(configNegative), /timeoutMs must be a positive number/)

    const configNaN = Config({ timeoutMs: NaN })
    assert.throws(() => validateConfig(configNaN), /timeoutMs must be a positive number/)
  })

  it('rejects invalid toolMode', () => {
    // Force invalid toolMode via unknown cast
    const config = Config({})
    ;(config as { toolMode: unknown }).toolMode = 'medium'
    assert.throws(() => validateConfig(config), /toolMode must be 'compact' or 'full'/)
  })

  it('validates scope settings', () => {
    const defaults = Config({})
    assert.equal(defaults.scope.enabled, true)
    const partial = Config({ scope: { ai: false } })
    assert.equal(partial.scope.ai, false)
    assert.equal(partial.scope.enabled, true)
    assert.equal(partial.scope.aiModel, 'deepseek-chat')

    const badEnabled = Config({})
    ;(badEnabled.scope as { enabled: unknown }).enabled = 'yes'
    assert.throws(() => validateConfig(badEnabled), /scope\.enabled must be a boolean/)

    const badAi = Config({})
    ;(badAi.scope as { ai: unknown }).ai = 1
    assert.throws(() => validateConfig(badAi), /scope\.ai must be a boolean/)

    const emptyModel = Config({ scope: { aiModel: '   ' } })
    assert.throws(() => validateConfig(emptyModel), /scope\.aiModel must be a non-empty string/)

    const badBaseUrl = Config({ scope: { aiBaseUrl: '' } })
    assert.throws(() => validateConfig(badBaseUrl), /scope\.aiBaseUrl must be a non-empty string/)

    const emptyEnv = Config({})
    ;(emptyEnv.scope as { aiApiKeyEnv: unknown }).aiApiKeyEnv = ''
    assert.throws(() => validateConfig(emptyEnv), /scope\.aiApiKeyEnv must be a non-empty string/)

    const badTimeout = Config({ scope: { aiTimeoutMs: 0 } })
    assert.throws(() => validateConfig(badTimeout), /scope\.aiTimeoutMs must be a positive number/)
  })

  it('rejects invalid freshness.mode', () => {
    const config = Config({})
    ;(config.freshness as { mode: unknown }).mode = 'continuous'
    assert.throws(() => validateConfig(config), /freshness\.mode must be 'off', 'warn', or 'auto'/)
  })

  it('rejects non-positive freshness.updateTimeoutMs', () => {
    const configZero = Config({ freshness: { updateTimeoutMs: 0 } })
    assert.throws(() => validateConfig(configZero), /freshness\.updateTimeoutMs must be a positive number/)

    const configNeg = Config({ freshness: { updateTimeoutMs: -500 } })
    assert.throws(() => validateConfig(configNeg), /freshness\.updateTimeoutMs must be a positive number/)
  })

  it('rejects negative reconnect delays', () => {
    const configNegInit = Config({ reconnect: { initialDelayMs: -1 } })
    assert.throws(() => validateConfig(configNegInit), /reconnect\.initialDelayMs must be non-negative/)

    const configNegMax = Config({ reconnect: { maxDelayMs: -10 } })
    assert.throws(() => validateConfig(configNegMax), /reconnect\.maxDelayMs must be non-negative/)
  })

  it('rejects reconnect.maxDelayMs smaller than initialDelayMs', () => {
    const config = Config({
      reconnect: {
        initialDelayMs: 2000,
        maxDelayMs: 1000,
      },
    })
    assert.throws(() => validateConfig(config), /reconnect\.maxDelayMs .* must be >= reconnect\.initialDelayMs/)
  })

  it('rejects invalid reconnect.maxAttempts', () => {
    const configNeg = Config({ reconnect: { maxAttempts: -1 } })
    assert.throws(() => validateConfig(configNeg), /reconnect\.maxAttempts must be a non-negative integer/)

    const configFloat = Config({ reconnect: { maxAttempts: 2.5 } })
    assert.throws(() => validateConfig(configFloat), /reconnect\.maxAttempts must be a non-negative integer/)
  })
})
