# 采集快照结构

UTF-8 JSON，放在本次忽略的日期目录。下面的符号值是格式说明，不是可运行的周数据。由实际页面填写，不能复用历史队名、配对、统计或时间。

```json
{
  "leagueId": "页面联盟号",
  "leagueName": "页面联盟名",
  "week": 3,
  "startDate": "2026-11-02",
  "endDate": "2026-11-08",
  "selectedTeam": "默认关注的球队名",
  "leagueStatus": "Final results",
  "correctionNotice": "页面仍可能统计更正的原文；没有提示时为空字符串",
  "matches": [
    {
      "url": "实际点击 Totals 后的完整 URL，包含 date=totals、week、mid1、mid2",
      "capturedAt": "采集时的 ISO UTC 时间",
      "status": "0 Remaining 44/44 Games Played 42/42 Remaining 0",
      "rows": [
        ["球队名", "FGM/FGA", "FG%", "FTM/FTA", "FT%", "3PTM", "PTS", "REB", "AST", "ST", "BLK", "TO", "A/T", "DD", "Yahoo胜项"],
        ["另一球队名", "FGM/FGA", "FG%", "FTM/FTA", "FT%", "3PTM", "PTS", "REB", "AST", "ST", "BLK", "TO", "A/T", "DD", "Yahoo胜项"]
      ]
    }
  ]
}
```

`matches` 包含全部实际配对，本联盟为 7 组；每行固定 15 个字符串。`rows` 的顺序与 URL 中 `mid1`、`mid2` 一致。FGM/FGA、FTM/FTA 使用页面分子分母，百分比小数如 `.457`，有星号如 `.794*` 时原样保存。采集时若页面表头、类别或精度发生变化，先调整映射，不强行使用旧列序。

只保存相关汇总 DOM，不保存账户菜单、cookie、广告、登录 URL 或会话令牌。`Final results` 来自 League 目标周；`status` 来自各组详情。每组 Remaining 都应为 0，已打场次等于该周总场次。北京时间由采集时间转换，不按执行机器默认时区解释比赛周。

模板输入映射：A 球队，B FGM，C FGA，D FTM，E FTA，F 3PTM，G PTS，H REB，I AST，J ST，K BLK，L TO，M DD，N 本次对阵序号，O Yahoo 胜项，P 网页 FG%，Q 网页 FT%，R 网页 A/T。S:AD 保留原模板公式。
