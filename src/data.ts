export type Result = [study: number, score: number, school: number];

export interface YearData {
  year: number;
  schools: string[];
  studies: string[];
  students: [name: string, results: Result[]][];
  sscai: number[];
  withheld: Record<string, Record<string, number>>;
  source: { page: string; byStudent: string; byStudy: string };
}

export type SscaiRow = [
  school: string,
  locality: string,
  small: number,
  vceStudents: number | null,
  median: number | null,
  pct40: number | null,
  completionPct: number | null,
  vtacPct: number | null,
];

export interface SscaiData {
  years: Record<string, SscaiRow[]>;
  source: Record<string, string>;
}

export interface Entry {
  student: number;
  study: number;
  score: number;
  school: number;
}

export interface Year {
  raw: YearData;
  entries: Entry[];
  byStudent: Entry[][];
  bySchool: Entry[][];
  byStudy: Entry[][];
  searchKeys: string[];
  schoolOf: number[];
}

const BASE = import.meta.env.BASE_URL;
const cache = new Map<string, Promise<unknown>>();

function fetchJson<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(`${BASE}data/${path}`).then((r) => {
        if (!r.ok) throw new Error(`Failed to load ${path}`);
        return r.json();
      }),
    );
  }
  return cache.get(path) as Promise<T>;
}

export const normalise = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function matches(key: string, query: string): boolean {
  const q = normalise(query).split(" ").filter(Boolean);
  if (!q.length) return true;
  const words = key.split(" ");
  return q.every((t) => words.some((w) => w.startsWith(t)));
}

export const loadIndex = () => fetchJson<{ years: number[] }>("index.json");
export const loadSscai = () => fetchJson<SscaiData>("sscai.json");

const years = new Map<number, Promise<Year>>();

export function loadYear(year: number): Promise<Year> {
  if (!years.has(year)) {
    years.set(
      year,
      fetchJson<YearData>(`${year}.json`).then((raw) => {
        const entries: Entry[] = [];
        const byStudent: Entry[][] = [];
        const bySchool: Entry[][] = raw.schools.map(() => []);
        const byStudy: Entry[][] = raw.studies.map(() => []);
        raw.students.forEach(([, results], student) => {
          byStudent.push([]);
          for (const [study, score, school] of results) {
            const e = { student, study, score, school };
            entries.push(e);
            byStudent[student].push(e);
            if (school >= 0) bySchool[school].push(e);
            byStudy[study].push(e);
          }
        });
        const order = (a: Entry, b: Entry) =>
          b.score - a.score || raw.students[a.student][0].localeCompare(raw.students[b.student][0]);
        entries.sort(order);
        bySchool.forEach((l) => l.sort(order));
        byStudy.forEach((l) => l.sort(order));
        byStudent.forEach((l) => l.sort((a, b) => b.score - a.score));
        return {
          raw,
          entries,
          byStudent,
          bySchool,
          byStudy,
          searchKeys: raw.students.map(([name]) => normalise(name)),
          schoolOf: byStudent.map((l) => l.find((e) => e.school >= 0)?.school ?? -1),
        };
      }),
    );
  }
  return years.get(year)!;
}
