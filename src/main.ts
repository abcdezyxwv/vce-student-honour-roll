import "./styles.css";
import { type Entry, type SscaiRow, type Year, loadIndex, loadSscai, loadYear, matches, normalise } from "./data";

const app = document.getElementById("app")!;
const nav = document.getElementById("nav")!;
const PAGE = 100;

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fmt = (n: number) => n.toLocaleString("en-AU");
const val = (v: number | null, suffix = "") => (v == null ? '<span class="muted">–</span>' : `${v}${suffix}`);

function nameHtml(name: string) {
  const words = name.split(" ");
  let i = 0;
  while (i < words.length && words[i] === words[i].toUpperCase() && /[A-Z]/.test(words[i])) i++;
  return `<span class="surname">${esc(words.slice(0, i).join(" "))}</span> ${esc(words.slice(i).join(" "))}`;
}

const scoreBadge = (s: number) => `<span class="score s${s >= 50 ? 50 : s >= 45 ? 45 : 40}">${s}</span>`;

interface Route {
  parts: string[];
  params: URLSearchParams;
}

function parseRoute(): Route {
  const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
  return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), params: new URLSearchParams(query) };
}

function setQuery(params: Record<string, string>) {
  const { parts } = parseRoute();
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== ""));
  const s = q.toString();
  history.replaceState(null, "", `#/${parts.join("/")}${s ? "?" + s : ""}`);
}

let years: number[] = [];

function renderNav(year: number | null, active: string) {
  const y = year ?? years[0];
  const link = (href: string, label: string, key: string) =>
    `<a href="${href}" class="${active === key ? "active" : ""}">${label}</a>`;
  const yearSel = year
    ? `<select id="year-select" aria-label="Year">${years
        .map((v) => `<option value="${v}" ${v === year ? "selected" : ""}>${v}</option>`)
        .join("")}</select>`
    : "";
  nav.innerHTML = [
    link(`#/${y}/students`, "Students", "students"),
    link(`#/${y}/schools`, "Schools", "schools"),
    link(`#/${y}/subjects`, "Subjects", "subjects"),
    link(`#/${y}/perfect`, "Perfect 50s", "perfect"),
    link(`#/rankings/${years[0]}`, "School rankings", "rankings"),
    yearSel,
  ].join("");
  document.getElementById("year-select")?.addEventListener("change", (e) => {
    const { parts } = parseRoute();
    const v = (e.target as HTMLSelectElement).value;
    const page = parts[1] && ["students", "schools", "subjects", "perfect"].includes(parts[1]) ? `/${parts[1]}` : "";
    location.hash = `#/${v}${page}`;
  });
}

function studentLink(y: Year, i: number) {
  return `<a href="#/${y.raw.year}/student/${i}">${nameHtml(y.raw.students[i][0])}</a>`;
}
function schoolLink(y: Year, i: number) {
  return i < 0 ? '<span class="muted">–</span>' : `<a href="#/${y.raw.year}/school/${i}">${esc(y.raw.schools[i])}</a>`;
}
function studyLink(y: Year, i: number) {
  return `<a href="#/${y.raw.year}/subject/${i}">${esc(y.raw.studies[i])}</a>`;
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function entriesCsv(y: Year, list: Entry[]) {
  return [
    ["Student", "School", "Subject", "Study score"],
    ...list.map((e) => [y.raw.students[e.student][0], y.raw.schools[e.school] ?? "", y.raw.studies[e.study], e.score]),
  ];
}

function pagedTable(container: HTMLElement, head: string, rows: string[], empty = "No results.") {
  let shown = PAGE;
  const draw = () => {
    container.innerHTML = rows.length
      ? `<div class="table-wrap"><table><thead>${head}</thead><tbody>${rows.slice(0, shown).join("")}</tbody></table></div>
         ${shown < rows.length ? `<button class="more">Show more (${fmt(rows.length - shown)} remaining)</button>` : ""}`
      : `<p class="muted">${empty}</p>`;
    container.querySelector(".more")?.addEventListener("click", () => {
      shown += PAGE * 5;
      draw();
    });
  };
  draw();
}

// ---------- Pages ----------

function studentStats(y: Year) {
  return y.byStudent
    .map((l, i) => ({ i, n: l.length, sum: l.reduce((a, e) => a + e.score, 0), fifties: l.filter((e) => e.score === 50).length }))
    .sort((a, b) => b.n - a.n || b.sum - a.sum);
}

function schoolStats(y: Year) {
  return y.bySchool.map((l, i) => ({
    i,
    scores: l.length,
    students: new Set(l.map((e) => e.student)).size,
    fifties: l.filter((e) => e.score === 50).length,
    avg: l.length ? l.reduce((a, e) => a + e.score, 0) / l.length : 0,
  }));
}

async function home(year: number) {
  const y = await loadYear(year);
  const withheld = Object.values(y.raw.withheld).reduce((a, m) => a + Object.values(m).reduce((b, c) => b + c, 0), 0);
  const fifties = y.entries.filter((e) => e.score === 50).length;
  const top = studentStats(y).slice(0, 10);
  const schools = schoolStats(y).sort((a, b) => b.scores - a.scores).slice(0, 10);
  app.innerHTML = `
    <section class="hero">
      <h1>${year} VCE Honour Roll</h1>
      <p class="lead">Every published VCE study score of 40 or more in ${year}, searchable by student, school and subject.</p>
      <form id="home-search" class="search-row">
        <input id="q" type="search" placeholder="Search a student, school or subject…" autocomplete="off" autofocus />
        <button type="submit">Search</button>
      </form>
      <div id="quick" class="quick"></div>
    </section>
    <section class="stats">
      <div class="stat"><b>${fmt(y.raw.students.length)}</b><span>students</span></div>
      <div class="stat"><b>${fmt(y.entries.length)}</b><span>study scores of 40+</span></div>
      <div class="stat"><b>${fmt(fifties)}</b><span>perfect 50s published</span></div>
      <div class="stat"><b>${fmt(y.raw.schools.length)}</b><span>schools</span></div>
    </section>
    <p class="muted small">A further ${fmt(withheld)} scores of 40+ belong to students who did not consent to publication.</p>
    <div class="grid2">
      <section class="card">
        <h2>Most study scores of 40+</h2>
        <table><thead><tr><th>Student</th><th>School</th><th class="num">40+</th></tr></thead><tbody>
        ${top.map((s) => `<tr><td>${studentLink(y, s.i)}</td><td>${schoolLink(y, y.schoolOf[s.i])}</td><td class="num">${s.n}</td></tr>`).join("")}
        </tbody></table>
        <a class="see-all" href="#/${year}/students?sort=count">All students →</a>
      </section>
      <section class="card">
        <h2>Schools with the most 40+ scores</h2>
        <table><thead><tr><th>School</th><th class="num">40+</th><th class="num">50s</th></tr></thead><tbody>
        ${schools.map((s) => `<tr><td>${schoolLink(y, s.i)}</td><td class="num">${s.scores}</td><td class="num">${s.fifties}</td></tr>`).join("")}
        </tbody></table>
        <a class="see-all" href="#/${year}/schools">All schools →</a>
      </section>
    </div>`;
  const q = app.querySelector<HTMLInputElement>("#q")!;
  const quick = app.querySelector<HTMLElement>("#quick")!;
  q.addEventListener("input", () => {
    const text = q.value.trim();
    if (!text) return void (quick.innerHTML = "");
    const students = y.searchKeys.flatMap((k, i) => (matches(k, text) ? [i] : [])).slice(0, 8);
    const schools = y.raw.schools.flatMap((s, i) => (matches(normalise(s), text) ? [i] : [])).slice(0, 5);
    const studies = y.raw.studies.flatMap((s, i) => (matches(normalise(s), text) ? [i] : [])).slice(0, 5);
    const group = (title: string, items: string[]) =>
      items.length ? `<div><h3>${title}</h3><ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul></div>` : "";
    quick.innerHTML =
      group("Students", students.map((i) => `${studentLink(y, i)} <span class="muted small">${esc(y.raw.schools[y.schoolOf[i]] ?? "")}</span>`)) +
        group("Schools", schools.map((i) => schoolLink(y, i))) +
        group("Subjects", studies.map((i) => studyLink(y, i))) || '<p class="muted">No matches.</p>';
  });
  app.querySelector("#home-search")!.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = q.value.trim();
    const anyStudent = y.searchKeys.some((k) => matches(k, text));
    const find = (list: string[]) => (anyStudent ? [] : list.flatMap((s, i) => (matches(normalise(s), text) ? [i] : [])));
    const schools = find(y.raw.schools);
    const studies = find(y.raw.studies);
    const enc = encodeURIComponent(text);
    location.hash =
      schools.length === 1 ? `#/${year}/school/${schools[0]}`
      : schools.length > 1 ? `#/${year}/schools?q=${enc}`
      : studies.length === 1 ? `#/${year}/subject/${studies[0]}`
      : studies.length > 1 ? `#/${year}/subjects?q=${enc}`
      : `#/${year}/students?q=${enc}`;
  });
}

async function students(year: number, params: URLSearchParams) {
  const y = await loadYear(year);
  const opt = (list: string[], sel: string) =>
    list
      .map((s, i) => [s, i] as const)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([s, i]) => `<option value="${i}" ${String(i) === sel ? "selected" : ""}>${esc(s)}</option>`)
      .join("");
  const p = Object.fromEntries(["q", "school", "study", "min", "sort"].map((k) => [k, params.get(k) ?? ""]));
  app.innerHTML = `
    <h1>${year} honour roll</h1>
    <form class="filters" id="filters">
      <input name="q" type="search" placeholder="Student name" value="${esc(p.q)}" autocomplete="off" />
      <select name="school"><option value="">All schools</option>${opt(y.raw.schools, p.school)}</select>
      <select name="study"><option value="">All subjects</option>${opt(y.raw.studies, p.study)}</select>
      <select name="min">${[40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50]
        .map((s) => `<option value="${s === 40 ? "" : s}" ${String(s) === p.min ? "selected" : ""}>${s === 50 ? "50 only" : `${s}+`}</option>`)
        .join("")}</select>
      <select name="sort">
        <option value="">Group by student (A–Z)</option>
        <option value="count" ${p.sort === "count" ? "selected" : ""}>Most 40+ scores</option>
        <option value="score" ${p.sort === "score" ? "selected" : ""}>List every score (highest first)</option>
      </select>
      <button type="button" id="csv" class="secondary">Download CSV</button>
    </form>
    <p class="muted small" id="count"></p>
    <div id="results"></div>`;
  const form = app.querySelector<HTMLFormElement>("#filters")!;
  const results = app.querySelector<HTMLElement>("#results")!;
  let current: Entry[] = [];
  const update = () => {
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setQuery(f);
    const school = f.school === "" ? -1 : Number(f.school);
    const study = f.study === "" ? -1 : Number(f.study);
    const min = Number(f.min || 40);
    const studentOk = y.searchKeys.map((k) => matches(k, f.q));
    current = y.entries.filter(
      (e) => studentOk[e.student] && (school < 0 || e.school === school) && (study < 0 || e.study === study) && e.score >= min,
    );
    if (f.sort === "score") {
      app.querySelector("#count")!.textContent = `${fmt(current.length)} study scores`;
      pagedTable(
        results,
        "<tr><th>Student</th><th>School</th><th>Subject</th><th class='num'>Score</th></tr>",
        current.map(
          (e) => `<tr><td>${studentLink(y, e.student)}</td><td>${schoolLink(y, e.school)}</td><td>${studyLink(y, e.study)}</td><td class="num">${scoreBadge(e.score)}</td></tr>`,
        ),
      );
      return;
    }
    const grouped = new Map<number, Entry[]>();
    for (const e of current) grouped.set(e.student, [...(grouped.get(e.student) ?? []), e]);
    let ids = [...grouped.keys()];
    if (f.sort === "count") {
      const sum = (i: number) => grouped.get(i)!.reduce((a, e) => a + e.score, 0);
      ids.sort((a, b) => grouped.get(b)!.length - grouped.get(a)!.length || sum(b) - sum(a));
    } else ids.sort((a, b) => a - b);
    app.querySelector("#count")!.textContent = `${fmt(ids.length)} students · ${fmt(current.length)} study scores`;
    pagedTable(
      results,
      "<tr><th>Student</th><th>School</th><th>Study scores</th></tr>",
      ids.map((i) => {
        const list = study >= 0 || min > 40 || school >= 0 ? grouped.get(i)! : y.byStudent[i];
        const sch = list === y.byStudent[i] ? y.schoolOf[i] : list[0].school;
        return `<tr><td class="name">${studentLink(y, i)}</td><td>${schoolLink(y, sch)}</td><td><div class="chips">${list
          .map((e) => `<span class="chip">${esc(y.raw.studies[e.study])} ${scoreBadge(e.score)}</span>`)
          .join("")}</div></td></tr>`;
      }),
    );
  };
  let timer = 0;
  form.addEventListener("input", () => {
    clearTimeout(timer);
    timer = window.setTimeout(update, 120);
  });
  form.addEventListener("submit", (e) => e.preventDefault());
  app.querySelector("#csv")!.addEventListener("click", () => downloadCsv(`vce-honour-roll-${year}.csv`, entriesCsv(y, current)));
  update();
}

async function student(year: number, i: number) {
  const y = await loadYear(year);
  const [name] = y.raw.students[i] ?? [];
  if (!name) return notFound();
  const list = y.byStudent[i];
  const schools = [...new Set(list.map((e) => e.school).filter((s) => s >= 0))];
  app.innerHTML = `
    <p class="crumbs"><a href="#/${year}/students">${year} honour roll</a></p>
    <h1>${nameHtml(name)}</h1>
    <p class="lead">${schools.map((s) => schoolLink(y, s)).join(" · ")}</p>
    <div class="table-wrap"><table><thead><tr><th>Subject</th><th>School</th><th class="num">Study score</th><th class="num">Rank in subject</th></tr></thead><tbody>
    ${list
      .map((e) => {
        const all = y.byStudy[e.study];
        const above = all.filter((x) => x.score > e.score).length;
        const withheldAbove = Object.entries(y.raw.withheld[e.study] ?? {})
          .filter(([s]) => Number(s) > e.score)
          .reduce((a, [, n]) => a + n, 0);
        const tied = all.filter((x) => x.score === e.score).length + (y.raw.withheld[e.study]?.[e.score] ?? 0);
        return `<tr><td>${studyLink(y, e.study)}</td><td>${schoolLink(y, e.school)}</td><td class="num">${scoreBadge(e.score)}</td>
          <td class="num">${tied > 1 ? "=" : ""}${above + withheldAbove + 1} <span class="muted small">of ${fmt(all.length + Object.values(y.raw.withheld[e.study] ?? {}).reduce((a, n) => a + n, 0))} with 40+</span></td></tr>`;
      })
      .join("")}
    </tbody></table></div>
    <p class="muted small">Rank counts every published and unpublished score of 40+ in the subject; students on the same score share a rank.</p>
    <div id="other"></div>`;
  const other: string[] = [];
  for (const yr of years.filter((v) => v !== year)) {
    const o = await loadYear(yr);
    o.raw.students.forEach(([n], j) => {
      if (n !== name) return;
      other.push(
        `<li><a href="#/${yr}/student/${j}">${yr}</a>: ${o.byStudent[j]
          .map((e) => `${esc(o.raw.studies[e.study])} ${scoreBadge(e.score)}`)
          .join(", ")} <span class="muted small">${esc(o.raw.schools[o.schoolOf[j]] ?? "")}</span></li>`,
      );
    });
  }
  if (other.length)
    app.querySelector("#other")!.innerHTML = `<section class="card"><h2>Same name in other years</h2><ul class="plain">${other.join("")}</ul></section>`;
}

type SortKey = "name" | "scores" | "students" | "fifties" | "avg" | "median" | "pct40" | "vce";

async function schools(year: number, params: URLSearchParams) {
  const [y, sscai] = await Promise.all([loadYear(year), loadSscai()]);
  const rows = sscai.years[year] ?? [];
  const stats = schoolStats(y).map((s) => ({ ...s, ss: (y.raw.sscai[s.i] >= 0 ? rows[y.raw.sscai[s.i]] : null) as SscaiRow | null }));
  let sort = (params.get("sort") as SortKey) || "scores";
  app.innerHTML = `
    <h1>${year} schools</h1>
    <p class="muted">Schools with at least one published study score of 40+. Median study score and % of scores 40+ come from the VCAA's
    <a href="#/rankings/${year}">Senior Secondary Completion and Achievement Information</a>.</p>
    <div class="filters"><input id="q" type="search" placeholder="Filter schools" value="${esc(params.get("q") ?? "")}" />
    <button type="button" id="csv" class="secondary">Download CSV</button></div>
    <div id="results"></div>`;
  const q = app.querySelector<HTMLInputElement>("#q")!;
  const cols: [SortKey, string, boolean][] = [
    ["name", "School", false],
    ["scores", "40+ scores", true],
    ["students", "Students with 40+", true],
    ["fifties", "50s", true],
    ["avg", "Average 40+ score", true],
    ["median", "Median study score", true],
    ["pct40", "% scores 40+", true],
    ["vce", "VCE students", true],
  ];
  const key = (s: (typeof stats)[number], k: SortKey): number | string =>
    k === "name" ? y.raw.schools[s.i] : k === "median" ? s.ss?.[4] ?? -1 : k === "pct40" ? s.ss?.[5] ?? -1 : k === "vce" ? s.ss?.[3] ?? -1 : s[k];
  let list = stats;
  const draw = () => {
    setQuery({ q: q.value, sort: sort === "scores" ? "" : sort });
    list = stats
      .filter((s) => matches(normalise(y.raw.schools[s.i]), q.value))
      .sort((a, b) => {
        const ka = key(a, sort), kb = key(b, sort);
        return typeof ka === "string" ? ka.localeCompare(kb as string) : (kb as number) - ka || b.scores - a.scores;
      });
    const res = app.querySelector<HTMLElement>("#results")!;
    pagedTable(
      res,
      `<tr><th class="num">#</th>${cols.map(([k, l, n]) => `<th class="${n ? "num" : ""} sortable ${sort === k ? "sorted" : ""}" data-k="${k}">${l}</th>`).join("")}</tr>`,
      list.map(
        (s, r) => `<tr><td class="num rank">${r + 1}</td><td class="name">${schoolLink(y, s.i)}</td><td class="num">${s.scores}</td><td class="num">${s.students}</td>
        <td class="num">${s.fifties}</td><td class="num">${s.avg.toFixed(1)}</td><td class="num">${val(s.ss?.[4] ?? null)}</td>
        <td class="num">${val(s.ss?.[5] ?? null, "%")}</td><td class="num">${val(s.ss?.[3] ?? null)}</td></tr>`,
      ),
    );
    res.onclick = (ev) => {
      const th = (ev.target as HTMLElement).closest<HTMLElement>("th.sortable");
      if (!th) return;
      sort = th.dataset.k as SortKey;
      draw();
    };
  };
  q.addEventListener("input", draw);
  app.querySelector("#csv")!.addEventListener("click", () =>
    downloadCsv(`vce-schools-${year}.csv`, [
      cols.map((c) => c[1]),
      ...list.map((s) => [y.raw.schools[s.i], s.scores, s.students, s.fifties, s.avg.toFixed(1), s.ss?.[4] ?? "", s.ss?.[5] ?? "", s.ss?.[3] ?? ""]),
    ]),
  );
  draw();
}

function sscaiHistory(sscai: Awaited<ReturnType<typeof loadSscai>>, row: SscaiRow) {
  const yrs = Object.keys(sscai.years).sort().reverse();
  const hist = yrs.map((yr) => [yr, sscai.years[yr].find((r) => r[0] === row[0] && r[1] === row[1])] as const).filter(([, r]) => r);
  return `<section class="card"><h2>School results (VCAA SSCAI)</h2>
    <p class="muted small">${esc(row[0])}, ${esc(row[1])}${row[2] ? " · small school (20 or fewer VCE students)" : ""}</p>
    <div class="table-wrap"><table><thead><tr><th>Year</th><th class="num">VCE students</th><th class="num">Median study score</th><th class="num">% scores 40+</th><th class="num">VCE completion</th><th class="num">Applied to VTAC</th></tr></thead><tbody>
    ${hist
      .map(([yr, r]) => `<tr><td><a href="#/rankings/${yr}">${yr}</a></td><td class="num">${val(r![3])}</td><td class="num">${val(r![4])}</td><td class="num">${val(r![5], "%")}</td><td class="num">${val(r![6], "%")}</td><td class="num">${val(r![7], "%")}</td></tr>`)
      .join("")}
    </tbody></table></div></section>`;
}

async function school(year: number, i: number) {
  const [y, sscai] = await Promise.all([loadYear(year), loadSscai()]);
  const name = y.raw.schools[i];
  if (!name) return notFound();
  const list = y.bySchool[i];
  const ss = y.raw.sscai[i] >= 0 ? sscai.years[year]?.[y.raw.sscai[i]] : undefined;
  const ids = [...new Set(list.map((e) => e.student))].sort((a, b) => a - b);
  const bySubject = new Map<number, number>();
  list.forEach((e) => bySubject.set(e.study, (bySubject.get(e.study) ?? 0) + 1));
  const otherYears = (await Promise.all(years.filter((v) => v !== year).map(loadYear)))
    .map((o) => [o, o.raw.schools.indexOf(name)] as const)
    .filter(([, j]) => j >= 0);
  app.innerHTML = `
    <p class="crumbs"><a href="#/${year}/schools">${year} schools</a>
      ${otherYears.map(([o, j]) => ` · <a href="#/${o.raw.year}/school/${j}">${o.raw.year}</a>`).join("")}</p>
    <h1>${esc(name)}</h1>
    <section class="stats">
      <div class="stat"><b>${list.length}</b><span>study scores of 40+</span></div>
      <div class="stat"><b>${ids.length}</b><span>students</span></div>
      <div class="stat"><b>${list.filter((e) => e.score === 50).length}</b><span>perfect 50s</span></div>
      ${ss ? `<div class="stat"><b>${val(ss[4])}</b><span>median study score</span></div>` : ""}
    </section>
    ${ss ? sscaiHistory(sscai, ss) : ""}
    <div class="grid2 wide-left">
      <section><h2>Students</h2><div id="students"></div></section>
      <section><h2>By subject</h2><div class="table-wrap"><table><tbody>
        ${[...bySubject]
          .sort((a, b) => b[1] - a[1] || y.raw.studies[a[0]].localeCompare(y.raw.studies[b[0]]))
          .map(([s, n]) => `<tr><td><a href="#/${year}/students?school=${i}&study=${s}">${esc(y.raw.studies[s])}</a></td><td class="num">${n}</td></tr>`)
          .join("")}
      </tbody></table></div></section>
    </div>
    <p><button type="button" id="csv" class="secondary">Download CSV</button></p>`;
  pagedTable(
    app.querySelector<HTMLElement>("#students")!,
    "<tr><th>Student</th><th>Study scores</th></tr>",
    ids.map(
      (s) => `<tr><td class="name">${studentLink(y, s)}</td><td><div class="chips">${list
        .filter((e) => e.student === s)
        .map((e) => `<span class="chip">${esc(y.raw.studies[e.study])} ${scoreBadge(e.score)}</span>`)
        .join("")}</div></td></tr>`,
    ),
  );
  app.querySelector("#csv")!.addEventListener("click", () => downloadCsv(`${name}-${year}.csv`, entriesCsv(y, list)));
}

async function subjects(year: number, params: URLSearchParams) {
  const y = await loadYear(year);
  const withheld = (s: number) => Object.values(y.raw.withheld[s] ?? {}).reduce((a, n) => a + n, 0);
  const rows = y.raw.studies.map((name, s) => ({ s, name, n: y.byStudy[s].length, w: withheld(s), f: y.byStudy[s].filter((e) => e.score === 50).length + (y.raw.withheld[s]?.[50] ?? 0) }));
  app.innerHTML = `<h1>${year} subjects</h1>
    <div class="filters"><input id="q" type="search" placeholder="Filter subjects" value="${esc(params.get("q") ?? "")}" /></div><div id="results"></div>`;
  const q = app.querySelector<HTMLInputElement>("#q")!;
  const draw = () =>
    pagedTable(
      app.querySelector<HTMLElement>("#results")!,
      "<tr><th>Subject</th><th class='num'>Published 40+</th><th class='num'>Unpublished 40+</th><th class='num'>50s</th></tr>",
      rows
        .filter((r) => matches(normalise(r.name), q.value))
        .map((r) => `<tr><td>${studyLink(y, r.s)}</td><td class="num">${r.n}</td><td class="num">${r.w}</td><td class="num">${r.f}</td></tr>`),
    );
  q.addEventListener("input", draw);
  draw();
}

async function subject(year: number, s: number) {
  const y = await loadYear(year);
  const name = y.raw.studies[s];
  if (name == null) return notFound();
  const list = y.byStudy[s];
  const w = y.raw.withheld[s] ?? {};
  const scores = [...new Set([...list.map((e) => e.score), ...Object.keys(w).map(Number)])].sort((a, b) => b - a);
  app.innerHTML = `
    <p class="crumbs"><a href="#/${year}/subjects">${year} subjects</a></p>
    <h1>${esc(name)}</h1>
    <div class="dist">${scores
      .map((sc) => {
        const n = list.filter((e) => e.score === sc).length + (w[sc] ?? 0);
        return `<a href="#score-${sc}" class="bar"><span>${sc}</span><b>${n}</b></a>`;
      })
      .join("")}</div>
    <div id="lists"></div>
    <p><button type="button" id="csv" class="secondary">Download CSV</button></p>`;
  app.querySelector("#lists")!.innerHTML = scores
    .map((sc) => {
      const at = list.filter((e) => e.score === sc);
      return `<section class="score-group" id="score-${sc}"><h2>${scoreBadge(sc)} <span class="muted small">${at.length + (w[sc] ?? 0)} students</span></h2>
        <table><tbody>${at.map((e) => `<tr><td>${studentLink(y, e.student)}</td><td>${schoolLink(y, e.school)}</td></tr>`).join("")}</tbody></table>
        ${w[sc] ? `<p class="muted small">${w[sc]} student${w[sc] > 1 ? "s" : ""} with a score of ${sc} did not consent to publication.</p>` : ""}</section>`;
    })
    .join("");
  app.querySelectorAll<HTMLAnchorElement>(".bar").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      document.querySelector(a.getAttribute("href")!)?.scrollIntoView({ behavior: "smooth" });
    }),
  );
  app.querySelector("#csv")!.addEventListener("click", () => downloadCsv(`${name}-${year}.csv`, entriesCsv(y, list)));
}

async function perfect(year: number) {
  const y = await loadYear(year);
  const fifties = y.entries.filter((e) => e.score === 50);
  const multi = studentStats(y).filter((s) => s.fifties > 1).sort((a, b) => b.fifties - a.fifties || b.n - a.n);
  const bySubject = y.raw.studies
    .map((name, s) => ({ s, name, list: fifties.filter((e) => e.study === s), w: y.raw.withheld[s]?.[50] ?? 0 }))
    .filter((r) => r.list.length || r.w);
  app.innerHTML = `
    <h1>${year} perfect study scores</h1>
    <p class="lead">${fmt(fifties.length)} published study scores of 50 across ${bySubject.length} subjects.</p>
    ${multi.length ? `<section class="card"><h2>More than one 50</h2><table><tbody>${multi
      .map((m) => `<tr><td>${studentLink(y, m.i)}</td><td>${schoolLink(y, y.schoolOf[m.i])}</td><td class="num">${m.fifties} × 50</td></tr>`)
      .join("")}</tbody></table></section>` : ""}
    ${bySubject
      .map(
        (r) => `<section class="score-group"><h2>${studyLink(y, r.s)}</h2><table><tbody>${r.list
          .map((e) => `<tr><td>${studentLink(y, e.student)}</td><td>${schoolLink(y, e.school)}</td></tr>`)
          .join("")}</tbody></table>${r.w ? `<p class="muted small">Plus ${r.w} unpublished.</p>` : ""}</section>`,
      )
      .join("")}`;
}

async function rankings(year: string, params: URLSearchParams) {
  const sscai = await loadSscai();
  const yrs = Object.keys(sscai.years).sort().reverse();
  if (!sscai.years[year]) return notFound();
  const linked = new Map<string, number>();
  if (years.includes(Number(year))) {
    const y = await loadYear(Number(year));
    y.raw.sscai.forEach((r, i) => r >= 0 && linked.set(String(r), i));
  }
  let sort = params.get("sort") || "median";
  app.innerHTML = `
    <h1>${year} VCE school rankings</h1>
    <p class="muted">From the VCAA's <a href="${esc(sscai.source.page)}" target="_blank" rel="noopener">Senior Secondary Completion and Achievement Information</a>.
    Small schools (20 or fewer VCE students) are hidden by default; schools without a published median are listed last.</p>
    <div class="filters">
      <select id="yr">${yrs.map((v) => `<option ${v === year ? "selected" : ""}>${v}</option>`).join("")}</select>
      <input id="q" type="search" placeholder="Filter by school or suburb" value="${esc(params.get("q") ?? "")}" />
      <label class="check"><input type="checkbox" id="small" ${params.get("small") === "1" ? "checked" : ""} /> Include small schools</label>
      <button type="button" id="csv" class="secondary">Download CSV</button>
    </div>
    <div id="results"></div>`;
  const q = app.querySelector<HTMLInputElement>("#q")!;
  const small = app.querySelector<HTMLInputElement>("#small")!;
  app.querySelector("#yr")!.addEventListener("change", (e) => (location.hash = `#/rankings/${(e.target as HTMLSelectElement).value}`));
  const cols: [string, string, number][] = [
    ["school", "School", 0],
    ["locality", "Locality", 1],
    ["vce", "VCE students", 3],
    ["median", "Median study score", 4],
    ["pct40", "% scores 40+", 5],
    ["completion", "VCE completion", 6],
    ["vtac", "Applied to VTAC", 7],
  ];
  let list: [SscaiRow, number][] = [];
  const draw = () => {
    setQuery({ q: q.value, small: small.checked ? "1" : "", sort: sort === "median" ? "" : sort });
    const col = cols.find((c) => c[0] === sort)![2];
    list = sscai.years[year]
      .map((r, i) => [r, i] as [SscaiRow, number])
      .filter(([r]) => (small.checked || !r[2]) && matches(normalise(`${r[0]} ${r[1]}`), q.value))
      .sort(([a], [b]) => {
        if (col <= 1) return String(a[col]).localeCompare(String(b[col]));
        const d = ((b[col] as number) ?? -1) - ((a[col] as number) ?? -1);
        return d || ((b[5] ?? -1) - (a[5] ?? -1)) || a[0].localeCompare(b[0]);
      });
    const res = app.querySelector<HTMLElement>("#results")!;
    pagedTable(
      res,
      `<tr><th class="num">#</th>${cols.map(([k, l, c]) => `<th class="${c > 1 ? "num" : ""} sortable ${sort === k ? "sorted" : ""}" data-k="${k}">${l}</th>`).join("")}</tr>`,
      list.map(([r, i], n) => {
        const h = linked.get(String(i));
        const nameCell = h != null ? `<a href="#/${year}/school/${h}">${esc(r[0])}</a>` : esc(r[0]);
        return `<tr><td class="num rank">${n + 1}</td><td class="name">${nameCell}${r[2] ? ' <span class="tag">small</span>' : ""}</td><td>${esc(r[1])}</td>
          <td class="num">${val(r[3])}</td><td class="num">${val(r[4])}</td><td class="num">${val(r[5], "%")}</td><td class="num">${val(r[6], "%")}</td><td class="num">${val(r[7], "%")}</td></tr>`;
      }),
    );
    res.onclick = (ev) => {
      const th = (ev.target as HTMLElement).closest<HTMLElement>("th.sortable");
      if (!th) return;
      sort = th.dataset.k!;
      draw();
    };
  };
  q.addEventListener("input", draw);
  small.addEventListener("change", draw);
  app.querySelector("#csv")!.addEventListener("click", () =>
    downloadCsv(`vce-school-rankings-${year}.csv`, [["Rank", ...cols.map((c) => c[1])], ...list.map(([r], n) => [n + 1, ...cols.map((c) => r[c[2]] ?? "")])]),
  );
  draw();
}

async function about() {
  const sscai = await loadSscai();
  const ys = await Promise.all(years.map(loadYear));
  app.innerHTML = `
    <h1>About this archive</h1>
    <p>Since newspaper honour rolls moved behind paywalls, this site republishes the high-achiever lists the
    <a href="https://www.vcaa.vic.edu.au/" target="_blank" rel="noopener">VCAA</a> makes freely available each December:
    every student who achieved a study score of 40 or more and consented to publication.</p>
    <h2>Sources</h2>
    <ul class="plain">
      ${ys
        .map(
          (y) => `<li><b>${y.raw.year} honour roll</b>: <a href="${esc(y.raw.source.page)}" target="_blank" rel="noopener">VCAA announcement</a> ·
          <a href="${esc(y.raw.source.byStudent)}">by student (XLSX)</a> · <a href="${esc(y.raw.source.byStudy)}">by study (XLSX)</a></li>`,
        )
        .join("")}
      <li><b>School results ${Object.keys(sscai.years).sort().join(", ")}</b>:
        <a href="${esc(sscai.source.page)}" target="_blank" rel="noopener">Senior Secondary Completion and Achievement Information</a></li>
    </ul>
    <h2>Notes</h2>
    <ul>
      <li>Students who did not consent to publication are counted (per subject and score) but not named.</li>
      <li>Names and schools appear exactly as the VCAA publishes them. A student who studied a subject through another provider
      (e.g. Victorian School of Languages, Virtual School Victoria) has that score listed under that provider.</li>
      <li>"Same name in other years" matches on name only, so it may link different students who share a name.</li>
      <li>Honour roll schools are matched to the SSCAI by name and suburb; schools that could not be matched confidently show no median.</li>
      <li>The VCAA notes the SSCAI cannot be used to derive state-wide data, and small-school results can be dominated by one or two students.</li>
    </ul>`;
}

function notFound() {
  app.innerHTML = `<h1>Not found</h1><p><a href="#/">Back to the honour roll</a></p>`;
}

async function render() {
  const { parts, params } = parseRoute();
  const latest = years[0];
  try {
    if (parts[0] === "about") return renderNav(null, "about"), await about();
    if (parts[0] === "rankings") return renderNav(null, "rankings"), await rankings(parts[1] ?? String(latest), params);
    const year = parts[0] ? Number(parts[0]) : latest;
    if (!years.includes(year)) return renderNav(null, ""), notFound();
    const [page, id] = [parts[1] ?? "", Number(parts[2])];
    renderNav(year, page.replace(/^(student|school|subject)$/, "$1s"));
    if (page === "") await home(year);
    else if (page === "students") await students(year, params);
    else if (page === "student") await student(year, id);
    else if (page === "schools") await schools(year, params);
    else if (page === "school") await school(year, id);
    else if (page === "subjects") await subjects(year, params);
    else if (page === "subject") await subject(year, id);
    else if (page === "perfect") await perfect(year);
    else notFound();
  } catch (err) {
    app.innerHTML = `<h1>Something went wrong</h1><p class="muted">${esc((err as Error).message)}</p>`;
  }
}

let lastPath = "";
window.addEventListener("hashchange", () => {
  const path = location.hash.split("?")[0];
  const scroll = path !== lastPath;
  lastPath = path;
  render().then(() => scroll && window.scrollTo(0, 0));
});

loadIndex().then((idx) => {
  years = idx.years.sort((a, b) => b - a);
  lastPath = location.hash.split("?")[0];
  render();
});
