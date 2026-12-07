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
    setState({ loading: true, error: "" });
    const controller = new AbortController();
    let task: ReturnType<typeof getDocument> | undefined;
    const update = async () => {
      try {
        const blob = await blobRequest(
          "/grade-sheets/preview",
          sheet,
          undefined,
          controller.signal,
        );
        const data = await blob.arrayBuffer();
        if (controller.signal.aborted) return;
        task = getDocument({ data });
        const doc = await task.promise;
        const pages = document.createDocumentFragment();
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          const viewport = page.getViewport({ scale: 1.65 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", "Лист " + i + " шаблона ведомости");
          await page.render({ canvas, viewport }).promise;
          if (controller.signal.aborted) return;
          pages.append(canvas);
          page.cleanup();
        }
        view.current?.replaceChildren(pages);
        setState({ loading: false, error: "" });
      } catch (cause) {
        if (!controller.signal.aborted)
          setState({
            loading: false,
            error: (cause as Error).message || "Не удалось показать PDF.",
          });
      }
    };
    const timer = window.setTimeout(update, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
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
  );
}
