/// <reference types="vite/client" />

import { useEffect, useRef, useState } from "react";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { blobRequest } from "./api";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export default function GradeSheetPaper({ sheet }: { sheet: unknown }) {
  const view = useRef<HTMLDivElement>(null);
  const [state, setState] = useState({ loading: true, error: "" });
  useEffect(() => {
    const target = view.current!;
    target.replaceChildren();
    setState({ loading: true, error: "" });
    let active = true;
    let task: ReturnType<typeof getDocument> | undefined;
    void (async () => {
      try {
        const blob = await blobRequest("/grade-sheets/preview", sheet);
        const data = await blob.arrayBuffer();
        if (!active) return;
        task = getDocument({ data });
        const doc = await task.promise;
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          const viewport = page.getViewport({ scale: 1.65 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", "Лист " + i + " шаблона ведомости");
          await page.render({ canvas, viewport }).promise;
          if (!active) return;
          target.append(canvas);
          setState({ loading: false, error: "" });
          page.cleanup();
        }
      } catch (cause) {
        if (active)
          setState({
            loading: false,
            error: (cause as Error).message || "Не удалось показать PDF.",
          });
      }
    })();
    return () => {
      active = false;
      void task?.destroy().catch(() => undefined);
    };
  }, [sheet]);
  return (
    <div
      className="sheet-paper-scroll"
      role="region"
      aria-label="Печатный бланк ведомости"
      tabIndex={0}
    >
      {state.loading && <p role="status">Открываем исходный бланк…</p>}
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      <div className="sheet-pdf-pages" ref={view} />
    </div>
  );
}
