/**
 * Graphify workbench — Client half.
 *
 * A self-contained page for the DeepSeek Harness Web GUI: it reads the Host's
 * `/graphify-workbench/api/*` routes (workspaces, status, report, build,
 * export), opens the generated `/graphify-workbench/graph.html`, and renders
 * plain React controls styled with Harness theme tokens.
 *
 * It never imports a Harness Client package: React comes from the browser
 * module table, everything else is local code or same-origin fetch. The
 * sidebar row and the main panel share the id `graphify-workbench`, so the
 * row addresses the page.
 *
 * Adapted from clrockrock's `dsh-graphify` client page (MIT); the layout,
 * copy, API surface and features were reworked for dsh-graphify-workbench.
 */
window.__ModuleLoader__.load({
  id: 'dsh-graphify-workbench',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Dictionary namespace owned by this plugin. */
    const NS = 'graphify-workbench';
    /** Id shared by the sidebar entry and the main panel it opens. */
    const PANEL_ID = 'graphify-workbench';
    /** Where the Host mounts this plugin's HTTP surface. */
    const API_BASE = '/graphify-workbench';
    /** Browser storage key for the last applied project path. */
    const STORAGE_KEY = 'dsh-graphify-workbench:project';
    /** Export formats offered by the page (mirrors graphify's documented exports). */
    const EXPORT_FORMATS = ['wiki', 'html', 'svg', 'graphml', 'obsidian'];

    /** Simplified Chinese copy (baseline dictionary). */
    const zh = {
      panel: 'Graphify',
      title: 'Graphify',
      subtitle: '代码库知识图谱：节点、关系、社区与置信度，本地 AST 解析',
      refresh: '刷新',
      refreshing: '正在刷新…',
      update: '增量更新',
      full: '全面抽取',
      build: '构建索引',
      buildHint: '构建索引：本地 AST 解析，无需 API Key；增量更新：只重抽变更文件；全面抽取：还会抽取文档/图片，需要 LLM 后端与 API Key。',
      pathLabel: '项目目录',
      pathPlaceholder: '输入已注册工作区的绝对路径',
      apply: '应用',
      workspaceLabel: '已注册工作区',
      workspacePick: '选择工作区…',
      projectLabel: '项目',
      loading: '正在读取图谱…',
      emptyTitle: '这个项目还没有知识图谱',
      emptyBody: '索引只做本地 AST 解析，不消耗 API Key，也不会修改源码。',
      emptyAction: '开始构建',
      missingCliTitle: '未找到 graphify CLI',
      missingCliBody: '请在终端安装或配置后刷新本页：',
      missingCliHint: '也可以检查插件配置里的 cliCommand，或把它加入 PATH。',
      errorTitle: '读取失败',
      errorPathHint: '只能访问已注册的工作区。请从上方列表选择项目，或在 DSH 中把该目录添加为工作区。',
      retry: '重试',
      nodes: '节点',
      edges: '边',
      communities: '社区',
      graphSize: '图谱体积',
      confidence: '置信度',
      extracted: '已提取',
      inferred: '推断',
      ambiguous: '存疑',
      confidenceLine: '置信度构成',
      report: '报告',
      html: '交互图',
      wiki: 'Wiki',
      freshness: '新鲜度',
      fresh: '最新',
      stale: '已过期',
      unknown: '未知',
      freshnessFresh: '最新',
      freshnessStale: '已过期',
      freshnessUnknown: '未知',
      changedFiles: '{n} 个变更文件',
      freshnessNeedFull: '已过期：{n} 个非代码文件在索引后发生变更，代码增量更新无法刷新它们；请运行“全面抽取”重建基线（需要 LLM 后端与 API Key）。',
      freshnessNeedFullUnknown: '已过期：有非代码文件在索引后发生变更，代码增量更新无法刷新它们；请运行“全面抽取”重建基线（需要 LLM 后端与 API Key）。',
      freshnessCanUpdate: '已过期：检测到可增量刷新的代码变更，请运行“增量更新”。',
      freshnessStaleHint: '已过期：运行“增量更新”或“全面抽取”以刷新图谱。',
      artifactPresent: '已生成',
      artifactMissing: '未生成',
      openHtml: '打开交互图',
      htmlMissing: '还没有 graph.html，可在导出格式中选择 HTML 后导出。',
      viewerTitle: '交互图',
      viewerHint: '在窗口内打开 graph.html 交互视图；关闭后回到工作台。',
      viewerClose: '关闭',
      viewerReload: '重新加载',
      viewerLoading: '正在加载交互图…',
      viewerLoadSlow: '加载较慢时请检查网络：交互视图需要从 unpkg.com 获取 vis-network。',
      exporting: '正在导出 {format}…',
      exportWorkingHint: '大型图谱可能需要数十秒，完成后会在这里显示结果；完整日志保留在页面底部。',
      exportDone: '导出完成：{format}',
      exportFailed: '导出失败：{format}',
      exportHint: '结果已写入项目的 graphify-out/ 目录；详细输出见下方“构建日志”。',
      exportFailedHint: '完整错误输出见下方“构建日志”。',
      showReport: '查看报告',
      hideReport: '收起报告',
      exportLabel: '导出格式',
      export: '导出',
      exportWiki: '生成 Wiki',
      formatWiki: 'Wiki 文章',
      formatHtml: '交互 HTML',
      formatSvg: 'SVG 图',
      formatGraphml: 'GraphML',
      formatObsidian: 'Obsidian 仓库',
      godNodes: '上帝节点（连接最多）',
      godNodesEmpty: '暂无数据：重新运行“构建索引”可生成分析。',
      communityList: '社区 Top',
      communityEmpty: '暂无社区数据。',
      communitySize: '{n} 个节点',
      reportTitle: 'GRAPH_REPORT.md',
      reportLoading: '正在读取报告…',
      reportMissing: '还没有生成报告。',
      logTitle: '构建日志',
      building: '正在执行…',
      buildDone: '完成',
      buildFailed: '失败',
      buildCancelled: '已取消',
      buildStarting: '正在分析工作区范围并启动后台构建…',
      cancelBuild: '取消构建',
      cancelling: '正在取消…',
      cancelHint: '只结束当前构建进程，不会删除已有图谱。',
      logFileHint: '构建在后台运行并写入 graphify-out/.dsh-graphify-build.log；离开本页再回来会继续显示进度和结果。',
      scopeTitle: '自动扫描范围',
      scopeHint: '首次构建会自动盘点整个工作区：工程规则跳过模型、备份、重复工作树等无需建图的目录，AI 复核拿不准的目录；AI 只看目录名称/大小/扩展名等清单，不看文件内容，未配置 Key 时只用规则。',
      scopeDisabled: '自动扫描范围已关闭（scope.enabled=false），将构建整个项目。',
      scopeReanalyze: '重新分析范围',
      scopeReanalyzing: '正在分析…',
      scopeAnalyzing: '正在分析工作区范围…',
      scopeNoPlan: '尚未分析扫描范围；下次构建会自动分析，也可以点“重新分析范围”。',
      scopeSummary: '本次索引 {included} 个目录（{files} 个文件 / {size}，代码 {code} 个）；跳过 {skipped} 个目录（{skippedFiles} 个文件 / {skippedSize}）',
      scopeTotal: '全工作区共 {files} 个文件 / {size}，本次纳入 {includedFiles} 个。',
      scopeSkippedTitle: '已跳过的目录',
      scopeWarnings: '提示',
      scopeAiUsed: 'AI 复核：{model}（{seconds}s）',
      scopeAiSummary: 'AI 结论：{summary}',
      scopeAiNoKey: 'AI 未运行：未找到 API Key，已用工程规则完成判断。',
      scopeAiDisabled: 'AI 复核已关闭（scope.ai=false），仅使用工程规则。',
      scopeAiFailed: 'AI 复核失败，已回退到工程规则：{error}',
      'scopeReason_bulk-assets': '大体积资源/模型（代码占比低）',
      'scopeReason_backup-dir': '备份目录',
      'scopeReason_worktree-duplicate': '重复工作树/检出副本',
      'scopeReason_hidden-dir': '隐藏配置目录',
      'scopeReason_deps-or-cache': '依赖或缓存目录',
      'scopeReason_ai-exclude': 'AI 判定无需建图',
      'scopeReason_ai-include': 'AI 判定纳入',
      'scopeReason_default-include': '纳入索引',
      buildEmptyLog: '（CLI 没有输出）',
      graphFile: '图谱文件',
      runtimeLabel: '运行时',
      version: '版本',
      noData: '—',
      graphUnreadable: '图谱文件无法读取，统计暂显示为 0。',
      languageNote: '也可以直接在对话里用 graphify_* 工具或 /graphify 命令查询图谱。',
    };

    /** English copy. */
    const en = {
      panel: 'Graphify',
      title: 'Graphify',
      subtitle: 'Codebase knowledge graph: nodes, relations, communities, and confidence from local AST parsing',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      update: 'Update',
      full: 'Full extract',
      build: 'Build index',
      buildHint: 'Build index: local AST parsing, no API key. Update: re-extract changed files only. Full: also extracts docs/images and needs an LLM backend and API key.',
      pathLabel: 'Project directory',
      pathPlaceholder: 'Absolute path of a registered workspace',
      apply: 'Apply',
      workspaceLabel: 'Registered workspace',
      workspacePick: 'Choose a workspace…',
      projectLabel: 'Project',
      loading: 'Reading the graph…',
      emptyTitle: 'No knowledge graph yet',
      emptyBody: 'Indexing runs locally on the AST: no API key, and your sources are never modified.',
      emptyAction: 'Build now',
      missingCliTitle: 'graphify CLI not found',
      missingCliBody: 'Install or configure it in a terminal, then refresh this page:',
      missingCliHint: 'You can also check `cliCommand` in the plugin configuration or add it to PATH.',
      errorTitle: 'Could not read the graph',
      errorPathHint: 'Only registered workspaces can be opened. Pick a project above, or add that directory as a workspace in DSH.',
      retry: 'Retry',
      nodes: 'Nodes',
      edges: 'Edges',
      communities: 'Communities',
      graphSize: 'Graph size',
      confidence: 'Confidence',
      extracted: 'extracted',
      inferred: 'inferred',
      ambiguous: 'ambiguous',
      confidenceLine: 'Confidence mix',
      report: 'Report',
      html: 'Interactive graph',
      wiki: 'Wiki',
      freshness: 'Freshness',
      fresh: 'fresh',
      stale: 'stale',
      unknown: 'unknown',
      freshnessFresh: 'fresh',
      freshnessStale: 'stale',
      freshnessUnknown: 'unknown',
      changedFiles: '{n} changed files',
      freshnessNeedFull: 'Stale: {n} non-code files changed since indexing. Incremental code updates cannot refresh them; run Full extract to rebuild the baseline (needs an LLM backend and API key).',
      freshnessNeedFullUnknown: 'Stale: non-code files changed since indexing. Incremental code updates cannot refresh them; run Full extract to rebuild the baseline (needs an LLM backend and API key).',
      freshnessCanUpdate: 'Stale: code changes can be refreshed with Update.',
      freshnessStaleHint: 'Stale: run Update or Full extract to refresh the graph.',
      artifactPresent: 'available',
      artifactMissing: 'missing',
      openHtml: 'Open interactive graph',
      htmlMissing: 'No graph.html yet — choose HTML as the export format to generate it.',
      viewerTitle: 'Interactive graph',
      viewerHint: 'Opens graph.html inside this window; close it to return to the workbench.',
      viewerClose: 'Close',
      viewerReload: 'Reload',
      viewerLoading: 'Loading interactive graph…',
      viewerLoadSlow: 'If loading is slow, check the network: the interactive view fetches vis-network from unpkg.com.',
      exporting: 'Exporting {format}…',
      exportWorkingHint: 'Large graphs can take tens of seconds; the result appears here when done. The full log stays at the bottom of the page.',
      exportDone: 'Export complete: {format}',
      exportFailed: 'Export failed: {format}',
      exportHint: 'Output was written under the project graphify-out/ directory; see the build log below for full details.',
      exportFailedHint: 'See the build log below for the full error output.',
      showReport: 'Show report',
      hideReport: 'Hide report',
      exportLabel: 'Export format',
      export: 'Export',
      exportWiki: 'Export wiki',
      formatWiki: 'Wiki pages',
      formatHtml: 'Interactive HTML',
      formatSvg: 'SVG diagram',
      formatGraphml: 'GraphML',
      formatObsidian: 'Obsidian vault',
      godNodes: 'God nodes (most connected)',
      godNodesEmpty: 'No analysis yet — run "Build index" to regenerate it.',
      communityList: 'Top communities',
      communityEmpty: 'No communities yet.',
      communitySize: '{n} nodes',
      reportTitle: 'GRAPH_REPORT.md',
      reportLoading: 'Reading the report…',
      reportMissing: 'No report generated yet.',
      logTitle: 'Build log',
      building: 'Running…',
      buildDone: 'Done',
      buildFailed: 'Failed',
      buildCancelled: 'Cancelled',
      buildStarting: 'Analyzing the workspace scope and starting a background build…',
      cancelBuild: 'Cancel build',
      cancelling: 'Cancelling…',
      cancelHint: 'Stops the running build process; the existing graph is kept.',
      logFileHint: 'The build runs in the background and writes graphify-out/.dsh-graphify-build.log; leave this page and come back to resume watching its progress and result.',
      scopeTitle: 'Automatic scan scope',
      scopeHint: 'The first build inventories the whole workspace: engineering rules skip models, backups, duplicate worktrees and other folders that do not need a graph; an AI reviews the ambiguous folders. The AI only sees a directory list (names, sizes, extensions) — never file contents. Without an API key, rules alone decide.',
      scopeDisabled: 'Automatic scan scope is disabled (scope.enabled=false); the whole project will be built.',
      scopeReanalyze: 'Re-analyze scope',
      scopeReanalyzing: 'Analyzing…',
      scopeAnalyzing: 'Analyzing workspace scope…',
      scopeNoPlan: 'No scan scope analyzed yet; the next build analyzes it automatically, or click “Re-analyze scope”.',
      scopeSummary: 'Indexing {included} folders ({files} files / {size}, {code} code files); skipping {skipped} folders ({skippedFiles} files / {skippedSize})',
      scopeTotal: 'Workspace total: {files} files / {size}; {includedFiles} files in scope.',
      scopeSkippedTitle: 'Skipped folders',
      scopeWarnings: 'Notes',
      scopeAiUsed: 'AI review: {model} ({seconds}s)',
      scopeAiSummary: 'AI verdict: {summary}',
      scopeAiNoKey: 'AI review skipped: no API key found; engineering rules decided.',
      scopeAiDisabled: 'AI review disabled (scope.ai=false); engineering rules only.',
      scopeAiFailed: 'AI review failed; fell back to engineering rules: {error}',
      'scopeReason_bulk-assets': 'bulk assets / models (low code share)',
      'scopeReason_backup-dir': 'backup directory',
      'scopeReason_worktree-duplicate': 'duplicate worktree/checkout',
      'scopeReason_hidden-dir': 'hidden configuration directory',
      'scopeReason_deps-or-cache': 'dependency or cache directory',
      'scopeReason_ai-exclude': 'excluded by AI review',
      'scopeReason_ai-include': 'kept by AI review',
      'scopeReason_default-include': 'in scope',
      buildEmptyLog: '(the CLI produced no output)',
      graphFile: 'Graph file',
      runtimeLabel: 'Runtime',
      version: 'Version',
      noData: '—',
      graphUnreadable: 'The graph file could not be read; stats show zero for now.',
      languageNote: 'Agents can also query the graph directly through the graphify_* tools or the /graphify command.',
    };

    /** Page styles: Harness theme tokens only, scoped under .gwb-. */
    const CSS = `
.gwb-page{--gwb-fg:var(--dsw-alias-label-primary);--gwb-fg2:var(--dsw-alias-label-secondary);--gwb-bg:var(--dsw-alias-bg-base);--gwb-surface:var(--dsw-alias-bg-layer-1);--gwb-surface2:var(--dsw-alias-bg-layer-2);--gwb-border:var(--dsw-alias-border-l1);--gwb-border2:var(--dsw-alias-border-l2);--gwb-brand:var(--dsw-alias-brand-primary);--gwb-success:var(--dsw-alias-state-success-primary);--gwb-warn:var(--dsw-alias-state-warn-primary);--gwb-idle:var(--dsw-alias-state-idle-primary);--gwb-error:var(--dsw-alias-state-error-primary);--gwb-sidebar:var(--dsw-specific-sidebar-fill);height:100%;min-height:0;display:flex;color:var(--gwb-fg);background:var(--gwb-bg);font-size:14px;line-height:1.6;overflow:hidden;box-sizing:border-box}
.gwb-page *,.gwb-page *::before,.gwb-page *::after{box-sizing:border-box}
.gwb-scroll{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable}
.gwb-content{max-width:1040px;margin:0 auto;padding:0 clamp(16px,4vw,48px) 48px}
.gwb-heading{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px 16px;margin-bottom:16px;padding-top:28px}
.gwb-heading h1{margin:0;font-size:20px;font-weight:600;line-height:28px;letter-spacing:-.01em}
.gwb-subtitle{margin:2px 0 0;color:var(--gwb-fg2);font-size:12px;line-height:18px;max-width:660px}
.gwb-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.gwb-btn{min-height:32px;padding:0 12px;border-radius:16px;border:.5px solid var(--gwb-border2);background:transparent;color:var(--gwb-fg);font:inherit;font-size:13px;line-height:20px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:background .15s,border-color .15s,color .15s;text-decoration:none;white-space:nowrap}
.gwb-btn:hover{background:var(--gwb-surface2);border-color:var(--gwb-brand)}
.gwb-btn:focus-visible{outline:2px solid var(--gwb-brand);outline-offset:2px}
.gwb-btn[disabled],.gwb-btn[aria-disabled="true"]{opacity:.5;cursor:default;pointer-events:none}
.gwb-btn-primary{border-color:var(--gwb-brand);color:var(--gwb-brand);background:transparent;background:color-mix(in srgb,var(--gwb-brand) 12%,transparent)}
.gwb-btn-primary:hover{background:color-mix(in srgb,var(--gwb-brand) 20%,transparent);border-color:var(--gwb-brand)}
.gwb-btn-ghost{border-color:transparent}
.gwb-btn-ghost:hover{border-color:transparent;background:var(--gwb-surface2)}
.gwb-btn-sm{min-height:26px;padding:0 10px;font-size:12px;line-height:18px;border-radius:13px}
.gwb-log-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.gwb-scope-summary{font-size:13px;color:var(--gwb-fg);margin-bottom:4px;line-height:1.6}
.gwb-scope-details{margin-top:8px}
.gwb-scope-details summary{cursor:pointer;font-size:12px;color:var(--gwb-fg2)}
.gwb-scope-list{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:2px;max-height:220px;overflow:auto}
.gwb-scope-item{display:flex;align-items:baseline;gap:10px;font-size:12px;padding:3px 6px;border-radius:8px;min-width:0}
.gwb-scope-item:hover{background:var(--gwb-surface2)}
.gwb-scope-warnings{margin-top:8px;font-size:12px;line-height:1.6;color:var(--gwb-warn);word-break:break-word}
.gwb-scope-hint{margin-top:8px;font-size:12px;line-height:1.6}
.gwb-path{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 10px}
.gwb-select{height:36px;max-width:230px;min-width:0;border:.5px solid var(--gwb-border2);border-radius:12px;background:var(--gwb-bg);color:var(--gwb-fg);font:inherit;font-size:13px;padding:0 10px;outline:none}
.gwb-select option{background:var(--gwb-bg);color:var(--gwb-fg)}
.gwb-select:focus-visible{border-color:var(--gwb-brand);outline:2px solid var(--gwb-brand);outline-offset:1px}
.gwb-select[disabled]{opacity:.5}
.gwb-input{flex:1 1 260px;min-width:0;height:36px;border:.5px solid var(--gwb-border2);border-radius:12px;background:transparent;color:var(--gwb-fg);font:inherit;font-size:13px;padding:0 12px;outline:none;transition:border-color .15s}
.gwb-input:focus{border-color:var(--gwb-brand)}
.gwb-input:focus-visible{outline:2px solid var(--gwb-brand);outline-offset:1px;border-color:var(--gwb-brand)}
.gwb-input::placeholder{color:var(--gwb-fg2);opacity:.8}
.gwb-muted{color:var(--gwb-fg2);font-size:12px;line-height:18px}
.gwb-meta-line{margin:0 0 12px;word-break:break-all}
.gwb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:12px;margin-bottom:12px}
.gwb-tile{border:.5px solid var(--gwb-border);border-radius:12px;padding:12px 14px;background:var(--gwb-surface);min-width:0}
.gwb-tile-label{color:var(--gwb-fg2);font-size:12px;line-height:18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gwb-tile-value{font-size:22px;font-weight:600;line-height:30px;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gwb-tile-foot{color:var(--gwb-fg2);font-size:11px;line-height:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gwb-badges{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}
.gwb-badge{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:2px 9px;font-size:11px;line-height:16px;border:.5px solid var(--gwb-border);color:var(--gwb-fg2);background:transparent;white-space:nowrap}
.gwb-badge-on{color:var(--gwb-fg);border-color:var(--gwb-border2)}
.gwb-dot{width:7px;height:7px;border-radius:50%;display:inline-block;flex:none}
.gwb-ok{color:var(--gwb-success)}
.gwb-warn{color:var(--gwb-warn)}
.gwb-off{color:var(--gwb-idle)}
.gwb-confidence{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;line-height:18px;color:var(--gwb-fg2);margin:0 0 14px}
.gwb-chip{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.gwb-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 14px}
.gwb-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;margin-bottom:14px}
.gwb-card{border:.5px solid var(--gwb-border);border-radius:12px;padding:14px 16px;background:var(--gwb-surface);min-width:0;margin-bottom:14px}
.gwb-row .gwb-card{margin-bottom:0}
.gwb-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.gwb-card h2{margin:0;font-size:13px;font-weight:600;color:var(--gwb-fg2)}
.gwb-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.gwb-list-row{display:flex;align-items:baseline;gap:10px;padding:4px 6px;border-radius:8px;min-width:0}
.gwb-list-row:hover{background:var(--gwb-surface2)}
.gwb-rank{width:18px;flex:none;color:var(--gwb-fg2);font-size:12px;text-align:right;font-variant-numeric:tabular-nums}
.gwb-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.gwb-meta{flex:none;color:var(--gwb-fg2);font-size:12px;font-variant-numeric:tabular-nums}
.gwb-notice{border-radius:10px;padding:11px 14px;font-size:12px;line-height:20px;margin-bottom:14px;display:flex;gap:10px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;background:var(--gwb-sidebar);color:var(--gwb-fg2)}
.gwb-notice > div{min-width:0;flex:1 1 220px}
.gwb-notice strong{font-weight:600;color:var(--gwb-fg);display:block}
.gwb-notice-error{border:.5px solid var(--gwb-error);background:transparent}
.gwb-notice-warn{border:.5px solid var(--gwb-warn);background:transparent}
.gwb-notice-ok{border:.5px solid var(--gwb-success);background:transparent}
.gwb-notice-running{border:.5px solid var(--gwb-brand);background:transparent}
.gwb-export-notice{margin:0 0 14px}
.gwb-export-detail{word-break:break-word;color:var(--gwb-fg);margin-top:2px;font-size:12px;line-height:18px;white-space:pre-wrap}
.gwb-error-text{word-break:break-word;color:var(--gwb-fg2)}
.gwb-code{margin:6px 0 0;padding:8px 10px;border-radius:8px;background:var(--gwb-surface2);border:.5px solid var(--gwb-border);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-word;color:var(--gwb-fg);overflow-x:auto;max-height:120px}
.gwb-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:10px;padding:56px 20px;color:var(--gwb-fg2)}
.gwb-empty h2{margin:0;font-size:15px;font-weight:600;color:var(--gwb-fg)}
.gwb-empty p{margin:0;max-width:460px;font-size:13px;line-height:1.65}
.gwb-glyph{color:var(--gwb-brand);margin-bottom:4px}
.gwb-loading{display:flex;align-items:center;gap:8px;padding:28px 4px;color:var(--gwb-fg2);font-size:13px}
.gwb-spinner{width:14px;height:14px;border-radius:50%;border:2px solid var(--gwb-border2);border-top-color:var(--gwb-brand);animation:gwb-spin .8s linear infinite;flex:none}
@keyframes gwb-spin{to{transform:rotate(360deg)}}
.gwb-report pre,.gwb-log pre{max-height:360px;overflow:auto;margin:0;padding:12px;border-radius:10px;background:var(--gwb-surface2);border:.5px solid var(--gwb-border);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.55;white-space:pre-wrap;word-break:break-word;color:var(--gwb-fg)}
.gwb-log pre{max-height:240px;color:var(--gwb-fg2)}
.gwb-phase{font-size:11px;line-height:16px;padding:1px 8px;border-radius:999px;border:.5px solid var(--gwb-border);color:var(--gwb-fg2);white-space:nowrap}
.gwb-phase-running{color:var(--gwb-brand);border-color:var(--gwb-brand)}
.gwb-phase-done{color:var(--gwb-success);border-color:var(--gwb-success)}
.gwb-phase-failed{color:var(--gwb-error);border-color:var(--gwb-error)}
.gwb-viewer{position:fixed;inset:0;z-index:1000;display:flex;padding:clamp(8px,2vw,24px);background:color-mix(in srgb,var(--gwb-fg) 45%,transparent)}
.gwb-viewer-panel{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--gwb-bg);border:.5px solid var(--gwb-border2);border-radius:14px;overflow:hidden;box-shadow:0 18px 48px color-mix(in srgb,var(--gwb-fg) 25%,transparent)}
.gwb-viewer-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 14px;border-bottom:.5px solid var(--gwb-border);background:var(--gwb-surface)}
.gwb-viewer-title{font-size:14px;font-weight:600}
.gwb-viewer-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.gwb-viewer-body{position:relative;flex:1;min-height:0;background:var(--gwb-surface)}
.gwb-viewer-frame{display:block;width:100%;height:100%;border:0;background:var(--gwb-surface)}
.gwb-viewer-loading{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--gwb-fg2);font-size:13px;background:var(--gwb-surface);pointer-events:none}
.gwb-viewer-foot{padding:7px 14px;border-top:.5px solid var(--gwb-border);background:var(--gwb-surface);font-size:11px;line-height:16px;color:var(--gwb-fg2)}
@media (max-width:900px){.gwb-row{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){.gwb-heading{padding-top:18px}.gwb-heading h1{font-size:18px}.gwb-select{max-width:none;flex:1 1 100%}.gwb-input{flex:1 1 100%}.gwb-toolbar .gwb-select{flex:1 1 100%}.gwb-notice{flex-direction:column}.gwb-notice .gwb-btn{align-self:flex-start}.gwb-viewer{padding:6px}.gwb-viewer-head{padding:8px 10px}}
@media (prefers-reduced-motion:reduce){.gwb-spinner{animation:none}}
`;

    /**
     * Original graph-node glyph in the current color: one hub, three leaves,
     * and a bridge between the two upper leaves.
     * @param props - size in pixels (default 20).
     * @returns Decorative SVG icon.
     */
    function GraphifyGlyph(props) {
      const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 20;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 20 20',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          focusable: false,
          style: { display: 'block' },
        },
        h('path', { d: 'M4.1 5.2 10 10M15.9 5.2 10 10M10 10v6.4M4.1 5.2Q10 1.6 15.9 5.2' }),
        h('circle', { cx: 10, cy: 10, r: 2.2, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 4.1, cy: 5.2, r: 1.6, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 15.9, cy: 5.2, r: 1.6, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 10, cy: 16.4, r: 1.6, fill: 'currentColor', stroke: 'none' }),
      );
    }

    /**
     * Sidebar entry glyph; the sidebar supplies `size` and `active`.
     * @param props - the sidebar's icon share.
     * @returns Decorative graph icon.
     */
    function GraphifyIcon(props) {
      return h(GraphifyGlyph, { size: typeof props?.size === 'number' && props.size > 0 ? props.size : 18 });
    }

    /** Detect Chinese from the browser environment for the no-locale fallback. */
    function detectLanguage() {
      try {
        const nav = typeof navigator !== 'undefined' ? navigator : null;
        const languages =
          nav && Array.isArray(nav.languages) && nav.languages.length > 0
            ? nav.languages
            : nav && typeof nav.language === 'string'
              ? [nav.language]
              : [];
        for (const language of languages) {
          if (typeof language === 'string' && language.toLowerCase().startsWith('zh')) return 'zh';
        }
        const documentLanguage =
          typeof document !== 'undefined' && document.documentElement ? document.documentElement.lang : '';
        if (typeof documentLanguage === 'string' && documentLanguage.toLowerCase().startsWith('zh')) return 'zh';
      } catch {
        // Browser globals may be absent in tests; fall back to English.
      }
      return 'en';
    }

    /**
     * Minimal translator used when ctx.locale is unavailable.
     * @returns translate(key, params) function.
     */
    function createFallbackTranslator() {
      const dictionary = detectLanguage() === 'zh' ? zh : en;
      return (key, params) => {
        const template =
          typeof dictionary[key] === 'string' ? dictionary[key] : typeof en[key] === 'string' ? en[key] : key;
        if (params === null || typeof params !== 'object') return template;
        return template.replace(/\{(\w+)\}/g, (match, name) =>
          Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
        );
      };
    }

    /** Build an Error carrying an optional API error code. */
    function apiError(message, code) {
      const error = new Error(message);
      if (typeof code === 'string' && code !== '') error.code = code;
      return error;
    }

    /** Human-readable message from an unknown thrown value. */
    function errorMessage(error) {
      if (error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== '') {
        return error.message;
      }
      return String(error);
    }

    /**
     * Fetch one plugin API route and unwrap its `{ ok, value }` envelope.
     * @param route - route path below the API base.
     * @param init - optional fetch init.
     * @returns The unwrapped value.
     */
    async function callApi(route, init) {
      const response = await fetch(`${API_BASE}${route}`, { credentials: 'same-origin', ...init });
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw apiError(`HTTP ${response.status}`, '');
      }
      if (payload === null || typeof payload !== 'object') throw apiError(`HTTP ${response.status}`, '');
      if (payload.ok !== true) {
        const detail = payload.error !== null && typeof payload.error === 'object' ? payload.error : {};
        const message =
          typeof detail.message === 'string' && detail.message !== '' ? detail.message : `HTTP ${response.status}`;
        throw apiError(message, typeof detail.code === 'string' ? detail.code : '');
      }
      return payload.value;
    }

    /**
     * Fetch one text/markdown route; a JSON error envelope becomes an Error message.
     * @param route - route path below the API base.
     * @param init - optional fetch init.
     * @returns Response text.
     */
    async function callText(route, init) {
      const response = await fetch(`${API_BASE}${route}`, { credentials: 'same-origin', ...init });
      if (!response.ok) {
        let message = `HTTP ${response.status}`;
        let code = '';
        try {
          const payload = await response.json();
          if (payload && typeof payload === 'object' && payload.error && typeof payload.error.message === 'string') {
            message = payload.error.message;
            code = typeof payload.error.code === 'string' ? payload.error.code : '';
          }
        } catch {
          // Non-JSON error body: keep the HTTP status.
        }
        throw apiError(message, code);
      }
      return response.text();
    }

    /** Project directory passed through `?path=` on the page URL, if any. */
    function readUrlPath() {
      try {
        const search = typeof window !== 'undefined' && window.location ? window.location.search : '';
        const value = new URLSearchParams(search).get('path');
        return typeof value === 'string' ? value.trim() : '';
      } catch {
        return '';
      }
    }

    /** Read the remembered project path. */
    function storedPath() {
      try {
        const value = window.localStorage.getItem(STORAGE_KEY);
        return typeof value === 'string' ? value.trim() : '';
      } catch {
        return '';
      }
    }

    /** Remember the project path across page reloads. */
    function rememberPath(value) {
      try {
        if (typeof value === 'string' && value !== '') window.localStorage.setItem(STORAGE_KEY, value);
      } catch {
        // Storage may be unavailable in private windows; the page still works.
      }
    }

    /** Window-aware path comparison (Windows paths are case-insensitive). */
    function pathEquals(left, right) {
      if (typeof left !== 'string' || typeof right !== 'string') return false;
      if (left === right) return true;
      const windowsLike = /^[A-Za-z]:[\\/]/.test(left) || /^[A-Za-z]:[\\/]/.test(right);
      return windowsLike && left.toLowerCase() === right.toLowerCase();
    }

    /** Human-readable byte count. */
    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
      if (bytes < 1024) return `${bytes} B`;
      const units = ['KB', 'MB', 'GB'];
      let value = bytes / 1024;
      let index = 0;
      while (value >= 1024 && index < units.length - 1) {
        value /= 1024;
        index += 1;
      }
      return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[index]}`;
    }

    /** Thousands-separated integer count. */
    function formatCount(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—';
      return Math.round(value).toLocaleString('en-US');
    }

    /** Percentage of a total, safe for a zero total. */
    function percentOf(value, total) {
      if (typeof value !== 'number' || !Number.isFinite(value) || total <= 0) return 0;
      return Math.round((value / total) * 100);
    }

    /**
     * One metric tile.
     * @param props - label, value, and optional footnote.
     * @returns Tile element.
     */
    function StatTile({ label, value, foot }) {
      return h(
        'div',
        { className: 'gwb-tile' },
        h('div', { className: 'gwb-tile-label', title: label }, label),
        h('div', { className: 'gwb-tile-value', title: String(value) }, value),
        foot ? h('div', { className: 'gwb-tile-foot', title: foot }, foot) : null,
      );
    }

    /**
     * One artifact badge.
     * @param props - label and presence flag.
     * @returns Badge element.
     */
    function ArtifactBadge({ label, present, t }) {
      const stateLabel = present ? t('artifactPresent') : t('artifactMissing');
      const text = `${label}: ${stateLabel}`;
      return h(
        'span',
        { className: present ? 'gwb-badge gwb-badge-on' : 'gwb-badge', title: text, 'aria-label': text },
        h('span', { className: present ? 'gwb-ok' : 'gwb-off', 'aria-hidden': true }, present ? '●' : '○'),
        label,
      );
    }

    /**
     * Freshness badge with its reason as the tooltip.
     * @param props - freshness record.
     * @returns Badge element.
     */
    function FreshnessBadge({ freshness, t }) {
      const state = freshness?.state === 'fresh' || freshness?.state === 'stale' ? freshness.state : 'unknown';
      const tone = state === 'fresh' ? 'gwb-ok' : state === 'stale' ? 'gwb-warn' : 'gwb-off';
      const label =
        state === 'fresh' ? t('freshnessFresh') : state === 'stale' ? t('freshnessStale') : t('freshnessUnknown');
      const parts = [];
      if (typeof freshness?.reason === 'string' && freshness.reason !== '') parts.push(freshness.reason);
      if (typeof freshness?.changedFilesCount === 'number' && freshness.changedFilesCount > 0) {
        parts.push(t('changedFiles', { n: freshness.changedFilesCount }));
      }
      return h(
        'span',
        { className: 'gwb-badge gwb-badge-on', title: parts.join(' · ') },
        h('span', { className: `gwb-dot ${tone}`, style: { background: 'currentColor' }, 'aria-hidden': true }),
        `${t('freshness')}: ${label}`,
      );
    }

    /**
     * Localized inline explanation for a stale graph, derived from the
     * structured auto-update eligibility attached by the status route. Keeps
     * "build finished" and "stale" from looking contradictory without relying
     * on a hover-only tooltip or parsing English reason strings.
     * @param props - freshness record and translator.
     * @returns Notice element or null when the graph is not stale.
     */
    function FreshnessNote({ freshness, t }) {
      if (freshness?.state !== 'stale') return null;
      const auto = freshness?.autoUpdate && typeof freshness.autoUpdate === 'object' ? freshness.autoUpdate : null;
      let text = t('freshnessStaleHint');
      if (auto && auto.kind === 'eligible') {
        text = t('freshnessCanUpdate');
      } else if (auto && auto.kind === 'requires-full-refresh') {
        const n = typeof auto.unsupportedCount === 'number' && auto.unsupportedCount > 0 ? auto.unsupportedCount : null;
        text = n !== null ? t('freshnessNeedFull', { n }) : t('freshnessNeedFullUnknown');
      }
      return h(
        'div',
        { className: 'gwb-notice gwb-notice-warn', role: 'status', 'aria-live': 'polite' },
        h('div', null, text),
      );
    }

    /**
     * Render the Graphify workbench page.
     * @param props - injected translator.
     * @returns Page element.
     */
    function GraphifyPage(props) {
      const t = typeof props?.t === 'function' ? props.t : createFallbackTranslator();
      const aliveRef = React.useRef(true);
      const initialPathRef = React.useRef(null);
      if (initialPathRef.current === null) initialPathRef.current = readUrlPath() || storedPath();
      const [booted, setBooted] = React.useState(false);
      const [workspaces, setWorkspaces] = React.useState([]);
      const [inputPath, setInputPath] = React.useState(initialPathRef.current);
      const [projectPath, setProjectPath] = React.useState(initialPathRef.current);
      const [state, setState] = React.useState({ phase: 'loading', value: null, error: '', code: '' });
      const [reloadTick, setReloadTick] = React.useState(0);
      const [busy, setBusy] = React.useState('');
      const [log, setLog] = React.useState({ text: '', phase: '' });
      const [report, setReport] = React.useState({ open: false, phase: 'idle', text: '', error: '' });
      const [exportFormat, setExportFormat] = React.useState('wiki');
      const [exportNotice, setExportNotice] = React.useState({ phase: '', format: '', text: '' });
      const [viewer, setViewer] = React.useState({ open: false, reload: 0, loading: false });
      const exportNoticeRef = React.useRef(null);
      const reportAbortRef = React.useRef(null);
      const reportSeqRef = React.useRef(0);
      const statusAbortRef = React.useRef(null);
      const scopeAbortRef = React.useRef(null);
      const pollStateRef = React.useRef({ stopped: true, timer: null, controller: null, refreshed: false });
      const [scope, setScope] = React.useState({ plan: null, loading: false, error: '', enabled: true });
      const [cancelling, setCancelling] = React.useState(false);

      // Unmount cleanup: ignore late responses and abort in-flight reads.
      React.useEffect(() => {
        aliveRef.current = true;
        return () => {
          aliveRef.current = false;
          reportSeqRef.current += 1;
          try {
            statusAbortRef.current?.abort();
          } catch {
            // Already settled.
          }
          try {
            reportAbortRef.current?.abort();
          } catch {
            // Already settled.
          }
          try {
            scopeAbortRef.current?.abort();
          } catch {
            // Already settled.
          }
          // Stop watching a background job, but never cancel the job itself:
          // the server keeps building and the page re-attaches on return.
          const poll = pollStateRef.current;
          if (poll) {
            poll.stopped = true;
            if (poll.timer) clearTimeout(poll.timer);
            poll.timer = null;
            try {
              poll.controller?.abort();
            } catch {
              // Already settled.
            }
            poll.controller = null;
          }
        };
      }, []);

      // Close the in-app interactive graph with Escape while it is open.
      React.useEffect(() => {
        if (!viewer.open) return undefined;
        const onKeyDown = (event) => {
          if (event && event.key === 'Escape') setViewer((previous) => ({ ...previous, open: false }));
        };
        try {
          window.addEventListener('keydown', onKeyDown);
        } catch {
          return undefined;
        }
        return () => {
          try {
            window.removeEventListener('keydown', onKeyDown);
          } catch {
            // Ignore.
          }
        };
      }, [viewer.open]);

      // Keep the export status visible after the user clicks Export.
      React.useEffect(() => {
        if (exportNotice.phase === '') return;
        try {
          exportNoticeRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
        } catch {
          // Non-browser test shims have no layout.
        }
      }, [exportNotice.phase, exportNotice.format, exportNotice.text]);

      // First load: fetch the allowed workspace list and decide the initial project.
      // Precedence: URL ?path → remembered path → first registered workspace → server default.
      React.useEffect(() => {
        let cancelled = false;
        (async () => {
          let projects = [];
          let defaultProject = '';
          try {
            const value = await callApi('/api/workspaces');
            if (Array.isArray(value?.projects)) {
              projects = value.projects.filter(
                (entry) => entry !== null && typeof entry === 'object' && typeof entry.path === 'string' && entry.path !== '',
              );
            }
            if (typeof value?.defaultProject === 'string') defaultProject = value.defaultProject;
          } catch {
            // The workspace list is only a convenience; status still resolves the default project.
          }
          if (cancelled || !aliveRef.current) return;
          setWorkspaces(projects);
          let next = typeof initialPathRef.current === 'string' ? initialPathRef.current : '';
          if (next === '') next = (projects[0] && projects[0].path) || defaultProject || '';
          initialPathRef.current = next;
          setInputPath(next);
          setProjectPath(next);
          if (next !== '') rememberPath(next);
          setBooted(true);
        })();
        return () => {
          cancelled = true;
        };
      }, []);

      const refresh = React.useCallback(() => {
        setReloadTick((tick) => tick + 1);
      }, []);

      // Stop watching the current job's poll loop (does NOT cancel the server job).
      const stopPolling = React.useCallback(() => {
        const st = pollStateRef.current;
        if (!st) return;
        st.stopped = true;
        if (st.timer) {
          clearTimeout(st.timer);
          st.timer = null;
        }
        try {
          st.controller?.abort();
        } catch {
          // Already settled.
        }
        st.controller = null;
      }, []);

      // Reflect one build-job snapshot in the local busy/log/scope state.
      const applyJobView = React.useCallback(
        (jobView) => {
          if (!aliveRef.current || !jobView) return;
          const active = jobView.status === 'analyzing' || jobView.status === 'running';
          const phase = active
            ? 'running'
            : jobView.status === 'succeeded'
              ? 'done'
              : jobView.status === 'cancelled'
                ? 'cancelled'
                : 'failed';
          const text =
            typeof jobView.log === 'string' && jobView.log !== ''
              ? jobView.log
              : active
                ? t('buildStarting')
                : t('buildEmptyLog');
          setLog({ text, phase });
          if (jobView.plan) setScope((previous) => ({ ...previous, plan: jobView.plan, loading: false, error: '' }));
          if (active) {
            setBusy(jobView.mode || 'code');
          } else {
            setBusy('');
            setCancelling(false);
          }
        },
        [t],
      );

      // Poll the current job for this project; stops on terminal status and refreshes stats once.
      const pollJob = React.useCallback(() => {
        const st = pollStateRef.current;
        if (!st || st.stopped || !aliveRef.current) return;
        const current = st;
        const query = `?path=${encodeURIComponent(projectPath)}`;
        current.controller = new AbortController();
        callApi(`/api/build/jobs/current${query}`, { signal: current.controller.signal })
          .then((value) => {
            if (!aliveRef.current || current.stopped) return;
            const jobView = value?.job || null;
            if (!jobView) {
              current.stopped = true;
              return;
            }
            applyJobView(jobView);
            if (jobView.status === 'analyzing' || jobView.status === 'running') {
              current.timer = setTimeout(pollJob, 800);
            } else {
              current.stopped = true;
              if (!current.refreshed) {
                current.refreshed = true;
                refresh();
              }
            }
          })
          .catch((error) => {
            if (!aliveRef.current || current.stopped) return;
            if (error && error.name === 'AbortError') return;
            current.timer = setTimeout(pollJob, 2000);
          });
      }, [projectPath, applyJobView, refresh]);

      const scheduleJobPoll = React.useCallback(
        (delay) => {
          const st = pollStateRef.current;
          if (!st) return;
          st.stopped = false;
          st.refreshed = false;
          if (st.timer) clearTimeout(st.timer);
          st.timer = setTimeout(pollJob, typeof delay === 'number' ? delay : 400);
        },
        [pollJob],
      );

      // Job + scope lifecycle: on mount or project switch, load the persisted scope
      // plan and re-attach to a running (or last finished) background build.
      React.useEffect(() => {
        if (!booted) return undefined;
        let cancelled = false;
        stopPolling();
        setBusy('');
        setLog({ text: '', phase: '' });
        setCancelling(false);
        setScope({ plan: null, loading: true, error: '', enabled: true });
        const st = { stopped: false, timer: null, controller: null, refreshed: false };
        pollStateRef.current = st;
        const query = projectPath !== '' ? `?path=${encodeURIComponent(projectPath)}` : '';
        const scopeController = new AbortController();
        scopeAbortRef.current = scopeController;
        callApi(`/api/scope${query}`, { signal: scopeController.signal })
          .then((value) => {
            if (cancelled || !aliveRef.current || scopeController.signal.aborted) return;
            setScope({ plan: value?.plan ?? null, loading: false, error: '', enabled: value?.enabled !== false });
          })
          .catch((error) => {
            if (cancelled || !aliveRef.current || scopeController.signal.aborted) return;
            if (error && error.name === 'AbortError') return;
            setScope((previous) => ({ ...previous, loading: false, error: errorMessage(error) }));
          });
        callApi(`/api/build/jobs/current${query}`)
          .then((value) => {
            if (cancelled || !aliveRef.current || st.stopped) return;
            const jobView = value?.job || null;
            if (!jobView) {
              st.stopped = true;
              return;
            }
            applyJobView(jobView);
            if (jobView.status === 'analyzing' || jobView.status === 'running') {
              st.timer = setTimeout(pollJob, 800);
            } else {
              st.stopped = true;
            }
          })
          .catch(() => {
            // No persisted job (or route unavailable): keep the page usable.
            st.stopped = true;
          });
        return () => {
          cancelled = true;
          stopPolling();
          try {
            scopeController.abort();
          } catch {
            // Already settled.
          }
        };
      }, [booted, projectPath, stopPolling, applyJobView, pollJob]);

      // Status fetch: re-runs on project switch, explicit refresh, and after build/export.
      React.useEffect(() => {
        if (!booted) return;
        const controller = new AbortController();
        statusAbortRef.current = controller;
        const query = projectPath !== '' ? `?path=${encodeURIComponent(projectPath)}` : '';
        setState((previous) => ({ phase: 'loading', value: previous.value, error: '', code: '' }));
        (async () => {
          try {
            const value = await callApi(`/api/status${query}`, { signal: controller.signal });
            if (!aliveRef.current || controller.signal.aborted) return;
            setState({ phase: 'ready', value, error: '', code: '' });
            // Adopt the server's canonical project spelling (realpath, no trailing slash):
            // this fills the default project and lets the workspace select match on Windows.
            if (typeof value?.project === 'string' && value.project !== '' && value.project !== projectPath) {
              initialPathRef.current = value.project;
              setProjectPath(value.project);
              setInputPath(value.project);
              rememberPath(value.project);
            }
          } catch (error) {
            if (!aliveRef.current || controller.signal.aborted) return;
            if (error && error.name === 'AbortError') return;
            setState({ phase: 'error', value: null, error: errorMessage(error), code: (error && error.code) || '' });
          }
        })();
        return () => {
          try {
            controller.abort();
          } catch {
            // Already settled.
          }
        };
      }, [booted, projectPath, reloadTick]);

      const closeReport = React.useCallback(() => {
        reportSeqRef.current += 1;
        try {
          reportAbortRef.current?.abort();
        } catch {
          // Already settled.
        }
        reportAbortRef.current = null;
        setReport({ open: false, phase: 'idle', text: '', error: '' });
      }, []);

      const loadReport = React.useCallback(async () => {
        reportSeqRef.current += 1;
        const seq = reportSeqRef.current;
        try {
          reportAbortRef.current?.abort();
        } catch {
          // Already settled.
        }
        const controller = new AbortController();
        reportAbortRef.current = controller;
        const query = projectPath !== '' ? `?path=${encodeURIComponent(projectPath)}` : '';
        try {
          const text = await callText(`/api/report${query}`, { signal: controller.signal });
          if (!aliveRef.current || seq !== reportSeqRef.current || controller.signal.aborted) return;
          setReport({ open: true, phase: 'ready', text, error: '' });
        } catch (error) {
          if (!aliveRef.current || seq !== reportSeqRef.current || controller.signal.aborted) return;
          if (error && error.name === 'AbortError') return;
          setReport({ open: true, phase: 'error', text: '', error: errorMessage(error) });
        }
      }, [projectPath]);

      const toggleReport = () => {
        if (report.open) {
          closeReport();
          return;
        }
        setReport({ open: true, phase: 'loading', text: '', error: '' });
        void loadReport();
      };

      const switchProject = (next) => {
        if (next === projectPath) {
          refresh();
          return;
        }
        closeReport();
        stopPolling();
        setLog({ text: '', phase: '' });
        setBusy('');
        setCancelling(false);
        setExportNotice({ phase: '', format: '', text: '' });
        setViewer((previous) => ({ ...previous, open: false }));
        setProjectPath(next);
      };

      const applyPath = () => {
        const next = typeof inputPath === 'string' ? inputPath.trim() : '';
        if (next !== '') rememberPath(next);
        switchProject(next);
      };

      const chooseWorkspace = (event) => {
        const next = typeof event?.target?.value === 'string' ? event.target.value : '';
        if (next === '') return;
        setInputPath(next);
        rememberPath(next);
        switchProject(next);
      };

      const runBuild = async (mode) => {
        if (busy !== '') return;
        stopPolling();
        setBusy(mode);
        setCancelling(false);
        setLog({ text: t('buildStarting'), phase: 'running' });
        try {
          const result = await callApi('/api/build/jobs', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: projectPath, mode }),
          });
          if (!aliveRef.current) return;
          const jobView = result?.job || null;
          if (!jobView) throw apiError(t('buildFailed'), '');
          applyJobView(jobView);
          scheduleJobPoll(400);
        } catch (error) {
          if (!aliveRef.current) return;
          setBusy('');
          setLog({ text: errorMessage(error), phase: 'failed' });
        }
      };

      const cancelBuild = async () => {
        if (busy === '' || cancelling) return;
        setCancelling(true);
        try {
          const result = await callApi('/api/build/jobs/cancel', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: projectPath }),
          });
          if (!aliveRef.current) return;
          if (result?.job) applyJobView(result.job);
          scheduleJobPoll(300);
        } catch (error) {
          if (!aliveRef.current) return;
          setCancelling(false);
          setLog((previous) => ({
            text: `${previous.text ? `${previous.text}\n` : ''}${errorMessage(error)}`,
            phase: previous.phase || 'failed',
          }));
        }
      };

      const reanalyzeScope = async () => {
        if (scope.loading || busy !== '') return;
        setScope((previous) => ({ ...previous, loading: true, error: '' }));
        try {
          const value = await callApi('/api/scope/plan', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: projectPath }),
          });
          if (!aliveRef.current) return;
          setScope((previous) => ({ plan: value?.plan ?? null, loading: false, error: '', enabled: previous.enabled !== false }));
        } catch (error) {
          if (!aliveRef.current) return;
          setScope((previous) => ({ ...previous, loading: false, error: errorMessage(error) }));
        }
      };

      const exportFormatLabel = (format) => {
        const key = `format${format ? format.charAt(0).toUpperCase() + format.slice(1) : ''}`;
        const label = t(key);
        return label !== key ? label : String(format || '');
      };

      const summarizeExportText = (text, ok) => {
        const lines = String(text || '')
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        const clip = (value) => (value.length > 300 ? `${value.slice(0, 297)}…` : value);
        if (ok) {
          const match = lines.find(
            (line) =>
              !/^Tip:/i.test(line) &&
              !/^Graph has /i.test(line) &&
              /\b(written|articles|vault|canvas|exported|saved|generated|complete|done|emitted)\b/i.test(line),
          );
          if (match) return clip(match);
          const fallback = lines.find((line) => !/^Tip:/i.test(line) && !/^Graph has /i.test(line));
          return clip(fallback || '');
        }
        const match = lines.find((line) =>
          /^(?:\[?Graphify\b|.*(?:failed|skipped|not installed|missing|unsupported))/i.test(line),
        );
        if (match) return clip(match);
        const fallback = lines.find((line) => !/^Traceback\b/i.test(line) && !/^\^+$/.test(line) && !/^File "/i.test(line));
        return clip(fallback || '');
      };

      const openViewer = () => {
        setViewer((previous) => ({ open: true, reload: previous.reload + 1, loading: true }));
      };

      const closeViewer = () => {
        setViewer((previous) => ({ ...previous, open: false }));
      };

      const reloadViewer = () => {
        setViewer((previous) => ({ ...previous, reload: previous.reload + 1, loading: true }));
      };

      const runExport = async () => {
        if (busy !== '') return;
        const format = exportFormat;
        setBusy('export');
        setExportNotice({ phase: 'running', format, text: '' });
        setLog({ text: '', phase: 'running' });
        try {
          const result = await callApi('/api/export', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: projectPath, format }),
          });
          if (!aliveRef.current) return;
          const ok = result?.ok === true;
          const rawText = typeof result?.text === 'string' ? result.text : '';
          const summary = summarizeExportText(rawText, ok) || (ok ? t('buildDone') : t('buildFailed'));
          setExportNotice({ phase: ok ? 'done' : 'failed', format, text: summary });
          setLog({
            text: rawText !== '' ? rawText : t('buildEmptyLog'),
            phase: ok ? 'done' : 'failed',
          });
          refresh();
        } catch (error) {
          if (!aliveRef.current) return;
          const message = errorMessage(error);
          setExportNotice({ phase: 'failed', format, text: message });
          setLog({ text: message, phase: 'failed' });
        } finally {
          if (aliveRef.current) setBusy('');
        }
      };

      const value = state.value !== null && typeof state.value === 'object' ? state.value : null;
      const stats = value && value.stats !== null && typeof value.stats === 'object' ? value.stats : null;
      const artifacts = value && value.artifacts !== null && typeof value.artifacts === 'object' ? value.artifacts : {};
      const runtime = value && value.runtime !== null && typeof value.runtime === 'object' ? value.runtime : null;
      const freshness = value && value.freshness !== null && typeof value.freshness === 'object' ? value.freshness : null;
      const graphReady = value !== null && value.hasGraph === true;
      const graphError = value !== null && typeof value.graphError === 'string' && value.graphError !== '' ? value.graphError : '';
      const cliMissing = runtime !== null && runtime.available !== true;
      const canBuild = value !== null && !cliMissing;
      const busyOrLoading = busy !== '' || state.phase === 'loading';
      const initialLoading = state.phase === 'loading' && value === null;
      const query = projectPath !== '' ? `?path=${encodeURIComponent(projectPath)}` : '';
      const htmlHref = `${API_BASE}/graph.html${query}`;
      const matchedWorkspace = workspaces.find((entry) => pathEquals(entry.path, projectPath));
      const selectValue = matchedWorkspace ? matchedWorkspace.path : '';

      const confidence = stats && stats.confidence !== null && typeof stats.confidence === 'object' ? stats.confidence : {};
      const extracted = typeof confidence.extracted === 'number' ? confidence.extracted : 0;
      const inferred = typeof confidence.inferred === 'number' ? confidence.inferred : 0;
      const ambiguous = typeof confidence.ambiguous === 'number' ? confidence.ambiguous : 0;
      const confidenceTotal =
        typeof confidence.total === 'number' && confidence.total >= 0 ? confidence.total : extracted + inferred + ambiguous;
      const extractedPct = percentOf(extracted, confidenceTotal);
      const inferredPct = percentOf(inferred, confidenceTotal);
      const ambiguousPct = percentOf(ambiguous, confidenceTotal);
      const nodes = stats && typeof stats.nodes === 'number' ? stats.nodes : 0;
      const edges = stats && typeof stats.edges === 'number' ? stats.edges : 0;
      const communities = stats && typeof stats.communities === 'number' ? stats.communities : 0;
      const godNodes = stats && Array.isArray(stats.godNodes) ? stats.godNodes : [];
      const communitiesTop = stats && Array.isArray(stats.communitiesTop) ? stats.communitiesTop : [];

      const header = h(
        'div',
        { className: 'gwb-heading' },
        h(
          'div',
          { style: { minWidth: 0 } },
          h('h1', null, t('title')),
          h('p', { className: 'gwb-subtitle' }, t('subtitle')),
        ),
        h(
          'div',
          { className: 'gwb-actions' },
          h(
            'button',
            {
              type: 'button',
              className: 'gwb-btn gwb-btn-ghost',
              onClick: refresh,
              disabled: busyOrLoading,
              title: t('refresh'),
            },
            t('refresh'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'gwb-btn',
              onClick: () => runBuild('update'),
              disabled: busy !== '' || !canBuild || !graphReady,
              title: t('buildHint'),
            },
            busy === 'update' ? t('building') : t('update'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'gwb-btn',
              onClick: () => runBuild('full'),
              disabled: busy !== '' || !canBuild,
              title: t('buildHint'),
            },
            busy === 'full' ? t('building') : t('full'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'gwb-btn gwb-btn-primary',
              onClick: () => runBuild('code'),
              disabled: busy !== '' || !canBuild,
              title: t('buildHint'),
            },
            busy === 'code' ? t('building') : graphReady ? t('build') : t('emptyAction'),
          ),
        ),
      );

      const pathRow = h(
        'div',
        { className: 'gwb-path' },
        workspaces.length > 0
          ? h(
              'select',
              {
                className: 'gwb-select',
                value: selectValue,
                onChange: chooseWorkspace,
                disabled: busy !== '',
                'aria-label': t('workspaceLabel'),
                title: t('workspaceLabel'),
              },
              h('option', { value: '' }, t('workspacePick')),
              ...workspaces.map((entry) =>
                h(
                  'option',
                  { key: entry.path, value: entry.path, title: entry.path },
                  entry.title && entry.title !== entry.path ? `${entry.title} — ${entry.path}` : entry.path,
                ),
              ),
            )
          : null,
        h('input', {
          className: 'gwb-input',
          type: 'text',
          value: inputPath,
          placeholder: t('pathPlaceholder'),
          spellCheck: false,
          autoComplete: 'off',
          'aria-label': t('pathLabel'),
          onChange: (event) => setInputPath(event.target.value),
          onKeyDown: (event) => {
            if (event.key === 'Enter') applyPath();
          },
        }),
        h('button', { type: 'button', className: 'gwb-btn', onClick: applyPath, disabled: busy !== '' }, t('apply')),
      );

      const metaLine =
        value !== null
          ? h(
              'div',
              { className: 'gwb-muted gwb-meta-line' },
              h('div', null, `${t('projectLabel')}: ${typeof value.project === 'string' ? value.project : '—'}`),
              typeof value.graphPath === 'string' && value.graphPath !== ''
                ? h('div', null, `${t('graphFile')}: ${value.graphPath}`)
                : null,
              runtime && runtime.available === true
                ? h(
                    'div',
                    null,
                    `${t('runtimeLabel')}: ${runtime.command}${runtime.version ? ` · v${runtime.version}` : ''}`,
                  )
                : null,
            )
          : null;

      const cliNotice = cliMissing
        ? h(
            'div',
            { className: 'gwb-notice', role: 'status' },
            h(
              'div',
              null,
              h('strong', null, t('missingCliTitle')),
              h('div', null, t('missingCliBody')),
              typeof runtime.remediation === 'string' && runtime.remediation !== ''
                ? h('pre', { className: 'gwb-code', tabIndex: 0 }, runtime.remediation)
                : null,
              h('div', { className: 'gwb-muted' }, t('missingCliHint')),
            ),
          )
        : null;

      const errorNotice =
        state.phase === 'error'
          ? h(
              'div',
              { className: 'gwb-notice gwb-notice-error', role: 'alert' },
              h(
                'div',
                null,
                h('strong', null, t('errorTitle')),
                h('div', { className: 'gwb-error-text' }, state.error),
                state.code === 'graphify/path-not-allowed'
                  ? h('div', { className: 'gwb-muted' }, t('errorPathHint'))
                  : null,
              ),
              h('button', { type: 'button', className: 'gwb-btn', onClick: refresh }, t('retry')),
            )
          : null;

      const graphErrorNotice =
        graphReady && graphError !== ''
          ? h(
              'div',
              { className: 'gwb-notice gwb-notice-warn', role: 'status' },
              h(
                'div',
                null,
                h('strong', null, t('graphUnreadable')),
                h('div', { className: 'gwb-error-text' }, graphError),
              ),
            )
          : null;

      const loading = initialLoading
        ? h(
            'div',
            { className: 'gwb-loading', role: 'status', 'aria-live': 'polite' },
            h('span', { className: 'gwb-spinner', 'aria-hidden': true }),
            t('loading'),
          )
        : null;

      const exportFormatName = exportFormatLabel(exportNotice.format || exportFormat);
      const exportNoticeNode =
        exportNotice.phase !== ''
          ? h(
              'div',
              {
                className: `gwb-notice gwb-export-notice ${
                  exportNotice.phase === 'failed'
                    ? 'gwb-notice-error'
                    : exportNotice.phase === 'done'
                      ? 'gwb-notice-ok'
                      : 'gwb-notice-running'
                }`,
                role: exportNotice.phase === 'failed' ? 'alert' : 'status',
                'aria-live': 'polite',
                ref: exportNoticeRef,
              },
              h(
                'div',
                null,
                h(
                  'strong',
                  null,
                  exportNotice.phase === 'running'
                    ? t('exporting', { format: exportFormatName })
                    : exportNotice.phase === 'done'
                      ? t('exportDone', { format: exportFormatName })
                      : t('exportFailed', { format: exportFormatName }),
                ),
                exportNotice.phase === 'running'
                  ? h('div', { className: 'gwb-muted' }, t('exportWorkingHint'))
                  : h('div', { className: 'gwb-export-detail' }, exportNotice.text),
                exportNotice.phase === 'done'
                  ? h('div', { className: 'gwb-muted' }, t('exportHint'))
                  : exportNotice.phase === 'failed'
                    ? h('div', { className: 'gwb-muted' }, t('exportFailedHint'))
                    : null,
              ),
            )
          : null;

      const metrics = graphReady
        ? h(
            'div',
            null,
            h(
              'div',
              { className: 'gwb-grid' },
              h(StatTile, {
                label: t('nodes'),
                value: nodes.toLocaleString(),
                foot: typeof value.version === 'string' && value.version !== '' ? `${t('version')} ${value.version}` : '',
              }),
              h(StatTile, { label: t('edges'), value: edges.toLocaleString(), foot: '' }),
              h(StatTile, { label: t('communities'), value: communities.toLocaleString(), foot: '' }),
              h(StatTile, { label: t('graphSize'), value: formatBytes(value.graphBytes), foot: '' }),
              h(StatTile, {
                label: t('confidence'),
                value: confidenceTotal > 0 ? `${extractedPct}%` : t('noData'),
                foot: `${t('extracted')} ${extracted} · ${t('inferred')} ${inferred} · ${t('ambiguous')} ${ambiguous}`,
              }),
            ),
            h(
              'div',
              { className: 'gwb-badges' },
              h(ArtifactBadge, { label: t('report'), present: artifacts.report === true, t }),
              h(ArtifactBadge, { label: t('html'), present: artifacts.html === true, t }),
              h(ArtifactBadge, { label: t('wiki'), present: artifacts.wiki === true, t }),
              h(FreshnessBadge, { freshness, t }),
            ),
            h(FreshnessNote, { freshness, t }),
            h(
              'div',
              { className: 'gwb-confidence', role: 'group', 'aria-label': t('confidenceLine') },
              h(
                'span',
                { className: 'gwb-chip' },
                h('span', { className: 'gwb-dot gwb-ok', style: { background: 'currentColor' }, 'aria-hidden': true }),
                `${t('extracted')} ${extractedPct}% (${extracted})`,
              ),
              h(
                'span',
                { className: 'gwb-chip' },
                h('span', { className: 'gwb-dot gwb-warn', style: { background: 'currentColor' }, 'aria-hidden': true }),
                `${t('inferred')} ${inferredPct}% (${inferred})`,
              ),
              h(
                'span',
                { className: 'gwb-chip' },
                h('span', { className: 'gwb-dot gwb-off', style: { background: 'currentColor' }, 'aria-hidden': true }),
                `${t('ambiguous')} ${ambiguousPct}% (${ambiguous})`,
              ),
            ),
            h(
              'div',
              { className: 'gwb-toolbar' },
              artifacts.html === true
                ? h(
                    'button',
                    { type: 'button', className: 'gwb-btn', onClick: openViewer, title: t('viewerHint') },
                    t('openHtml'),
                  )
                : h(
                    'button',
                    {
                      type: 'button',
                      className: 'gwb-btn',
                      disabled: true,
                      title: t('htmlMissing'),
                      'aria-label': `${t('openHtml')} — ${t('htmlMissing')}`,
                    },
                    t('openHtml'),
                  ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'gwb-btn',
                  onClick: toggleReport,
                  disabled: artifacts.report !== true && !report.open,
                  'aria-expanded': report.open ? 'true' : 'false',
                  title: artifacts.report === true ? t('reportTitle') : t('reportMissing'),
                },
                report.open ? t('hideReport') : t('showReport'),
              ),
              h(
                'select',
                {
                  className: 'gwb-select',
                  value: exportFormat,
                  onChange: (event) => setExportFormat(event.target.value),
                  disabled: busy !== '' || cliMissing,
                  'aria-label': t('exportLabel'),
                  title: t('exportLabel'),
                },
                ...EXPORT_FORMATS.map((format) =>
                  h(
                    'option',
                    { key: format, value: format },
                    t(format === 'wiki' ? 'formatWiki' : format === 'html' ? 'formatHtml' : format === 'svg' ? 'formatSvg' : format === 'graphml' ? 'formatGraphml' : 'formatObsidian'),
                  ),
                ),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'gwb-btn',
                  onClick: runExport,
                  disabled: busy !== '' || cliMissing || !graphReady,
                },
                busy === 'export' ? t('building') : exportFormat === 'wiki' ? t('exportWiki') : t('export'),
              ),
            ),
            exportNoticeNode,
            h(
              'div',
              { className: 'gwb-row' },
              h(
                'div',
                { className: 'gwb-card' },
                h('div', { className: 'gwb-card-head' }, h('h2', null, t('godNodes'))),
                godNodes.length > 0
                  ? h(
                      'ol',
                      { className: 'gwb-list' },
                      godNodes.slice(0, 10).map((node, index) =>
                        h(
                          'li',
                          { className: 'gwb-list-row', key: `${node.id}:${index}`, title: node.id || node.label },
                          h('span', { className: 'gwb-rank' }, index + 1),
                          h('span', { className: 'gwb-name' }, node.label || node.id),
                          h('span', { className: 'gwb-meta' }, `${node.degree}`),
                        ),
                      ),
                    )
                  : h('div', { className: 'gwb-muted' }, t('godNodesEmpty')),
              ),
              h(
                'div',
                { className: 'gwb-card' },
                h('div', { className: 'gwb-card-head' }, h('h2', null, t('communityList'))),
                communitiesTop.length > 0
                  ? h(
                      'ol',
                      { className: 'gwb-list' },
                      communitiesTop.slice(0, 8).map((community, index) =>
                        h(
                          'li',
                          {
                            className: 'gwb-list-row',
                            key: `${community.id}:${index}`,
                            title: Array.isArray(community.labels) ? community.labels.join(', ') : community.name,
                          },
                          h('span', { className: 'gwb-rank' }, index + 1),
                          h('span', { className: 'gwb-name' }, community.name || `#${community.id}`),
                          h('span', { className: 'gwb-meta' }, t('communitySize', { n: community.size })),
                        ),
                      ),
                    )
                  : h('div', { className: 'gwb-muted' }, t('communityEmpty')),
              ),
            ),
            report.open
              ? h(
                  'div',
                  { className: 'gwb-card gwb-report' },
                  h('div', { className: 'gwb-card-head' }, h('h2', null, t('reportTitle'))),
                  report.phase === 'loading'
                    ? h('div', { className: 'gwb-muted', role: 'status' }, t('reportLoading'))
                    : report.phase === 'error'
                      ? h(
                          'div',
                          { className: 'gwb-notice gwb-notice-error', role: 'alert' },
                          h('div', { className: 'gwb-error-text' }, report.error),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'gwb-btn',
                              onClick: () => {
                                setReport({ open: true, phase: 'loading', text: '', error: '' });
                                void loadReport();
                              },
                            },
                            t('retry'),
                          ),
                        )
                      : h(
                          'pre',
                          { tabIndex: 0, 'aria-label': t('reportTitle'), 'aria-busy': report.phase === 'loading' ? 'true' : undefined },
                          report.text,
                        ),
                )
              : null,
          )
        : null;

      const emptyState =
        state.phase === 'ready' && value !== null && !graphReady && !cliMissing
          ? h(
              'div',
              { className: 'gwb-empty' },
              h('div', { className: 'gwb-glyph' }, h(GraphifyGlyph, { size: 40 })),
              h('h2', null, t('emptyTitle')),
              h('p', null, t('emptyBody')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'gwb-btn gwb-btn-primary',
                  onClick: () => runBuild('code'),
                  disabled: busy !== '',
                },
                busy === 'code' ? t('building') : t('emptyAction'),
              ),
            )
          : null;

      const logPhaseClass =
        log.phase === 'failed' || log.phase === 'cancelled'
          ? 'gwb-phase gwb-phase-failed'
          : log.phase === 'done'
            ? 'gwb-phase gwb-phase-done'
            : 'gwb-phase gwb-phase-running';
      const logPhaseLabel =
        log.phase === 'failed'
          ? t('buildFailed')
          : log.phase === 'cancelled'
            ? t('buildCancelled')
            : log.phase === 'done'
              ? t('buildDone')
              : t('building');
      const buildLog =
        log.text !== '' || log.phase === 'running'
          ? h(
              'div',
              { className: 'gwb-card gwb-log' },
              h(
                'div',
                { className: 'gwb-card-head' },
                h('h2', null, t('logTitle')),
                h(
                  'div',
                  { className: 'gwb-log-actions' },
                  h('span', { className: logPhaseClass }, logPhaseLabel),
                  busy !== ''
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'gwb-btn gwb-btn-ghost gwb-btn-sm',
                          onClick: cancelBuild,
                          disabled: cancelling,
                          title: t('cancelHint'),
                        },
                        cancelling ? t('cancelling') : t('cancelBuild'),
                      )
                    : null,
                ),
              ),
              h(
                'pre',
                { tabIndex: 0, 'aria-label': t('logTitle'), 'aria-live': 'polite', 'aria-busy': log.phase === 'running' ? 'true' : undefined },
                log.text !== '' ? log.text : t('building'),
              ),
              h('div', { className: 'gwb-muted', style: { marginTop: '8px' } }, t('logFileHint')),
            )
          : null;

      const viewerModal = viewer.open
        ? h(
            'div',
            { className: 'gwb-viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('viewerTitle') },
            h(
              'div',
              { className: 'gwb-viewer-panel' },
              h(
                'div',
                { className: 'gwb-viewer-head' },
                h(
                  'div',
                  { style: { minWidth: 0 } },
                  h('div', { className: 'gwb-viewer-title' }, t('viewerTitle')),
                  h('div', { className: 'gwb-muted' }, t('viewerHint')),
                ),
                h(
                  'div',
                  { className: 'gwb-viewer-actions' },
                  h(
                    'button',
                    { type: 'button', className: 'gwb-btn gwb-btn-sm', onClick: reloadViewer },
                    t('viewerReload'),
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'gwb-btn gwb-btn-sm gwb-btn-primary', onClick: closeViewer },
                    t('viewerClose'),
                  ),
                ),
              ),
              h(
                'div',
                { className: 'gwb-viewer-body' },
                h('iframe', {
                  key: `gwb-viewer-${viewer.reload}-${projectPath}`,
                  className: 'gwb-viewer-frame',
                  src: htmlHref,
                  title: t('viewerTitle'),
                  sandbox: 'allow-scripts allow-popups allow-downloads allow-forms',
                  onLoad: () => setViewer((previous) => ({ ...previous, loading: false })),
                  onError: () => setViewer((previous) => ({ ...previous, loading: false })),
                }),
                viewer.loading
                  ? h(
                      'div',
                      { className: 'gwb-viewer-loading', role: 'status' },
                      h('span', { className: 'gwb-spinner', 'aria-hidden': true }),
                      t('viewerLoading'),
                    )
                  : null,
              ),
              h('div', { className: 'gwb-viewer-foot' }, t('viewerLoadSlow')),
            ),
          )
        : null;

      const scopePlan = scope.plan !== null && typeof scope.plan === 'object' ? scope.plan : null;
      const scopeSkipped = scopePlan && Array.isArray(scopePlan.excluded) ? scopePlan.excluded : [];
      const reasonLabel = (reason) => {
        const key = `scopeReason_${String(reason || '')}`;
        const label = t(key);
        return label !== key ? label : String(reason || '');
      };
      let scopeAiLine = '';
      if (scopePlan) {
        const ai = scopePlan.ai !== null && typeof scopePlan.ai === 'object' ? scopePlan.ai : {};
        if (ai.used === true) {
          const seconds = typeof ai.durationMs === 'number' ? (ai.durationMs / 1000).toFixed(1) : '?';
          scopeAiLine = t('scopeAiUsed', { model: ai.model || 'AI', seconds });
          if (typeof ai.rationale === 'string' && ai.rationale !== '') {
            scopeAiLine += ` · ${t('scopeAiSummary', { summary: ai.rationale })}`;
          }
        } else if (typeof ai.error === 'string' && ai.error !== '') {
          scopeAiLine = t('scopeAiFailed', { error: ai.error });
        } else if (ai.enabled === false || ai.skippedReason === 'disabled') {
          scopeAiLine = t('scopeAiDisabled');
        } else if (ai.skippedReason === 'no-api-key') {
          scopeAiLine = t('scopeAiNoKey');
        }
      }
      const scopeCard =
        state.phase === 'ready'
          ? h(
              'div',
              { className: 'gwb-card gwb-scope' },
              h(
                'div',
                { className: 'gwb-card-head' },
                h('h2', null, t('scopeTitle')),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'gwb-btn gwb-btn-ghost gwb-btn-sm',
                    onClick: reanalyzeScope,
                    disabled: scope.loading || busy !== '' || scope.enabled === false,
                    title: t('scopeHint'),
                  },
                  scope.loading ? t('scopeReanalyzing') : t('scopeReanalyze'),
                ),
              ),
              scope.error !== ''
                ? h('div', { className: 'gwb-notice gwb-notice-warn', role: 'status' }, h('div', null, scope.error))
                : null,
              scope.enabled === false ? h('p', { className: 'gwb-muted' }, t('scopeDisabled')) : null,
              scope.loading && scopePlan === null
                ? h(
                    'div',
                    { className: 'gwb-loading', role: 'status' },
                    h('span', { className: 'gwb-spinner', 'aria-hidden': true }),
                    t('scopeAnalyzing'),
                  )
                : null,
              scopePlan !== null
                ? h(
                    'div',
                    { className: 'gwb-scope-body' },
                    h(
                      'div',
                      { className: 'gwb-scope-summary' },
                      t('scopeSummary', {
                        included: Array.isArray(scopePlan.included) ? scopePlan.included.length : 0,
                        files: formatCount(scopePlan.estimated?.includedFiles ?? 0),
                        size: formatBytes(scopePlan.estimated?.includedBytes ?? 0),
                        code: formatCount(scopePlan.estimated?.includedCodeFiles ?? 0),
                        skipped: scopeSkipped.length,
                        skippedFiles: formatCount(scopePlan.estimated?.excludedFiles ?? 0),
                        skippedSize: formatBytes(scopePlan.estimated?.excludedBytes ?? 0),
                      }),
                    ),
                    h(
                      'div',
                      { className: 'gwb-muted' },
                      t('scopeTotal', {
                        files: formatCount(scopePlan.totals?.files ?? 0),
                        size: formatBytes(scopePlan.totals?.bytes ?? 0),
                        includedFiles: formatCount(scopePlan.estimated?.includedFiles ?? 0),
                      }),
                    ),
                    scopeAiLine !== '' ? h('div', { className: 'gwb-muted' }, scopeAiLine) : null,
                    scopeSkipped.length > 0
                      ? h(
                          'details',
                          { className: 'gwb-scope-details' },
                          h('summary', null, `${t('scopeSkippedTitle')} (${scopeSkipped.length})`),
                          h(
                            'ul',
                            { className: 'gwb-scope-list' },
                            ...scopeSkipped.map((item, index) =>
                              h(
                                'li',
                                { key: `${item.path}-${index}`, className: 'gwb-scope-item', title: typeof item.detail === 'string' ? item.detail : '' },
                                h('span', { className: 'gwb-name' }, `${item.path}/`),
                                h(
                                  'span',
                                  { className: 'gwb-meta' },
                                  `${reasonLabel(item.reason)} · ${formatCount(item.files)} · ${formatBytes(item.bytes)}`,
                                ),
                              ),
                            ),
                          ),
                        )
                      : null,
                    Array.isArray(scopePlan.warnings) && scopePlan.warnings.length > 0
                      ? h(
                          'div',
                          { className: 'gwb-scope-warnings' },
                          ...scopePlan.warnings.map((warningText, index) =>
                            h('div', { key: `scope-warning-${index}` }, `⚠ ${warningText}`),
                          ),
                        )
                      : null,
                    h('div', { className: 'gwb-muted gwb-scope-hint' }, t('scopeHint')),
                  )
                : !scope.loading && scope.enabled !== false
                  ? h('p', { className: 'gwb-muted' }, t('scopeNoPlan'))
                  : null,
            )
          : null;

      return h(
        'section',
        {
          className: 'gwb-page',
          'aria-label': t('panel'),
          'aria-busy': state.phase === 'loading' ? 'true' : undefined,
        },
        h('style', null, CSS),
        h(
          'div',
          { className: 'gwb-scroll' },
          h(
            'div',
            { className: 'gwb-content' },
            header,
            pathRow,
            metaLine,
            state.phase === 'loading' && value !== null
              ? h('div', { className: 'gwb-muted', role: 'status' }, t('refreshing'))
              : null,
            cliNotice,
            errorNotice,
            graphErrorNotice,
            scopeCard,
            loading,
            metrics,
            emptyState,
            buildLog,
            h('div', { className: 'gwb-muted', style: { marginTop: '8px' } }, t('languageNote')),
          ),
        ),
        viewerModal,
      );
    }

    /**
     * Register the namespace dictionaries, the sidebar entry, and the page.
     * @param ctx - browser plugin context.
     */
    function apply(ctx) {
      const locale = ctx && ctx.locale;
      const hasLocale = locale && typeof locale.register === 'function' && typeof locale.bind === 'function';
      let t;
      if (hasLocale) {
        const registerDictionaries = () => locale.register(NS, { zh, en });
        if (ctx && typeof ctx.effect === 'function') {
          ctx.effect(registerDictionaries, 'dsh-graphify-workbench: dictionaries');
        } else {
          registerDictionaries();
        }
        t = locale.bind(NS);
      } else {
        // Defensive fallback: locale service unavailable → detect zh/en locally.
        t = createFallbackTranslator();
      }

      const slots = ctx && ctx.slots;
      if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return;

      // Left-sidebar row and its main-panel page share one id: the row addresses the page.
      slots.inject('main', () =>
        slots.register(
          {
            name: 'main',
            key: PANEL_ID,
            inject: () => ({ t }),
          },
          GraphifyPage,
        ),
      );
      slots.inject('sidebar.panellist', () =>
        slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 40,
            label: () => t('panel'),
          },
          GraphifyIcon,
        ),
      );
    }

    return { inject: ['slots', 'locale'], apply };
  },
});
