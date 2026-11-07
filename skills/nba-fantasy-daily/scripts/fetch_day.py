#!/usr/bin/env python3
"""Fetch auditable NBA regular-season box scores; never generate editorial advice."""
import argparse
import csv
import hashlib
import json
import re
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

API = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba"
COUNTS = {"PTS": "pts", "REB": "reb", "AST": "ast", "STL": "st",
          "BLK": "blk", "TO": "to", "PF": "pf"}
STAT_FIELDS = ["minutes", "fgm", "fga", "fg_pct", "ftm", "fta", "ft_pct",
               "three_pm", "three_pa", *COUNTS.values(), "at", "at_ratio", "dd"]


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


class SourceCache:
    def __init__(self, directory, offline=False, refresh=False):
        self.directory = directory
        self.offline, self.refresh = offline, refresh
        self.directory.mkdir(parents=True, exist_ok=True)
        self.manifest_path = directory / "manifest.json"
        self.manifest = (json.loads(self.manifest_path.read_text(encoding="utf-8"))
                         if self.manifest_path.exists() else {})

    def get(self, filename, url):
        path = self.directory / filename
        meta = self.manifest.get(filename)
        if path.exists() and not self.refresh:
            raw = path.read_bytes()
            if not meta or meta["url"] != url or meta["sha256"] != hashlib.sha256(raw).hexdigest():
                raise ValueError(f"缓存来源或哈希不一致: {filename}，检查后使用 --refresh")
            return json.loads(raw)
        if self.offline:
            raise FileNotFoundError(f"离线缓存缺失: {filename}")
        for attempt in range(3):
            try:
                request = urllib.request.Request(url, headers={"User-Agent": "NBAFantasyDaily/1.0"})
                with urllib.request.urlopen(request, timeout=25) as response:
                    raw = response.read()
                value = json.loads(raw)
                path.write_bytes(raw)
                self.manifest[filename] = {"url": url, "fetched_at": now(),
                                           "sha256": hashlib.sha256(raw).hexdigest()}
                write_json(self.manifest_path, self.manifest)
                return value
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(attempt + 1)


def integer(value):
    if not re.fullmatch(r"\d+", str(value)):
        raise ValueError(f"缺失或无效计数字段: {value!r}")
    return int(value)


def pair(value):
    parts = re.split(r"[-/]", str(value))
    if len(parts) != 2:
        raise ValueError(f"无效命中/出手: {value!r}")
    made, attempted = map(integer, parts)
    if made > attempted:
        raise ValueError(f"命中超过出手: {value}")
    return made, attempted


def normalize_player(entry, labels, event_id, team):
    athlete = entry["athlete"]
    p = {"event_id": event_id, "team_id": str(team["id"]),
         "team": team["abbreviation"], "player_id": str(athlete["id"]),
         "name": athlete["displayName"], "position": athlete.get("position", {}).get("abbreviation"),
         "starter": entry.get("starter", False), "dnp": entry.get("didNotPlay", False),
         "dnp_reason": entry.get("reason") if entry.get("didNotPlay") else None,
         "ejected": entry.get("ejected", False)}
    if p["dnp"]:
        p.update({key: None for key in STAT_FIELDS})
        return p
    values = entry["stats"]
    if len(values) != len(labels) or len(set(labels)) != len(labels):
        raise ValueError(f"{p['name']}: 统计列与数据不一致")
    stats = dict(zip(labels, values))
    required = {"MIN", "FG", "FT", "3PT", *COUNTS}
    if not required.issubset(stats):
        raise ValueError(f"{p['name']}: 缺统计列 {sorted(required - set(stats))}")
    minutes = str(stats["MIN"])
    if not re.fullmatch(r"\d+(?:\.\d+|:[0-5]\d)?", minutes):
        raise ValueError(f"{p['name']}: 无效分钟 {minutes!r}")
    p["minutes"] = (int(minutes.split(":")[0]) + int(minutes.split(":")[1]) / 60
                    if ":" in minutes else float(minutes))
    for label, key in COUNTS.items():
        p[key] = integer(stats[label])
    p["fgm"], p["fga"] = pair(stats["FG"])
    p["ftm"], p["fta"] = pair(stats["FT"])
    p["three_pm"], p["three_pa"] = pair(stats["3PT"])
    p["fg_pct"] = p["fgm"] / p["fga"] if p["fga"] else None
    p["ft_pct"] = p["ftm"] / p["fta"] if p["fta"] else None
    p["at"] = f"{p['ast']}/{p['to']}"
    p["at_ratio"] = p["ast"] / p["to"] if p["to"] else None
    p["dd"] = int(sum(p[k] >= 10 for k in ("pts", "reb", "ast", "st", "blk")) >= 2)
    if 2 * p["fgm"] + p["three_pm"] + p["ftm"] != p["pts"]:
        raise ValueError(f"{p['name']}: 得分与投篮/罚球不相符")
    if p["three_pm"] > p["fgm"] or p["three_pa"] > p["fga"]:
        raise ValueError(f"{p['name']}: 三分超过总投篮")
    return p


def event_meta(event):
    competition = event["competitions"][0]
    start = datetime.fromisoformat(event["date"].replace("Z", "+00:00"))
    state = competition.get("status", event.get("status", {})).get("type", {})
    return {"event_id": str(event["id"]), "name": event["name"],
            "season_year": event.get("season", {}).get("year"),
            "season_type": event.get("season", {}).get("type"),
            "start_utc": start.isoformat(),
            "start_eastern": start.astimezone(ZoneInfo("America/New_York")).isoformat(),
            "start_beijing": start.astimezone(ZoneInfo("Asia/Shanghai")).isoformat(),
            "status": state.get("name", "UNKNOWN"), "completed": state.get("completed", False),
            "teams": [{"team_id": str(c["team"]["id"]),
                       "team": c["team"]["abbreviation"], "home_away": c["homeAway"],
                       "score": integer(c["score"]) if state.get("completed") else None}
                      for c in competition["competitors"]],
            "boxscore_url": f"https://www.espn.com/nba/boxscore/_/gameId/{event['id']}"}


def schedule_meta(event):
    """Whitelist schedule data; future results, status, injuries and records cannot leak."""
    # Do not call event_meta here: even transient reading of future scores is unnecessary.
    start = datetime.fromisoformat(event["date"].replace("Z", "+00:00"))
    return {"event_id": str(event["id"]), "name": event["name"],
            "start_eastern": start.astimezone(ZoneInfo("America/New_York")).isoformat(),
            "start_beijing": start.astimezone(ZoneInfo("Asia/Shanghai")).isoformat(),
            "teams": [c["team"]["abbreviation"] for c in event["competitions"][0]["competitors"]],
            "season_type": event.get("season", {}).get("type")}


def cup_championship(event):
    notes = event.get("competitions", [{}])[0].get("notes", [])
    return bool(re.search(r"(?:NBA|Emirates).*Cup.*\b(?:Championship|Finals?)\b",
                          json.dumps(notes), re.I))


def normalize_game(event, summary):
    game = event_meta(event)
    if str(summary["header"]["id"]) != game["event_id"]:
        raise ValueError("summary 与赛程事件 ID 不相符")
    if summary["header"]["season"]["type"] != 2:
        raise ValueError("summary 非常规赛")
    if not summary["header"]["competitions"][0]["status"]["type"].get("completed"):
        raise ValueError("summary 尚未完赛")
    players = summary["boxscore"]["players"]
    if len(players) != 2 or {str(b["team"]["id"]) for b in players} != {t["team_id"] for t in game["teams"]}:
        raise ValueError("两队 Box Score 不完整或与赛程不符")
    game["players"] = []
    for block in players:
        if len(block["statistics"]) != 1:
            raise ValueError("统计分组变化，需要检查源站结构")
        table = block["statistics"][0]
        rows = [normalize_player(p, table["labels"], game["event_id"], block["team"])
                for p in table["athletes"]]
        if sum(p["starter"] for p in rows if not p["dnp"]) != 5:
            raise ValueError(f"{block['team']['abbreviation']}: 非五名出场首发")
        expected = next(t["score"] for t in game["teams"] if t["team_id"] == str(block["team"]["id"]))
        if sum(p["pts"] for p in rows if not p["dnp"]) != expected:
            raise ValueError(f"{block['team']['abbreviation']}: 球员得分合计不等于比分")
        game["players"].extend(rows)
    ids = [p["player_id"] for p in game["players"]]
    if len(ids) != len(set(ids)):
        raise ValueError("同场球员 ID 重复")
    return game


def render_notes(data):
    lines = [f"# NBA 数据底稿 · 美东 {data['game_date_eastern']}", "",
             f"状态：{data['coverage']['status']}；完赛数据：{data['coverage']['boxscores']}/{data['coverage']['regular_season_games']}。",
             "", "分钟为源站展示值；FG/FT 为命中/出手；DD 单场 0/1；A/T 保留分子/分母。", ""]
    for game in data["games"]:
        teams = sorted(game["teams"], key=lambda t: t["home_away"] == "home")
        title = " · ".join(f"{t['team']} {t['score'] if t['score'] is not None else '—'}" for t in teams)
        lines.extend([f"## {title}", "", f"{game['status']}；北京时间 {game['start_beijing']}；[Box Score]({game['boxscore_url']})", ""])
        if "players" not in game:
            lines.extend(["未取得完整 Box Score。", ""])
            continue
        lines.extend(["| 球队 | 球员 | 首发 | MIN | FG | FT | 3PM | PTS/REB/AST | ST/BLK | TO | A/T | DD |",
                      "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"])
        for p in game["players"]:
            if p["dnp"]:
                lines.append(f"| {p['team']} | {p['name']} | — | DNP：{p['dnp_reason'] or '原因未提供'} | — | — | — | — | — | — | — | — |")
            else:
                lines.append(f"| {p['team']} | {p['name']} | {'是' if p['starter'] else '否'} | {p['minutes']:g} | {p['fgm']}/{p['fga']} | {p['ftm']}/{p['fta']} | {p['three_pm']} | {p['pts']}/{p['reb']}/{p['ast']} | {p['st']}/{p['blk']} | {p['to']} | {p['at']} | {p['dd']} |")
        lines.append("")
    lines.extend(["## 未来赛程（不含赛果）", ""])
    for game in data["upcoming_schedule"]:
        lines.append(f"- {game['start_beijing']}：{game['name']}")
    lines.extend(["", "## 缺口", ""])
    lines.extend(f"- {w}" for w in data["warnings"])
    lines.append("- 此数据底稿不包含当时的 Yahoo 持有率、伤病核验或近场趋势；需要进一步研究。")
    return "\n".join(lines) + "\n"


def build(args):
    cache = SourceCache(args.raw_dir, args.offline, args.refresh)
    data = {"game_date_eastern": args.date.isoformat(), "processed_at": now(),
            "categories": ["FG%", "FT%", "3PTM", "PTS", "REB", "AST", "ST", "BLK", "TO", "A/T", "DD"],
            "games": [], "excluded_events": [], "upcoming_schedule": [], "warnings": [], "errors": []}
    board = cache.get(f"scoreboard-{args.date:%Y%m%d}.json", f"{API}/scoreboard?dates={args.date:%Y%m%d}&limit=100")
    events = board["events"]
    if len(events) >= 100 or len({str(e["id"]) for e in events}) != len(events):
        raise ValueError("赛程超过分页上限或事件 ID 重复")
    for event in events:
        game = event_meta(event)
        if datetime.fromisoformat(game["start_eastern"]).date() != args.date:
            data["errors"].append(f"{game['event_id']}: 开球美东日期与请求日期不符")
            data["excluded_events"].append(game)
            continue
        if game["season_type"] != 2:
            if game["season_type"] is None:
                data["errors"].append(f"{game['event_id']}: 赛季类型未知")
            data["excluded_events"].append(game)
            continue
        # The NBA Cup championship is not a regular-season game, even if a provider labels it type 2.
        if cup_championship(event):
            data["excluded_events"].append(game)
            data["warnings"].append(f"{game['event_id']}: 排除 NBA Cup 决赛")
            continue
        if game["completed"]:
            try:
                summary = cache.get(f"summary-{game['event_id']}.json", f"{API}/summary?event={game['event_id']}")
                game = normalize_game(event, summary)
            except Exception as exc:
                data["errors"].append(f"{game['event_id']}: {exc}")
        data["games"].append(game)
    for offset in range(1, args.schedule_days + 1):
        target = args.date + timedelta(days=offset)
        try:
            future = cache.get(f"scoreboard-{target:%Y%m%d}.json", f"{API}/scoreboard?dates={target:%Y%m%d}&limit=100")
            for event in future["events"]:
                if event.get("season", {}).get("type") == 2 and not cup_championship(event):
                    scheduled = schedule_meta(event)
                    if datetime.fromisoformat(scheduled["start_eastern"]).date() != target:
                        data["errors"].append(f"未来赛程 {event['id']}: 美东日期与请求日期不符")
                    else:
                        data["upcoming_schedule"].append(scheduled)
                elif event.get("season", {}).get("type") is None:
                    data["errors"].append(f"未来赛程 {event['id']}: 赛季类型未知")
        except Exception as exc:
            data["errors"].append(f"未来赛程 {target}: {exc}")
    deferred = [g for g in data["games"] if g["status"] in {"STATUS_POSTPONED", "STATUS_CANCELED", "STATUS_CANCELLED"}]
    pending = [g for g in data["games"] if not g["completed"] and g not in deferred]
    count = sum("players" in g for g in data["games"])
    complete = not data["errors"] and not pending
    status = ("no_regular_season_games" if not data["games"] else "complete") if complete else "partial"
    all_players = [p for g in data["games"] for p in g.get("players", [])]
    data["coverage"] = {"status": status, "regular_season_games": len(data["games"]),
                        "boxscores": count, "deferred_games": [g["event_id"] for g in deferred],
                        "pending_games": [g["event_id"] for g in pending],
                        "played_players": sum(not p["dnp"] for p in all_players),
                        "dnp_players": sum(p["dnp"] for p in all_players)}
    if pending:
        data["warnings"].append("存在未完赛比赛，此结果仅可用于阶段版日报；完赛后使用 --refresh")
    if deferred:
        data["warnings"].append("存在延期或取消的比赛，无当日 Box Score")
    data["warnings"].extend(data["errors"])
    data["source_files"] = cache.manifest
    args.output.mkdir(parents=True, exist_ok=True)
    write_json(args.output / "day.json", data)
    write_json(args.output / "validation.json", {**data["coverage"], "errors": data["errors"],
               "checks": ["两队事件匹配", "每队五名首发", "球员得分合计匹配比分", "投篮计分恒等式",
                          "统计字段完整", "球员 ID 无重复", "派生 DD/A/T", "未来赛程仅白名单字段"]})
    with (args.output / "players.csv").open("w", encoding="utf-8-sig", newline="") as output:
        fields = ["event_id", "team_id", "team", "player_id", "name", "position", "starter", "dnp", "dnp_reason", "ejected", *STAT_FIELDS]
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        writer.writerows(all_players)
    (args.output / "data-notes.md").write_text(render_notes(data), encoding="utf-8")
    print(json.dumps(data["coverage"], ensure_ascii=False))
    return 0 if complete else 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", type=date.fromisoformat, required=True, help="美东比赛日 YYYY-MM-DD")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--raw-dir", type=Path, required=True)
    parser.add_argument("--schedule-days", type=int, choices=range(8), default=1)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--offline", action="store_true")
    mode.add_argument("--refresh", action="store_true")
    args = parser.parse_args()
    try:
        return build(args)
    except Exception as exc:
        # Invalidate stale derived output, but retain previously written reports and raw evidence.
        args.output.mkdir(parents=True, exist_ok=True)
        for filename in ("day.json", "players.csv", "data-notes.md"):
            (args.output / filename).unlink(missing_ok=True)
        write_json(args.output / "validation.json", {"status": "partial", "errors": [str(exc)]})
        print(f"数据准备失败: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
