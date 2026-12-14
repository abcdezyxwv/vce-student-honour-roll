"""Convert the VCAA XLSX files in data/raw into the JSON used by the site.

Usage: python3 scripts/build_data.py [--download]
"""
import json
import re
import sys
import urllib.request
import warnings
from pathlib import Path

import openpyxl

warnings.filterwarnings("ignore", category=UserWarning, module="openpyxl")

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "public" / "data"
SOURCES = json.loads((ROOT / "data" / "sources.json").read_text())


def download():
    jobs = []
    for year, s in SOURCES["honourRoll"].items():
        jobs += [(s["byStudent"], f"{year}-by-student.xlsx"), (s["byStudy"], f"{year}-by-study.xlsx")]
    for year, url in SOURCES["sscai"].items():
        if year.isdigit():
            jobs.append((url, f"{year}-sscai.xlsx"))
    for url, name in jobs:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req) as r:
            (RAW / name).write_bytes(r.read())
        print("downloaded", name)


def rows(path):
    return list(openpyxl.load_workbook(path, read_only=True).worksheets[0].iter_rows(values_only=True))


def clean(v):
    return re.sub(r"\s+", " ", str(v)).strip() if v is not None else None


WITHHELD = re.compile(r"^(\d+) students? with a score of (\d+) did not consent", re.I)


def parse_by_student(path):
    students, name, school = [], None, None
    for r in rows(path):
        n, sch, study, score = (list(r) + [None] * 4)[:4]
        if study is None or score is None:
            continue
        if n is not None:
            name, school = clean(n), None
            students.append({"name": name, "results": []})
        if sch is not None:
            school = clean(sch)
        students[-1]["results"].append((clean(study), int(score), school))
    return students


def parse_by_study(path):
    studies, withheld, study, score = {}, {}, None, None
    for r in rows(path):
        a, b, c = (list(r) + [None] * 3)[:3]
        if isinstance(a, str) and b is None and c is None:
            study = clean(a)
            studies[study] = []
            continue
        if isinstance(a, (int, float)):
            score = int(a)
        if b is None:
            continue
        m = WITHHELD.match(clean(b))
        if m:
            withheld.setdefault(study, {})[int(m.group(2))] = int(m.group(1))
        else:
            studies[study].append((clean(b), score, clean(c)))
    return studies, withheld


ABBREVIATIONS = [
    (r"\bsc\b", "secondary college"), (r"\bsec\b", "secondary"), (r"\bcoll\b", "college"),
    (r"\bgs\b", "grammar school"), (r"\bschl?\b", "school"), (r"\bgram\b", "grammar"),
    (r"\bst\b", "saint"), (r"\bmt\b", "mount"), (r"\bcath\b", "catholic"), (r"\bchr\b", "christian"),
    (r"\borth\b", "orthodox"), (r"\breg\b", "regional"), (r"\bcomm\b", "community"),
    (r"\b(intl|internatl|int)\b", "international"), (r"&", "and"),
    (r"\b(the|ltd|inc|campus)\b", ""),
]


def norm(s):
    s = re.sub(r"['’.]", "", s.lower())
    s = re.sub(r"[^a-z0-9& ]", " ", s)
    for a, b in ABBREVIATIONS:
        s = re.sub(a, b, s)
    return re.sub(r"\s+", " ", s).strip()


def match_school(name, sscai):
    """Index of the SSCAI row for an honour roll school name, or -1 if there is no unambiguous match."""
    head = name.rsplit(",", 1)[0] if "," in name else name
    full, base = norm(head), norm(re.split(r" - |,", name)[0])
    name_n = norm(name)

    suffix = norm(name.rsplit(",", 1)[1]) if "," in name else ""

    def by_locality(cands, strict=False):
        hit = [i for i in cands if suffix and norm(sscai[i][1]) == suffix]
        hit = hit or [i for i in cands if sscai[i][1] and re.search(rf"\b{norm(sscai[i][1])}\b", name_n)]
        return hit if hit or strict else cands

    for key in (full, base):
        # A name only matched after dropping its campus qualifier must also agree on locality.
        strict = key == base and base != full and bool(suffix)
        cands = by_locality([i for i, r in enumerate(sscai) if norm(r[0]) == key], strict)
        if len(cands) == 1:
            return cands[0]
        if len(cands) > 1:
            return -1
    if " - " in name:
        return -1
    cands = by_locality([i for i, r in enumerate(sscai) if norm(r[0]).startswith(base) or base.startswith(norm(r[0]))])
    return cands[0] if len(cands) == 1 else -1


def sscai_rows(year):
    path = RAW / f"{year}-sscai.xlsx"
    if not path.exists():
        return []
    rs = rows(path)
    hi = next(i for i, r in enumerate(rs) if r[0] == "School")
    return [(clean(r[0]), clean(r[2]) or "") for r in rs[hi + 1:] if r[0]]


def build_year(year):
    students = parse_by_student(RAW / f"{year}-by-student.xlsx")
    studies, withheld = parse_by_study(RAW / f"{year}-by-study.xlsx")

    from collections import Counter
    a = Counter((s["name"], st, sc, sch) for s in students for st, sc, sch in s["results"])
    b = Counter((n, st, sc, sch) for st, lst in studies.items() for n, sc, sch in lst)
    if a != b:
        print(f"  warning: {year} by-student/by-study differ: {sum((a - b).values())} / {sum((b - a).values())}")

    school_names = sorted({r[2] for s in students for r in s["results"] if r[2]})
    study_names = sorted(set(studies) | {r[0] for s in students for r in s["results"]})
    sscai = sscai_rows(year)
    si = {n: i for i, n in enumerate(school_names)}
    ti = {n: i for i, n in enumerate(study_names)}
    data = {
        "year": int(year),
        "schools": school_names,
        "studies": study_names,
        "students": [
            [s["name"], [[ti[st], sc, si[sch] if sch else -1] for st, sc, sch in s["results"]]]
            for s in students
        ],
        "sscai": [match_school(n, sscai) for n in school_names],
        "withheld": {str(ti[k]): v for k, v in withheld.items()},
        "source": SOURCES["honourRoll"][year],
    }
    (OUT / f"{year}.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    n_scores = sum(len(s["results"]) for s in students)
    linked = sum(1 for i in data["sscai"] if i >= 0)
    print(f"  {year}: {len(students)} students, {n_scores} scores, {len(school_names)} schools "
          f"({linked} linked to SSCAI), {len(study_names)} studies")


SSCAI_FIELDS = {
    "small": "Small School",
    "locality": "Locality",
    "vceStudents": "Number of students enrolled in at least one VCE",
    "vtacPct": "Percentage of VCE students applying for tertiary places",
    "completionPct": "Percentage of satisfactory VCE completions",
    "median": "Median VCE study score",
    "pct40": "Percentage of study scores of 40 and over",
}


def num(v):
    if isinstance(v, (int, float)):
        return v
    return None


def build_sscai():
    out = {}
    for path in sorted(RAW.glob("*-sscai.xlsx")):
        year = path.name[:4]
        rs = rows(path)
        hi = next(i for i, r in enumerate(rs) if r[0] == "School")
        header = [clean(h) or "" for h in rs[hi]]
        col = {k: next(i for i, h in enumerate(header) if h.lower().startswith(p.lower())) for k, p in SSCAI_FIELDS.items()}
        schools = []
        for r in rs[hi + 1:]:
            if not r[0]:
                continue
            schools.append([
                clean(r[0]),
                clean(r[col["locality"]]) or "",
                1 if r[col["small"]] else 0,
                num(r[col["vceStudents"]]),
                num(r[col["median"]]),
                num(r[col["pct40"]]),
                num(r[col["completionPct"]]),
                num(r[col["vtacPct"]]),
            ])
        out[year] = schools
        print(f"  sscai {year}: {len(schools)} schools")
    data = {
        "fields": ["school", "locality", "small", "vceStudents", "median", "pct40", "completionPct", "vtacPct"],
        "years": out,
        "source": SOURCES["sscai"],
    }
    (OUT / "sscai.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))


def main():
    if "--download" in sys.argv:
        download()
    OUT.mkdir(parents=True, exist_ok=True)
    years = sorted(SOURCES["honourRoll"], reverse=True)
    for y in years:
        build_year(y)
    build_sscai()
    (OUT / "index.json").write_text(json.dumps({"years": [int(y) for y in years]}))


if __name__ == "__main__":
    main()
