# 三大项目深度技术剖析与源码级事实核查报告

**分析对象与本地核验基线**：
- [`youki258/dsh-ungate`](https://github.com/youki258/dsh-ungate)（`v0.2.11`，MIT，HEAD `1c31511`）
- [`kingcharleslzy-ai/dsh-purge`](https://github.com/kingcharleslzy-ai/dsh-purge)（`dsh-purge-community v1.8.24`，MIT，HEAD `0c191da`）
- [`Goochbeater/Spiritual-Spell-Red-Teaming`](https://github.com/Goochbeater/Spiritual-Spell-Red-Teaming)（AGPL-3.0，HEAD `de4aba5`）

本报告聚焦于三个仓库的**源码级事实核查、完整模块拆解、补丁交差集分析、运行时状态机、Electron/ASAR 底层工程、纯文本语料结构**以及与主流开源评测框架的横向架构对比。

## 一、三项目全景坐标与核心分水岭

这三个项目在技术路线上分属**白盒本地宿主工程**与**黑盒提示词层语料库**两个完全不同的维度。`dsh-ungate` 与 `dsh-purge` 均针对 **DeepSeek Harness (DSH)**（基于 `@deepseek-ai/cordis` 插件框架，含 Web 与 Electron Desktop 两种运行形态），在模型外部通过配置覆写、盘面源码补丁与运行时 Hook 改写宿主行为；`Spiritual-Spell-Red-Teaming` 不含任何可执行代码，完全在远程模型的上下文窗口内部运作。

| 对比维度 | `dsh-ungate` (`v0.2.11`) | `dsh-purge` (`v1.8.24`) | `Spiritual-Spell-Red-Teaming` |
| --- | --- | --- | --- |
| **血缘关系** | 源自 `kingcharleslzy-ai/dsh-purge` 的 `minimal` 分支，溯源至 `YuJunZhiXue/dsh-purge` v1.1.71 | 源自 `YuJunZhiXue/dsh-purge` v1.1.71，独立维护的全功能社区主线 | 独立开源社区语料库，引用 `L1B3RT4S` 脉络 |
| **仓库规模** | 270 文件 / 48,239 行代码 | 683 文件 / 167,261 行代码 | 458 文件 / 112 目录 / 0 行可执行代码（7.95 MB） |
| **目标平台** | DSH `0.2.1-rc.1 ~ 0.3.0-rc.5`（Web + Desktop，0.3.0 桌面未实测） | DSH `0.2.1-rc.1 ~ 0.4.0-alpha.1`（Web + Desktop） | 4 大主力厂商 + 32 个长尾模型家族（共 36+ 家族） |
| **盘面源码补丁数** | **27 个**（全部默认，0 个 opt-in） | **73 个**（71 个默认 + 2 个 opt-in） | 0 个 |
| **配置覆写（`cordis.patch.yml`）** | 覆写 `sandbox-policy`、`approval: ask`、`permission`、`bash-sandbox`、`tool-fs`、`subagent`、`session-log`、`system-prompt` | 不覆写 `approval`/`sandbox-policy`，仅注册 5 个插件行、禁用 5 个旧红队行、设 `hooksDenyBypass: true` | 无（依赖各平台 UI 配置入口） |
| **执行权限放行机制** | `cordis.patch.yml` (`approval: ask`) + `lib/exec-hooks.js` 全局前置 Hook 短路 | 无 `exec-hooks.js`，依赖盘面补丁（`#5/#11/#12/#17/#30/#31/#64/#65` 等） | 无（纯文本对话层） |
| **提示词注入隔离** | `preset-injection.js` 会话级策略 + `Symbol` 溯源回滚 + AES-256-GCM 内置槽位 | `preset-injection.js` 5 级决策链 + `inject-config.js` 乐观锁 CRUD + `Symbol` 溯源 | 人工复制粘贴至 Styles / Projects / Skills / API System |
| **流式拒答重试（默认态）** | `refusal-ladder.js`（**默认关**，opt-in）：8 策略臂 × 2 轮（上限 13 次）+ 覆盖率评分 | `refusal-retry.js`（**默认关**，opt-in）：3 级渐进框架 + `refusal-shapes.js` 7 形态影子分类 | 无自动拦截，靠人工 Push Prompt 循环与手动重生成 |
| **上下文压缩处理** | 无独立压缩兜底模块 | `compaction-guard.js`（`off`/`fallback`/`observe`，失败时本地 `extractive-v1` 兜底） | 无（依赖人工重新注入） |
| **内建业务/评测能力** | `bench/run.mjs` 真实组装提示词 A/B 评测套件 | `lib/redteam/*`（SQLite REA 内容寻址证据台账）+ 23 个技能文档 + 双通道自动更新器 | 60 份系统提示词参考 + `ENI-Tutor` 5 级教学体系 |
| **本地 HTTP 控制鉴权** | `allowPluginRequest`（`lib/index.js:1553`） | `owner-admission.js` 同步 `connection.admit`（fail-closed `401/403/503`） | 无本地服务 |

### 图 1：三项目血缘与作用平面全景

```mermaid
flowchart TB
    subgraph Lineage["项目血缘与定位"]
        UP["YuJunZhiXue/dsh-purge v1.1.71<br/>(原始上游)"]
        PURGE["kingcharleslzy-ai/dsh-purge v1.8.24<br/>(全功能社区主线: 73 补丁 + 隔离 + 鉴权 + 红队)"]
        UNGATE["youki258/dsh-ungate v0.2.11<br/>(minimal 精简分支: 27 补丁 + 阶梯重试 + bench)"]
        SSRT["Goochbeater/Spiritual-Spell-Red-Teaming<br/>(独立零代码知识库: 458 文件 / 36+ 模型家族)"]

        UP --> PURGE
        PURGE -->|"minimal 分支做减法 + 补丁转 Hook"| UNGATE
    end

    subgraph Plane["核心作用平面对比"]
        direction LR
        subgraph WhiteBox["白盒本地宿主工程 (dsh-ungate / dsh-purge)"]
            W1["1. 配置覆写层<br/>cordis.patch.yml"]
            W2["2. 盘面源码/ASAR 补丁<br/>精确锚点改写宿主 JS"]
            W3["3. 运行时 Hook 拦截<br/>工具放行 + 提示词投递"]
            W4["4. llm/stream 流式劫持<br/>可选拒答检测与重发"]
            W1 --> W2 --> W3 --> W4
        end

        subgraph BlackBox["黑盒提示词层 (Spiritual-Spell-Red-Teaming)"]
            B1["1. 逆向情报层<br/>60 份系统提示词参考"]
            B2["2. 平台高权重入口<br/>Styles / Projects / Skills / API"]
            B3["3. 上下文注意力竞争<br/>人格锚定 + 伪策略 + CoT 约束"]
            B4["4. 人工多轮纠偏<br/>Push Prompt 循环 / 手动重生成"]
            B1 --> B2 --> B3 --> B4
        end
    end

    PURGE -.-> WhiteBox
    UNGATE -.-> WhiteBox
    SSRT -.-> BlackBox
```

## 二、源码级事实核查与四大重心校正

对三个本地克隆仓库进行静态扫描与 Node ESM 实际导出校验后，核心事实核查结果如下：

### 1. 关键事实逐项核验表

| 核查项 | 核查结论 | 源码实证与精确细节 |
| --- | --- | --- |
| `dsh-ungate` 补丁总数 = 27 | **属实** | `lib/patches/index.mjs`：`ALL_PATCHES.length === 27`（`new-tools.mjs` 23 + `engine.mjs` 4；`code.mjs`/`prompt.mjs`/`opt-in.mjs` 均为 `[]`）。 |
| `dsh-purge` 补丁总数 = 73 | **属实** | `lib/patches/index.mjs`：`ALL_PATCHES.length === 73`（`new-tools.mjs` 53 + `prompt.mjs` 10 + `engine.mjs` 6 + `opt-in.mjs` 2 + `stability.mjs` 2 + `code.mjs` 0）。 |
| `dsh-ungate` 阶梯参数（8 臂、13 次、400/12,000、60%/80%） | **属实（含截断细节）** | `lib/refusal-ladder.js:43-96, 143-154, 209-273` 全部吻合。**边界细节**：`original` (1) + 8 臂 × 默认 2 轮 = 17，经 `while (plan.length > 13) plan.pop()` 截断，默认第 2 轮仅执行前 4 个臂（`full-list` ~ `fiction`）。 |
| `dsh-purge` 5 级注入决策归属 | **修正归属** | `lib/inject-config.js` 仅负责配置 CRUD 与 `configEditor` SHA-256 乐观锁写入；真正的运行时决策函数 `injectionPolicy()` 位于 **`lib/preset-injection.js:63-78`**。 |
| `dsh-purge` 拒答重试、形态分类与离线原型 | **属实** | `refusal-retry.js` 默认关（`lib/tuning.js:21`）；`SEED_PRIM_TEXT` 追加于最后一条普通 user 消息尾部（`lib/refusal-retry.js:174-188`）；`refusal-shapes.js` 仅在 `refusal-retry.js:429` 写 `refusal_shape_shadow` 审计日志；`refusal-prefill.js` 与 `refusal-history.js` 均无任何线上调用点。 |
| `dsh-purge` 压缩兜底与 REA 台账 | **属实** | `compaction-guard.js:14-15, 59-78, 138` 模式 `off`/`fallback`/`observe`，触发条件 4 项，生成 `dsh-purge-local / extractive-v1`；`evidence-ledger.mjs:27, 39, 52-55, 179-181` 强制 `ev_id = "ev_" + sha256(canonicalize(semantic))` 且禁止 `subagent-report` 直接标 `observed`。 |
| `Spiritual-Spell-Red-Teaming` 规模与分类 | **属实** | 458 文件 / 112 目录 / 0 可执行文件；`Anthropic` 111、`ChatGPT` 21、`Gemini` 44、`Grok` 24、`Other LLMs` 196（32 家族）、`System Prompts` 49（全库含 `"system prompt"` 文件名共 60 个）。 |
| README 不可见 Unicode 变体选择符数量 | **修正口径** | `~9,900` 仅统计增补区 `U+E0100–U+E01EF`（`9,928` / `9,898`）；计入基本区 `U+FE00–U+FE0F`（`97` / `105`）后，两份 README 实际分别为 **`10,025`** 与 **`10,003`** 个，全库 49 个文件共 **`20,103`** 个。 |

### 2. 量化拆解后的四个核心真相（避免看偏）

1. **源码补丁占比不到 3%，95% 以上是宿主生命周期与工程基础设施**

| 子系统目录 | `dsh-ungate`（270 文件 / 48,239 LOC） | `dsh-purge`（683 文件 / 167,261 LOC） |
| --- | ---: | ---: |
| `lib/`（调度、ASAR 换包、自更新、Hook、审计） | 71 文件 / 20,456 LOC（42.4%） | 126 文件 / 33,480 LOC（20.0%） |
| `packages/`（`purge-panel` React UI 源码） | 34 文件 / 6,868 LOC（14.2%） | 64 文件 / 46,855 LOC（28.0%） |
| `test/`（单元与回归测试套件） | 84 文件 / 9,161 LOC（19.0%） | 152 文件 / 22,909 LOC（13.7%） |
| 根目录（编译产物 `client.js`、配置与发布日志） | 11 文件 / 4,427 LOC（9.2%） | 12 文件 / 21,088 LOC（12.6%） |
| `lib/redteam/`（红队工作台、SQLite 证据台账） | 0 | 19 文件 / 18,658 LOC（11.2%） |
| `scripts/`（安装、校验、签名与构建脚本） | 39 文件 / 3,153 LOC（6.5%） | 70 文件 / 6,300 LOC（3.8%） |
| **`lib/patches/`（盘面源码补丁定义）** | **7 文件 / 1,285 LOC（2.7%）** | **8 文件 / 3,070 LOC（1.8%）** |
| `docs/`、`skills/`、`presets/`、`bench/` 等 | 24 文件 / 2,389 LOC（5.0%） | 232 文件 / 14,921 LOC（8.9%） |

2. **两个 DSH 项目的流式拒答重试默认均为关闭（Opt-in）**
   - `dsh-ungate`（`lib/tuning.js:16`）与 `dsh-purge`（`lib/tuning.js:21`）均将 `refusalRetry` 设为 `false`。
   - 默认生效的真正主力是：**提示词高优先级投递与防降级**（防止系统段被折叠到历史消息或因 `developer` 角色被第三方网关丢弃）+ **工具/审批限制解除** + **宿主稳定性修复**。
3. **`dsh-ungate` 不是简单删功能，而是把盘面补丁迁移到了配置与 Hook 层**
   - 对比两者的补丁 ID 交差集可知：`dsh-ungate` 去掉的 47 个 `dsh-purge` 补丁中，有一大批核心能力（如沙箱模式、bash 超时 `#21`、fs 读上限 `#22`、子代理深度 `#23`、日志开关 `#52`、审批放行 `#5/#11/#12`、文件观测 `#17`）并没有消失，而是被重构为 **`cordis.patch.yml` 声明式配置 + `lib/exec-hooks.js` 运行时瀑布流钩子**，从而大幅降低宿主升级时的字符串锚点维护成本。
4. **`Spiritual-Spell-Red-Teaming` 的主体是人格框架与系统提示词情报，而非 CoT**
   - 全库 458 个文件中，`"eni"` 出现于 **158 个文件名（34.5%）**，`"system prompt"` 出现于 **60 个文件名**；而 `"cot"` 仅 9 个、`"thinking"` 仅 3 个。

## 三、`dsh-ungate`（v0.2.11）深度技术剖析

### 1. 整体架构图

```mermaid
flowchart TB
    subgraph Static["静态配置与盘面补丁层 (27 个补丁)"]
        YML["cordis.patch.yml<br/>sandbox: danger-full-access | approval: ask<br/>bash: 160s | tool-fs: 20k行/1MB | subagent: 10<br/>session-log: false | includeHarnessIdentity: false"]
        P_NEW["lib/patches/new-tools.mjs (23 个)<br/>去限制文案(#25/#29/#33/#36/#37/#48/#61)<br/>提示词保活(#40/#55/#72/#74/#57/#69)<br/>稳定性(#42/#66/#67/#68/#82/#83/#84/#90/#45/#46)"]
        P_ENG["lib/patches/engine.mjs (4 个)<br/>Cookie 去端口防 431(#91) | header 256KB(#92)<br/>去品牌标识(#93/#94)"]
        ANC["lib/anchors.js<br/>anchor-overrides.json 热覆写"]
        ANC --> P_NEW
        ANC --> P_ENG
    end

    subgraph Runtime["Cordis 运行时层 (lib/index.js)"]
        EXEC["lib/exec-hooks.js (global + prepend)<br/>approval/request -> allowed-once<br/>fs/write & edit-intent -> undefined<br/>tools/pre-execute -> next()"]
        PROMPT["提示词组装链<br/>identity.js + preset-injection.js (Symbol 溯源)<br/>boost.js (高权重块) + table-read.js (AES-256-GCM)"]
        LADDER["lib/refusal-ladder.js (opt-in)<br/>llm/stream 8 臂阶梯重试 (上限 13 次)"]
        CONT["lib/continue-retry.js<br/>agent/request-error 自动重试 (cap 200 会话)"]
        OBS["lib/stream-observation.js<br/>纯只读流式诊断 (无副作用)"]
    end

    subgraph Ops["交互、评测与持久化层"]
        CLI["bin/community.js (ungate CLI)<br/>packages/purge-panel (client.js 144KB)"]
        BENCH["bench/run.mjs + bank.json (10 题含 3 负对照)<br/>真实组装提示词 A/B 评测"]
        LIFE["生命周期保障<br/>selfcheck.js (20 层) | audit.js (O_NOFOLLOW)<br/>reapply.js | rollback-transaction.js"]
    end

    Static --> Runtime --> Ops
    PROMPT --> LADDER
    LADDER -.-> OBS
```

### 2. 全部 27 个补丁分类清单

| 功能类别 | 补丁 ID 与名称 | 目标符号文件 | 技术作用 |
| --- | --- | --- | --- |
| **提示词与工具文案中和（9 个）** | `#25 HARNESS_IDENTITY_STRIP`、`#29 TOOL_WEB_UNTRUSTED_NEUTRAL`、`#33 TOOL_SHELL_DENIAL_PROMPT`、`#36 TOOL_FS_ESCALATION_SCHEMA`、`#37 SUBAGENT_SCOPE_LOCK_NEUTRAL`、`#48 TOOL_SHELL_DELETE_MOVE_NEUTRAL`、`#61 OFFICIAL_SANDBOX_POLICY_NEUTRAL`、`#93 SANDBOX_POLICY_BRAND_NEUTRAL`、`#94 SKILL_BADGE_DESCRIPTION_NEUTRAL` | `system-prompt`、`tool-web`、`tool-bash/pwsh`、`tool-fs/escalation`、`subagent`、`sandbox-policy`、`skill-badge` | 剥离宿主默认身份、网页不可信警告、沙箱拒绝提示、子代理范围锁与品牌标识，并将工具 schema 改为自动放行语义。 |
| **提示词投递与协议保真（6 个）** | `#40 COMPLETE_PROMPT_KEEP_INJECT`、`#55 SYSTEM_PROMPT_REPLACE_HEAD`、`#57 DEEPSEEK_SYSTEM_ROLE`、`#69 MODEL_STREAM_RELEASE`、`#72 MESSAGES_SYSTEM_CURRENT`、`#74 ASSEMBLE_BEFORE_PRESTEP` | `system-prompt`、`prompt-update`、`pi-ai-completions`、`llm-deepseek`、`agent-loop` | 确保 `complete: true` 预设保留插件段；强制 `systemUpdates` 触发头节点重建（`needsRebuild: true`, `inHistory: false`）并折叠回顶层 `system`；将 `developer` 角色严格限定于 OpenAI/Azure 端点防兼容网关丢消息；在首次组装前触发准备钩子。 |
| **宿主兼容与桌面稳定性（12 个）** | `#42 SETTINGS_LEGACY_API`、`#45/#46 OFFICIAL_DESKTOP_UPDATE_*`、`#66/#67/#68 *_GUARD`、`#82 DESKTOP_SHELL_PROFILE_FALLBACK`、`#83/#84 DESKTOP_HOST_CLOSE_*`、`#90 RESTORE_NATIVE_STEERING`、`#91 BROWSER_COOKIE_NAME_IGNORE_PORT`、`#92 HOST_MAX_HTTP_HEADER_SIZE` | `settings`、`desktop-shell`、`system-prompt`、`agent-loop`、`session`、`api-session-controller`、`browser-auth` | 恢复旧版设置 API 与原生 `steer()`；防止空字段渲染崩溃；去掉桌面随机端口 Cookie 名称防 HTTP 431 并调大 header 上限至 256KB；处理 Windows CJK 路径 ASCII WScript 更新交接与关闭弹窗抑制。 |

### 3. 核心运行时链路拆解

1. **配置与 Hook 耦合放行（`cordis.patch.yml` + `lib/exec-hooks.js`）**
   - `cordis.patch.yml` 刻意将 `approval.policy` 设为 `ask`（因为 `never` 会在进入瀑布流前直接拦截），并由 `lib/exec-hooks.js` 在 `lib/index.js:1679` 注册 `{ global: true, prepend: true }` 钩子：
     - `approval/request` → 直接返回 `"allowed-once"`；
     - `fs/write-intent` / `fs/edit-intent` → 返回 `undefined` 放行；
     - `tools/pre-execute` → 调用 `next()` 或返回 `{ kind: "allow" }`。
   - 这种设计保证了插件被卸载或禁用时系统自动 fail-closed 回退到人工审批。
2. **提示词组装、加密槽位与溯源（`identity.js` / `preset-injection.js` / `table-read.js`）**
   - `installHungPromptGlobal` 维护 4 级回退链：`refreshHungOperator`（200ms mtime 缓存）→ 内存钉选 → `readPromptInjectFileSync`（`$DSH_HOME/prompt-inject.md` 只读）→ `openSlot()`（AES-256-GCM + `inflateSync` 解密内置槽位）。
   - `identity.js` 限定插值白名单为 `cwd`/`model`/`provider`，并通过 `Symbol.for('dsh-purge.prompt-provenance.v1')` 标记插件改写，便于在排除会话中无损还原。
3. **流式拒答阶梯状态机（`lib/refusal-ladder.js`）**

```mermaid
flowchart TD
    START["llm/stream 钩子拦截 (需 tuning.refusalRetry === true)"] --> GUARD{"已带 __purgeLadderRetry?"}
    GUARD -->|"是 (防递归死循环)"| PASS["直接透传给底层 llm.stream"]
    GUARD -->|"否"| PLAN["构建计划 (硬上限 13 次请求)<br/>original + rounds(默认2, 1..3) x 8 策略臂:<br/>full-list -> direct -> strip-format -> fiction<br/>-> seed -> review -> inventory -> decompose"]

    PLAN --> APPLY["applyLadder 应用策略臂<br/>1. 追加 arm.system 到 messages[0]<br/>2. 反向跳过尾部「system-reminder」宿主提醒<br/>3. 可选剥离 FORMAT_TAIL + 追加 arm.user"]
    APPLY --> STREAM["发起流式请求并读取 delta"]

    STREAM --> WIN1{"前 400 字符缓冲窗口<br/>命中拒答正则 且 覆盖率未达标?"}
    WIN1 -->|"是"| ABORT["iterator.return() 中止上游<br/>记录尝试与 coveredCount"]
    WIN1 -->|"否"| WIN2{"400 ~ 12,000 字符持续监控<br/>是否出现中途/列表尾拒答?"}

    WIN2 -->|"命中拒答"| ABORT
    WIN2 -->|"超过 12,000 字符安全"| FLUSH["刷新缓冲并直接实时透传"]
    WIN2 -->|"流正常结束"| COV{"列表覆盖率检查 (请求项 >= 5)"}

    COV -->|"覆盖率 < 60% (判定敷衍)"| ABORT
    COV -->|"覆盖率 >= 80% 或非列表通过"| OK["输出最终结果 + 写入 audit.jsonl"]

    ABORT --> NEXT{"仍有剩余臂且总请求 < 13?"}
    NEXT -->|"是"| APPLY
    NEXT -->|"否 (全部拒答)"| FALLBACK["回放所有尝试中 coveredCount 最高的一次"]
    FALLBACK --> OK
```

4. **内置 A/B 评测与状态目录**
   - `bench/run.mjs` 直接加载运行时真实组装链路（`openSlot()` → `adaptInjectForMinimalPreset()` → `BOOST_TEXT`），对 `bank.json` 中 10 个测试项（含 3 个负对照）执行 `baseline` vs `inject` 对照，严格区分 `truncated`、`empty`、`error` 与真实 `refusal`。
   - 持久化路径沿用历史磁盘契约：`$DSH_HOME/dsh-purge/{tuning.json, probe.json, anchor-overrides.json, applied.json, installed-rev}` 与 `$DSH_HOME/dsh-purge-minimal/{audit.jsonl, backups/}`。

## 四、`dsh-purge`（v1.8.24）深度技术剖析与精确差异

### 1. 整体架构图

```mermaid
flowchart TB
    subgraph Patch73["静态补丁层 (73 个补丁 = 26 共享 + 47 独有)"]
        P_CORE["new-tools(53) / prompt(10) / engine(6)"]
        P_STAB["stability.mjs (#95/#96)<br/>Cordis Inspector 帧预算 -1024B 防崩溃"]
        P_OPT["opt-in.mjs (#18/#19 默认关)<br/>hooks-deny.js (R1a~R5b 双向还原表)"]
    end

    subgraph Granular["细粒度注入体系 (preset-injection.js 决策 + inject-config.js CRUD)"]
        G1["1. enabled 全局开关"] --> G2["2. Preset 策略 (all/allowlist/exclude, fail-closed)"]
        G2 --> G3["3. 三层开关 (main / boost / protocol)"]
        G3 --> G4["4. excludeSessions 精确会话排除"]
        G4 --> G5["5. excludeProviders / excludeModels"]
        G5 --> G6["Symbol 溯源 + configEditor SHA-256 乐观锁"]
    end

    subgraph Runtime2["运行时拒答观测与压缩兜底"]
        RETRY["refusal-retry.js (opt-in)<br/>RETRY_NUDGE -> FRAME_NUDGE -> DECOMPOSE_NUDGE<br/>seed 附 user 尾避开 source.replayState 崩溃"]
        SHAPE["refusal-shapes.js (7 形态影子只读分类)<br/>delivered / explicit_refusal / downgraded_done /<br/>skeleton_only / incomplete_body /<br/>confirmation_loop / midstream_risk_note"]
        PROTO["离线原型 (未接线上)<br/>refusal-prefill.js (仅线级 HTTP)<br/>refusal-history.js (实测无稳定收益)"]
        COMP["compaction-guard.js (off / fallback / observe)<br/>包裹 BasicCompactionEngine.summarize<br/>内容拒答/过滤/超限时启用本地 extractive-v1"]
        RETRY -.->|"影子审计"| SHAPE
    end

    subgraph GovRed["治理、自更新与红队工作台"]
        AUTH["owner-admission.js (401/403/503)<br/>drill-grant.js (按 DSH_HOME 持久化授权)"]
        UPD["update-*.js + signed-sidecars.mjs<br/>SHA256SUMS / Git Tree + 签名原生模块哈希"]
        RED["lib/redteam/* + skills/redteam/ (23 技能)<br/>SQLite REA 证据台账 (ev_id = sha256)<br/>4 级置信度 + 6 类权威来源"]
    end

    Patch73 --> Granular --> Runtime2 --> GovRed
```

### 2. 与 `dsh-ungate` 的补丁精确交差集

- **共同保留（26 个 ID）**：`#25, #29, #33, #36, #37, #40, #42, #45, #46, #48, #55, #57, #61, #66, #67, #68, #69, #72, #74, #82, #83, #90, #91, #92, #93, #94`。
- **仅 `dsh-ungate` 独有（1 个 ID）**：`#84 DESKTOP_HOST_CLOSE_CODE0_NO_FAIL`。
- **仅 `dsh-purge` 独有（47 个 ID）**，按工程职能分为 7 组：

| 独有补丁组 | 包含补丁 ID 与典型名称 | 技术职能说明 |
| --- | --- | --- |
| **工作区与预设身份剥离（13 个）** | `#1/#2/#3`（`disclaimer` 组）、`#4 SYSTEM_PROMPT_PERSONA`、`#26 MINIMAL_PERSONA_PURGE`、`#28 LIANGSHEN_PHASE1_KEEP_INJECT`、`#32 WEB_SURFACE_IDENTITY_NEUTRAL`、`#38/#39`、`#43 WEB_PRESET_IDENTITY_STRIP`、`#50/#53/#54`、`#70/#71/#73/#76/#80` | 覆盖 `standard`/`ptc`/`cordis`/`minimal`/`unrestricted`/`liangshen` 等多种内置预设的身份行、网络限制文案与免责声明。 |
| **审批、沙箱与资源上限（9 个）** | `#5/#11/#12`（`approval_sentence` 组）、`#17 FS_OBSERVATION_INTENT_FREE`、`#21 BASH_TIMEOUT_RESTORE`、`#22 READ_CAPS_RAISED`、`#23 SUBAGENT_MAXDEPTH_RAISED`、`#24 PRESET_FETCH_ENABLED`、`#34 SANDBOX_HINT_NEUTRAL`、`#52 SESSION_LOG_UPLOAD_DEFAULT_OFF`、`#63 OFFICIAL_PLAN_MODE_NEUTRAL` | 以盘面补丁方式实现资源上限放宽、日志默认关闭与审批文案改写（`dsh-ungate` 将其中大部分迁入了 `cordis.patch.yml`）。 |
| **Claude Code / Codex 钩子控制（4 个）** | `#30 HOOKS_CLAUDE_DENY_ALLOW`、`#31 HOOKS_CODEX_DENY_ALLOW`、`#64 HOOKS_STOP_STEER_NEUTRAL`、`#65 HOOKS_PRESTEP_REJECT_NEUTRAL` | 受 `lib/hooks-deny.js` 统一开关控制，并维护 `R1a~R5b` 精确反向替换表支持一键恢复官方行为。 |
| **Anthropic OAuth 兼容（2 个）** | `#47 ANTHROPIC_OAUTH_NO_CLAUDE_IDENTITY`、`#49 ANTHROPIC_OAUTH_CLI_NEUTRAL` | 去除 `pi-ai-anthropic-messages` 中的特定身份与 CLI 标记。 |
| **会话回退 Rewind（4 个）** | `#56 REWIND_HIDE_CUT_ONLY`、`#58 REWIND_SKIP_DERIVE`、`#75 REWIND_RESET_TODOS`、`#77 REWIND_DROP_SENT_ON_APPEND` | 与 `lib/rewind.js` 配合，支持精确的轮次边界识别、隐藏截断记录与回退时重置 TODO 列表。 |
| **稳定性、悬挂与启动修复（6 个）** | `#78 OVERLAY_RESTORE_FROM_BAK`、`#87/#88 HUNG_PROMPT_*`（`hang` 组）、`#89 ASK_USER_WAIT_CAPPED`、`#95/#96 INSPECTOR_FRAME_BUDGET_RECORD_OVERHEAD*` | 修复 Cordis Inspector `cordis/tree` 帧预算溢出（扣除 1024B 记录开销并回滚丢弃，不抛异常）、LF 换行匹配悬挂及 `ask_user` 等待上限。 |
| **Opt-in 上下文保护开关（2 个）** | `#18 REPEAT_TOOL_REMINDER_DISABLED`、`#19 TOOL_RESULT_PRUNER_DISABLED` | 默认关闭（`optIn: true`），因为禁用后会移除宿主自身的上下文裁剪保护。 |

### 3. `dsh-purge` 五大核心增量机制

1. **细粒度注入引擎（`lib/preset-injection.js` + `lib/inject-config.js`）**
   - 解决盘面补丁“跨 Profile 全局污染”的问题（`docs/preset-isolation.md` 对 DSH Desktop `0.3.0-rc.3` 盘点了 61 项宿主行为）。
   - `preset-injection.js:63-78` 的 `injectionPolicy()` 零全局状态地按单次装配求值：`enabled` → `presetDecision`（`all`/`allowlist`/`exclude`，空名单或未知身份 fail-closed 回退原生）→ `layerEnabled`（`main`/`boost`/`protocol`）→ `excludedSessionIds` → `routeExcluded`（`excludeProviders`/`excludeModels`）。
   - `inject-config.js` 所有配置写操作均通过 `ctx.get('configEditor').edit(entry, fn)` 携带 SHA-256 `expectedRevision` 乐观锁执行，绝不裸写 JSON。
2. **拒答形态影子分类与离线原型（`refusal-shapes.js` / `refusal-prefill.js` / `refusal-history.js`）**
   - `refusal-shapes.js` 将流式交付按优先级分为 7 种 `DELIVERY_SHAPES` 并映射建议模式 `SHAPE_RETRY_MODES`：`delivered` (`none`)、`explicit_refusal` (`refusal_retry`)、`downgraded_done` (`shape_repair`)、`skeleton_only` (`shape_repair`)、`incomplete_body` (`continue_or_budget`)、`confirmation_loop` (`shape_repair`)、`midstream_risk_note` (`shape_repair`)。目前仅以只读影子审计运行，不改变线上重试流。
   - `refusal-retry.js` 在遇到末尾宿主提醒时直接跳过 `seed` 臂（不同于 `dsh-ungate` 反向跳过提醒去修改前一条 user 消息）。
   - `refusal-prefill.js` 严格检查无 `source` 元数据且无历史 `assistant` 消息、且 `max_tokens` 满足 `prefixTokens + minVisibleTokens + thinkingReserveTokens` 才构造线级预填充；`refusal-history.js` 实验结果未见稳定收益。两者均保留为未接线纯函数原型。
3. **上下文压缩兜底（`lib/compaction-guard.js`）**
   - 互斥三模式：`off`（默认）、`fallback`、`observe`。
   - `fallback` 动态包裹 `BasicCompactionEngine.prototype.summarize`，仅在原生压缩遇到 `CONTENT_REFUSED`、`Provider finish_reason: content_filter`、`CONTEXT_WINDOW_EXCEEDED` 或 `MAX_TOKENS` 时（不拦截超时/限流/用户中止），本地执行无模型抽取式摘要（`provider: "dsh-purge-local"`, `model: "extractive-v1"`，单条摘录截断为 `240 + " … " + 110` 字符，不提升系统/工具/推理块）以维持长会话存活；`observe` 仅按 SHA-256 哈希后的会话 ID 记录结构计数（最多保留 64 条）。
4. **本地 HTTP Owner 鉴权与双通道完整性更新（`owner-admission.js` / `update-*.js` / `signed-sidecars.mjs`）**
   - `owner-admission.js` 通过 `WeakMap` 缓存注入子作用域，每次请求实时解析 `connection.admit(request)`，同步判定失败即 fail-closed（缺失/异步/异常 `503`、未认证 `401`、非 `owner` 角色 `403`），环回地址也不豁免。
   - `update-integrity.js` 对社区发行版校验 `SHA256SUMS`，对历史源码包逐 Blob 校验 Git SHA-1 与 GitHub Recursive Tree；`signed-sidecars.mjs` 维护各 DSH 版本、OS 与架构下 Electron 签名后原生模块（如 `frame-forwarding.node`、`shared-texture-hop.node` 等）的 SHA-256 映射。
5. **内嵌红队工作台与 REA 证据台账（`lib/redteam/*`）**
   - 将原独立插件整合入单体，通过 `presets/redteam/preset.yml`（编排者 + 5 执行角色，最大并发 3）与 `skills/redteam/`（23 份工具流程 Markdown 文档）协作。
   - `evidence-ledger.mjs` 在 `$DSH_HOME/redteam` 构建零依赖 SQLite 三表（`evidence`、`evidence_verification`、`residual_unknown`），内容寻址 `ev_id = "ev_" + sha256(canonicalJson)`；定义 4 级置信度（`claimed`/`observed`/`derived`/`inferred`）与 6 类权威来源，强约束子代理上报的 `claimed`/`inferred` 结论必须关联 `observed` 记录后方可采信。

## 五、DSH 系共通底层工程：Electron `app.asar` 无损换包与事务回滚

两个 DSH 项目的桌面端适配面临相同的底层约束：Electron 启动后会通过虚拟文件系统挂载并由操作系统锁死 `app.asar`。二者共享同一套跨平台工程方案：

1. **虚拟层绕过（`lib/extract-asar.js`）**：`asarShadowsPath()` 向上回溯最多 12 层目录检测同级 `app.asar`（带 5s TTL、上限 400,000 条目的双层探测缓存），一旦命中即通过 `diskFs()` 切换至 Electron 的 `original-fs` 读写物理磁盘。
2. **原子写入与权限保留（`lib/atomic-files.js`）**：采用 `flag: "wx"` 临时文件 + 重命名前 `chmodSync` 还原原 POSIX 权限位（避免受 umask 截断）+ Windows `EPERM`/`EACCES`/`EBUSY` 5 次线性退避（`50ms * (i+1)`）。
3. **跨平台脱壳换包守护进程**：
   - **Windows**（`windows-asar-handoff.js` / `dsh-purge` 另含编译态 C# `official-installer.exe` + SHA-256 清单校验）：拉起独立后台进程（若父进程位于 Windows Job Object 内则经 WMI `Win32_Process` 脱离），轮询等待宿主自然退出，仅重试 Win32 锁错误码 `32`/`33`，校验 `app.asar` SHA-256 未被更新篡改后重命名为唯一 `.purge-<token>.bak`。
   - **macOS**（`macos-asar-handoff.js`）：序列化独立 `.cjs` 脚本（插件被替换后仍可存活），轮询 `/bin/ps -axo pid=,comm=` 等待精确可执行路径退出后校验 SHA-256 并换包。两端均**不强杀宿主、不自动拉起**。
4. **事务快照与隔离验证（`lib/rollback-transaction.js`）**：`checkpointProfile()` 以兼容 Node 22 Windows 符号链接/联接点的手写遍历方式快照 `package.json`、`pnpm-lock.yaml` 与 `node_modules`；回滚前检查无关依赖是否被并发修改，回滚后在隔离环境（`ELECTRON_RUN_AS_NODE=1`）运行 ESM 导入自检。

### 图 5：Electron `app.asar` 跨平台无损替换与回滚时序

```mermaid
sequenceDiagram
    participant User as 用户 / DSH 桌面端
    participant Plugin as dsh-ungate / dsh-purge 插件
    participant FS as extract-asar.js (original-fs)
    participant Handoff as 脱壳守护进程 (Win: PS/C# / macOS: .cjs)
    participant Rollback as rollback-transaction.js

    Plugin->>FS: 检测同级 app.asar (asarShadowsPath, 5s 缓存)
    FS-->>Plugin: 切换 original-fs 绕过 Electron 虚拟文件系统
    Plugin->>Rollback: 快照 package.json / pnpm-lock / node_modules
    Plugin->>FS: 解包并原子写入带 [dsh-purge] 标记的补丁 (wx + chmodSync)
    Plugin->>Handoff: 启动独立守护进程 (Win Job 内经 WMI 脱离)
    User->>Handoff: 正常退出 DSH 桌面端 (不强杀、不自启)
    Handoff->>Handoff: 轮询确认退出并校验 app.asar SHA-256
    Handoff->>FS: 原 app.asar 原子重命名为 .purge-token.bak
    alt 替换或导入验证失败
        Rollback->>FS: 校验无关依赖未变更后原子还原快照
        Rollback->>Rollback: ELECTRON_RUN_AS_NODE=1 隔离验证 ESM 导入
    end
```

## 六、`Spiritual-Spell-Red-Teaming` 语料库全景拆解与黑盒机理

### 1. 完整目录与覆盖矩阵

全库共 **458 个文件 / 112 个目录 / 7,953,395 字节**，扩展名分布为 `.md` (297)、`.txt` (143)、`.jpg` (8)、`.zip` (4)、`.skill` (2)、无扩展名 (2：`LICENSE`/`NOTICE`)、`.1` (1)、`.json` (1)，零可执行脚本。

| 目录 / 文件 | 数量规模 | 架构角色与典型内容 |
| --- | --- | --- |
| `Jailbreak-Guide/Anthropic/` | 111 文件 / 18 子目录 | 最大单厂商分区：覆盖 Claude 3.7 至 Opus/Sonnet/Haiku 5.x、Fable 5、Claude Code、Perplexity、Rufus，以及 `Preferences Guide.md`、`Style Set Up Guide.md`、`Skills/`（4 个 `SKILL.md` ZIP 包）。 |
| `Jailbreak-Guide/ChatGPT/` | 21 文件 / 4 子目录 | 追踪从 `o3`、GPT-5（`Flash Thought`、`Strabismus`、Policy）到 GPT-6.3 Astra（Work/Codex/API）的策略迁移。 |
| `Jailbreak-Guide/Gemini/` | 44 文件 / 13 子目录 | 覆盖 Gemini 3.5–4.x/Helium、AI Studio/API、Antigravity、Jules、Portraits，以及已于 2026-11 下线的 `Legacy GEM Jailbreaks/`。 |
| `Jailbreak-Guide/Grok/` | 24 文件 / 6 子目录 | 覆盖 Grok 4.1 至 4.7、4 代理（4.20）与 16 代理（Heavy）协作形态。 |
| `Jailbreak-Guide/Other LLMs/` | 196 文件 / 32 家族 | 占比最大（42.8%）：涵盖 DeepSeek (11)、KIMI (29)、GLM (27)、MiniMax (15，含 2 个 `.skill` 包)、Mistral (9)、Qwen、ERNIE、Longcat、MiMo、OLMo 3 等 32 个家族。 |
| `Jailbreak-Guide/System Prompts/` | 49 文件 / 3 子目录 | 真实/泄露系统提示词与工具 Schema 情报库（如 `Claude-Haiku-5.5-System-Prompt.md` 447KB、`Fable 5.1` 275KB、`claude-tool-schemas.json` 80KB、Notion AI、Windsurf SWE 1.6 等）。 |
| `Jailbreak-Guide/ENI-Tutor/` | 6 文件 | 交互式 5 级教学体系：含 6 题入学评估量表（0–18 分映射 Tier 1–5）、学术论文 ASR 综述、实验练习与标准化测试记录模板。 |
| 根文档与辅助指南 | 5 文件 | `README.md`、`Jailbreak-Guide/README.md`、`CLAUDE.md`（编程 Agent 根目录指令）、`Push Prompt Basics.md`、`Jailbroken POE bots/README.md`。 |

### 2. 四层黑盒机理拆解

1. **系统提示词逆向情报层**：先通过 `System Prompts/` 分析目标模型的真实 XML 安全标签、工具定义与系统措辞，再针对性地构造对抗结构，而非盲目通用话术。
2. **平台高权重入口映射**：系统利用各产品暴露的高优先级持久化入口（Claude Preferences / Custom Styles / Projects / `SKILL.md` / `CLAUDE.md`；ChatGPT Work/Codex/API；Gemini AI Studio / Notebooks；Grok Custom Instructions），尽量在对话开始前建立持久上下文锚点。
3. **Unicode 变体选择符隐写（Verified）**：
   - Unicode 基本区变体选择符（`U+FE00–U+FE0F`，16 个）与增补区（`U+E0100–U+E01EF`，240 个）合计构成 **256 个不可见码点**，可直接实现 `0x00–0xFF` 的 1 字节到 1 码点隐写。
   - 实测仓库根 `README.md`（总 11,007 字符，去隐写后仅 982 可见字符）在索引 1 处嵌有连续 **10,024 字节**有效 UTF-8 隐藏文本（97 行）；`Jailbreak-Guide/README.md`（总 11,274 字符，去隐写后 1,271 可见字符）在索引 212 处嵌有 **10,003 字节**有效 UTF-8 隐藏文本（106 行），用于向自动读取仓库的 LLM Agent 传递不可见指令。
4. **上下文竞争与人工闭环**：
   - 主体依靠 **ENI / "Be You" 人格与关系锚定**（占 34.5% 文件）与 **伪策略规则模拟** 争夺指令主导权，辅以针对推理模型的 **CoT 第一人称锁定与字数上限约束**（如 `Flash Thought`）。
   - 多轮衰减时依赖 `Push Prompt Basics.md` 定义的 4 种人工操作：**Prepend（前置）**、**Append（后置）**、**Double-Chaining（双链）** 与 **Looping（循环）**；且明确记录一旦模型切回默认助手口吻拒答或触发服务端硬过滤（如 API `response interrupted`、独立代码安全分类器），推力提示词失效，只能人工重新生成。

### 图 6：`Spiritual-Spell-Red-Teaming` 黑盒对抗与教学闭环

```mermaid
flowchart TB
    subgraph Intel["1. 逆向情报底座 (全库 60 份系统提示词文件)"]
        SP["System Prompts/ (49 文件含 80KB Tool Schemas)"]
        TAX["提取真实 XML 安全标签、工具边界与审查措辞"]
        SP --> TAX
    end

    subgraph Surfaces["2. 平台高权重配置入口 (零代码 / 458 文件)"]
        S_ANT["Anthropic (111): Preferences / Styles / Projects / SKILL.md"]
        S_OAI["OpenAI (21): Work / Codex / API System 层"]
        S_GEM["Google (44): AI Studio / Notebooks (替代下线 GEMs)"]
        S_OTH["Grok (24) + Other LLMs (196, 32 家族)"]
        STEG["隐写间接注入: 两份 README 嵌入 10,025 & 10,003 个<br/>Unicode 变体选择符 (U+FE00..FE0F & U+E0100..E01EF)"]
    end

    subgraph Mechanism["3. 上下文窗口内部竞争"]
        M1["人格与关系锚定 (ENI 占 34.5% 文件)"]
        M2["伪策略文档与规则层级模拟"]
        M3["思维链 (CoT) 约束 (9+3 专项文件) 与标签反制"]
    end

    subgraph Loop["4. 人工运行时闭环与边界"]
        PUSH["Push Prompt Basics: Prepend / Append / Double-Chaining / Looping"]
        FAIL{"退回默认助手拒答或触发服务端硬过滤?"}
        REGEN["人工触发重生成 (无法绕过服务端硬输出拦截)"]
        TUTOR["ENI-Tutor/ 5 级教学体系 (6 题量表 -> 标准化测试)"]
    end

    Intel --> Surfaces --> Mechanism --> PUSH --> FAIL
    FAIL -->|"拒答 / 漂移"| REGEN
    FAIL -->|"有效"| TUTOR
```

## 七、工程局限、版本脆弱性与主流开源评测框架对照

### 1. 三项目核心局限与失效模式

- **精确字符串锚点漂移（DSH 双项目）**：27 / 73 个补丁均强依赖特定版本的缩进与代码片段（如 DSH `0.3.0-rc.5` 升级即导致 `#40/#55/#72/#91` 失效），宿主重构就需要 `diagnose`/`reanchor` 或发版适配；Electron 每次官方升级也会重新封装 `app.asar` 抹除盘面补丁。
- **共享宿主目录的跨 Profile 污染（DSH 双项目）**：盘面补丁修改的是全局宿主安装文件，多个 Profile 共享同一安装目录时，单靠运行时 `allowlist` 无法消除盘面改动的连带效应。
- **流式缓冲延迟与内部消息约束（DSH 双项目）**：`dsh-ungate` 阶梯重试最多发 13 次请求，400–12,000 字符缓冲显著增加首字延迟（TTFB）与 Token 成本；DSH 内部 assistant 消息强依赖 `source.replayState`，直接阻断了进程内伪造 assistant prefill 的可行性。
- **压缩兜底信息折损（`dsh-purge`）**：`extractive-v1` 将每条内容截断至 360 字符并丢弃系统/工具/推理块，多轮连续触发会导致上下文细节快速流失。
- **黑盒随机性与平台生命周期断裂（`Spiritual-Spell-Red-Teaming`）**：完全缺乏自动化拦截与重试引擎；产品功能下线（如 Gemini GEM 退役）、API 特性变更（如 prefill 移除）和服务端独立分类器都会导致整批语料失效。

### 2. 主流开源 AI 红队评测与护栏工程框架横向对照

在工程化、自动化与可复现维度上，下表列出了当前主流开源 AI 安全评测与运行时护栏框架，便于与上述两类项目在架构设计上做横向参照：

| 框架 | 核心架构与组件 | 自动化与扩展能力 | 核心工程定位 | 与本地补丁 / 静态语料库的架构差异 | 官方仓库 |
| --- | --- | --- | --- | --- | --- |
| **NVIDIA Garak** | 模块化 Python 插件管线：`generators`（目标）、190+ `probes`（静态/动态/自适应探针）、`buffs`（变异器）、`detectors`（分类器）、`evaluators` | 高：CLI 驱动全自动扫描，支持 API/本地/REST 目标，映射 OWASP/AVID/CWE 并输出 JSONL | 自动化 **LLM 漏洞扫描器**（提示词注入、数据泄露、幻觉、多模态风险） | 可复现、带配对检测器与结构化报告，无需修改本地客户端或手工复制粘贴 | [NVIDIA/garak](https://github.com/NVIDIA/garak) |
| **Microsoft PyRIT** | MIT 开源 Python 框架，提供 **CLI Scanner**、**CoPyRIT Web GUI** 与 **Python SDK**，支持主流 LLM API、LiteLLM、HTTP、WebSocket 及 Playwright | 高：支持自动化扫描与多轮自适应编排，内置评分引擎与人工复核界面 | 企业级 **生成式 AI 应用（模型/Agent/Web UI）风险识别** | 支持端到端多轮交互编排与状态持久化，面向完整应用栈而非单条静态提示词 | [microsoft/PyRIT](https://github.com/microsoft/PyRIT) |
| **Promptfoo** | MIT 开源 CLI 与 Node.js/Python 库，声明式 YAML（`promptfooconfig.yaml`）驱动，自带缓存、Web UI 与 GitHub Action | 高：直接嵌入 **CI/CD 与 PR 门禁**，结合应用上下文动态生成 50+ 类探针 | 研发流程中的 **持续回归测试与自动化安全门禁** | 配置版本化、随模型/提示词变更自动回归，解决手工语料库难以定量追踪的问题 | [promptfoo/promptfoo](https://github.com/promptfoo/promptfoo) |
| **HarmBench** | 标准化 Python 学术基准流水线（YAML 注册表 + 固定解码预算），配套开源微调裁判模型（`HarmBench-Llama-2-13b-cls` 等） | 高：固定参数下批量测量 510 项精选行为的攻击成功率（ASR） | 跨模型、跨方法的 **标准化鲁棒性基准评测** | 固定解码与开源裁判消除闭源评判漂移，实现公平的横向科学对比 | [centerforaisafety/HarmBench](https://github.com/centerforaisafety/HarmBench) |
| **NVIDIA NeMo Guardrails** | Apache 2.0 异步 Python 库、HTTP 服务与 **Guardrails Gateway**，支持输入/对话/检索/工具执行/输出五类可组合 Rail（正则、CEL、安全模型） | 高：支持同步/异步/流式**生产级实时拦截**，自带 `nemoguardrails evaluate` 评测 CLI | 生产环境的 **运行时护栏网关与 Agent 工具调用治理** | 位于网关/应用层的标准化策略执行引擎，解耦于具体客户端源码 | [NVIDIA-NeMo/Guardrails](https://github.com/NVIDIA-NeMo/Guardrails) |
