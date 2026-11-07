# Card JSON 与原始证据的边界

权威结构在 `content/media-platform/projects/nba-preseason-cards/schema.json`，本说明不复制另一份schema。输入以 UTF-8 JSON 保存。渲染器只排版显式输入，语义核验仍由 Agent 负责。

## 根字段

- `schemaVersion: 1`、`reportDate: YYYY-MM-DD`、`dateBasis: Asia/Shanghai`、`dataCutoff: 带时区ISO时间`
- `status` 为 `games` / `no_games` / `unverified`；无比赛或未核实通常用 `cards: []` 和明确 `message`，不凑球队观察
- `sources` 每项有 `id`、`label`、`url`、`accessedAt`、`kind`
  - `official`：实际查过的 NBA/球队官方证据
  - `baseline`：冻结旧版本/原图的可追溯链接
  - `author`：作者判断、用户自己的截图或明确意见
  - `secondary`：记者/媒体等补充出处
- 所有 `sourceRefs` 引用已列出的 source ID；URL 用真实、已核实的 HTTPS 来源，不用 `example.com` 或猜测地址填充验证器。仓库旧版本可用核实过的 commit permalink；没有外部可用链接则先解决来源记录，而不是编造

## 每队 Card

- `id`：稳定文件名标识；`team`：三字母code和中文名
- `game`：本场季前赛ID、对手、带时区tipoff、状态、可选score、sourceRefs。北京时间tipoff日期必须与reportDate一致
- `prediction`：旧版本说明、sourceRefs和原五人。当前以 `seed.json asOf=2026-09-24` 的最终修正版为准，记录版本或文件SHA-256；不能以早期队文反向覆盖
- `actual`：`confirmed` 或 `unavailable`、本场五人和sourceRefs。未核实时保留缺口；不能抄旧预测来凑五人。球员的 `position` 是五列表达，必要时在note说明是展示位置映射
- `actual.sourceBasis`（可选）：默认 `official`。完整次级赛后统计核验使用 `secondary`，比赛必须 `final`，`note` 解释取得的证据与官方访问缺口，首发引用全部为实际统计的次级来源。NBA比赛身份引用保留在game，不能冒充首发证据。
- `observations`：完整研究观察，每条有 `kind=fact|opinion|caveat`、text、sourceRefs。事实写可验证回合；意见明确有推断成分。`kind` 用于研究核验，不作为图上的“事实 / 观点 / 说明”标签
- `sixthMan`：`undetermined|candidate|not_evaluated`、text、sourceRefs。没有“confirmed”选项；这里表达季前赛的有条件观察，不证明固定常规赛角色
- `context`：缺席、轮休证据、犯规、上半场/下半场用人差别等有来源的完整研究文本，不自动显示在图片上。原因不明就写未证实，避免给所有Inactive同一种医疗解释
- `poster`（可选）：`{"paragraphs": ["明确选择的短观察。", "必要限制自然写入这句话。"]}`。有此字段时，图片观察区只渲染这组段落，不再追加 observations、sixthMan、context 或 notes。没有此字段时，使用 observations 的 text，并在 sixthMan.status 不是 not_evaluated 时自然追加 sixthMan.text；不自动添加种类标签或“第六人：”前缀。保持短小，完整论据继续留在研究字段中

图片仅展示队名/日期、预测与实际首发、选定观察。不显示比分、预测版本、来源清单、数据截止时间或研究 notes。必要的缺席、犯规、练兵和不确定性若会改变选定结论，必须自然融入 `poster.paragraphs` 或默认观察文本；不能借“精简”把单场推断改成确定角色。实际首发未核验的状态仍要明确，不能为了画面整齐补造阵容。选择 poster 文案是 Agent 的编辑工作，渲染器不会自动总结、补充或事实核验。

每个球员可选 `avatar`，使用渲染器现有姓名映射/缓存或经核验的本地文件/HTTPS地址。缺头像允许姓名占位；不应阻断事实核验，更不能错配。

## 个人观察的可编辑入口

用户可直接编辑输入文件里的 `cards[i].poster.paragraphs`，按 `team.name` 定位对应球队。2026-10-05 的输入在 `content/media-platform/projects/nba-preseason-cards/reports/2026-10-05/cards.json`，每个字符串就是上图的一段个人观察；段内球员逐行用 `\n` 换行，“核心轮换观察：”与球员行可放在同一字符串中。写作风格见 [作者终版参考](author-finals.md)。不要改输出目录里的快照。仅改这个字段不会修改统计、首发、完整研究或来源。

保存后从仓库根目录运行：

```bash
python content/media-platform/projects/nba-preseason-cards/cards.py render content/media-platform/projects/nba-preseason-cards/reports/2026-10-05/cards.json --out content/media-platform/projects/nba-preseason-cards/reports/2026-10-05/output
```

重新检查该队 PNG；同一渲染环境下，其他未改动球队的图像哈希应保持一致。

## 采集器文件

`collect.py` 输出 `evidenceVersion`、`kind=nba-preseason-source-evidence`、`publishReady=false`、rawSchedule，以及每场原始 boxscore/PBP。它有独立于card schema的结构；不能改个文件名就送入渲染器。

`status=games` 仅表示所载赛程中存在该日季前赛；逐场 `evidenceCompleteness=partial` 说明统计或PBP失败。`loaded_requires_review` 仍不是发布许可，也不是轮换判断完成。离线/本地输入来源由 `accessMode` 与 `officialRetrievalVerified=false` 明示；不能把本地或合成数据升级为官方事实。

缓存保存源URL、获取时间、规范化JSON校验值；默认300秒后失效，不在联网失败时偷偷回退旧缓存。可以显式配置缓存时长，但重用旧数据时必须审查它是否足以支持当前截稿的结论。

## 交付检查

运行 validate 后 render；实际检查每张PNG为1080×1440。核对旧/新名单、日期、短观察和每个续页的限定条件，检查完整头像与透明背景合成。图上无需研究标签或来源页脚，但交付的同名 JSON 必须保留全部来源、引用、notes、context、比分、版本和截稿信息，并保留 poster 的原始段落；仅本地头像相对路径会按输出目录重写。图片只是表达产物，不能通过排版把未知变成确定。
