# 论文与发布计划（arXiv / FSE 2027 Tool Demos / AEE 2027）

> **状态（2026-12-29 更新）：规划中，尚未投稿、尚未创建 arXiv 账号/背书、尚未写论文。Pilot 已部分执行（15/24 有效；9 个因账号余额耗尽失败，C3 无有效数据），确认性主实验尚未开始。** 本文把“把插件做成 Agent-first + 自动新鲜图谱 + 严格测量 token 节省 → 发 arXiv（`archive`）→ 视结果投 workshop/tool track”落成可执行计划。所有日期以 2026-12-29（Asia/Shanghai）为基准；arXiv/会议规则可能变化，行动前以官方页面为准。
>
> **当前事实边界**：可引用的只有 [evaluation/pilot/RESULTS.md](../evaluation/pilot/RESULTS.md) 中的 pilot 描述性数据（15 个有效运行；C2 仅 T1–T3；无 C3）。这些**不是**论文主结果：不能写成“自动新鲜图省 X% token”，不能写成严格守卫有效/无效，也不能估算美元节省。论文结果表在主实验、预注册与盲评完成前保持空白。

## 1. 定位（先定调，避免过度声称）

- **不是**：新的代码图构建算法、或“我们的图工具全面优于 grep”的营销。
- **是**：一篇**配对实证案例研究 + 工程经济学分析（paired empirical case study / engineering economics）**，研究“**自动新鲜**的代码图谱 + Agent 侧引导/守卫”对真实仓库级编程 Agent 的 **cache-aware 成本、工具行为与正确性** 的影响。核心新意在于把三件常被混在一起的东西拆开测量：
  1. **新鲜度**（过期图 vs 自动维护的新鲜图）——类似 cgraphy 的结果提示“把图工具暴露给 Agent 可能降准确率”，但“自动更新让图保持新鲜”是否改变结论、陈旧度多大时收益消失，尚无受控证据。
  2. **查询优先守卫**（soft 提醒 vs strict 首读拦截）在**缓存感知成本**下的真实收益与误伤——不是“拦得越多越好”。
  3. **可复现的工程经济学**：建图/增量更新开销、摊销盈亏平衡、按模型价格表计费的真实 token 账本，以及完整的任务/真值/盲评/预注册协议与开源工件。
- **诚实承诺**：结果可以是零/负；若负，论文就是“自动新鲜图在本设置下不省成本/伤正确率”的警示性案例研究，并公开数据。绝不改假设去追显著。
- **与插件的关系**：插件是研究载体（工程贡献 + 开源工件）；论文的实验材料尽量独立于插件营销页面，原始 trace、任务与评分公开，接受复现。

**工作标题（暂定）**：

> *Does Freshness Pay? A Paired Case Study of Auto-Maintained Code Graphs and Query-First Guards for Repository-Level Coding Agents*

中文题意：新鲜度值钱吗？——自动维护代码图谱与“先查图”守卫在仓库级编码 Agent 中的配对案例研究。

**备选标题**（更偏 SE/工具）：*Auto-Maintained Code Graphs for Coding Agents: A Cache-Aware Cost and Correctness Study*。

## 2. 目标会议/平台与关键日期

| 目标 | 类型 | 截止（如有） | 要求摘要 | 适配度/风险 |
| --- | --- | --- | --- | --- |
| **arXiv（`archive`）** | 预印本（moderated，非同行评审） | 随时；有背书与频率限制 | 主分类 **cs.SE**，交叉 **cs.AI**；**自 2026-01-21 起所有分类均需背书**（endorsement 需由同领域有资历的作者个人发出；单位邮箱不够）；需真实姓名/单位（独立作者可用 “Independent”）；摘要 ASCII ≤1920 字符；提交 **LaTeX 源码**（不能只交 TeX 生成的 PDF）；建议 CC BY 4.0；自动 DOI `10.48550/arXiv.<id>`；每自然月最多 2 篇新提交（自 2026-10-01 起）；AI 不得列为作者，重要生成式 AI 参与须披露 | 核心发布渠道；**背书是当前关键路径**（冷启动可能数天–数周，无保证） |
| **FSE 2027 Tool Demonstrations** | 会议工具展示（4+1 页） | **2027-01-26** | 4 页正文 + 1 页参考文献；单盲（single-blind）；允许 arXiv 预印本；至少一位作者现场展示 | 插件 + 自动新鲜度 + 开源工件很适合 tool demo；时间很紧（约 4 周）；需确认录制/现场/差旅 |
| **AEE 2027 @ FSE（Agent Engineering Economics）** | Workshop 论文（1–4 页扩展摘要或 5–8 页论文） | **2027-02-11** | 主题：Agent 的 token/成本分析、工程经济学与 benchmark；APC-free；**双盲**（若 arXiv 预印本已公开，需问 chairs 如何处理匿名性） | 主题高度契合（cache-aware token 成本、摊销、成本-正确率）；截止约 6 周 |
| 备选 | 其他 SE/LLM 工作坊或期刊 | 待查 | 视主结果与时间 | 若 FSE/AEE 不中或时间不够，arXiv + Zenodo + 社区发布不依赖会议 |

**时间线（相对今天）**：

- **W0（12/29–1/2）**：启动 arXiv 账号与**背书请求**（找 cs.SE 同领域有资历作者；准备个人主页/Google Scholar/机构或独立身份说明、预印本标题与摘要草案）；确定人类作者与顺序；同时冻结评测协议 v1、开始 P0。
- **W1（1/3–1/9）**：P0 完成（仓库/任务/真值/采集脚本/价格表）；pilot 启动；开始写论文骨架（引言/背景/设计/威胁）。
- **W2（1/10–1/16）**：pilot 完成与功效模拟；预注册冻结；主实验运行；评分开始。
- **W3（1/17–1/23）**：主实验收尾；双评/一致性；分析；**FSE Tool Demo 4+1 页初稿完成**（截止 1/26，需留 2 天缓冲、作者信息、artifact 链接、展示计划）。
- **W4（1/24–1/30）**：**1/26 前提交 FSE Tool Demo**；arXiv 初稿内部评审；若背书已到，提交 arXiv（cs.SE，交叉 cs.AI）并拿 DOI。
- **W5–W6（1/31–2/11）**：按 arXiv 反馈/评审意见修订；补 holdout 审计与敏感性分析；准备 AEE 匿名版（双盲）并在 **2/11 前提交**（先邮件问 chairs：已公开 arXiv 是否允许，及如何处理引用/自引与 artifact 匿名）。
- **之后**：Zenodo 工件归档（含版本化 DOI）；根据评审意见迭代；若被拒，按审稿意见修改后转投合适的 SE/LLM 工作坊或期刊；仓库 README/市场页更新“研究结果”。

> 重要：**arXiv 背书请求必须现在发起**。找一位在 cs.SE（或相近：软件工程、程序分析、LLM4Code）有 arXiv 提交记录/资质的作者，用个人邮箱发 endorsement code；请求时附上标题、摘要、作者、为什么应在 cs.SE、预印本草稿/仓库链接。若 2 周内无着落，并行联系 2–3 位备选；不要等到实验跑完才启动。若最终拿不到背书，则先以 Zenodo/仓库报告发布，论文计划不取消但顺延。

## 3. 研究问题与贡献（论文级）

**RQ1（总成本与正确率）**：相比无图（grep/read），自动维护的新鲜代码图能否降低 cache-aware 计费成本/未缓存输入/工具调用，同时不降低 rubric 正确率？
**RQ2（新鲜度）**：过期图会抵消多少收益、是否增加“基于过时事实”的错误？陈旧度多大时收益消失？
**RQ3（守卫）**：soft 引导 vs strict 首读拦截：谁更省？strict 是否以正确率/证据完整性为代价？
**RQ4（工程经济学与边界）**：冷建图与增量更新开销何时摊平？收益如何随任务族（架构问答 vs 影响分析 vs 定位/修复）、仓库规模、语言/多语言、陈旧度变化？

**贡献（拟）**：

1. **首个（据我们所知）把“自动新鲜度”作为实验变量、并与缓存感知计费挂钩的配对研究**：C0 无图 / C1 过期冻结图 / C2 自动新鲜图 + soft / C3 新鲜图 + strict；任务级配对、真值独立、双盲评分、预注册。
2. **可操作的工程经济学结论**：不是“省 X%”单点，而是给出成本-正确率 Pareto、freshness lag/陈旧度曲线、冷建/更新成本与摊销任务数 N*、按任务族/仓库规模的异质性。
3. **一个可复现的开源工件与协议**：DSH 插件 + 自动化测试 + 评测 harness/采集脚本 + 任务/rubric/真值（或其可公开版本）+ 价格表 + 原始/脱敏 trace + 分析脚本 + 预注册/偏离记录；任何人可重跑或在新模型/仓库上扩展。
4. **对 Agent 工具设计的经验教训**：何时该“强制先查图”、何时应软引导；自动维护（而非要求人手动刷新）在 Agent-first 工作流中的价值；成本测量必须 cache-aware，否则结论会错。

**论文不声称的内容**：不声称“图工具普遍优于 grep”；不把单模型/单插件/少量仓库的结果外推为普遍规律；不声称首创代码图/RAG/代码检索（大量前作）；不把本地建图时间折算成美元后声称“总成本”；不把非显著当显著。

## 4. 论文结构（arXiv 预印本约 9–12 页；FSE demo 4+1；AEE 5–8）

1. **Introduction**：Agent 的上下文成本与缓存经济学；代码图工具的“新鲜度”现实（编辑后图迅速过期、手动刷新被忽略）；本文问题与贡献；主要发现（结果出来后再填，不预设方向）。
2. **Background & Related Work**：代码图/仓库级检索/工具增强（CodexGraph、RepoGraph、LocAgent、GraphRAG、RepoBench、CodeRAG-Bench、LongCodeZip、aider polyglot 等）；SWE-bench 类评测与污染问题；cgraphy 的“暴露图工具可能降低准确率”；context/caching 成本（“The Physical Cost of Context”）；Agent 工程经济学（AEE 主题）。引用规范：每条相关工作给“做了什么/没测什么”，不堆砌。
3. **System & Study Context（简明）**：插件作为载体：自动 per-workspace 索引（基线、新工作区/会话触发、编辑防抖增量更新、挂载过期刷新、共享任务队列、LLM-free 自动范围）；Agent 侧 prompt 段与 soft/strict guard；freshness 判定（git/内容指纹、非代码变更需 full）。只写与实验条件相关的设计，工程细节放 artifact/附录。
4. **Study Design**：条件表、任务族与仓库、真值独立构造、模型/宿主固定、随机化与预算、停止规则、指标定义（尤其 cache-aware 计费与 token 字段口径）、盲评与一致性、预注册与偏离。
5. **Results**：主表（每条件：任务正确率、rubric、cache-aware USD、未缓存输入、总 token、工具调用、失败、墙钟，中位数 + IQR + 配对差 CI）；成本-正确率图；C0→C2、C1→C2、C2→C3 配对对比；freshness 陈旧度曲线；亚组（族/仓库规模/多语言）；摊销与盈亏平衡；可靠性（unsupported claims、fabricated symbols、citation validity、过时事实）。**先报主终点与预注册分析，探索性结果明确标注。**
6. **Threats to Validity**：构念/内部/外部/统计/污染/自评偏差/测量（照搬并更新 `docs/EVALUATION.md` §11）。
7. **Discussion & Implications**：对 Agent-first 工具设计（自动维护 > 手动刷新；软硬守卫的取舍；图工具的“信任校准”）；对评测实践（cache-aware 成本、过期图条件、盲评、预注册）；对 DSH/插件生态的可迁移设计。
8. **Limitations & Future Work**：模型/仓库/语言有限；无多 Agent；只测一种图工具；长期新鲜度维护成本；语义抽取（docs/images）与 `full` 未在自动模式；多模型复现、跨 IDE/CLI 复现、更大任务集、真实用户研究。
9. **Conclusion**；**Data & Artifact Availability**（Zenodo DOI、仓库 tag、许可证）；**AI-Use Disclosure**；**Author Contributions / Conflicts**（作者是插件作者；资助/差旅）。

**FSE Tool Demo（4+1 页）**：聚焦工具本身 + 自动新鲜度演示（新工作区自动建图、编辑后自动更新、守卫行为）+ 实测证据摘要 + artifact 可用性；不塞完整统计；单盲（可写作者与仓库）；arXiv 允许；现场展示脚本（demo 3–5 分钟）与备份录屏。**AEE（5–8 页或 1–4 页扩展摘要）**：聚焦工程经济学（cache-aware 成本、摊销、任务族/陈旧度异质性、成本-正确率前沿、对 Agent 工程实践的指导）；双盲匿名（正文/自引/致谢/artifact 链接去标识；若 arXiv 已公开先问 chairs；必要时准备匿名 artifact 镜像）。

## 5. 关键结果表/图清单（预注册后只填真实数值）

- **Table 1**：条件与执行参数（模型快照、temperature、价格表日期、预算上限、随机化 seed）。
- **Table 2（主表）**：每条件均值/中位数（IQR）：正确率（%）、rubric 分、cache-aware USD、未缓存输入、缓存命中、输出、工具调用、失败调用、轮数、墙钟；配对差（C0→C2、C1→C2、C2→C3）及 95% CI、效应量。
- **Table 3**：正确性与可靠性细分（F1/F2；unsupported claim、fabricated symbol、citation validity、过时事实率）。
- **Table 4**：按任务族/仓库规模/多语言亚组（探索性、CI、标注）。
- **Table 5**：构建/更新成本与摊销（冷建 T、更新 T、freshness lag p50/p95、N=1/5/10/25/50/100 净收益、N*）。
- **Figure 1**：成本-正确率 Pareto（各条件/各任务）。
- **Figure 2**：paired slopes（每任务 C0→C2 成本/正确率变化）或森林图（对比效应与 CI）。
- **Figure 3**：陈旧度曲线（成本与正确率 vs 落后提交/更新次数）。
- **Figure 4**：token 构成堆叠图（未缓存输入/缓存命中/缓存写/输出/reasoning）与工具调用构成。
- **Figure 5**（工具 demo/附录）：自动新鲜度时序（新建→建图→编辑→更新→freshness 变 fresh）与真实宿主日志。

## 6. 数据、工件与可复现性

- **Zenodo**（或 OSF）：给仓库/数据/脚本一个带版本 DOI 的归档；含 `evaluation/` 全部可公开材料（任务、rubric/真值、prompt、配置、采集与分析脚本、锁定的仓库 commit、价格表、原始/脱敏 trace、评分表、预注册/偏离记录）；使用 CC BY 4.0（数据/文档）与代码许可证（MIT/与插件一致）；写清哪些不能公开（私有仓库/个人信息/API key）。
- **arXiv LaTeX 源码**：`paper/`（主 tex、图、表、参考文献 `.bib`、AI 使用声明）；提交源码压缩包；摘要 ASCII ≤1920 字符；CC BY 4.0；真实作者信息。
- **可复现性清单**：参考 ACM Artifact Badging、NeurIPS/ML Reproducibility Checklist（按目标场所选用）：代码/数据可得性、依赖锁定、随机种子、计算环境、超参、所有 prompt、评分者一致性、统计脚本与每个数字的来源表。
- **版本绑定**：论文引用的插件 tag、Graphify 版本、模型快照/日期、价格表日期全部在文中报告；结果与 `evaluation/results/` 一一对应。
- **负面/零结果同样发布**：不删档、不改主终点；在 README 与论文中如实写；若主实验因预算/故障未完成，则转为“pilot 报告/方法论论文”，明确标注样本量与限制。

## 7. 风险登记与应对

| 风险 | 概率/影响 | 应对 |
| --- | --- | --- |
| **arXiv 背书拿不到/延迟** | 中/高 | 立即启动；多找 2–3 位 cs.SE 备选；准备个人主页/预印本材料；先以 Zenodo/仓库报告发布；论文计划顺延不取消 |
| arXiv 审核/频率限制 | 中/中 | 预留 1–2 周缓冲；每月 2 篇上限；正文/摘要规范（ASCII、LaTeX 源码）；不把 AI 列为作者并披露 AI 使用 |
| **样本量不足/功效低** | 高/高 | pilot 估计 ICC；至少 24 任务、3 重复；预先报告 MDE；不把探索性亚组当确证；必要时降级为描述性/案例研究并如实说明 |
| **结果是零/负** | 中/中 | 这是有价值的结果；按预注册报告；论文重构为“when freshness pays / does not pay”；不 spin；publish null |
| 自评偏差/审稿质疑“既当运动员又当裁判” | 中/高 | 预注册、独立真值、双盲评分、完整原始 trace、分析脚本锁定；邀请独立复核者（如有）；明确利益冲突；把插件定位为研究载体 |
| 模型/价格变动 | 中/中 | 固定快照与价格表快照并标注日期；不跨版本混跑；结果不外推；公开价格表使成本可重算 |
| 污染/任务泄漏 | 中/高 | 优先训练截止后/新提交；任务改写；去污染检查；保留 holdout；报告不确定性 |
| 双盲与 arXiv 冲突（AEE） | 中/中 | 投稿前邮件问 chairs；准备匿名版（自引去标识/artifact 匿名镜像）；若不允许则按规不投或换 venue |
| FSE demo 时间太紧/需现场 | 高/中 | 1/26 前留缓冲；demo 脚本与录屏双备份；确认能否到场（至少一位作者）；如不能到场则只投 AEE/arXiv |
| 评分人力不足 | 中/高 | 至少作者+一名独立评分者（可付费/合作者）；20–30% 双评 + 自动核查 + 公开 rubric；在限制中披露 |
| 差旅/注册/APC | 低–中/中 | AEE APC-free；FSE 现场需差旅预算/远程可能；先确认再投 |
| 任务/仓库许可证问题 | 低/中 | 只用许可证允许的开源仓库/公开数据；不发布受限源码，只发布任务与补丁级引用；记录许可证 |
| 作者身份/单位（独立研究者） | 中/低 | arXiv 允许 “Independent”；使用真实姓名与稳定邮箱；机构/个人主页佐证 |

## 8. 需要的人类决定与待办（行动清单）

**立刻（本周）**：

- [ ] 确认人类作者、顺序、通信作者与单位（arXiv 用真实姓名；“Independent” 是否合适）。
- [ ] 创建/完善 arXiv 账号（个人资料、真实姓名/邮箱/单位/主页）；准备摘要草案（英文、ASCII、≤1920 字符）。
- [ ] 写背书请求邮件（标题/摘要/作者/为何 cs.SE/仓库与初稿链接）→ 发给 2–3 位 cs.SE 有 arXiv 资历的潜在背书人；记录等待时间；**这是最长的外部依赖**。
- [ ] 决策：按 `docs/EVALUATION.md` §13 拍板预算、模型、任务规模、评分人力、运行载体。
- [ ] 确认 FSE 2027 Tool Demos 与 AEE 2027 的最新 CFP/日期/双盲条款（官方页面为准）；邮件问 AEE chairs 关于 arXiv 预印本与双盲。
- [ ] 建 `paper/` 骨架（LaTeX + bib）与 `evaluation/` 骨架（见评测协议 §12）。

**跑实验前后**：预注册 → pilot → 主实验 → 盲评 → 分析（自动出表）→ 保留审计 → 写稿 → 内部评审（可请独立 reviewer 按 `docs/EVALUATION.md` 审协议与结果）→ arXiv → Zenodo → FSE demo（1/26）→ AEE（2/11）→ 迭代。

## 9. 相关工作与引用清单（投稿前逐条核对原文/编号）

已从前期调研（`eval-scout` 备忘录）整理的线索；**所有编号/结论在写稿前须回原文核对**：

- **cgraphy**（Zenodo 21422935）：450 个定位任务、9 个仓库；将图工具暴露给 Agent 会降低准确率；steering（引导）使成本/效果有变化；在 SWE-bench Lite 上 14 vs 8 of 57。——最直接的对立/互补证据：必须讨论“暴露工具≠自动新鲜维护”“图中介 vs grep”。**核对作者、年份、确切结论与数字。**
- **The Physical Cost of Context**（arXiv 2610.34763）：cache-aware 核算；名义 token 会误导；预加载减少 35.7% 调用但增加未缓存 prefill；削减历史 prompt 体积 33.3% 却使未缓存 prefill 上升 608.5%。——支撑本文把 cache miss/命中/写入单列与“预加载图/提示可能触发缓存重算”的讨论。**核对编号与数字。**
- **SWE-bench / SWE-bench Verified 污染争议**：OpenAI（2026-02）停止报告 Verified，原因包括暴露/测试缺陷；另见 “SWE-Bench Illusion”。——支撑污染控制与不选公开训练集任务；引用具体来源时核对原文。
- **CodexGraph**（arXiv 2408.03910）：代码图 + LLM Agent。
- **RepoGraph**（arXiv 2410.14684）：仓库级图增强 Agent。
- **LocAgent**（arXiv 2503.09089）：图引导定位；报告约 86% 成本下降（核对口径）。
- **GraphRAG**（arXiv 2404.16130）：图检索增强生成。
- **RepoBench**（arXiv 2306.03091）、**CodeRAG-Bench**（arXiv 2406.14497）：仓库级/代码 RAG 评测。
- **LongCodeZip**（arXiv 2510.00446）：代码压缩/上下文成本相关（核对是否贴题）。
- **Aider polyglot benchmark**：多语言代码编辑评测（用于任务/工具设计参考）。
- 其他：SWE-agent / Agentless / OpenHands 类仓库级 Agent 与上下文管理；code graph（Joern/Semgrep/CodeQL 等静态分析）作为独立真值工具链的依据；LLM-as-judge 与人工评分一致性研究；预注册/可复现性清单（ACM Artifact Badging、NeurIPS Checklist、ML Reproducibility Checklist）。

## 10. AI 使用、作者与伦理声明（预先想清楚）

- **作者**：只能是人类；AI 不得列为作者或通信作者；作者对全部内容负责。作者是插件作者需在文中披露（利益冲突）。
- **AI 使用披露**：代码实现、实验脚本、任务/初稿起草可使用 AI 助手；所有任务/真值/评分/统计解释需人工核验并负责；在论文专门小节写明使用的工具、范围与人工复核方式（符合 arXiv/会议政策；AEE/FSE 若另有要求从其规定）。
- **数据与隐私**：只用开源仓库与公开/改写任务；不发布 API key、个人路径、私有仓库内容；trace 脱敏；Zenodo 归档不含凭证。
- **许可**：插件 MIT；论文/数据/文档 CC BY 4.0（arXiv 推荐）；上游 Graphify/技能素材的许可证与署名在 NOTICE 保留；新发布的任务/脚本采用兼容许可证。
- **伦理**：无人类受试者；若引入用户访谈/评分者，需按机构要求做知情同意/致谢；评审与作者身份尽量独立。

## 11. 与“archive”相关的现实提醒

- “archive”这里按 **arXiv** 理解；arXiv 是**预印本服务器**（moderated，非同行评审），有 DOI 但不是期刊/会议论文；可在其后投稿 FSE/AEE 等（以各 venue 政策为准），论文中通常保留 arXiv 引用。
- **背书是硬门槛**（2026-01-21 起所有分类）：必须是**个人**背书（同领域有资历的 arXiv 作者），单位邮箱不能替代；冷启动可能数天–数周且无保证。**今天就开始找背书人**，别等实验跑完。
- arXiv 提交要 **LaTeX 源码**（不是只交 PDF）；摘要纯 ASCII ≤1920 字符；作者真实姓名/单位；AI 不得作者、重要生成式内容须披露；每自然月 2 篇新提交上限；分类 cs.SE（主）+ cs.AI（交叉）。
- 若背书/审核延误：先发 Zenodo + 仓库技术报告 + 市场/社区更新；FSE demo（1/26）不要求 arXiv；AEE（2/11）注意双盲与 arXiv 冲突，先问 chairs。

## 12. 尚未完成（如实清单）

- [ ] arXiv 账号/个人资料/背书请求：**未开始**。
- [ ] 预注册（OSF/AsPredicted）：未开始。
- [x] Pilot harness 与 pilot：**部分完成**（2026-12-29）：`evaluation/scripts/` 已实现 prepare/run/summarize，pilot 任务/评分/结果在 `evaluation/pilot/`。**15/24 有效（C0 6/6、C1 6/6、C2 3/6、C3 0/6）**；9 个运行因 `ACCOUNT_QUOTA: Insufficient Balance` 失败并保留在 `results/`/`traces/`。缺的 9 个 cell 可用 `run-pilot.mjs --resume` 补跑（需先充值）；**不要**把残缺 pilot 当主结果。
- [ ] 确认性主实验（24–30 任务、3 次重复、外部仓库、预注册、双盲评分）：**未开始**；预算/模型/规模/评分人力/载体/时间窗待用户拍板（`docs/EVALUATION.md` §13）。
- [ ] 主实验任务/外部仓库/价格表/独立真值工具链：未创建；pilot 只有 6 个作者任务与手写真值（自评，已披露）。
- [ ] 论文/LaTeX 骨架/图表/参考文献：未写。
- [ ] Zenodo 归档：未开始。
- [ ] FSE 2027 Tool Demos / AEE 2027 投稿：未提交；截止与政策需以官网为准。
- [ ] 任何确证性结果数字：**没有**。仓库当前只有 pilot 描述性数据（见 `evaluation/pilot/RESULTS.md`），且 pilot 不完整（缺 C3、C2 缺 T4–T6）。论文结果表/摘要中的效应数字一律留空，直到主实验按协议完成。
