import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const libraryFile = fileURLToPath(
  new URL("../../../college/library.sqlite", import.meta.url),
);
const normalize = (s) =>
  s
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/([а-я])-\s+([а-я])/g, "$1$2");
const common =
  /^(как|когда|кому|положен[аыо]?|где|како.*|каки.*|кака.*|что|кто|при|для|это|там|наш.*|колледж.*|гктс|про|если|расскаж.*|подскаж.*|объясн.*|могу|можно|может|сайт.*|нужн.*|долж.*|локальн.*|акт[ыуеа]?|документ.*|найд.*|покаж.*|откро.*|вышл.*|ответ.*|согласно|указан.*|тако.*|предусмотрен.*|есть|сказан.*|требовани.*|сколько|либо|или|мне|меня|него|этом|этой|они|его|текст.*|ссылк.*|дайте|пожалуйста|помоги.*|сдела.*|положени.*|правила.*|порядок|порядка|порядке)$/;
export function terms(query) {
  const s = normalize(query);
  const words = (s.match(/[а-яa-z0-9]{3,}/g) || []).filter(
    (t) => !common.test(t),
  );
  if (/промежуточн.*аттестаци|текущ.*контрол|(?<![а-я])па(?![а-я])/.test(s))
    words.push("текущ", "контрол");
  if (/пересда|долг|задолж|пересдат/.test(s)) words.push("ликвидац", "задолж");
  if (
    /начал.*(пар|занят)|расписан|длится|длительность|продолжительность.*пар|перемен|звонк/.test(
      s,
    )
  )
    words.push("режим", "занят");
  if (/пропуск|опоздан|дисциплин.*взыск/.test(s))
    words.push("внутрен", "распоряд");
  if (/журнал/.test(s) && !s.includes("практик")) words.push("учет", "занят");
  if (/экзамен|зачет/.test(s) && !s.includes("демонстр")) words.push("контрол");
  if (/стипен/.test(s)) words.push("стипен");
  if (/поступ|абитуриент/.test(s)) words.push("прием");
  if (/методич.*комисс|циклов.*комисс/.test(s)) words.push("пцк");
  const stop =
    /^(студент|студен|преподавател|обучающ|котор|основан|групп|учебн|ученик|разреш|важн|нельзя|обязан|педагог|получ|оформ|времен|срок|провед|провод)/;
  return [
    ...new Set(
      words
        .sort((a, b) => Number(stop.test(a)) - Number(stop.test(b)))
        .map((w) =>
          w.length <= 4
            ? w
            : w.slice(0, Math.min(8, Math.max(4, w.length - 2))),
        ),
    ),
  ].slice(0, 13);
}
export function createLibrary(db) {
  db.exec(
    "CREATE TABLE docs (id TEXT PRIMARY KEY,title TEXT NOT NULL,path TEXT NOT NULL,priority INTEGER); CREATE VIRTUAL TABLE passages USING fts5(text,doc UNINDEXED,page UNINDEXED,scan UNINDEXED, tokenize='unicode61');",
  );
}
export function searchCollege({ query, prior = [] }, file = libraryFile) {
  if (!existsSync(file)) return null;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const words = terms(query);
    const docs = db.prepare("SELECT * FROM docs").all();
    const ranked = docs
      .map((d) => {
        const title = normalize(d.title);
        const matches = words.filter((w) => title.includes(w));
        const follow = prior.slice(0, 3).includes(d.id);
        const score = matches.reduce(
          (n, w) =>
            n +
            (/^(практик|прием|режим|стипен|аттеста|контрол|распоряд|задолж|перевод|журна|устав)/.test(
              w,
            )
              ? 6
              : 2),
          0,
        );
        return {
          ...d,
          score: score * (d.priority ? 1.7 : 1) + (follow ? 7 : 0),
          follow,
        };
      })
      .sort((a, b) => b.score - a.score || b.priority - a.priority);
    const expr = words.map((w) => '"' + w + '"*').join(" OR ");
    const rows = expr
      ? db
          .prepare(
            "SELECT text,doc,page,scan,rank FROM passages WHERE passages MATCH ? ORDER BY rank LIMIT 90",
          )
          .all(expr)
      : [];
    const specific = db.prepare(
      "SELECT text,doc,page,scan,rank FROM passages WHERE passages MATCH ? AND doc=? ORDER BY rank LIMIT 4",
    );
    const first = db.prepare(
      "SELECT text,doc,page,scan,0 AS rank FROM passages WHERE doc=? ORDER BY page LIMIT 4",
    );
    const matches = ranked
      .filter((r) => r.score > 0 && r.score >= ranked[0].score * 0.38)
      .slice(0, 4);
    if (matches.length && matches[0].score >= 9)
      rows.splice(
        0,
        rows.length,
        ...rows.filter((r) => matches.some((d) => r.doc === d.id)),
      );
    for (const doc of matches) {
      const picked = expr ? specific.all(expr, doc.id) : [];
      rows.push(...(picked.length ? picked : first.all(doc.id)));
    }
    const byId = new Map(ranked.map((d) => [d.id, d]));
    const selections = new Map();
    for (const row of rows) {
      const doc = byId.get(row.doc);
      if (!doc) continue;
      const text = normalize(row.text);
      const hits = words.filter((w) => text.includes(w)).length;
      if (!doc.score && hits < Math.min(2, words.length)) continue;
      const key = row.doc + ":" + row.page;
      const score =
        doc.score +
        (doc.priority ? 1.6 : 0) +
        hits * 2 +
        Math.min(10, -row.rank / 4) +
        (row.page > 1 ? 0.3 : 0);
      if ((selections.get(key)?.score ?? 0) < score)
        selections.set(key, { ...row, score, doc });
    }
    const found = new Map();
    const link = (d) => "https://gorlkts.gosuslugi.ru" + d.path;
    for (const row of [...selections.values()].sort(
      (a, b) => b.score - a.score,
    )) {
      const { doc, text, page, scan } = row;
      if (!found.has(doc.id) && found.size >= 3) continue;
      if (!found.has(doc.id))
        found.set(doc.id, {
          id: doc.id,
          title: doc.title,
          kind: "official",
          url: link(doc),
          excerpts: [],
        });
      const { excerpts } = found.get(doc.id);
      if (excerpts.length >= (found.size === 1 ? 4 : 2)) continue;
      const pdf = /\.pdf$/i.test(doc.path);
      excerpts.push({
        text,
        locator: pdf
          ? "стр. " + page + (scan ? " · распознано со скана" : "")
          : "фрагмент " + page,
        url: link(doc) + (pdf ? "#page=" + page : ""),
      });
    }
    for (const doc of matches) {
      if (found.size >= 3) break;
      if (!found.has(doc.id))
        found.set(doc.id, {
          id: doc.id,
          title: doc.title,
          kind: "official",
          url: link(doc),
          excerpts: [],
        });
    }
    return { sources: [...found.values()], total: docs.length };
  } finally {
    db.close();
  }
}
