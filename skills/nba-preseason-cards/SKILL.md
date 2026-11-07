---
name: nba-preseason-cards
description: 按北京时间研究 NBA 季前赛，核对最终旧预测、赛后首发与逐回合轮换，制作可追溯的中文1080×1440观察图。适用于季前赛单日或单队观察图；不用于常规赛新闻、自动改写旧选秀计划或无人核验的自动发布。
---

# NBA 季前赛观察图

将“旧预测 → 本场实际 → 有边界的新观察”做成深色球队配色的体育海报。图片只保留队名与日期、预测/实际首发、少量个人观察；完整研究与证据保存在同名 JSON，不自动搬上图片。研究由当前 Agent 完成，Python 只采集公开 JSON、校验结构和确定性排版；不调用任何额外模型 API。

## 工作位置与存储

所有 Fantasy 工作在独立 `simple-fantasy` 项目进行，先读 `AGENTS.md` 和 `docs/CONTENT.md`。历史资料位于 `content/media-platform/`；新资料统一放被 Git 忽略的 `content/`。不要在 MediaPlatform 新建或提交正文、图片、Word 和研究数据。代码、技能与说明才进入 Git。

## 先确定范围

- 日期口径默认北京时间 `Asia/Shanghai`。明确用户要研究的日子；不要将运行当天自动当作选题。更新工具、调试或复现样例不等于获准生成下一期内容
- 读取仓库 `AGENTS.md`。工具在 `content/media-platform/projects/nba-preseason-cards/`，Skill 在本仓库约定的 `skills/` 下
- 历史对照首先读 `projects/yahoo-fantasy-publish-board/data/seed.json` 的 `asOf` 和目标队 `startingFive`，记录版本/哈希。当前已冻结对照为 **2026-09-24**；更早队文不能覆盖后来的最终截图和修正
- 原选秀分层另读 `content/media-platform/projects/Yahoo-Fantasy-2026-27/data/30队最终分层汇总-2026-09-21.json`。旧首发、选秀分层和真实 NBA 首发是三类信息。作者截图证明“作者当时怎样判断”，不证明联盟事实
- 替补位置表不能反推出“作者曾选定的第六人”。找不到明确的最终旧判断就写“此前未明确”，不要补造姓名

## 作者表达与版式

撰写或编辑上图短评前，阅读 [作者终版参考](references/author-finals.md)。默认参考 2026-10-05 用户确认的终版：先简短点评首发/缺席，再按需写“核心轮换观察：”，球员逐行列分钟、关键数据和 `【作者判断】`。保留作者口语、昵称、中英混写和直接评价，不擅自改成中性报道。用户提供的定稿按原文复刻；新一期重新核验数字、病因和角色，只借风格，不照搬旧结论。

阵容区采用紧凑版式，为点评多留三行；点评保持原字号与行距，完整头像、姓名和替入标记仍须保留。长文正常续页，不为单页强行截断。

## 从采集到成图

以下命令在仓库根目录运行；日期仅为已有历史样例，不要未经请求顺延。

1. 采集原始证据，保留失败原因：

   ```bash
   python content/media-platform/projects/nba-preseason-cards/collect.py \
     --date 2026-10-04 --timezone Asia/Shanghai \
     --out /tmp/preseason-evidence.json \
     --cache-dir /tmp/nba-public-json-cache
   ```

   `--schedule-file LOCAL.json` 接受已有 NBA 格式赛程；本地文件不会被冒充新取回的官网证据。`--offline FIXTURE_DIR` 全程断网，只读取 `schedule.json`、`boxscore_GAMEID.json`、`playbyplay_GAMEID.json`。测试合成数据不能进入正式图。退出码 `2` 表示日期未核实，`3` 表示比赛已找到但 box/PBP 有缺口，文件仍会写出供补查。

2. **读取证据后研究，不能直接渲染采集文件。** 按 [研究核对要点](references/research-checklist.md) 核对日期、赛季、完赛状态、首发、第一轮换和干扰因素。赛程/统计/PBP 的 HTTP 403、超时、旧赛季或空结构是 `unverified`，不是“无比赛”。用可用的 NBA 官方网页、浏览器和官方赛后资料补查；记录实际打开的链接与读取时间。遵守网站访问限制，不绕过拒绝。搜索摘要仅用于找原页，不能当完整比赛证据

3. 由 Agent 准备独立的 card JSON，阅读 `content/media-platform/projects/nba-preseason-cards/schema.json`；参考 `examples/2026-10-04-tor.json` 和 `examples/2026-10-04-mia.json`，只借格式，不沿用内容。字段及证据映射见 [输入与证据](references/card-input.md)。原始采集文件始终保留，不自动补写“观察”、第六人、伤病原因或最终发布数据。需要精简上图时显式填写可选 `card.poster.paragraphs`，由 Agent 根据已核验证据选择短段落；它仅决定上图文案，不替代或删减完整 `observations`、`sixthMan`、`context` 和来源记录

   官方统计访问受限时，沿用已确认的次级统计工作流：完整ESPN赛后Box与PBP须核对同赛季、日期、完赛、五人首发标志、全队总分和重点回合，原件存档。`actual.sourceBasis=secondary`、`note` 说明官方缺口，首发只引用ESPN统计。NBA页面可支持赛事身份，不能夹进首发引用来满足官方来源校验；仍缺完整证据时保留 `unavailable`。

4. 校验，然后渲染：

   ```bash
   python content/media-platform/projects/nba-preseason-cards/cards.py validate /tmp/preseason-cards.json
   python content/media-platform/projects/nba-preseason-cards/cards.py render /tmp/preseason-cards.json \
     --out /tmp/preseason-cards
   ```

5. **实际打开每张 PNG 检查。** 固定1080×1440，优先用少量短段落完成单页；长文自动续页也要逐页检查：字与头像无遮挡、中文缺字/名字截断、五人位置是否误配、上下文和续页是否遗漏影响结论的限定条件。图上不使用“事实 / 观点 / 说明”等标签，也不显示比分、预测版本、来源、截稿时间、notes 或 context 研究段落；事实与推断靠文案本身表达清楚。必要的限制应自然写进选定短文案，例如“本场”“可能”“下半场练兵背景，还需要多看”，不能只藏在配套 JSON。不要以渲染程序退出成功代替视觉验收。头像核验球员身份，保留完整人物与透明背景；抓取失败可以显示姓名占位，不能用同名或错误头像补齐

6. 交付图、schema 输入与必要的证据/缺口说明。仅在用户请求的范围内保存成品或更新索引；不擅自改写冻结旧文、创建下一期、定时任务或社交发布。遵守本次任务的提交/部署边界

## 用户自行修改个人观察

- 用户编辑的是每支球队的 `cards[i].poster.paragraphs`；每个字符串对应图中的一个段落。保留重要限制，不改写原始统计和来源。不另造观察字段。已有本地网页工具可直接编辑并预览，运行 `python3 content/media-platform/projects/nba-preseason-cards/web.py` 后打开 `http://localhost:8765`；其他日期加 `--input 路径`。网页仅在点击保存时写回输入 JSON，下载为当前预览 PNG
- 网页默认打开最新一期，可切换已有日期；各日期、球队草稿在当前页面保留。“下载整期PNG（ZIP）”包含当前草稿，不自动保存。指定 `--input` 时仅打开该文件。制作新一期必须实际生成、打开并交付PNG，不能以长篇文字稿或运行命令代替贴图。
- 2026-10-05 已保存输入为 `content/media-platform/projects/nba-preseason-cards/reports/2026-10-05/cards.json`；按 `team.name` 找到球队，只改 `poster.paragraphs`，从仓库根目录执行：

  ```bash
  python content/media-platform/projects/nba-preseason-cards/cards.py render content/media-platform/projects/nba-preseason-cards/reports/2026-10-05/cards.json --out content/media-platform/projects/nba-preseason-cards/reports/2026-10-05/output
  ```

- 重新打开对应 PNG 验收。输出快照保留完整研究记录；下次仍编辑输入文件，不编辑 `output/` 里的快照。只改一队文案时，其他队的 PNG 在同一字体与依赖环境下保持不变

## 结论强度

- “本场首发”优先来自比赛开始后的本场官方 boxscore 首发标记；官方受限且完整次级赛后证据已按上述流程核验时，显式标记 `sourceBasis=secondary`。赛前公布阵容只作为待验证线索，未开赛时不填入 actual.players。完整五人证实才用 `actual.status=confirmed`，缺证据则 `unavailable`；不能把旧深度表当实际首发
- 研究 JSON 先记录事实：谁在何节何时换谁、当时比分/犯规、与谁同场、持续多久；再分清观点。上图只选择支撑观察的关键事实，推断直接写“可能成为第一替补”“与旧预测相比需继续观察”，不依赖额外种类标签
- 第一位上场替补、第一批替补、常规赛第六人不是同义词。同一时间五上五下不能按事件显示顺序指定唯一第六人；犯规早换、缺席、限时、上半场收工、下半场练兵均须保留
- 缺席只写证据允许的原因。`Inactive - Coach's Decision` 不等于“完全健康轮休”；没有来源就不推断病因、医疗限制、复出日期或教练承诺
- `games` 只说明指定北京时间有已核实的季前赛，并不证明已完赛或可下常规赛结论。`no_games` 需完整、同赛季、含季前赛的官方赛程覆盖；无法证实则 `unverified` 并写明缺口

已有研究方法样例：`content/media-platform/projects/Yahoo-Fantasy-2026-27/data/季前赛观察-第01期-2026-10-04-核对底稿.md`。它是历史研究记录，不是新日期的实时赛程或结论来源。
