import { fail } from "./util.mjs";

// Rasterize only internally generated blanks. No uploads, history or public files.
let active = 0;
export async function previewImages(pdf, closed) {
  fail(
    active < 2,
    "Сервер готовит другие бланки. Повторите через несколько секунд.",
    503,
  );
  active++;
  try {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (closed()) return;
    const task = getDocument({
      data: new Uint8Array(pdf),
      isEvalSupported: false,
      enableXfa: false,
      useSystemFonts: false,
      verbosity: 0,
    });
    try {
      const doc = await task.promise;
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        if (closed()) return;
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: 1.65 });
        const surface = doc.canvasFactory.create(
          Math.ceil(viewport.width),
          Math.ceil(viewport.height),
        );
        try {
          await page.render({
            canvas: surface.canvas,
            canvasContext: surface.context,
            viewport,
          }).promise;
          if (closed()) return;
          const png = await surface.canvas.encode("png");
          pages.push(png.toString("base64"));
        } finally {
          doc.canvasFactory.destroy(surface);
          page.cleanup();
        }
      }
      return pages;
    } finally {
      await task.destroy();
    }
  } finally {
    active--;
  }
}
