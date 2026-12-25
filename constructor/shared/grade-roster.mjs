export const groupKey = (name) =>
  name
    .toLocaleUpperCase("ru")
    .replace(/^\s*(?:ГРУППА|ГР\.)\s*/u, "")
    .replace(/[\s.№–—−-]/gu, "");

const nameWord = /^[\p{L}][\p{L}\p{M}'’ʼ-]*\.?$/u;
const initial = /^\p{L}\.$/u;
const patronymic = /(?:вич|вна|ична|оглы|кызы)$/iu;
const normalizeName = (value) =>
  value.normalize("NFC").trim().replace(/\s+/gu, " ");
export const rosterNameKey = (name) =>
  normalizeName(name).toLocaleLowerCase("ru");
export function rosterInitials(name) {
  const parts = normalizeName(name)
    .replace(/(?<=\.)(?=\p{L})/gu, " ")
    .split(" ");
  if (
    parts.length < 2 ||
    parts.length > 4 ||
    !parts.every((part) => nameWord.test(part)) ||
    initial.test(parts[0]) ||
    (parts.length === 4 && !/^(оглы|кызы)$/iu.test(parts[3]))
  )
    return "";
  return (
    parts[0] +
    " " +
    parts
      .slice(1, 3)
      .map((part) => [...part][0].toLocaleUpperCase("ru") + ".")
      .join("")
  );
}

export function hasFullStudentName(name) {
  return (
    !!rosterInitials(name) &&
    normalizeName(name)
      .split(" ")
      .every((word) => !/^\p{L}\.?$/u.test(word) && !word.endsWith("."))
  );
}

export function expandRosterNames(names, fullNames) {
  const candidates = new Map();
  for (const name of fullNames) {
    if (!hasFullStudentName(name)) continue;
    const key = rosterNameKey(rosterInitials(name));
    candidates.set(key, candidates.has(key) ? null : name);
  }
  const counts = new Map();
  for (const name of names) {
    const key = rosterNameKey(rosterInitials(name));
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return names.map((name) => {
    const key = rosterNameKey(rosterInitials(name));
    return !hasFullStudentName(name) && counts.get(key) === 1
      ? candidates.get(key) || name
      : name;
  });
}

// Consume each match once. Two students can have the same surname and initials.
// Never infer marks or move an existing row while appending missing names.
export function rosterAdditions(current, roster) {
  const remaining = [...current];
  const missing = [];
  for (const name of roster) {
    const key = rosterNameKey(name);
    let i = remaining.findIndex(n => rosterNameKey(n) === key);
    const short = rosterNameKey(rosterInitials(name));
    if (i < 0 && short) i = remaining.findIndex(n =>
      (!hasFullStudentName(n) || !hasFullStudentName(name)) && rosterNameKey(rosterInitials(n)) === short);
    if (i < 0) missing.push(name);
    else remaining.splice(i,1);
  }
  if (current.length + missing.length > 200) throw new Error("В списке может быть до 200 студентов.");
  return missing;
}

export function matchSheetRoster(previous, incoming, fullNames) {
  const exact = new Map(previous.map((row) => [rosterNameKey(row.name), row]));
  if (!fullNames)
    return incoming.map(({ name }) => exact.get(rosterNameKey(name)));
  const byInitials = (entries) => {
    const keys = new Map();
    for (const row of entries) {
      const initials = rosterInitials(row.name);
      if (!initials) continue;
      const key = rosterNameKey(initials);
      keys.set(key, keys.has(key) ? null : row);
    }
    return keys;
  };
  const existing = byInitials(previous);
  const added = byInitials(incoming);
  return incoming.map(({ name }) => {
    const direct = exact.get(rosterNameKey(name));
    if (direct || !hasFullStudentName(name)) return direct;
    const key = rosterNameKey(rosterInitials(name));
    const candidate = added.get(key) && existing.get(key);
    return candidate && !hasFullStudentName(candidate.name)
      ? candidate
      : undefined;
  });
}

const ticketHeading =
  /^(?:(?:№|номер)\s*(?:экзаменационного\s+)?(?:билета|варианта)(?:\s*[,/]\s*(?:билета|варианта))?|(?:экзаменационный\s+)?билет|вариант)\s*[:.]?$/iu;
export function parseTicket(cell) {
  const value = normalizeName(cell).replace(/^№\s*/u, "");
  if (!value || /^[-–—]+$/u.test(value)) return "";
  return value.length <= 24 &&
    /\d/u.test(value) &&
    /^[\p{L}\d ./–—-]+$/u.test(value)
    ? value
    : null;
}

export function readTickets(text, expected) {
  if (text.length > 10_000)
    throw Error("Скопируйте одну колонку номеров билетов.");
  const cells = text.replace(/^\uFEFF/u, "").split(/\r\n|[\n\r\t]/u);
  if (ticketHeading.test(cells[0].trim())) cells.shift();
  if (cells.length === expected + 1 && cells.at(-1) === "") cells.pop();
  if (cells.length !== expected)
    throw Error(
      "Строк с билетами: " +
        cells.length +
        ", студентов: " +
        expected +
        ". Вставьте по одной строке на студента.",
    );
  return cells.map((cell, index) => {
    const value = parseTicket(cell);
    if (value === null)
      throw Error("Проверьте номер билета в строке " + (index + 1) + ".");
    return value;
  });
}

function nameChunks(value) {
  const tokens = value.replace(/(\p{L}\.)(?=\p{L})/gu, "$1 ").split(/\s+/u);
  if (tokens.length < 2 || !tokens.every((token) => nameWord.test(token)))
    return [];
  if (tokens.length <= 4 && !initial.test(tokens[0])) {
    if (tokens.length < 4 || /^(оглы|кызы)$/iu.test(tokens[3])) return [value];
  }
  const names = [];
  let buffer = [];
  for (const token of tokens) {
    buffer.push(token);
    if (
      buffer.length >= 3 &&
      (patronymic.test(token) ||
        (initial.test(token) && initial.test(buffer.at(-2))))
    ) {
      names.push(buffer.join(" "));
      buffer = [];
    }
  }
  if (buffer.length === 2 || buffer.length === 3) names.push(buffer.join(" "));
  else if (buffer.length > 3 && buffer.length % 3 === 0) {
    for (let i = 0; i < buffer.length; i += 3)
      names.push(buffer.slice(i, i + 3).join(" "));
  } else if (buffer.length) return [];
  return names;
}

function heading(value) {
  return /^(?:№(?:\s*п.?\s*п.?)?|п\/п|ф\.?\s*и\.?\s*о\.?(?:\s+(?:студента|обучающегося|студентов))?|фамилия(?:[\s,]+имя[\s,]+отчество)?|имя|отчество|оценка|группа|подпись|билет|список\s+(?:группы|студентов)(?:\s.*)?)[:.]?$/iu.test(
    value,
  );
}

export function inspectRoster(text) {
  const input = String(text).replace(/[\u200B-\u200F\uFEFF]/gu, "");
  if (input.length > 45_000)
    throw Error("Список слишком длинный. В ведомости до 200 студентов.");
  const names = [],
    skipped = [];
  let column = null;
  let ticketColumn = -1;
  const tickets = [];
  let pending = [];
  function add(name, ticket) {
    if (name.length <= 160 && names.length < 201) {
      names.push(name);
      tickets.push(ticket);
    } else skipped.push(name);
  }
  function flush() {
    if (!pending.length) return;
    const value = pending.join(" ");
    const chunks = nameChunks(value);
    if (chunks.length) chunks.forEach((name) => add(name));
    else skipped.push(value);
    pending = [];
  }
  for (const line of input.split(/[\r\n\u2028\u2029]+/u)) {
    const row = line.trim();
    if (!row) continue;
    const cells = line.split(/[\t|;]/u).map(normalizeName);
    const surname = cells.findIndex((cell) => /^фамилия$/iu.test(cell));
    const first = cells.findIndex((cell) => /^имя$/iu.test(cell));
    const patron = cells.findIndex((cell) => /^отчество$/iu.test(cell));
    const full = cells.findIndex((cell) =>
      /^ф\.?\s*и\.?\s*о\.?(?:\s|$)|^фамилия[\s,]+имя/iu.test(cell),
    );
    if (full >= 0 || (surname >= 0 && first >= 0)) {
      flush();
      column =
        full >= 0 ? [full] : [surname, first, ...(patron < 0 ? [] : [patron])];
      ticketColumn = cells.findIndex((cell) => ticketHeading.test(cell));
      continue;
    }
    if (column && cells.length > Math.max(...column) && cells.length > 1) {
      flush();
      const value = column
        .map((i) => cells[i])
        .filter(Boolean)
        .join(" ");
      const chunks = nameChunks(value);
      if (value && chunks.length === 1) add(chunks[0], cells[ticketColumn]);
      else if (value && chunks.length && ticketColumn < 0)
        chunks.forEach((name) => add(name));
      else if (value) skipped.push(value);
      continue;
    }
    if (cells.length >= 3) {
      const firstText = cells.findIndex(
        (cell) => !/^(?:\d+[.)]?)?$/u.test(cell),
      );
      const possible = cells.slice(firstText, firstText + 3);
      if (
        firstText >= 0 &&
        possible.length === 3 &&
        possible.every((cell) => nameWord.test(cell))
      ) {
        flush();
        add(possible.join(" "));
        for (const cell of cells.slice(firstText + 3))
          if (cell && !/^(?:[2345]|[-–—])$/u.test(cell)) skipped.push(cell);
        continue;
      }
    }
    const parts = row
      .replace(/(^|[\s;|])(?:№\s*)?\d+[.)]\s*/gu, "$1\n")
      .replace(/^\s*(?:[•●‣▪*–—-]\s+|\d+\s+)/u, "")
      .split(/[,;|\t\n]|\s{2,}/u);
    for (const raw of parts) {
      const part = normalizeName(raw.replace(/^\s*(?:[•●‣▪*–—-]\s+)/u, ""));
      if (!part || /^\d+[.)]?$|^[-–—]+$/u.test(part) || heading(part)) continue;
      if (nameWord.test(part)) {
        pending.push(part);
        if (
          pending.length >= 3 &&
          (patronymic.test(part) ||
            (initial.test(part) && initial.test(pending.at(-2))))
        )
          flush();
        continue;
      }
      flush();
      const chunks = nameChunks(part);
      if (chunks.length) chunks.forEach((name) => add(name));
      else skipped.push(part);
    }
  }
  flush();
  if (names.length > 200) throw Error("В ведомости до 200 студентов.");
  const used = new Set(),
    duplicates = new Set();
  for (const name of names) {
    const key = rosterNameKey(name);
    if (used.has(key)) duplicates.add(key);
    used.add(key);
  }
  return {
    names,
    skipped,
    duplicates: [...duplicates],
    ...(tickets.some((value) => value !== undefined) ? { tickets } : {}),
  };
}

/** Move a row intact. Names may be incomplete or repeated during editing.
 * @template T
 * @param {T[]} rows
 * @param {number} from
 * @param {number} to
 */
export function moveRow(rows, from, to) {
  if (from === to || ![from, to].every(i => Number.isInteger(i) && i >= 0 && i < rows.length))
    return rows;
  const next = rows.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function readRoster(text) {
  const { names, skipped, duplicates } = inspectRoster(text);
  if (!names.length || skipped.length) throw Error("Проверьте ФИО в списке.");
  if (duplicates.length)
    throw Error("В списке есть одинаковые ФИО. Уточните их перед добавлением.");
  return names;
}
