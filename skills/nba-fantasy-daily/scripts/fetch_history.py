#!/usr/bin/env python3
"""Build a player's recent and season baseline strictly through a historical date."""
import argparse
import json
import sys
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from fetch_day import SourceCache, normalize_player, write_json


def filtered_games(log, player_id, name, season, through):
    expected = f"{season - 1}-{str(season)[-2:]} Regular Season"
    seasons = [s for s in log["seasonTypes"] if s.get("displayName") == expected]
    if len(seasons) != 1:
        raise ValueError(f"{name}: 无法识别 {expected}")
    rows, seen = [], set()
    for category in seasons[0]["categories"]:
        if category.get("type") != "event":
            continue
        for row in category.get("events", []):
            event_id = str(row["eventId"])
            event = log["events"][event_id]
            start = datetime.fromisoformat(event["gameDate"].replace("Z", "+00:00"))
            game_date = start.astimezone(ZoneInfo("America/New_York")).date()
            if game_date > through or event_id in seen:
                continue
            seen.add(event_id)
            p = normalize_player({"athlete": {"id": player_id, "displayName": name},
                                  "stats": row["stats"]}, log["labels"], event_id,
                                 {"id": "unknown", "abbreviation": "unknown"})
            # The gamelog lacks historical starter/team fields; do not invent either.
            rows.append({"event_id": event_id, "game_date_eastern": game_date.isoformat(),
                         "opponent": event["opponent"]["abbreviation"],
                         **{k: v for k, v in p.items() if k not in {"event_id", "team_id", "team", "starter", "position", "dnp", "dnp_reason", "ejected"}}})
    return sorted(rows, key=lambda r: r["game_date_eastern"], reverse=True)


def aggregate(rows):
    n = len(rows)
    if not n:
        return {"games": 0}
    counts = ["fgm", "fga", "ftm", "fta", "three_pm", "pts", "reb", "ast", "st", "blk", "to", "dd"]
    totals = {k: sum(r[k] for r in rows) for k in counts}
    return {"games": n, "minutes_avg": sum(r["minutes"] for r in rows) / n,
            "totals": totals, "averages": {k: v / n for k, v in totals.items()},
            "fg_pct": totals["fgm"] / totals["fga"] if totals["fga"] else None,
            "ft_pct": totals["ftm"] / totals["fta"] if totals["fta"] else None,
            "at": f"{totals['ast']}/{totals['to']}",
            "at_ratio": totals["ast"] / totals["to"] if totals["to"] else None}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--player", action="append", required=True, help="ID=标准英文名，可重复")
    parser.add_argument("--season", type=int, required=True, help="结束年份，例如 2025-26 为 2026")
    parser.add_argument("--through", type=date.fromisoformat, required=True, help="含此美东日期；基线应早于日报日期")
    parser.add_argument("--games", type=int, choices=range(1, 11), default=5)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--raw-dir", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--offline", action="store_true")
    mode.add_argument("--refresh", action="store_true")
    args = parser.parse_args()
    result = {"season": args.season, "through_eastern": str(args.through), "recent_limit": args.games,
              "players": [], "errors": [], "note": "仅包含此前实际出场；不含 DNP，首发字段需另查历史 Box Score。"}
    cache = SourceCache(args.raw_dir, args.offline, args.refresh)
    for spec in args.player:
        try:
            player_id, name = spec.split("=", 1)
            if not player_id.isdigit() or not name:
                raise ValueError("--player 应为 ID=Name")
            url = f"https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/{player_id}/gamelog?season={args.season}"
            log = cache.get(f"gamelog-{player_id}-{args.season}.json", url)
            rows = filtered_games(log, player_id, name, args.season, args.through)
            result["players"].append({"player_id": player_id, "name": name,
                                      "recent_games": rows[:args.games], "recent": aggregate(rows[:args.games]),
                                      "season_to_date": aggregate(rows)})
        except Exception as exc:
            result["errors"].append(f"{spec}: {exc}")
    result["status"] = "partial" if result["errors"] else "complete"
    result["source_files"] = cache.manifest
    write_json(args.output, result)
    print(json.dumps({"status": result["status"], "players": len(result["players"]), "errors": result["errors"]}, ensure_ascii=False))
    return 2 if result["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
