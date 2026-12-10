export const sourceChunkBytes = 512 * 1024;
export const maxSourceBytes = 5 * 1024 * 1024;
export const sourceStorageBytes = 128 * 1024 * 1024;
export const maxScanPages = 16;

export const sourceTypes = {
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".txt": "text/plain",
  ".md": "text/markdown",
};
