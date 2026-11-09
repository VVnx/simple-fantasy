#!/usr/bin/env python3
"""Read an exported workbook and verify scores with exact rational arithmetic."""
import argparse
import json
import posixpath
import re
import zipfile
import xml.etree.ElementTree as ET
from fractions import Fraction
from pathlib import Path

NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def load_book(filename):
    with zipfile.ZipFile(filename) as archive:
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            strings = ["".join(node.itertext()) for node in ET.fromstring(archive.read("xl/sharedStrings.xml"))]
        links = {node.get("Id"): node.get("Target") for node in ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))}
        book = {}
        for sheet in ET.fromstring(archive.read("xl/workbook.xml")).find("s:sheets", NS):
            target = links[sheet.get(f"{{{REL}}}id")]
            target = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join("xl", target))
            root = ET.fromstring(archive.read(target))
            values, formulas, styles = {}, {}, {}
            for cell in root.findall(".//s:sheetData/s:row/s:c", NS):
                address, kind = cell.get("r"), cell.get("t")
                node = cell.find("s:v", NS)
                value = node.text if node is not None else None
                if kind == "s":
                    value = strings[int(value)]
                elif kind == "inlineStr":
                    value = "".join(cell.find("s:is", NS).itertext())
                elif kind not in ("str", "e", "b") and value is not None:
                    value = float(value)
                assert kind != "e", f"Formula error at {sheet.get('name')}!{address}: {value}"
                values[address], styles[address] = value, cell.get("s", "0")
                formula = cell.find("s:f", NS)
                if formula is not None:
                    formulas[address] = formula.text
            book[sheet.get("name")] = {"root": root, "values": values, "formulas": formulas, "styles": styles}
        return book, ET.fromstring(archive.read("xl/styles.xml"))


def canonical(node):
    if node is None:
        return None
    return node.tag, tuple(sorted(node.attrib.items())), (node.text or "").strip(), tuple(canonical(child) for child in node)


def col(index):
    value = ""
    while index:
        index, remainder = divmod(index - 1, 26)
        value = chr(65 + remainder) + value
    return value


def metrics(row):
    return [Fraction(row[1]), Fraction(row[3]), *map(int, row[5:12]), Fraction(int(row[8]), int(row[11])), int(row[13])]


def compare(a, b):
    signs = [(x > y) - (x < y) for x, y in zip(metrics(a), metrics(b))]
    signs[8] *= -1
    counts = [signs.count(1), signs.count(-1), signs.count(0)]
    return "-".join(map(str, counts)), counts, [{1: "胜", -1: "负", 0: "平"}[sign] for sign in signs]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--workbook", required=True)
    parser.add_argument("--template", required=True)
    parser.add_argument("--report", required=True)
    args = parser.parse_args()
    raw = json.loads(Path(args.input).read_text())
    book, styles = load_book(args.workbook)
    template, old_styles = load_book(args.template)
    assert list(book) == list(template) == ["我的对阵", "全联盟对阵", "球队数据"]
    assert canonical(styles) == canonical(old_styles), "Workbook styles changed"
    formula_count = 0
    for name in book:
        final, old = book[name], template[name]
        assert final["formulas"] == old["formulas"], f"Formulas changed on {name}"
        formula_count += len(final["formulas"])
        for address in old["styles"]:
            assert final["styles"].get(address, "0") == old["styles"][address], f"Cell style changed: {name}!{address}"
        for tag in ["dataValidations", "sheetViews", "mergeCells", "cols", "sheetFormatPr", "pageMargins", "pageSetup"]:
            assert canonical(final["root"].find(f"s:{tag}", NS)) == canonical(old["root"].find(f"s:{tag}", NS)), f"{tag} changed on {name}"
        assert [canonical(e) for e in final["root"].findall("s:conditionalFormatting", NS)] == [canonical(e) for e in old["root"].findall("s:conditionalFormatting", NS)]
        old_rows = {r.get("r"): r.get("ht") for r in old["root"].findall("s:sheetData/s:row", NS)}
        final_rows = {r.get("r"): r.get("ht") for r in final["root"].findall("s:sheetData/s:row", NS)}
        assert all(final_rows.get(row) == height for row, height in old_rows.items()), f"Row heights changed on {name}"
        old_week = re.search(r"Week (\d+)", str(old["values"].get("A2", "")))
        if old_week and int(old_week[1]) != raw["week"]:
            assert not any(f"Week {old_week[1]}" in v for v in final["values"].values() if isinstance(v, str)), f"Stale week label on {name}"
    teams = {row[0]: row for match in raw["matches"] for row in match["rows"]}
    assert len(teams) == 14
    source = book["球队数据"]["values"]
    matrix = book["全联盟对阵"]["values"]
    mine = book["我的对阵"]["values"]
    order = [source[f"A{row}"] for row in range(6, 20)]
    assert set(order) == set(teams)
    assert mine["B4"] == raw["selectedTeam"] and mine["B5"] == "精确比率"
    for i, name in enumerate(order, 6):
        row = teams[name]
        inputs = [*map(int, row[1].split("/")), *map(int, row[3].split("/")), *map(int, row[5:12]), int(row[13])]
        assert [source[f"{col(j)}{i}"] for j in range(2, 14)] == inputs
        assert source[f"O{i}"] == int(row[-1])
        assert source[f"S{i}"] == "完整"
        expected = metrics(row)
        for j, v in enumerate(expected, 20):
            assert abs(source[f"{col(j)}{i}"] - float(v)) < 1e-12
        assert [source[f"{col(j)}{i}"] for j in range(16, 19)] == [float(row[j].rstrip("*")) for j in [2, 4, 12]]
    checked = 0
    for i, a in enumerate(order, 6):
        for j, b in enumerate(order, 2):
            actual = matrix.get(f"{col(j)}{i}")
            if a == b:
                assert actual in (None, "")
                continue
            score, counts, _ = compare(teams[a], teams[b])
            assert actual == score, f"Cached matrix mismatch: {a} / {b}"
            assert sum(counts) == 11
            checked += 1
    for i, name in enumerate(order, 11):
        if name == raw["selectedTeam"]:
            assert all(mine.get(f"{col(j)}{i}") in (None, "") for j in range(2, 18))
            continue
        score, counts, categories = compare(teams[raw["selectedTeam"]], teams[name])
        assert [mine.get(f"{col(j)}{i}") for j in range(2, 13)] == categories
        assert [mine[f"{col(j)}{i}"] for j in range(13, 16)] == counts
        assert mine[f"P{i}"] == score
        assert mine[f"Q{i}"] == counts[0] + counts[2] / 2
    for i, match in enumerate(raw["matches"], 24):
        a, b = match["rows"]
        score, counts, _ = compare(a, b)
        assert counts[:2] == [int(a[-1]), int(b[-1])]
        assert score in source[f"A{i}"]
        assert source[f"G{i}"] == match["url"]
        assert str(raw["week"]) in source["G23"]
    summary = {"status": "passed", "teams": len(teams), "actualMatchups": len(raw["matches"]), "rationalMatrixChecks": checked, "preservedFormulas": formula_count, "preservedNativeFeatures": True, "rawInputsAndCachedOutputsVerified": True}
    Path(args.report).parent.mkdir(parents=True, exist_ok=True)
    Path(args.report).write_text(json.dumps(summary, ensure_ascii=False, indent=2))
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
