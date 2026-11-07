"""Behavioral checks for category math, provider quirks and historical isolation."""
import copy
import json
import tempfile
import unittest
from pathlib import Path

from fetch_day import SourceCache, cup_championship, normalize_player, schedule_meta


class CategoryMath(unittest.TestCase):
    def setUp(self):
        self.labels = ["MIN", "PTS", "FG", "3PT", "FT", "REB", "AST", "TO", "STL", "BLK", "PF"]
        self.entry = {"athlete": {"id": "1", "displayName": "Example"}, "starter": True,
                      "didNotPlay": False, "reason": "COACH'S DECISION",
                      "stats": ["32:30", "20", "8-12", "2-3", "2-2", "10", "10", "0", "2", "1", "3"]}
        self.team = {"id": "2", "abbreviation": "TEST"}

    def parse(self, entry=None, labels=None):
        return normalize_player(entry or self.entry, labels or self.labels, "3", self.team)

    def test_triple_double_counts_one_dd_and_zero_turnovers_stay_undefined(self):
        p = self.parse()
        self.assertEqual(p["dd"], 1)
        self.assertEqual(p["at"], "10/0")
        self.assertIsNone(p["at_ratio"])
        self.assertIsNone(p["dnp_reason"])
        self.assertEqual(p["minutes"], 32.5)

    def test_zero_attempts_have_no_percentage(self):
        entry = copy.deepcopy(self.entry)
        entry["stats"][1:5] = ["0", "0-0", "0-0", "0-0"]
        entry["stats"][5:7] = ["0", "0"]
        p = self.parse(entry)
        self.assertIsNone(p["fg_pct"])
        self.assertIsNone(p["ft_pct"])
        self.assertEqual(p["dd"], 0)

    def test_dnp_is_not_a_zero_stat_line(self):
        entry = copy.deepcopy(self.entry)
        entry.update(didNotPlay=True, stats=[])
        p = self.parse(entry)
        self.assertIsNone(p["pts"])
        self.assertIsNone(p["dd"])
        self.assertEqual(p["dnp_reason"], "COACH'S DECISION")

    def test_column_reordering_preserves_stats(self):
        entry = copy.deepcopy(self.entry)
        entry["stats"] = list(reversed(entry["stats"]))
        self.assertEqual(self.parse(entry, list(reversed(self.labels))), self.parse())

    def test_missing_fields_and_inconsistent_points_fail(self):
        entry = copy.deepcopy(self.entry)
        entry["stats"][1] = "21"
        with self.assertRaises(ValueError):
            self.parse(entry)
        entry["stats"][1] = "—"
        with self.assertRaises(ValueError):
            self.parse(entry)
        with self.assertRaises(ValueError):
            self.parse(entry, self.labels[:-1])


class HistoricalIsolation(unittest.TestCase):
    def test_future_schedule_has_no_results(self):
        event = {"id": "1", "date": "2025-11-14T00:00Z", "name": "A at B", "season": {"type": 2},
                 "status": {"type": {"completed": True}}, "injuries": ["future injury"],
                 "competitions": [{"competitors": [{"score": "99", "team": {"abbreviation": "A"}},
                                                     {"score": "100", "team": {"abbreviation": "B"}}]}]}
        game = schedule_meta(event)
        self.assertEqual(game["start_beijing"], "2025-11-14T08:00:00+08:00")
        self.assertNotIn("score", json.dumps(game))
        self.assertNotIn("injur", json.dumps(game))
        self.assertNotIn("completed", json.dumps(game))

    def test_cup_quarter_and_semifinals_remain_regular_games(self):
        def event(name):
            return {"competitions": [{"notes": [{"headline": name}]}]}
        self.assertTrue(cup_championship(event("Emirates NBA Cup Championship")))
        self.assertTrue(cup_championship(event("NBA Cup Final")))
        self.assertFalse(cup_championship(event("NBA Cup Quarterfinal")))
        self.assertFalse(cup_championship(event("NBA Cup Semifinal")))

    def test_offline_missing_and_tampered_sources_fail(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = SourceCache(Path(tmp), offline=True)
            with self.assertRaises(FileNotFoundError):
                cache.get("missing.json", "https://example.com")
            (Path(tmp) / "tampered.json").write_text("{}")
            cache.manifest["tampered.json"] = {"url": "https://example.com", "sha256": "invalid"}
            with self.assertRaises(ValueError):
                cache.get("tampered.json", "https://example.com")


if __name__ == "__main__":
    unittest.main()
