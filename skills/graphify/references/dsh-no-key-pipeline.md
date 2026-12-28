# graphify reference (DSH): full semantic build without a backend key

Load this when the user wants a graph that includes **docs, papers, or images** and `graphify_build {mode:"full"}` cannot run because no LLM backend key is configured (or the user prefers not to upload content to a backend). A code-only corpus never needs this file: use `graphify_build {mode:"code"}`.

No backend key (`DEEPSEEK_API_KEY` or another provider's key) is required for this flow. If the user has already configured one and accepts the upload, prefer the headless path `graphify_build {mode:"full"}` instead.

This is the DeepSeek Harness adaptation of upstream graphify Steps 1-9 (`extraction-spec.md`, `transcribe.md`, `update.md`). It keeps upstream's honesty and safety gates. Two DSH differences:

- Semantic extraction runs in **DSH `subagent` calls**, one chunk per subagent, all launched in the same assistant message so they run in parallel. DSH subagents take `description` and `prompt` (no separate agent-type argument) and already have `read`, `read_image`, and `write`.
- Commands are PowerShell-friendly: Python is fed through single-quoted here-strings (`@' ... '@ | & $py -`) so no quoting escapes are needed. On bash/zsh, replace `@' ... '@ | & $py -` with `"$py" - <<'PY' ... PY` and `$env:X = 'v'` with `export X=v`.

**Non-negotiable rules for this flow**

- Run everything from the **project root** (the directory that owns `graphify-out/`). Write only under `graphify-out/` (the upstream pipeline may also use `raw/` when the user asked to add a URL). Never edit or delete source files.
- No backend is configured, so no source or doc content leaves the machine. Do not set or prompt for backend keys, and never print secrets.
- Never invent extraction output. Every node/edge must come from a file a subagent actually read, and every chunk must exist on disk and parse as JSON. Missing or invalid chunks are reported, never silently treated as success.
- If more than half the chunks are missing/invalid, stop, report which chunks failed, and offer a retry. Do not build a graph from a minority of the corpus and present it as complete.
- Keep the empty-graph guard and the shrink guard in Step 9. Do not use `force=True` unless the user explicitly approved an intentional shrink (for example after deleting files).

## Step 0 - Resolve the Python interpreter and the spec path

The engine's Python must be able to `import graphify`. Under `uv tool install` the interpreter is normally `%APPDATA%\uv\tools\graphifyy\Scripts\python.exe` on Windows and `~/.local/share/uv/tools/graphifyy/bin/python` elsewhere. Fill in `<skill base directory>` with the absolute path DSH prints in `<skill_resources>` for this skill, then run:

```powershell
$py = $null
if (Test-Path 'graphify-out/.graphify_python') { $py = (Get-Content 'graphify-out/.graphify_python' -Raw).Trim() }
if (-not $py) { $cand = Join-Path $env:APPDATA 'uv\tools\graphifyy\Scripts\python.exe'; if (Test-Path $cand) { $py = $cand } }
if (-not $py) { $py = 'python' }
& $py -c "import graphify, sys; print(sys.executable)"
if ($LASTEXITCODE -ne 0) { throw 'graphify is not importable. Ask the user to run: uv tool install "graphifyy[mcp]==0.9.133"' }

New-Item -ItemType Directory -Force -Path graphify-out | Out-Null
& $py -c "import sys; open('graphify-out/.graphify_python', 'w', encoding='utf-8').write(sys.executable)"
$env:GRAPHIFY_SPEC = Join-Path '<skill base directory>' 'references\extraction-spec.md'
if (-not (Test-Path $env:GRAPHIFY_SPEC)) { throw "extraction spec not found: $env:GRAPHIFY_SPEC" }
```

If `import graphify` fails, stop and give the install command above (extras: `graphifyy[mcp,pdf,office,video]==0.9.133`). Do not `pip install` on the user's behalf.

## Step 1 - Detect the corpus

```powershell
@'
import json
from pathlib import Path
from graphify.detect import detect
from graphify.paths import out_path
from graphify.watch import _read_build_excludes, _read_build_gitignore

root = Path.cwd()
out = root / 'graphify-out'
out.mkdir(exist_ok=True)
(out / '.graphify_root').write_text(str(root), encoding='utf-8')
result = detect(root, extra_excludes=_read_build_excludes(out_path()), gitignore=_read_build_gitignore(out_path()))
(out / '.graphify_detect.json').write_text(json.dumps(result, ensure_ascii=False), encoding='utf-8')
print('Detected', result['total_files'], 'files; total_words', result.get('total_words', 0))
'@ | & $py -
```

Present a compact summary (never dump the JSON): files and words per category, skipping empty categories. Then apply the gates:

- `total_files == 0`: stop with "No supported files found in <project>."
- `skipped_sensitive` non-empty: report the count and names so a wrongly flagged file is visible.
- `total_words > 2_000_000` or `total_files > 500`: show the warning, then list the top 5 first-level subdirectories by file count (exclude `graphify-out/`). If every file is in the project root, suggest staying in root; otherwise ask the user which folder to narrow to and wait. Never skip this warning.
- `video` files present: transcribe first (see `transcribe.md`), then add the transcripts to the document list.

## Step 2 - Structural extraction (Part A) and cache check (B0)

Run Part A even when the corpus has no documents, so code is always covered:

```powershell
@'
import json
from pathlib import Path
from graphify.extract import collect_files, extract

out = Path('graphify-out')
detect = json.loads((out / '.graphify_detect.json').read_text(encoding='utf-8'))
input_path = Path((out / '.graphify_root').read_text(encoding='utf-8-sig').strip())
code_files = []
for f in detect.get('files', {}).get('code', []):
    p = Path(f)
    code_files.extend(collect_files(p) if p.is_dir() else [p])
if code_files:
    result = extract(code_files, cache_root=input_path, root=input_path)
    (out / '.graphify_ast.json').write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding='utf-8')
    print('AST:', len(result['nodes']), 'nodes,', len(result['edges']), 'edges')
else:
    (out / '.graphify_ast.json').write_text(json.dumps({'nodes': [], 'edges': [], 'input_tokens': 0, 'output_tokens': 0}), encoding='utf-8')
    print('No code files - skipping AST extraction')
'@ | & $py -
```

Then check the semantic cache for document/paper/image files only (code is already covered by AST). If detection found zero docs, papers, and images, skip to Step 4's merge: write the empty semantic file and jump to "Step 4b - Part C".

```powershell
@'
import json, os
from pathlib import Path
from graphify.cache import check_semantic_cache

SPEC_PATH = os.environ['GRAPHIFY_SPEC']
out = Path('graphify-out')
detect = json.loads((out / '.graphify_detect.json').read_text(encoding='utf-8'))
all_files = [f for cat in ('document', 'paper', 'image') for f in detect['files'].get(cat, [])]
input_path = (out / '.graphify_root').read_text(encoding='utf-8-sig').strip()
cached_nodes, cached_edges, cached_hyperedges, uncached = check_semantic_cache(all_files, root=input_path, prompt_file=SPEC_PATH)
if cached_nodes or cached_edges or cached_hyperedges:
    (out / '.graphify_cached.json').write_text(json.dumps({'nodes': cached_nodes, 'edges': cached_edges, 'hyperedges': cached_hyperedges}, ensure_ascii=False), encoding='utf-8')
else:
    (out / '.graphify_cached.json').unlink(missing_ok=True)
(out / '.graphify_uncached.txt').write_text('\n'.join(uncached), encoding='utf-8')
for stale in out.glob('.graphify_chunk_*.json'):
    stale.unlink()
print('Cache:', len(all_files) - len(uncached), 'hit(s),', len(uncached), 'file(s) to extract')
'@ | & $py -
```

If every file is cached, do not write an empty semantic file and do not dispatch subagents; still run Steps 4-6 (the merge reuses cached entries).

## Step 3 - Plan chunks and generate one prompt file per chunk

Chunk bounds (both apply): at most 20-25 files **and** about 6000 total lines; a text file longer than 2000 lines gets a chunk to itself; each image gets its own chunk; keep files from the same directory together.

```powershell
@'
import json
from collections import defaultdict
from pathlib import Path

out = Path('graphify-out')
uncached = [l for l in (out / '.graphify_uncached.txt').read_text(encoding='utf-8').splitlines() if l]
IMAGE_EXTS = {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'}

def line_count(p):
    try:
        return sum(1 for _ in open(p, encoding='utf-8', errors='replace'))
    except OSError:
        return 0

files = [{'path': f, 'lines': line_count(f), 'image': Path(f).suffix.lower() in IMAGE_EXTS} for f in uncached]
groups = defaultdict(list)
for f in files:
    groups[str(Path(f['path']).parent)].append(f)

chunks, cur, cur_lines = [], [], 0
def flush():
    global cur, cur_lines
    if cur:
        chunks.append({'files': cur, 'lines': cur_lines})
        cur, cur_lines = [], 0

for parent in sorted(groups):
    for f in groups[parent]:
        if f['image'] or f['lines'] > 2000:
            flush()
            chunks.append({'files': [f['path']], 'lines': f['lines']})
            continue
        if cur and (len(cur) >= 25 or cur_lines + f['lines'] > 6000):
            flush()
        cur.append(f['path'])
        cur_lines += f['lines']
flush()
for i, c in enumerate(chunks, 1):
    c['n'] = i
plan = {'total_chunks': len(chunks), 'chunks': chunks}
(out / '.graphify_chunks_plan.json').write_text(json.dumps(plan, indent=2, ensure_ascii=False), encoding='utf-8')
for c in chunks:
    print(f"chunk {c['n']:02d}: {len(c['files'])} file(s), {c['lines']} line(s)")
    for f in c['files']:
        print('  ', f)
print('CHUNK_COUNT', len(chunks))
'@ | & $py -
```

If `CHUNK_COUNT` is 0, skip to Step 4 and reuse the cached entries. Otherwise generate the prompts. Set `deep = True` only if the user asked for deep mode (more INFERRED edges); keep `False` by default:

```powershell
@'
import json, os, re
from pathlib import Path

out = Path('graphify-out')
deep = False  # set True for deep mode
spec = Path(os.environ['GRAPHIFY_SPEC']).read_text(encoding='utf-8')
m = re.search(r'```[a-zA-Z]*\n(.*)\n```', spec, re.S)
assert m, 'extraction-spec.md must contain one fenced prompt block'
template = m.group(1)
plan = json.loads((out / '.graphify_chunks_plan.json').read_text(encoding='utf-8'))
root = Path((out / '.graphify_root').read_text(encoding='utf-8-sig').strip())
for c in plan['chunks']:
    n = c['n']
    chunk_path = str(root / 'graphify-out' / f'.graphify_chunk_{n:02d}.json')
    file_block = '\n'.join(f'- {p}' for p in c['files'])
    text = re.sub(r'(?m)^FILE_LIST$', lambda _: file_block, template, count=1)
    text = text.replace('TOTAL_CHUNKS', str(plan['total_chunks'])).replace('CHUNK_NUM', f'{n:02d}')
    text = text.replace('CHUNK_PATH', chunk_path).replace('DEEP_MODE', 'DEEP_MODE=true' if deep else 'DEEP_MODE=false')
    (out / f'.graphify_prompt_{n:02d}.txt').write_text(text, encoding='utf-8')
    print(f'{n:02d} -> {chunk_path}')
'@ | & $py -
```

## Step 4 - Dispatch one DSH `subagent` per chunk, in parallel

Tell the user the timing estimate before dispatching (`~N files -> X chunks`; roughly 45 s per chunk, reduced by parallelism). Then launch **all** `subagent` calls in the same assistant message (split into batches of about 4-6 only when there are many chunks). Each subagent receives this short prompt (substitute the two absolute paths; the prompt file already contains the full extraction spec with the file list, chunk number, and output path filled in):

```
Read <absolute path to graphify-out/.graphify_prompt_NN.txt> completely and follow it as your task.
It lists the files to read and the exact JSON output path. Read every listed file completely
(use the read tool with offset/limit, and read_image for images), then write the JSON chunk with
the write tool to the path named in the prompt. Reply with one short line: wrote <chunk path>,
plus any coverage warning. Do not paste the JSON into your reply and do not read files outside the list.
```

Rules while dispatching:

- Pass `description` (e.g. `graphify chunk 01`) and `prompt`; DSH has no separate agent-type parameter.
- One subagent handles exactly one chunk. Do not read the listed files yourself instead of delegating; subagents read them in parallel and keep your context small.
- Do not batch the calls sequentially (one call, wait, next call) - that defeats parallelism.

## Step 5 - Verify chunks and coverage (B3 + B3.5)

After the subagents finish, inspect what actually landed on disk. Missing or malformed chunks are failures, not silent skips. If more than half are missing/invalid, stop here and report, offering a retry of the failed chunks.

```powershell
@'
import glob, json
from pathlib import Path

out = Path('graphify-out')
plan = json.loads((out / '.graphify_chunks_plan.json').read_text(encoding='utf-8'))
expected = {c['n'] for c in plan['chunks']}
ok, bad, missing = [], [], []
for n in sorted(expected):
    p = out / f'.graphify_chunk_{n:02d}.json'
    if not p.exists():
        missing.append(n); continue
    try:
        d = json.loads(p.read_text(encoding='utf-8'))
        if not isinstance(d.get('nodes'), list) or not isinstance(d.get('edges'), list):
            raise ValueError('nodes/edges arrays missing')
        ok.append(n)
    except Exception as e:
        bad.append((n, str(e)))
print('chunks expected:', len(expected), '| ok:', len(ok), '| missing:', missing, '| invalid:', bad)
if len(ok) <= len(expected) / 2:
    raise SystemExit('MORE_THAN_HALF_FAILED: stop and report; retry the failed chunks before building')
print('Chunk files OK')
'@ | & $py -
```

Report missing/invalid chunks and any warnings to the user. Then run the coverage gate: a valid chunk is not proof that a long file was read to its last line. This drops items guessed for files with no coverage entry and marks partly read files as partial so the next update retries them.

```powershell
@'
import json, glob
from pathlib import Path
from graphify.cache import drop_unreported_chunk_sources

INPUT_PATH = Path('graphify-out/.graphify_root').read_text(encoding='utf-8-sig').strip()
covered = {}
for c in sorted(glob.glob('graphify-out/.graphify_chunk_*.json')):
    d = json.loads(Path(c).read_text(encoding='utf-8'))
    for src, n in (d.get('coverage') or {}).items():
        covered[src] = max(covered.get(src, 0), int(n))

partial = []
for src, n in sorted(covered.items()):
    p = Path(src)
    if not p.is_absolute():
        p = Path(INPUT_PATH) / src
    if not p.is_file():
        continue
    total = sum(1 for _ in p.open(encoding='utf-8', errors='replace'))
    if total and n < total:
        partial.append((src, n, total))

unread, dropped = drop_unreported_chunk_sources(Path('graphify-out'), Path(INPUT_PATH))
Path('graphify-out/.graphify_partial.txt').write_text('\n'.join(dict.fromkeys([s for s, _, _ in partial] + unread)), encoding='utf-8')
if unread:
    print(f'WARNING: {len(unread)} file(s) reported no coverage, so they were never read. Dropped {dropped} item(s) guessed for them; retried on the next --update:', *unread, sep='\n  ')
if partial:
    print(f'WARNING: {len(partial)} file(s) were only partly read. They are cached as partial and retried on the next --update:')
    for src, n, total in partial:
        print(f'  {src}: read {n} of {total} lines')
elif not unread:
    print('Coverage OK - every file a subagent reported was read to its last line')
'@ | & $py -
```

Tell the user which files came up short and what was lost. Keep going with the nodes that were really extracted; partial files are retried on the next incremental update.

## Step 6 - Merge chunks, save cache, merge cached + new

Token counts: chunk JSON starts with zeros. If your subagent results expose token usage, write real counts into `input_tokens` / `output_tokens` before merging; otherwise leave 0 and report token counts as unavailable - do not invent numbers.

```powershell
@'
import glob, json, os
from pathlib import Path
from graphify.cache import save_semantic_cache

SPEC_PATH = os.environ['GRAPHIFY_SPEC']
out = Path('graphify-out')
input_path = Path((out / '.graphify_root').read_text(encoding='utf-8-sig').strip())
chunks = sorted(glob.glob('graphify-out/.graphify_chunk_*.json'))
all_nodes, all_edges, all_hyperedges = [], [], []
total_in = total_out = 0
for c in chunks:
    d = json.loads(Path(c).read_text(encoding='utf-8'))
    all_nodes += d.get('nodes', [])
    all_edges += d.get('edges', [])
    all_hyperedges += d.get('hyperedges', [])
    total_in += d.get('input_tokens', 0)
    total_out += d.get('output_tokens', 0)
new = {'nodes': all_nodes, 'edges': all_edges, 'hyperedges': all_hyperedges, 'input_tokens': total_in, 'output_tokens': total_out}
(out / '.graphify_semantic_new.json').write_text(json.dumps(new, indent=2, ensure_ascii=False), encoding='utf-8')
print(f'Merged {len(chunks)} chunk(s): {total_in:,} in / {total_out:,} out tokens')

uncached = [l for l in (out / '.graphify_uncached.txt').read_text(encoding='utf-8').splitlines() if l]
pf = out / '.graphify_partial.txt'
partial = [l for l in pf.read_text(encoding='utf-8').splitlines() if l] if pf.exists() else []
if uncached:
    saved = save_semantic_cache(new.get('nodes', []), new.get('edges', []), new.get('hyperedges', []), root=str(input_path), allowed_source_files=uncached, prompt_file=SPEC_PATH, partial_source_files=partial)
    print('Cached', saved, 'file(s)')

cached = json.loads((out / '.graphify_cached.json').read_text(encoding='utf-8')) if (out / '.graphify_cached.json').exists() else {'nodes': [], 'edges': [], 'hyperedges': []}
seen = set()
deduped = []
for n in cached['nodes'] + new.get('nodes', []):
    if n['id'] not in seen:
        seen.add(n['id'])
        deduped.append(n)
sem = {
    'nodes': deduped,
    'edges': cached['edges'] + new.get('edges', []),
    'hyperedges': cached.get('hyperedges', []) + new.get('hyperedges', []),
    'input_tokens': new.get('input_tokens', 0),
    'output_tokens': new.get('output_tokens', 0),
}
(out / '.graphify_semantic.json').write_text(json.dumps(sem, indent=2, ensure_ascii=False), encoding='utf-8')
print(f'Extraction complete - {len(deduped)} node(s), {len(sem["edges"])} edge(s)')
'@ | & $py -
```

## Step 4b - Part C: merge AST + semantic

(Run this after Step 6, or directly after Step 2 if there were no semantic files.) If detection found zero document/paper/image files, create the empty semantic file first - Part C reads it unconditionally:

```powershell
@'
import json
from pathlib import Path
Path('graphify-out/.graphify_semantic.json').write_text(
    json.dumps({'nodes': [], 'edges': [], 'hyperedges': [], 'input_tokens': 0, 'output_tokens': 0}),
    encoding='utf-8',
)
print('No semantic files - wrote empty semantic file')
'@ | & $py -
```

```powershell
@'
import json
from pathlib import Path

out = Path('graphify-out')
ast = json.loads((out / '.graphify_ast.json').read_text(encoding='utf-8'))
sem = json.loads((out / '.graphify_semantic.json').read_text(encoding='utf-8'))

for n in sem['nodes']:
    n.setdefault('_origin', 'semantic')
for e in sem['edges']:
    e.setdefault('_origin', 'semantic')

seen = {n['id'] for n in ast['nodes']}
merged_nodes = list(ast['nodes'])
for n in sem['nodes']:
    if n['id'] not in seen:
        merged_nodes.append(n)
        seen.add(n['id'])
merged = {
    'nodes': merged_nodes,
    'edges': ast['edges'] + sem['edges'],
    'hyperedges': sem.get('hyperedges', []),
    'input_tokens': sem.get('input_tokens', 0),
    'output_tokens': sem.get('output_tokens', 0),
}
(out / '.graphify_extract.json').write_text(json.dumps(merged, indent=2, ensure_ascii=False), encoding='utf-8')
print(f'Merged: {len(merged_nodes)} nodes, {len(merged["edges"])} edges ({len(ast["nodes"])} AST + {len(sem["nodes"])} semantic)')
'@ | & $py -
```

## Step 7 - Build graph, cluster, analyze, report (empty + shrink guards)

`directed=False` and `force=False` are the safe defaults. Change `directed=True` only if the user asked for a directed graph; change `force=True` only when the user explicitly approved an intentional shrink (for example after deleting files) - never to "make it pass".

```powershell
@'
import json
from pathlib import Path
from graphify.build import build_from_json
from graphify.cluster import cluster, score_all
from graphify.analyze import god_nodes, surprising_connections, suggest_questions
from graphify.report import generate
from graphify.export import to_json

out = Path('graphify-out')
extraction = json.loads((out / '.graphify_extract.json').read_text(encoding='utf-8'))
detection = json.loads((out / '.graphify_detect.json').read_text(encoding='utf-8'))
input_path = (out / '.graphify_root').read_text(encoding='utf-8-sig').strip()

G = build_from_json(extraction, root=input_path, directed=False)
if G.number_of_nodes() == 0:
    print('ERROR: Graph is empty - extraction produced no nodes.')
    print('Possible causes: all files were skipped, binary-only corpus, or extraction failed.')
    raise SystemExit(1)
communities = cluster(G)
cohesion = score_all(G, communities)
tokens = {'input': extraction.get('input_tokens', 0), 'output': extraction.get('output_tokens', 0)}
gods = god_nodes(G)
surprises = surprising_connections(G, communities)
labels = {cid: 'Community ' + str(cid) for cid in communities}
questions = suggest_questions(G, communities, labels)

wrote = to_json(G, communities, 'graphify-out/graph.json', force=False)
if not wrote:
    print('ERROR: refused to shrink graphify-out/graph.json (existing graph has more nodes; #479).')
    print('If this shrink is intentional (you deleted files), re-run a full build with --force.')
    raise SystemExit(1)
report = generate(G, communities, cohesion, labels, gods, surprises, detection, tokens, input_path, suggested_questions=questions)
(out / 'GRAPH_REPORT.md').write_text(report, encoding='utf-8')
analysis = {
    'communities': {str(k): v for k, v in communities.items()},
    'cohesion': {str(k): v for k, v in cohesion.items()},
    'gods': gods,
    'surprises': surprises,
    'questions': questions,
}
(out / '.graphify_analysis.json').write_text(json.dumps(analysis, indent=2, ensure_ascii=False), encoding='utf-8')
print(f'Graph: {G.number_of_nodes()} nodes, {G.number_of_edges()} edges, {len(communities)} communities')
'@ | & $py -
```

If this prints `ERROR: Graph is empty`, stop: do not label, export, or report success. If it prints the shrink-guard error, surface it and ask the user whether the shrink was intentional (only then retry with `force=True`). Also stop if `build_from_json` raises on malformed extraction - report the failing chunks rather than retrying blindly.

## Step 8 - Graph health check (read-only)

```powershell
@'
import json
from pathlib import Path
from graphify.diagnostics import diagnose_extraction, format_diagnostic_report

input_path = Path('graphify-out/.graphify_root').read_text(encoding='utf-8-sig').strip()
extraction = json.loads(Path('graphify-out/.graphify_extract.json').read_text(encoding='utf-8'))
summary = diagnose_extraction(extraction, directed=False, root=input_path)
print(format_diagnostic_report(summary))
flags = [f'{summary[k]} {label}' for k, label in (
    ('dangling_endpoint_edges', 'dangling-endpoint edges'),
    ('missing_endpoint_edges', 'missing-endpoint edges'),
    ('self_loop_edges', 'self-loop edges'),
    ('directed_same_endpoint_collapsed_edges', 'collapsed (directed) edges'),
    ('undirected_same_endpoint_collapsed_edges', 'collapsed (undirected) edges'),
) if summary.get(k, 0)]
print('GRAPH HEALTH WARNING: ' + '; '.join(flags) + ' - graph may be incomplete/corrupt.' if flags else 'Graph health: OK (no dangling/missing/collapsed edges).')
'@ | & $py -
```

Surface any `GRAPH HEALTH WARNING` in the final summary; the graph stays usable, but the warning must be visible.

## Step 9 - Label communities, regenerate report and re-export

First print compact community membership, read it, and choose a 2-5 word plain-language name for each community:

```powershell
@'
import json
from pathlib import Path

out = Path('graphify-out')
an = json.loads((out / '.graphify_analysis.json').read_text(encoding='utf-8'))
nodes = json.loads((out / 'graph.json').read_text(encoding='utf-8'))['nodes']
by_id = {n['id']: n.get('label', n['id']) for n in nodes}
for key in sorted(an['communities'], key=int):
    members = an['communities'][key]
    labels = [by_id.get(m, m) for m in members][:12] if isinstance(members, list) else []
    print(f'{key}: ' + ', '.join(labels))
'@ | & $py -
```

Write your chosen names to `graphify-out/.graphify_labels_draft.json` with the `write` tool as a JSON object, e.g. `{"0": "App entry points", "1": "Greeting design"}` (every community id from the output must have a name). Then regenerate:

```powershell
@'
import json
from pathlib import Path
from graphify.build import build_from_json
from graphify.analyze import suggest_questions
from graphify.report import generate
from graphify.export import to_json

out = Path('graphify-out')
extraction = json.loads((out / '.graphify_extract.json').read_text(encoding='utf-8'))
detection = json.loads((out / '.graphify_detect.json').read_text(encoding='utf-8'))
analysis = json.loads((out / '.graphify_analysis.json').read_text(encoding='utf-8'))
input_path = (out / '.graphify_root').read_text(encoding='utf-8-sig').strip()

G = build_from_json(extraction, root=input_path, directed=False)
communities = {int(k): v for k, v in analysis['communities'].items()}
cohesion = {int(k): v for k, v in analysis['cohesion'].items()}
tokens = {'input': extraction.get('input_tokens', 0), 'output': extraction.get('output_tokens', 0)}
labels = {int(k): v for k, v in json.loads((out / '.graphify_labels_draft.json').read_text(encoding='utf-8')).items()}
missing = sorted(set(communities) - set(labels))
if missing:
    raise SystemExit(f'missing labels for communities: {missing}')

questions = suggest_questions(G, communities, labels)
report = generate(G, communities, cohesion, labels, analysis['gods'], analysis['surprises'], detection, tokens, input_path, suggested_questions=questions)
(out / 'GRAPH_REPORT.md').write_text(report, encoding='utf-8')
(out / '.graphify_labels.json').write_text(json.dumps({str(k): v for k, v in labels.items()}, ensure_ascii=False), encoding='utf-8')
wrote = to_json(G, communities, 'graphify-out/graph.json', community_labels=labels)
if not wrote:
    print('ERROR: refused to shrink graphify-out/graph.json (existing graph has more nodes; #479).')
    print('If this shrink is intentional (you deleted files), re-run a full build with --force.')
print('Report updated with community labels')
'@ | & $py -
```

## Step 10 - Exports

Generate HTML unless the user said no visualization: use `graphify_export {format:"html"}` (or `/graphify export html`). Only when the user asked: `obsidian`, `wiki`, `svg`, `graphml`, `neo4j`, `falkordb`, `callflow-html`. See `exports.md`. Run `wiki` before cleanup so labels are still available.

## Step 11 - Manifest, cost tracker, cleanup, report

```powershell
@'
import json
from pathlib import Path
from datetime import datetime, timezone
from graphify.detect import save_manifest
from graphify.cli import _stamped_manifest_files

out = Path('graphify-out')
detect = json.loads((out / '.graphify_detect.json').read_text(encoding='utf-8'))
extract = json.loads((out / '.graphify_extract.json').read_text(encoding='utf-8'))
input_path = (out / '.graphify_root').read_text(encoding='utf-8-sig').strip()
_corpus = detect.get('all_files') or detect['files']
_pf = out / '.graphify_partial.txt'
_partial = {l.strip() for l in _pf.read_text(encoding='utf-8').splitlines() if l.strip()} if _pf.exists() else set()
_manifest_files = _stamped_manifest_files(_corpus, extract, Path(input_path), partial_source_files=_partial)
_sem_types = ('document', 'paper', 'image')
_dispatched = {f for t, fl in detect['files'].items() if t in _sem_types for f in fl}
_stamped = {f for fl in _manifest_files.values() for f in fl}
_cleared = _dispatched - _stamped
_scan = {f for fl in _corpus.values() for f in fl}
save_manifest(_manifest_files, root=input_path, scan_corpus=_scan, clear_semantic=_cleared or None)

input_tok = extract.get('input_tokens', 0)
output_tok = extract.get('output_tokens', 0)
cost_path = out / 'cost.json'
if cost_path.exists():
    cost = json.loads(cost_path.read_text(encoding='utf-8'))
else:
    cost = {'runs': [], 'total_input_tokens': 0, 'total_output_tokens': 0}
cost['runs'].append({'date': datetime.now(timezone.utc).isoformat(), 'input_tokens': input_tok, 'output_tokens': output_tok, 'files': detect.get('total_files', 0)})
cost['total_input_tokens'] += input_tok
cost['total_output_tokens'] += output_tok
cost_path.write_text(json.dumps(cost, indent=2, ensure_ascii=False), encoding='utf-8')
print(f'This run: {input_tok:,} input tokens, {output_tok:,} output tokens')
print(f'All time: {cost["total_input_tokens"]:,} input, {cost["total_output_tokens"]:,} output ({len(cost["runs"])} runs)')
'@ | & $py -
```

Then clean up temp sidecars (keep `graphify-out/graph.json`, `GRAPH_REPORT.md`, `graph.html`, `.graphify_root`, `.graphify_python`, `cost.json`, `manifest.json`, `.graphify_labels.json`, and any exports):

```powershell
Remove-Item -Force -ErrorAction SilentlyContinue `
  graphify-out/.graphify_detect.json, graphify-out/.graphify_extract.json, graphify-out/.graphify_ast.json, `
  graphify-out/.graphify_semantic.json, graphify-out/.graphify_semantic_new.json, graphify-out/.graphify_cached.json, `
  graphify-out/.graphify_analysis.json, graphify-out/.graphify_partial.txt, graphify-out/.graphify_uncached.txt, `
  graphify-out/.graphify_labels_draft.json, graphify-out/.graphify_chunks_plan.json, graphify-out/.needs_update
Get-ChildItem graphify-out -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^\.graphify_(chunk|prompt)_.*\.json$|^\.graphify_prompt_.*\.txt$' } | Remove-Item -Force
```

Finally report (see the main skill's reporting section): the output paths, God Nodes / Surprising Connections / Suggested Questions from `GRAPH_REPORT.md` (not the full report), health/coverage warnings, skipped or partial files, and the honest token note (counts may be 0/unavailable when subagent usage is not exposed). Mention that `graphify-out/` was written into the working tree and may need `.gitignore` or selective commits.
