import copy
import unittest
from datetime import date

from fetch_history import aggregate, filtered_games


class HistoryCutoff(unittest.TestCase):
    def test_future_and_postseason_are_excluded_before_parsing_stats(self):
        labels = ["MIN", "PTS", "FG", "3PT", "FT", "REB", "AST", "TO", "STL", "BLK", "PF"]
        good = ["20", "12", "5-10", "2-3", "0-0", "3", "4", "2", "1", "0", "2"]
        log = {"labels": labels, "events": {
            "past": {"gameDate": "2025-11-11T00:00Z", "opponent": {"abbreviation": "A"}},
            "future": {"gameDate": "2025-11-13T00:00Z", "opponent": {"abbreviation": "B"}}},
            "seasonTypes": [
                {"displayName": "2025-26 Regular Season", "categories": [{"type": "event", "events": [
                    {"eventId": "past", "stats": good}, {"eventId": "future", "stats": ["unusable future data"]}]}]},
                {"displayName": "2025-26 Postseason", "categories": [{"type": "event", "events": [
                    {"eventId": "unusable postseason data", "stats": []}]}]}]}
        rows = filtered_games(log, "1", "Test", 2026, date(2025, 11, 11))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["game_date_eastern"], "2025-11-10")
        self.assertNotIn("starter", rows[0])

    def test_aggregate_percentages_and_at_use_totals(self):
        p = {k: 0 for k in ["minutes", "fgm", "fga", "ftm", "fta", "three_pm", "pts", "reb", "ast", "st", "blk", "to", "dd"]}
        a, b = copy.deepcopy(p), copy.deepcopy(p)
        a.update(fgm=1, fga=1, ast=3, to=0)
        b.update(fgm=1, fga=9, ast=1, to=2)
        result = aggregate([a, b])
        self.assertEqual(result["fg_pct"], 0.2)
        self.assertEqual(result["at_ratio"], 2)
        self.assertEqual(result["at"], "4/2")
        self.assertIsNone(result["ft_pct"])


if __name__ == "__main__":
    unittest.main()
