import argparse
import hashlib
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://vote.cec.gov.tw/2026-local"
TAIPEI = timezone(timedelta(hours=8))


def fetch(url: str, evidence: Path | None, filename: str) -> bytes:
    with urlopen(url, timeout=30) as response:
        content = response.read()
    if evidence is not None:
        (evidence / filename).write_bytes(content)
    return content


def integer(value: str) -> int:
    if not re.fullmatch(r"\d+|\d{1,3}(?:,\d{3})+", value):
        raise ValueError(f"無法辨識票數或投票所數 {value!r}")
    return int(value.replace(",", ""))


def read_page(
    url: str, expected_title: str, kind: str, locator: str, evidence: Path | None
) -> tuple[BeautifulSoup, list[dict[str, str]], dict[str, str], str]:
    folder, filename = url.rsplit("/", 2)[1:]
    raw = fetch(url, evidence, f"{folder}-{filename}")
    doc = BeautifulSoup(raw.decode("utf-8-sig"), "html.parser")
    title = doc.select_one("#vote-table-header b")
    clock = doc.select_one("#vote-table-footer")
    if title is None or title.get_text(" ", strip=True) != expected_title or clock is None:
        raise ValueError(f"選區、選舉種類或頁面不符 {url}")
    match = re.search(r"資料(?:更新)?時間[:：]\s*(\d{2}/\d{2}\s+\d{2}:\d{2})", clock.get_text(" ", strip=True))
    if match is None:
        raise ValueError(f"缺少中選會資料時間 {url}")
    updated = datetime.strptime("2026/" + match[1], "%Y/%m/%d %H:%M").replace(tzinfo=TAIPEI)
    headers = [cell.get_text(" ", strip=True) for cell in doc.select("#vote-table-content thead th")]
    rows = [
        dict(zip(headers, (cell.get_text(" ", strip=True) for cell in row.select("td, th")), strict=True))
        for row in doc.select("#vote-table-content tbody tr")
    ]
    source = {
        "title": "中選會：" + expected_title, "url": url, "kind": kind, "locator": locator,
        "sha256": hashlib.sha256(raw).hexdigest(), "checked_at": datetime.now(TAIPEI).isoformat(timespec="seconds"),
    }
    return doc, rows, source, updated.isoformat(timespec="seconds")


def collect(region: str, slug: str, code: str, evidence: Path | None) -> dict:
    township = region == "竹北市"
    municipality = region in {"臺北市", "新北市", "桃園市", "臺中市", "臺南市", "高雄市"}
    office = "市長" if region.endswith("市") else "縣長"
    election = "新竹縣 鄉鎮市長選舉" if township else f"{region} {'直轄市長' if municipality else office}選舉"
    region_code = code + "0" * 12
    candidate_url = f"{BASE}/zh-TW/TD/{code}000100000000.html" if township else f"{BASE}/zh-TW/TC/{region_code}.html"
    summary_url = f"{BASE}/zh-TW/{'SD' if township else 'SC'}/{region_code}.html"
    title = f"{election}{' 竹北市' if township else ''} 候選人得票數"
    doc, rows, candidate_source, vote_time = read_page(
        candidate_url, title, "official_election_data", "表頭已送投票所數／總投票所數及全體候選人逐列得票與註記", evidence
    )
    area = "竹北市" if township else "總計"
    _, summaries, summary_source, summary_time = read_page(
        summary_url, election + " 選舉概況", "official_election_statistics", f"行政區「{area}」列的有效票數", evidence
    )
    counts = re.search(r"已送投票所數/總投票所數[:：]\s*([\d,]+)/([\d,]+)", doc.get_text(" ", strip=True))
    if counts is None:
        raise ValueError(f"{region}無法辨識開票進度")
    reported, total = map(integer, counts.groups())
    candidates = [
        {"ballotNumber": integer(row["號次"]), "name": row["姓名"], "party": row["推薦之政黨"],
         "votes": integer(row["得票數"]), "reportedPercent": float(row["得票率%"])}
        for row in rows
    ]
    [summary] = [row for row in summaries if row["行政區"] == area]
    valid = integer(summary["有效票數"])
    if (not 0 <= reported <= total or total == 0 or not candidates
            or sorted(c["ballotNumber"] for c in candidates) != list(range(1, len(candidates) + 1))
            or len({c["name"] for c in candidates if c["name"]}) != len(candidates)
            or valid + integer(summary["無效票數"]) != integer(summary["投票數"])):
        raise ValueError(f"{region}名單、開票進度或選舉概況不一致")
    result = {
        "id": f"2026-{slug}", "region": region, "office": office,
        "reportedStations": reported, "totalStations": total, "checkedAt": summary_source["checked_at"],
        "countUpdatedAt": vote_time, "summaryUpdatedAt": summary_time, "sources": [candidate_source, summary_source],
    }
    if reported == total and sum(c["votes"] for c in candidates) == valid and valid > 0:
        marks = [row.get("註記") for row in rows]
        if marks.count("◎") > 1:
            raise ValueError(f"{region}有多個首長當選註記")
        if "◎" in marks:
            for candidate, mark in zip(candidates, marks, strict=True):
                if mark in ("◎", "", "＜"):
                    candidate["elected"] = mark == "◎"
        return {**result, "validVotes": valid, "candidates": candidates}
    votes = {c["name"]: c["votes"] for c in candidates}
    if reported and sum(votes.values()) > 0:
        result["interim"] = {"votes": votes, "validVotes": sum(votes.values()), "summaryValidVotes": valid}
    return {**result, "candidates": [{k: c[k] for k in ("name", "party", "ballotNumber")} for c in candidates]}


def check_reopened_counts(previous: list[dict], rows: list[dict]) -> None:
    by_id = {row["id"]: row for row in rows}
    for old in previous:
        current = by_id.get(old["id"])
        if current and "validVotes" in current:
            continue
        interim = current.get("interim") if current else None
        if (not interim or current["reportedStations"] >= current["totalStations"]
                or current["totalStations"] != old["totalStations"]
                or interim["validVotes"] != interim["summaryValidVotes"]
                or {c["name"] for c in old["candidates"]} != set(interim["votes"])
                or any(datetime.fromisoformat(current[key]) <= datetime.fromisoformat(old[key])
                       for key in ("countUpdatedAt", "summaryUpdatedAt"))):
            raise ValueError(f"{old['region']}原為完整結果，缺少兩份較新的相符暫計資料，保留原快照")


def main() -> None:
    parser = argparse.ArgumentParser(description="核對中選會 22 縣市長與竹北市長計票頁，逐場建立選舉結果快照")
    parser.add_argument("--output", type=Path, default=ROOT / "source-data/2026-official-results.json")
    parser.add_argument("--evidence", type=Path, help="另存本次中選會 HTML 原件到新目錄")
    args = parser.parse_args()
    if args.evidence:
        args.evidence.mkdir(parents=True, exist_ok=False)
    tree_url = BASE + "/assets/def/tree-compiled.2026-local.min.json"
    tree = json.loads(fetch(tree_url, args.evidence, "tree.json"))
    codes = {v["zh"]: v["serial"]["c"] for v in tree.values()
             if isinstance(v, dict) and v.get("mapEnabled") and "c" in v.get("serial", {})}
    history = json.loads((ROOT / "source-data/local-history-official.json").read_text("utf-8"))
    regions = {c["geography"]: c["id"].removeprefix("2022-") for c in history["contests"] if c["id"].startswith("2022-")}
    if len(regions) != 22 or codes.keys() != regions.keys():
        raise ValueError("縣市清單與中選會選區不一致")
    regions["竹北市"] = "zhubei"
    codes["竹北市"] = codes["新竹縣"]
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(collect, region, slug, codes[region], args.evidence) for region, slug in regions.items()]
        rows = [f.result() for f in futures]
    complete = [row for row in rows if "validVotes" in row]
    pending = [row for row in rows if "validVotes" not in row]
    if args.output.exists():
        prior = json.loads(args.output.read_text("utf-8"))
        check_reopened_counts(prior["elections"], rows)
    snapshot = {"checkedAt": max(row["checkedAt"] for row in rows), "elections": complete, "pending": pending}
    with NamedTemporaryFile(mode="w", dir=args.output.parent, encoding="utf-8", newline="\n", delete=False) as output:
        json.dump(snapshot, output, ensure_ascii=False, indent=2, allow_nan=False)
        output.write("\n")
    Path(output.name).replace(args.output)
    print(f"{snapshot['checkedAt']} 完成 {len(complete)} 場，待核對 {len(pending)} 場")


if __name__ == "__main__":
    main()
