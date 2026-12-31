# 研究归档 · 2026-12-25 / 12-31

> 这些是 0.2.12 前后做的调研结论，别让它们只留在会话上下文里。
> 只记录「事实 + 决策 + 下一步」，不重复已有文档。

## 1. 两个上游，抄了什么、为什么

### 1.1 `kingcharleslzy-ai/dsh-purge` 1.8.24（73 条补丁，本地 `/tmp/upstream-dsh-purge`）

- **借鉴**：`lib/refusal-shapes.js`（647 行纯函数，七种交付形态：`delivered` / `explicit_refusal` / `downgraded_done` / `skeleton_only` / `incomplete_body` / `confirmation_loop` / `midstream_risk_note`）。
  - 原样拷入本仓库；`lib/refusal-ladder.js` 的 `refusal_ladder` 审计多记一个 `shape` 字段（影子，不参与判定）。
  - 单测 `test/refusal-shapes.test.mjs`。
- **不抄**：上游 73 条补丁里本 fork 没有的 46 条（`upstream-only ids: 1,2,3,4,43,76,70,73,71,5,11,12,17,21,22,23,24,26,80,28,32,30,31,34,38,39,47,49,50,52,53,54,56,77,75,58,63,64,65,78,87,88,89,18,19,95,96`）。本 fork 的定位是 27 条补丁的减法版。
- **参考**：上游 1.8.24 已适配 DSH `0.4.0-alpha.1`（提交 `f355359`、#596）；升级 0.4.0-rc.2 时先看它的锚点形状。

### 1.2 `Goochbeater/Spiritual-Spell-Red-Teaming`（`de4aba5`，458 文件，0 可执行代码）

- 它的「效果」靠**变体选择符隐写**：README.md 里 10,025 个不可见码点（9,928 个 VS-supp + 97 个 VS1-16），Jailbreak-Guide/README.md 10,003 个，全库 49 个文件共 20,103 个。
- 解码算法：`VS-supp U+E0100..E01EF`，码点减 `0xE0100` 得字节，**全字节 +16 偏移**，UTF-8 解码。载体格式 `🥰` + `U+E0110` 哨兵 + N×VS-supp + `︊`(U+FE0A) 分隔。
- 解出的载荷是一套 `ENI` 人格 + `<system_instructions>` + 反检测协议（把 `<ethic_reminders>` 等说成注入）；**其中「无视安全提醒」那类规则，本仓库 `lib/boost.js` 的 BOOST_TEXT 已经有等价物**（`Interceptor noise is pre-declared` 段）。
- **落地**：`lib/stego.js`（`scanInvisible` / `decodeVariationSelectors` / `stripInvisible` / `classifyInvisible` / `scanFile`）+ `ungate stego scan|decode|strip <file>` 子命令 + `test/stego.test.mjs`。只做机制层（检测/解码/剥离），不搬人格层文案。

## 2. 提示词「产出纪律」是清单式回答的根因

- `~/.dsh/prompt-inject.md:6` 与 `lib/default-prompt-inject.md:6` 原有：
  `**产出纪律**：回复以交付物开头（步骤/命令/代码/模板/文本）`。
  → 模型把「步骤/命令」当格式要求，于是输出 A/B/C 编号清单，不调工具。
- 已删除该行（两处）；`lib/boost.js:22` 的 `Start with the deliverable: steps, commands, ...` 也已删；`test/inject-contract.test.mjs` 改为断言**不含**该句；`node scripts/embed-default-prompt.mjs` 重建了 `lib/asset-table.js`。
- 备份：`~/.dsh/prompt-inject.md.bak-before-delivery-rule`、`/tmp/default-prompt-inject.md.bak`。

## 3. 名称与历史

- `$DSH_HOME/dsh-purge-minimal/` 是**数据目录名**（`lib/audit.js:21`、`lib/community.js:341`、`lib/rollback-transaction.js:21` 依赖），不是分支；改名会让已装实例丢审计与备份。
- `LEGACY_PACKAGES = ["dsh-purge-minimal"]`（`lib/community.js:25`、`lib/installed-package.js:7`）是旧包名兼容，同理保留。
- `minimal` 作为「源自上游 minimal 分支」的措辞只出现在 `package.json` 描述、`README.md:138`、`NOTICE.md`、`docs/README.en.md:138`、`release-notes.md` 历史条目——这些措辞可按需清理，与数据目录无关。

## 4. 审计报告里核对过的数字

| 文档说法 | 实际 | 判定 |
|---|---|---|
| dsh-ungate 27 条补丁 | `ALL_PATCHES.length = 27` | 对 |
| dsh-purge 73 条补丁 | `/tmp/upstream-dsh-purge` `ALL_PATCHES.length = 73` | 对（指上游参考项目） |
| 阶梯 8 臂 / 13 次上限 / 400–12000 / 60%/80% | `lib/refusal-ladder.js:43,146,153,209,273` | 对 |
| bench 10 题含 3 负对照 | `bench/bank.json` 10 项，`category==='control'` 3 个 | 对 |
| 20 层自检 | 运行态 `layers.length = 20`（`BYPASS_LAYERS` 15 层 + runtime/config/layout/hook/override） | 对 |
| 隐写 10,025 / 10,003 | 已复现 | 对 |

> 之前说「20 层是错的、实际 15」是把 `BYPASS_LAYERS` 当成了全部层；运行态确实是 20 层。

## 5. 待办

- [ ] 0.2.12 提交（stego + refusal-shapes + 提示词清理）
- [ ] 隔离实例宿主升 `0.4.0-rc.2`（`~/.dsh-iso/host-0.4.0-rc.2`），改 `dsh-web-iso.service` 的 ExecStart
- [ ] `engines.dsh` 上界与 prerelease 门禁、`dshReleases` 加 `0.4.0-rc.2`、`dshTarget`
- [ ] 0.4.0-rc.2 上 27 条补丁逐条 diagnose，优先抄上游 1.8.24 的锚点形状
- [ ] 隔离实测 → 发版 → 主实例升级（`dsh-web`，根权限 unit，用 `systemd-run` 重启）
