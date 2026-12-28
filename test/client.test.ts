import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = path.join(root, 'client.js')
const routesPath = path.join(root, 'src', 'web-routes.ts')
const source = fs.readFileSync(clientPath, 'utf8')
const routesSource = fs.readFileSync(routesPath, 'utf8')

/** Every theme token the live Web client currently exposes (cordis_inspect Theme.listTokens). */
const VERIFIED_THEME_TOKENS = new Set([
  '--dsw-alias-bg-base',
  '--dsw-alias-bg-layer-1',
  '--dsw-alias-bg-layer-2',
  '--dsw-alias-bg-overlay',
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2',
  '--dsw-alias-brand-primary',
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-state-error-primary',
  '--dsw-alias-state-idle-primary',
  '--dsw-alias-state-success-primary',
  '--dsw-alias-state-warn-primary',
  '--dsw-specific-sidebar-fill',
])

interface LoadedClient {
  entry: any
  sandbox: any
}

function loadClient(options: {
  react?: any
  navigator?: any
  search?: string
  stored?: string | null
  document?: any
  fetch?: any
} = {}): LoadedClient {
  let entry: any = null
  const storage = new Map<string, string>()
  if (typeof options.stored === 'string') storage.set('dsh-graphify-workbench:project', options.stored)
  const localStorage = {
    getItem(key: string) {
      return storage.has(key) ? storage.get(key) : null
    },
    setItem(key: string, value: string) {
      storage.set(key, String(value))
    },
  }
  const sandbox: any = {
    window: {
      __ModuleLoader__: {
        load(value: any) {
          entry = value
        },
      },
      location: { search: options.search ?? '' },
      localStorage,
    },
    URLSearchParams,
    console,
    setTimeout,
    clearTimeout,
  }
  if (options.navigator !== undefined) sandbox.navigator = options.navigator
  if (options.document !== undefined) sandbox.document = options.document
  if (options.fetch !== undefined) sandbox.fetch = options.fetch
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox, { filename: 'client.js' })
  return { entry, sandbox }
}

const noopReact = {
  createElement() {
    return {}
  },
  useState(value: any) {
    return [typeof value === 'function' ? value() : value, () => {}]
  },
  useEffect() {},
  useRef(value: any) {
    return { current: value }
  },
  useCallback(fn: any) {
    return fn
  },
}

/** Tiny React hook shim that lets the page component run outside a browser. */
function createHookReact() {
  const state: any[] = []
  const refs: any[] = []
  const effects: Array<() => any> = []
  let stateIndex = 0
  let refIndex = 0
  const React = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: props ?? {}, children: children.flat(Infinity) }
    },
    useState(initial: any) {
      const index = stateIndex++
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial
      const set = (next: any) => {
        state[index] = typeof next === 'function' ? next(state[index]) : next
      }
      return [state[index], set]
    },
    useEffect(fn: any) {
      effects.push(fn)
    },
    useRef(initial: any) {
      const index = refIndex++
      if (!(index in refs)) refs[index] = { current: initial }
      return refs[index]
    },
    useCallback(fn: any) {
      return fn
    },
  }
  return {
    React,
    effects,
    reset() {
      stateIndex = 0
      refIndex = 0
      effects.length = 0
    },
  }
}

function collectText(node: any): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  return (node.children ?? []).map(collectText).join(' ')
}

function findByClass(node: any, className: string, found: any[] = []): any[] {
  if (node === null || node === undefined || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    for (const child of node) findByClass(child, className, found)
    return found
  }
  if (typeof node.props?.className === 'string' && node.props.className.split(/\s+/).includes(className)) {
    found.push(node)
  }
  for (const child of node.children ?? []) findByClass(child, className, found)
  return found
}

function createLocaleMock(active: 'zh' | 'en') {
  const registered: Record<string, { zh: Record<string, string>; en: Record<string, string> }> = {}
  const registeredSlots: Array<{ name: string; opts: any; component: any }> = []
  const effects: string[] = []
  const slots = {
    inject(name: string, callback: () => any) {
      const value = callback()
      return value
    },
    register(opts: any, component: any) {
      registeredSlots.push({ name: opts.name, opts, component })
      return () => {}
    },
  }
  const locale = {
    register(ns: string, dicts: any) {
      registered[ns] = dicts
      return () => {}
    },
    bind(ns: string) {
      return (key: string, params?: Record<string, unknown>) => {
        const dictionary = registered[ns]?.[active] ?? {}
        const fallback = registered[ns]?.en ?? {}
        const template = typeof dictionary[key] === 'string' ? dictionary[key] : fallback[key] ?? key
        if (params === null || typeof params !== 'object') return template
        return template.replace(/\{(\w+)\}/g, (match, name) =>
          Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
        )
      }
    },
  }
  const ctx: any = {
    effect(fn: () => any, label?: string) {
      effects.push(String(label ?? ''))
      return fn()
    },
    locale,
    slots,
  }
  return { ctx, registered, registeredSlots, effects }
}

function applyWithReact(react: any, options: { navigator?: any; search?: string; stored?: string | null; document?: any } = {}) {
  const { entry } = loadClient({ react, ...options })
  assert.ok(entry, 'client.js must call window.__ModuleLoader__.load')
  const requested: string[] = []
  const exported = entry.factory((id: string) => {
    requested.push(id)
    if (id !== 'react') throw new Error(`unexpected module request: ${id}`)
    return react
  })
  assert.deepEqual(requested, ['react'])
  return { entry, exported }
}

describe('client.js module format and isolation', () => {
  it('registers a lazy factory whose id equals the package name, requiring only react', () => {
    assert.match(source, /window\.__ModuleLoader__\.load\(\{\s*\n\s*id:\s*'dsh-graphify-workbench',\s*\n\s*factory\(require\)/)
    const requires = [...source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((match) => match[1])
    assert.deepEqual(requires, ['react'])
    assert.equal(source.includes('@deepseek-ai/'), false, 'client.js must not reference Harness Client packages')
    assert.equal(/^\s*import\s+/m.test(source), false, 'client.js must be a classic module-loader script')
    assert.equal(/^\s*export\s+/m.test(source), false, 'client.js must export through the factory return value')
    assert.equal(/\bimport\s*\(/.test(source), false, 'client.js must not use dynamic import()')
    assert.equal(/https?:\/\//.test(source), false, 'client.js must not embed external URLs')
    // The package name and the module-loader id agree with package.json.
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    assert.equal(pkg.name, 'dsh-graphify-workbench')
    assert.equal(pkg.exports['./client'], './client.js')
    assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'))
    assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-slots'))
  })

  it('loads through a fake module loader and returns inject/apply', () => {
    const { entry, exported } = applyWithReact(noopReact, { navigator: { language: 'en-US', languages: ['en-US'] } })
    assert.equal(entry.id, 'dsh-graphify-workbench')
    assert.equal(typeof entry.factory, 'function')
    assert.equal(typeof exported.apply, 'function')
    assert.deepEqual([...exported.inject], ['slots', 'locale'])
  })

  it('registers dictionaries through ctx.effect and both slots with the shared id', () => {
    const { exported } = applyWithReact(createHookReact().React)
    const { ctx, registered, registeredSlots, effects } = createLocaleMock('zh')
    exported.apply(ctx)

    assert.equal(effects.length, 1)
    assert.match(effects[0], /dsh-graphify-workbench/)
    assert.deepEqual(Object.keys(registered), ['graphify-workbench'])
    assert.deepEqual(Object.keys(registered['graphify-workbench']).sort(), ['en', 'zh'])

    assert.equal(registeredSlots.length, 2)
    const main = registeredSlots.find((slot) => slot.name === 'main')!
    const sidebar = registeredSlots.find((slot) => slot.name === 'sidebar.panellist')!
    assert.ok(main && sidebar)
    assert.equal(main.opts.key, 'graphify-workbench')
    assert.equal(sidebar.opts.id, 'graphify-workbench')
    assert.equal(sidebar.opts.id, main.opts.key, 'sidebar id must address the main panel key')
    assert.equal(sidebar.opts.order, 40)
    assert.equal(sidebar.opts.label(), 'Graphify')
    assert.equal(main.opts.label, undefined, 'main panel is keyed, not labelled')
    const injected = main.opts.inject()
    assert.equal(typeof injected.t, 'function')

    // The sidebar glyph renders a decorative svg without touching slot state.
    const iconGlyph = sidebar.component({ size: 18, active: true })
    const icon = iconGlyph.type(iconGlyph.props)
    assert.equal(icon.type, 'svg')
    assert.equal(icon.props.width, 18)
    assert.equal(icon.props['aria-hidden'], true)
  })

  it('keeps zh and en dictionaries complete and non-empty', () => {
    const { exported } = applyWithReact(noopReact)
    const { ctx, registered } = createLocaleMock('zh')
    exported.apply(ctx)
    const dicts = registered['graphify-workbench']
    const zhKeys = Object.keys(dicts.zh).sort()
    const enKeys = Object.keys(dicts.en).sort()
    assert.deepEqual(zhKeys, enKeys, 'zh and en must share the same key set')
    for (const key of zhKeys) {
      assert.equal(typeof dicts.zh[key], 'string', `zh.${key} must be a string`)
      assert.equal(typeof dicts.en[key], 'string', `en.${key} must be a string`)
      assert.ok(dicts.zh[key].trim().length > 0, `zh.${key} must not be empty`)
      assert.ok(dicts.en[key].trim().length > 0, `en.${key} must not be empty`)
    }
    for (const key of [
      'panel',
      'title',
      'refresh',
      'build',
      'update',
      'full',
      'buildHint',
      'pathLabel',
      'apply',
      'workspaceLabel',
      'loading',
      'emptyTitle',
      'emptyBody',
      'emptyAction',
      'missingCliTitle',
      'errorTitle',
      'retry',
      'nodes',
      'edges',
      'communities',
      'graphSize',
      'confidence',
      'extracted',
      'inferred',
      'ambiguous',
      'godNodes',
      'godNodesEmpty',
      'communityList',
      'communitySize',
      'reportTitle',
      'reportLoading',
      'showReport',
      'hideReport',
      'openHtml',
      'exportWiki',
      'export',
      'exportLabel',
      'logTitle',
      'building',
      'buildDone',
      'buildFailed',
      'freshness',
      'freshnessFresh',
      'freshnessStale',
      'freshnessUnknown',
      'freshnessNeedFull',
      'freshnessNeedFullUnknown',
      'freshnessCanUpdate',
      'freshnessStaleHint',
      'artifactPresent',
      'artifactMissing',
      'languageNote',
    ]) {
      assert.ok(key in dicts.zh, `missing zh key ${key}`)
      assert.ok(key in dicts.en, `missing en key ${key}`)
    }
    assert.equal(dicts.zh.title, 'Graphify')
    assert.equal(dicts.en.title, 'Graphify')
    assert.equal(dicts.zh.panel, 'Graphify')
    assert.equal(dicts.en.panel, 'Graphify')
    assert.match(dicts.zh.buildHint, /API Key/)
    assert.match(dicts.zh.emptyBody, /AST/)
  })

  it('falls back to local zh/en detection and placeholders when ctx.locale is unavailable', () => {
    const { exported: zhExport } = applyWithReact(noopReact, {
      navigator: { language: 'zh-CN', languages: ['zh-CN', 'en-US'] },
    })
    const zhCtx: any = {
      slots: {
        inject(_name: string, callback: () => any) {
          return callback()
        },
        register() {
          return () => {}
        },
      },
    }
    const slotsZh: any[] = []
    zhCtx.slots.inject = (name: string, callback: () => any) => {
      const value = callback()
      return value
    }
    zhCtx.slots.register = (opts: any) => {
      slotsZh.push(opts)
      return () => {}
    }
    assert.doesNotThrow(() => zhExport.apply(zhCtx))
    const zhT = slotsZh.find((opts) => opts.name === 'main').inject().t
    assert.equal(zhT('loading'), '正在读取图谱…')
    assert.equal(zhT('communitySize', { n: 3 }), '3 个节点')
    assert.equal(slotsZh.find((opts) => opts.name === 'sidebar.panellist').label(), 'Graphify')

    const { exported: enExport } = applyWithReact(noopReact, {
      navigator: { language: 'en-US', languages: ['en-US'] },
    })
    const slotsEn: any[] = []
    const enCtx: any = {
      slots: {
        inject(_name: string, callback: () => any) {
          return callback()
        },
        register(opts: any) {
          slotsEn.push(opts)
          return () => {}
        },
      },
    }
    enExport.apply(enCtx)
    const enT = slotsEn.find((opts) => opts.name === 'main').inject().t
    assert.equal(enT('loading'), 'Reading the graph…')
    assert.equal(enT('communitySize', { n: 3 }), '3 nodes')
    assert.equal(enT('unknownKey'), 'unknownKey')
  })

  it('renders without crashing under a hook shim in both languages and exposes the expected structure', () => {
    // Chinese through ctx.locale.
    const hooks = createHookReact()
    const { exported } = applyWithReact(hooks.React)
    const { ctx, registeredSlots } = createLocaleMock('zh')
    exported.apply(ctx)
    const main = registeredSlots.find((slot) => slot.name === 'main')!
    hooks.reset()
    const zhTree = main.component(main.opts.inject())
    const zhText = collectText(zhTree)
    assert.equal(zhTree.type, 'section')
    assert.equal(zhTree.props.className, 'gwb-page')
    assert.equal(zhTree.props['aria-label'], 'Graphify')
    for (const expected of ['Graphify', '代码库知识图谱', '刷新', '开始构建', '增量更新', '全面抽取', '正在读取图谱…', '应用']) {
      assert.ok(zhText.includes(expected), `zh page should contain ${expected}`)
    }
    // Path input + apply control + loading indicator are present on first paint.
    const inputs = findByClass(zhTree, 'gwb-input')
    assert.equal(inputs.length, 1)
    assert.equal(inputs[0].type, 'input')
    assert.equal(inputs[0].props.type, 'text')
    assert.ok(findByClass(zhTree, 'gwb-loading').length >= 1)
    // CSS is component-local (removed on unmount) and uses only verified theme tokens.
    const styles = zhTree.children.filter((child: any) => child && child.type === 'style')
    assert.equal(styles.length, 1)
    const css = styles[0].children.join('\n')
    const referenced = [...css.matchAll(/var\((--dsw-[a-z0-9-]+)\)/g)].map((match) => match[1])
    assert.ok(referenced.length > 10, 'page CSS should reference Harness theme tokens')
    for (const token of referenced) {
      assert.ok(VERIFIED_THEME_TOKENS.has(token), `unverified theme token ${token}`)
    }
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'page CSS must not hardcode hex colors')
    assert.match(css, /@media \(max-width:640px\)/)
    assert.match(css, /@media \(max-width:900px\)/)
    // Every status tone used by the page must have a CSS rule (warn/idle were
    // previously referenced but undefined, making stale/inferred/ambiguous dots
    // render in the same inherited colour).
    for (const tone of ['gwb-ok', 'gwb-warn', 'gwb-off']) {
      assert.match(css, new RegExp(`\\.${tone}\\{`), `CSS must define .${tone}`)
    }
    assert.match(css, /\.gwb-input:focus-visible\{outline:2px solid var\(--gwb-brand\)/)
    assert.match(css, /prefers-reduced-motion/)
    assert.match(css, /var\(--gwb-brand\)/)

    // English through ctx.locale.
    const hooksEn = createHookReact()
    const { exported: enExport } = applyWithReact(hooksEn.React)
    const { ctx: enCtx, registeredSlots: enSlots } = createLocaleMock('en')
    enExport.apply(enCtx)
    const enMain = enSlots.find((slot) => slot.name === 'main')!
    hooksEn.reset()
    const enTree = enMain.component(enMain.opts.inject())
    const enText = collectText(enTree)
    for (const expected of ['Graphify', 'Codebase knowledge graph', 'Refresh', 'Build now', 'Update', 'Full extract']) {
      assert.ok(enText.includes(expected), `en page should contain ${expected}`)
    }

    // Fallback (no ctx.locale): zh detection from navigator.
    const hooksFallback = createHookReact()
    const { exported: fbExport } = applyWithReact(hooksFallback.React, {
      navigator: { language: 'zh-CN', languages: ['zh-CN'] },
    })
    const fbRegs: Array<{ opts: any; component: any }> = []
    fbExport.apply({
      slots: {
        inject(_name: string, callback: () => any) {
          return callback()
        },
        register(opts: any, component: any) {
          fbRegs.push({ opts, component })
          return () => {}
        },
      },
    })
    const fbMain = fbRegs.find((entry) => entry.opts.name === 'main')!
    hooksFallback.reset()
    const fbTree = fbMain.component(fbMain.opts.inject())
    const fbText = collectText(fbTree)
    assert.ok(fbText.includes('正在读取图谱…'))
    assert.ok(fbText.includes('开始构建'))
    assert.ok(fbText.includes('代码库知识图谱'))
  })
})

describe('client.js API contract matches src/web-routes.ts', () => {
  it('uses the same /graphify-workbench prefix and all six routes', () => {
    assert.match(source, /const API_BASE = '\/graphify-workbench';/)
    assert.match(routesSource, /WEB_ROUTE_PREFIX = '\/graphify-workbench'/)
    for (const route of ['/api/workspaces', '/api/status', '/api/report', '/api/build', '/api/export', '/graph.html']) {
      assert.ok(source.includes(route), `client.js must call ${route}`)
      assert.ok(routesSource.includes(route), `web-routes.ts must serve ${route}`)
    }
    assert.equal(source.includes("'/graphify/api"), false, 'client.js must not use the old /graphify prefix')
    assert.equal(source.includes('"/graphify/api'), false)
    assert.match(source, /new URLSearchParams\(search\)\.get\('path'\)/)
    assert.match(source, /dsh-graphify-workbench:project/)
  })

  it('wires the workbench actions that the API exposes', () => {
    for (const pattern of [
      /runBuild\('code'\)/,
      /runBuild\('update'\)/,
      /runBuild\('full'\)/,
      /runExport/,
      /const openViewer = \(\) =>/,
      /const reloadViewer = \(\) =>/,
      /const closeViewer = \(\) =>/,
      /setExportNotice\(\{ phase: ok \? 'done' : 'failed'/,
      /gwb-export-notice/,
      /gwb-notice-ok/,
      /gwb-viewer/,
      /aria-modal': 'true'/,
      /sandbox: 'allow-scripts allow-popups allow-downloads allow-forms'/,
      /toggleReport/,
      /applyPath/,
      /chooseWorkspace/,
      /\/api\/workspaces/,
      /htmlHref = `\$\{API_BASE\}\/graph\.html\$\{query\}`/,
      /method: 'POST'/,
      /JSON\.stringify\(\{ path: projectPath, mode \}\)/,
      /JSON\.stringify\(\{ path: projectPath, format \}\)/,
    ]) {
      assert.match(source, pattern)
    }
    // Empty / error / loading states and the report preview exist.
    for (const className of ['gwb-empty', 'gwb-notice-error', 'gwb-loading', 'gwb-report', 'gwb-log', 'gwb-spin']) {
      assert.ok(source.includes(className), `missing ${className} state`)
    }
    // The interactive graph opens in an in-app iframe viewer: Electron's
    // target=_blank path goes to the system browser, which has no Desktop
    // session cookie and therefore cannot load the protected graph.html route.
    assert.equal(source.includes("target: '_blank'"), false, 'interactive graph must not open an external tab')
    assert.equal(source.includes('window.open'), false, 'interactive graph must not use window.open')
    assert.match(source, /src: htmlHref/)
    // Export feedback stays visible next to the toolbar, including failures.
    assert.match(source, /正在导出 \{format\}/)
    assert.match(source, /导出失败：\{format\}/)
    // Unmount cleanup aborts in-flight status/report requests and ignores late responses.
    assert.match(source, /aliveRef\.current = false/)
    assert.match(source, /statusAbortRef\.current\?\.abort\(\)/)
    assert.match(source, /reportAbortRef\.current\?\.abort\(\)/)
    assert.match(source, /return \(\) => \{\s*\n\s*cancelled = true/)
  })
})

describe('locale metadata and icon resources', () => {
  it('ships en.json and zh.json with accurate meta titles and descriptions', () => {
    const en = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'en.json'), 'utf8'))
    const zh = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'zh.json'), 'utf8'))
    assert.equal(en.meta.title, 'Graphify workbench')
    assert.equal(zh.meta.title, 'Graphify 知识图谱工作台')
    for (const [name, locale] of [['en', en], ['zh', zh]] as const) {
      assert.equal(typeof locale.meta.description, 'string', `${name} description must be a string`)
      assert.ok(locale.meta.description.length > 60, `${name} description should explain the plugin`)
      assert.equal(/https?:\/\//.test(locale.meta.description), false, `${name} description must not contain links`)
      assert.equal(/[<>]/.test(locale.meta.description), false, `${name} description must be plain text`)
      if (locale.meta.detail !== undefined) {
        assert.equal(typeof locale.meta.detail, 'string')
        assert.ok(fs.existsSync(path.join(root, locale.meta.detail)), 'declared meta.detail must exist')
      }
    }
    assert.match(en.meta.description, /registered workspaces/)
    assert.match(zh.meta.description, /已注册工作区/)
    assert.match(en.meta.description, /graphify CLI/)
    assert.match(zh.meta.description, /graphify CLI/)
  })

  it('ships an original self-contained icon under the declared export', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    assert.equal(pkg.exports['./icon'], './icon.svg')
    const iconPath = path.join(root, 'icon.svg')
    const stat = fs.statSync(iconPath)
    assert.ok(stat.size > 0 && stat.size <= 256 * 1024, 'icon must be at most 256 KiB')
    const icon = fs.readFileSync(iconPath, 'utf8')
    assert.match(icon, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    assert.match(icon, /viewBox="0 0 64 64"/)
    assert.match(icon, /<title>Graphify workbench<\/title>/)
    assert.match(icon, /role="img"/)
    assert.ok(icon.includes('<circle'), 'icon should contain graph nodes')
    assert.ok(icon.includes('<path'), 'icon should contain graph edges')
    assert.equal(/<script/i.test(icon), false)
    assert.equal(/<image/i.test(icon), false)
    assert.equal(/href=/i.test(icon), false, 'icon must not reference external resources')
    assert.equal(/on[a-z]+\s*=/i.test(icon), false, 'icon must not contain event handlers')
  })
})
