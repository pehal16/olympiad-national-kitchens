import { useEffect, useRef, useState } from "react";
import { api, blobRequest } from "./api";

const path = "/grade-sheets/preview";
// Reuse the last working mode when opening the larger preview in this tab.
let preferImages = !("withResolvers" in Promise);
const timeoutMessage =
  "Бланк загружается слишком долго. Проверьте соединение и повторите попытку.";

// Some browsers cannot start a PDF worker. Only load PDF.js inside the guarded
// operation, so even a module load failure leaves the editor and retry available.
async function browserPages(sheet: unknown, signal: AbortSignal) {
  const data = await (
    await blobRequest(path, sheet, undefined, signal)
  ).arrayBuffer();
  const { renderPages } = await import("./grade-browser-pdf");
  return renderPages(data, signal);
}

async function imagePages(sheet: unknown, signal: AbortSignal) {
  const { pages } = await api(
    path + "?format=images",
    sheet,
    undefined,
    undefined,
    signal,
  );
  if (!pages?.length) throw new Error("Сервер не вернул страницы бланка.");
  const result = document.createDocumentFragment();
  for (const [i, data] of pages.entries()) {
    const image = new Image();
    image.alt = "Лист " + (i + 1) + " шаблона ведомости";
    image.src = "data:image/png;base64," + data;
    await image.decode();
    result.append(image);
  }
  return result;
}

async function loadPages(
  sheet: unknown,
  images: boolean,
  controller: AbortController,
) {
  let timer: number | undefined;
  try {
    return await Promise.race([
      (images ? imagePages : browserPages)(sheet, controller.signal),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => {
            reject(new Error(timeoutMessage));
            controller.abort();
          },
          images ? 25000 : 10000,
        );
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

export default function GradeSheetPaper({ sheet }: { sheet: unknown }) {
  const view = useRef<HTMLDivElement>(null);
  const [images, setImages] = useState(preferImages);
  const [attempt, retry] = useState(0);
  const [state, setState] = useState({ loading: true, error: "" });
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setState({ loading: true, error: "" });
    const update = async () => {
      try {
        const pages = await loadPages(sheet, images, controller);
        if (!current) return;
        preferImages = images;
        view.current?.replaceChildren(pages);
        setState({ loading: false, error: "" });
      } catch (cause) {
        if (!current) return;
        const status = (cause as { status?: number })?.status;
        if (!images && !status) {
          setImages(true);
          return;
        }
        setState({
          loading: false,
          error:
            status || (cause as Error)?.message === timeoutMessage
              ? (cause as Error).message
              : "Не удалось загрузить бланк. Проверьте соединение и повторите попытку.",
        });
      }
    };
    const timer = window.setTimeout(update, 350);
    return () => {
      current = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [sheet, images, attempt]);
  return (
    <div className="sheet-paper-view">
      <div className="sheet-paper-actions">
        {images && <span>Бланк в виде изображения</span>}
        <button type="button" onClick={() => setImages(!images)}>
          {images ? "Показать через PDF" : "Показать как изображение"}
        </button>
        {state.error && (
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Повторить загрузку
          </button>
        )}
      </div>
      <div
        className="sheet-paper-scroll"
        role="region"
        aria-label="Печатный бланк ведомости"
        aria-busy={state.loading}
        tabIndex={0}
      >
        {state.loading && (
          <p role="status" className="sheet-paper-status">
            Обновляем бланк…
          </p>
        )}
        {state.error && (
          <p className="error sheet-paper-status" role="alert">
            {state.error}
          </p>
        )}
        <div className="sheet-pdf-pages" ref={view} hidden={!!state.error} />
      </div>
    </div>
  );
}
