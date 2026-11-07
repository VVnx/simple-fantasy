# 数据来源与脚本

## 来源顺序

| 信息 | 优先来源 | 失败时的处理 |
| --- | --- | --- |
| 比赛清单、Box Score | [NBA 赛程与比赛页](https://www.nba.com/games)、球队官方赛后报告 | ESPN 当日赛程及 Box Score，注明官方核验缺口 |
| 伤病与轮休 | [NBA 官方 Injury Report 入口](https://official.nba.com/nba-injury-report-2025-26-season/)、球队公告/教练采访 | 同日可靠记者、ESPN/AP 比赛战报；没有证据不猜 |
| 最近表现 | 截止当日的 NBA/ESPN 逐场数据 | 只写已取到的实际窗口，不用整季最终平均值回填 |
| 平台持有率、可添加性、排名 | 用户目标 Yahoo 联盟或带时间的平台快照 | 留空；动作写“若在自由市场” |

伤病入口随赛季变化：上表链接用于 2025-26 回放，生产日报应重新查找对应赛季入口及具体日期 PDF，不拿该旧页代替当前报告。

## 可重复的数据准备

本脚本采用经实际试跑可访问的 ESPN 公开接口。它是网站数据接口，没有稳定性承诺；请求有限重试，仍失败就报告缺口，不无限轮询或硬填旧数据。

```bash
python3 skills/nba-fantasy-daily/scripts/fetch_day.py \
  --date 2025-11-12 \
  --output content/daily/2025-11-12 \
  --raw-dir content/raw/nba-fantasy-daily/2025-11-12 \
  --schedule-days 3
```

`--date` 必须是美东日期。默认读取一日后的赛程，可用 `--schedule-days 0` 关闭，或取 1–7 天；次日后取结果只保留赛事 ID、对阵、开球时间与赛季类型，不提供赛果。用户使用北京时间时，分别取可能涉及的美东日期后按 `start_beijing` 过滤，重新核对覆盖。

首次抓取会把原始 JSON 字节与 URL、SHA-256、实际抓取时间保存到 `--raw-dir`。已有文件默认使用经过哈希验证的缓存；`--refresh` 明确更新响应和抓取时间。正式未完赛日期的后续阶段必须刷新；历史验证用 `--offline` 从存档重建，以便重复核验。`--offline` 缺文件或哈希不一致会失败，不从网络补取。

- `day.json`：游戏状态、覆盖、赛季、所有球员、原始投罚计数、派生百分比/DD/A/T、未来赛程及警告。
- `players.csv`：全部出场和 DNP 球员的逐场数据；DNP 数值为空，不等于 0。
- `data-notes.md`：逐场全员数据和来源，方便 Agent 阅读研究；没有自动动作建议。
- `validation.json`：比分、投篮计分恒等式、两队/首发/字段完整性等核验。数据失败或有未完赛为 `partial` 并返回退出码 2；成功为 `complete`，无常规赛为 `no_regular_season_games`。延期/取消无需 Box Score，但必须单列。

ESPN scoreboard：`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=YYYYMMDD&limit=100`

ESPN summary：`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=EVENT_ID`

字段按 `labels` 映射，不能假设固定数组位置。`didNotPlay=false` 的条目有时仍携带 `reason=COACH'S DECISION`，脚本只在 DNP 为真时保留该原因，避免误读；分钟来自源站展示值，可能为取整分钟，不适合断言球队分钟总和恰好为 240。

NBA CDN 历史 Box Score 在本次环境返回 403，脚本不依赖该接口。核验可尝试 NBA 比赛页、官方赛后 PDF；记录实际可访问性，不把链接存在等同于已核对。任一球员字段缺失会使该场核验失败，并保留错误，不能用 0 掩盖。

## 重点对象的近场与基线

从 `day.json` 取得 ESPN 球员 ID 后，用 `scripts/fetch_history.py` 读取带赛季的逐场日志，严格按美东日期截断。赛季参数为结束年份；下面的基线刻意不包括 11 月 12 日日报当场。

```bash
python3 skills/nba-fantasy-daily/scripts/fetch_history.py \
  --player '4278562=Paul Reed' --player '5107199=Daniss Jenkins' \
  --season 2026 --through 2025-11-11 --games 5 \
  --output content/daily/2025-11-12/history.json \
  --raw-dir content/raw/nba-fantasy-daily/2025-11-12/history
```

输出最近 5 次实际出场及截止当时的赛季合计/场均，百分比与 A/T 从合计重算。样本不足 5 场时保留实际数量。日志没有当时首发/球队字段，也不包括 DNP；不能从“最近五次出场”推断连续五场有出战。需要首发或缺阵历史时，继续读取对应比赛 Box Score。原始日志可能含后续比赛，Agent 只用截断后的 `history.json` 分析。

校验时特别确认官方 PDF 标题为 `FINAL BOX`；同一 gamebook 还含单节、半场统计，不能把其中数字当全场。搜索摘要可能截取错误范围或与完整页面不一致，先读完整全场页，不能直接据摘要改数据。若战报和最终 Box Score 不同，保留冲突说明，以最终官方统计为准；更改数据时同步正文、底稿和派生值，保留原始版本与修正来源。
