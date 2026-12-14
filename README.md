# VCE Student Honour Roll

A free, searchable archive of VCE high achievers (study scores of 40+), built entirely from data the
[VCAA](https://www.vcaa.vic.edu.au/) publishes. Newspaper honour rolls are now paywalled; this one isn't.

## Features

- **Students** – search by name (either order), filter by school, subject and minimum score, sort by most 40+ scores, CSV export.
- **Student pages** – every 40+ score with the student's rank in each subject, plus the same name in other years (e.g. Year 11s with a Unit 3/4 study).
- **Schools** – sortable table of 40+ scores, students, 50s and average, alongside the VCAA's median study score and % of scores 40+. Each school page lists its students, a per-subject breakdown and four years of school results.
- **Subjects** – score distribution and full list for each subject, including how many students at each score did not consent to publication.
- **Perfect 50s** – every published 50, and students with more than one.
- **School rankings** – every VCE provider ranked by median study score (or any other column) for 2023–2026.

## Data

| File | Source |
| --- | --- |
| `data/raw/YYYY-by-student.xlsx`, `YYYY-by-study.xlsx` | "VCE high achieving students" lists on the VCAA's *Celebrating the class of YYYY* news posts (2025, 2026) |
| `data/raw/YYYY-sscai.xlsx` | [Senior Secondary Completion and Achievement Information](https://www.vcaa.vic.edu.au/administration/school-administration/performance-senior-secondary/senior-secondary-completion-and-achievement-information) (2023–2026) |

Exact URLs are in `data/sources.json`. Older honour rolls were only ever published by newspapers, so they aren't on the VCAA site.

### Adding a new year

1. Add the year's two high-achiever XLSX URLs (and the SSCAI URL) to `data/sources.json`.
2. `pip install openpyxl && python3 scripts/build_data.py --download`
3. Commit `data/raw` and `public/data`.

## Development

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/
```

Pushing to `main` deploys to GitHub Pages (enable *Settings → Pages → Source: GitHub Actions*).
