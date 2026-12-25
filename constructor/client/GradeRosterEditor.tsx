import { useState } from "react";
import { StudentPosition } from "./StudentPosition";
import { Plus, Trash2 } from "lucide-react";
import { api } from "./api";
import { Button, IconButton, Input, Modal, Select, Textarea } from "./ui";
import { hasFullStudentName, rosterInitials } from "../shared/grade-roster.mjs";

export type GradeRoster = {
  group: string;
  names: string[];
  revision: number | null;
};
export type RosterSummary = { group: string; count: number };
type RosterScope = "college" | "personal";
const rosterApi = "/grade-sheets/rosters";
export const rosterPath = (group: string, scope?: RosterScope, fullNames = false) =>
  rosterApi +
  "/group?group=" +
  encodeURIComponent(group.trim()) +
  (scope ? "&scope=" + scope : "") +
  (fullNames ? "&format=full" : "");

export default function GradeRosterEditor({
  group,
  groups,
  canManageCollege,
  onClose,
  onSaved,
}: {
  group: string;
  canManageCollege: boolean;
  groups: string[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [scope, setScope] = useState<RosterScope>(
    canManageCollege ? "college" : "personal",
  );
  const [selected, setSelected] = useState(group);
  const [saved, setSaved] = useState<GradeRoster | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [addition, setAddition] = useState("");
  const [file, setFile] = useState<File>();
  const [pasted, setPasted] = useState("");
  const [pasteMode, setPasteMode] = useState(false);
  const [fullImport, setFullImport] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const dirty = !!saved && names !== saved.names;
  const differentGroup = !!saved && selected.trim() !== saved.group;

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function load(record: GradeRoster) {
    setSaved(record);
    setNames(record.names);
    setSelected(record.group);
    setAddition("");
  }

  return (
    <Modal
      title="Списки групп"
      onClose={() => {
        if (
          !busy &&
          (!dirty || window.confirm("Закрыть без сохранения состава группы?"))
        )
          onClose();
      }}
    >
      <fieldset className="sheets-fields" disabled={busy}>
        {canManageCollege && (
          <Select
            label="Справочник"
            value={scope}
            disabled={dirty}
            options={[
              ["college", "Общие списки колледжа"],
              ["personal", "Мои списки"],
            ]}
            onChange={(next: RosterScope) => {
              setScope(next);
              setPasted("");
              setFile(undefined);
              setPasteMode(false);
              setFullImport(false);
              setSaved(null);
              setNames([]);
              setAddition("");
              setStatus("");
              setError("");
            }}
          />
        )}
        <p className="sheet-help">
          {scope === "college"
            ? "Общие списки подставляются в новые ведомости всех преподавателей."
            : "Личные списки подставляются в ваши ведомости для групп без общего списка."}
        </p>
        <form
          className="sheet-add-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (!selected.trim() || dirty) return;
            void act(async () => load(await api(rosterPath(selected, scope, true))));
          }}
        >
          <Input
            label="Группа для редактирования"
            value={selected}
            onChange={setSelected}
            list="grade-roster-groups"
            maxLength={80}
            autoComplete="off"
          />
          <datalist id="grade-roster-groups">
            {groups.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <Button type="submit" disabled={!selected.trim() || dirty}>
            Открыть список
          </Button>
        </form>
        {saved && (
          <>
            <h3>
              {saved.group} · {names.length} чел.
            </h3>
            <ol className="sheet-roster-list">
              {names.map((name, index) => (
                <li key={index}>
                  <StudentPosition rows={names} index={index} change={setNames} />
                  <input value={name} aria-label={"ФИО в списке группы " + (index+1)} maxLength={160}
                    onChange={e=>setNames(names.map((v,i)=>i===index?e.target.value:v))}/>
                  <IconButton
                    title={"Удалить " + name}
                    onClick={() =>
                      setNames(names.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </li>
              ))}
            </ol>
            <form
              className="sheet-add-row"
              onSubmit={(event) => {
                event.preventDefault();
                const name = hasFullStudentName(addition) ? addition.trim() : rosterInitials(addition);
                if (!name) {
                  setError("Введите фамилию и инициалы, например Иванов И.И.");
                  return;
                }
                if (names.length >= 200) return;
                setNames([...names, name]);
                setAddition("");
                setError("");
                setStatus("");
              }}
            >
              <Input
                label="ФИО или фамилия с инициалами"
                value={addition}
                onChange={setAddition}
                maxLength={160}
                placeholder="Иванов Иван Иванович"
              />
              <Button
                type="submit"
                disabled={!addition.trim() || names.length >= 200}
              >
                <Plus size={16} /> Добавить в группу
              </Button>
            </form>
            <div className="sheets-actions">
              <Button
                disabled={!dirty}
                onClick={() =>
                  act(async () => {
                    load(
                      await api(
                        rosterApi + "/group?format=full&scope=" + scope,
                        { ...saved, names },
                        "PUT",
                      ),
                    );
                    setStatus("Состав группы сохранён");
                    await onSaved();
                  })
                }
              >
                Сохранить состав
              </Button>
              {dirty && (
                <Button kind="secondary" onClick={() => load(saved)}>
                  Отменить правки
                </Button>
              )}
              {differentGroup && dirty && (
                <small>
                  Сохраните состав, прежде чем открыть другую группу.
                </small>
              )}
            </div>
          </>
        )}
        <details className="sheet-import">
          <summary>Загрузить списки групп</summary>
          {scope === "college" && (
            <Select
              label="Какие имена загрузить"
              value={fullImport ? "full" : "short"}
              options={[
                ["short", "Фамилии и инициалы"],
                ["full", "Полные ФИО для протоколов ПМ"],
              ]}
              onChange={(value: string) => setFullImport(value === "full")}
            />
          )}
          <p>
            {fullImport
              ? "Выберите файл JSON с обозначениями групп и полными ФИО. Для сохранённых групп полные ФИО добавятся по совпадению фамилии и инициалов."
              : "Выберите файл JSON с обозначениями групп, фамилиями и инициалами. Уже сохранённые группы пропускаются."}
          </p>
          <Select label="Способ загрузки" value={pasteMode ? "text" : "file"}
            options={[["file","Выбрать файл JSON"],["text","Вставить текст JSON"]]}
            onChange={(mode:string)=>{setFile(undefined); setPasted(""); setPasteMode(mode==="text");}}/>
          {pasteMode ? (
            <Textarea label="Списки групп в формате JSON" value={pasted} onChange={setPasted}
              spellCheck={false} autoComplete="off" rows={4} maxLength={1000000}
              placeholder={'{"groups":[{"group":"Группа","names":["Фамилия Имя Отчество"]}]}'}/>
          ) : <label className="sheet-import-file">
            <span>Файл списков</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => setFile(event.target.files?.[0])}
            />
          </label>}
          <Button
            disabled={(pasteMode ? !pasted.trim() : !file) || dirty}
            onClick={() =>
              act(async () => {
                if ((pasteMode ? new Blob([pasted]).size : file?.size ?? Infinity) > 1_000_000)
                  throw Error("Выберите файл списков размером до 1 МБ.");
                let payload: unknown;
                try {
                  payload = JSON.parse(pasteMode ? pasted : await file!.text());
                } catch {
                  throw Error("Проверьте формат файла JSON.");
                }
                const { added, students, existing, enriched } = await api(
                  rosterApi + "/import?scope=" + scope + (fullImport ? "&format=full" : ""),
                  payload,
                );
                setStatus(
                  fullImport
                    ? `Полные ФИО: ${students}. Новых групп: ${added}. Дополнено групп: ${enriched}. Без изменений: ${existing}.`
                    : `Загружено групп: ${added}. Студентов: ${students}. Уже сохранено групп: ${existing}.`,
                );
                setPasted("");
                if (saved) load(await api(rosterPath(saved.group, scope, true)));
                await onSaved();
              })
            }
          >
            Загрузить списки
          </Button>
        </details>
        {status && <p role="status">{status}</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </fieldset>
    </Modal>
  );
}
