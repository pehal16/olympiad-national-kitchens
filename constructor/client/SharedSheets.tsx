import { useEffect, useState } from "react";
import { api } from "./api";
import { Button, Input, Modal, Select } from "./ui";
import { missingForPublication } from "../shared/sheet-completion.mjs";

type Kind = "grade" | "semester";
type RecordInfo = { id:string; kind:Kind; group:string; title:string; date:string; teacher:string; subject:string };
type Detail = RecordInfo & {specialty:string; columns:string[]; rows:(string|number)[][]};

export function PublishSheet({kind, sheet, dirty, busy, change}: {
  kind:Kind; sheet:any; dirty:boolean; busy:boolean; change:(publish:boolean)=>Promise<void>;
}) {
  const missing = missingForPublication(kind,sheet);
  const shared = !!sheet.published && !dirty;
  return (
    <details className="sheet-publication">
      <summary>{shared ? "Видна коллегам" : "Доступ для коллег"}</summary>
      <p>{shared ? "При сохранении изменений ведомость снова станет личной." :
        "Готовую ведомость увидят все преподаватели платформы. Только просмотр, фамилии и инициалы."}</p>
      {dirty && sheet.published && <p>Коллегам видна предыдущая версия до сохранения.</p>}
      {!shared && missing.length > 0 && <p>Осталось заполнить — {missing.join(", ")}.</p>}
      <Button kind="secondary" disabled={busy || (!shared && missing.length > 0)}
        onClick={async () => {
          if (!shared && !window.confirm("Сохранить и открыть результаты всей группы для просмотра всем преподавателям платформы?")) return;
          await change(!shared);
        }}>{shared ? "Скрыть от коллег" : "Открыть для коллег"}</Button>
    </details>
  );
}

export default function SharedSheets() {
  const [list,setList] = useState<RecordInfo[]>([]);
  const [query,setQuery] = useState("");
  const [kind,setKind] = useState("");
  const [detail,setDetail] = useState<Detail | null>(null);
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(true);
  async function refresh() {
    setLoading(true);
    setError("");
    try { setList(await api("/shared-sheets")); }
    catch { setList([]); setError("Не удалось загрузить ведомости."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  const items = list.filter(s => (!kind || s.kind === kind) &&
    [s.group,s.teacher,s.subject,s.title,s.date].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="panel shared-register">
    <h1>Готовые ведомости</h1>
    <p>Здесь собраны ведомости, которые преподаватели открыли для просмотра.</p>
    <div className="two">
      <Input label="Группа, предмет или преподаватель" value={query} onChange={setQuery}/>
      <Select label="Раздел" value={kind} onChange={setKind} options={[["","Все ведомости"],["grade","Аттестационные"],["semester","Семестровые"]]}/>
    </div>
    <Button disabled={loading} onClick={refresh}>Обновить</Button>
    {error && <p role="alert">{error}</p>}
    {!error && !items.length && <p>{loading ? "Загружаем…" : "Нет доступных ведомостей по этому запросу."}</p>}
    {items.map(s=><article className="teacher-row" key={s.id}>
      <strong>{s.group} · {s.title} · {s.date}</strong>
      <p>{[s.subject,s.teacher].filter(Boolean).join(" · ")}</p>
      <Button onClick={async()=>setDetail(await api("/shared-sheets/"+s.kind+"/"+s.id))}>Посмотреть</Button>
    </article>)}
    {detail && <Modal wide title={detail.group+" · "+detail.title} onClose={()=>setDetail(null)}>
      <p>{[detail.date,detail.specialty,detail.subject,detail.teacher].filter(Boolean).join(" · ")}</p>
      <div className="shared-grid"><table>
        <thead><tr><th>Студент</th>{detail.columns.map((s,i)=><th key={i}>{s}</th>)}</tr></thead>
        <tbody>{detail.rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody>
      </table></div>
    </Modal>}
  </section>;
}
