import { api, blobRequest, download } from "./api";
import { missingForPublication } from "../shared/sheet-completion.mjs";

// A preview or an editable export never publishes. Wait for the entire print
// file, then use the same owner and revision checks as the manual button.
export async function printSheet(
  kind: "grade" | "semester",
  sheet: { id?: string; revision?: number; published?: boolean },
  fileName: string,
) {
  if (!sheet.id || sheet.revision == null)
    throw Error("Сначала сохраните ведомость.");
  const path =
    kind === "grade"
      ? "/grade-sheets/" + sheet.id + "/export/pdf"
      : "/semester-sheets/" + sheet.id + "/xlsx";
  const file = await blobRequest(path + "?revision=" + sheet.revision);
  if (!file.size) throw Error("Не удалось подготовить файл для печати.");
  download(file, fileName);
  const missing = missingForPublication(kind, sheet);
  if (missing.length)
    return {
      message:
        "Файл для печати скачан. Ведомость осталась в черновиках. Заполните поля — " +
        missing.join(", ") +
        ".",
    };
  const message = "Файл для печати скачан. Ведомость отмечена как «Готово».";
  if (sheet.published) return { message };
  try {
    const saved = await api(
      "/shared-sheets/" + kind + "/" + sheet.id,
      { published: true, revision: sheet.revision },
      "PUT",
    );
    return { saved, message };
  } catch (e) {
    throw Error(
      "Файл скачан. Не удалось подтвердить статус «Готово». " +
        (e as Error).message,
    );
  }
}
