/// <reference types="vite/client" />

import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// Every official page has printed lines or headings, including empty sheets.
// Some graphics drivers finish a render without actually painting the canvas.
function hasInk(canvas: HTMLCanvasElement) {
  const sample = document.createElement("canvas");
  sample.width = 64;
  sample.height = 90;
  const context = sample.getContext("2d");
  if (!context) return false;
  context.drawImage(canvas, 0, 0, sample.width, sample.height);
  const { data } = context.getImageData(0, 0, sample.width, sample.height);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 32 && data[i] < 235) return true;
  }
  return false;
}

export async function renderPages(data: ArrayBuffer, signal: AbortSignal) {
  if (signal.aborted) throw new Error();
  const task = getDocument({ data });
  const destroy = () => void task.destroy().catch(() => undefined);
  signal.addEventListener("abort", destroy, { once: true });
  try {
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
      if (signal.aborted || !hasInk(canvas)) throw new Error();
      pages.append(canvas);
      page.cleanup();
    }
    return pages;
  } finally {
    signal.removeEventListener("abort", destroy);
    if (!signal.aborted) destroy();
  }
}
