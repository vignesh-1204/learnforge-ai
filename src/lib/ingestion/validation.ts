import path from "node:path";

export type SupportedSourceType =
  | "pdf"
  | "pptx"
  | "docx"
  | "txt"
  | "md"
  | "image"
  | "audio"
  | "video"
  | "youtube"
  | "web";

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB (chunked upload supported)

const EXTENSION_MAP: Record<string, SupportedSourceType> = {
  ".pdf": "pdf",
  ".pptx": "pptx",
  ".docx": "docx",
  ".txt": "txt",
  ".md": "md",
  ".markdown": "md",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image",
  ".gif": "image",
  ".mp3": "audio",
  ".wav": "audio",
  ".m4a": "audio",
  ".ogg": "audio",
  ".webm": "audio",
  ".mp4": "video",
  ".mov": "video",
};

const ALLOWED_MIME_PREFIXES: Record<SupportedSourceType, string[]> = {
  pdf: ["application/pdf"],
  pptx: [
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/zip",
    "application/octet-stream",
  ],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/zip",
    "application/octet-stream",
  ],
  txt: ["text/plain", "application/octet-stream"],
  md: ["text/markdown", "text/plain", "application/octet-stream"],
  image: ["image/png", "image/jpeg", "image/webp", "image/gif"],
  audio: ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/ogg", "audio/webm", "video/webm"],
  video: ["video/mp4", "video/webm", "video/quicktime"],
  youtube: ["text/plain"],
  web: ["text/html", "text/plain"],
};

export interface FileValidationResult {
  valid: boolean;
  sourceType?: SupportedSourceType;
  normalizedMime?: string;
  error?: string;
}

function hasMagicBytes(buf: Buffer, hexPrefix: string): boolean {
  const expected = Buffer.from(hexPrefix, "hex");
  if (buf.length < expected.length) return false;
  return buf.subarray(0, expected.length).equals(expected);
}

function looksLikeText(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  for (let i = 0; i < sample.length; i++) {
    const byte = sample[i];
    if (byte === 0) return false;
  }
  return true;
}

export function validateUploadedFile(
  filename: string,
  mimeType: string,
  buffer: Buffer
): FileValidationResult {
  if (!filename || buffer.byteLength === 0) {
    return { valid: false, error: "Empty or missing file" };
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    return { valid: false, error: "File exceeds maximum 100 MB upload limit" };
  }

  const ext = path.extname(filename).toLowerCase();
  const sourceType = EXTENSION_MAP[ext];
  if (!sourceType) {
    return {
      valid: false,
      error: `Unsupported file extension "${ext || "unknown"}". Supported: PDF, PPTX, DOCX, TXT, MD, PNG/JPG/WEBP, MP3/WAV/M4A/WEBM, MP4/MOV.`,
    };
  }

  const normalizedMime = (mimeType || "application/octet-stream").toLowerCase().split(";")[0].trim();
  const allowedMimes = ALLOWED_MIME_PREFIXES[sourceType];
  if (!allowedMimes.includes(normalizedMime) && normalizedMime !== "application/octet-stream") {
    return {
      valid: false,
      error: `MIME type "${normalizedMime}" does not match "${sourceType}"`,
    };
  }

  // Magic-byte verification
  if (sourceType === "pdf") {
    const head = buffer.subarray(0, 1024).toString("ascii");
    if (!head.includes("%PDF-")) {
      return { valid: false, error: "File failed PDF magic-byte signature (%PDF-) verification" };
    }
  } else if (sourceType === "pptx" || sourceType === "docx") {
    if (!hasMagicBytes(buffer, "504b0304") && !hasMagicBytes(buffer, "504b0506")) {
      return { valid: false, error: `File failed OOXML ZIP signature check for ${sourceType.toUpperCase()}` };
    }
  } else if (sourceType === "image") {
    const isPng = hasMagicBytes(buffer, "89504e47");
    const isJpeg = hasMagicBytes(buffer, "ffd8ff");
    const isGif = hasMagicBytes(buffer, "47494638");
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP";
    if (!isPng && !isJpeg && !isGif && !isWebp) {
      return { valid: false, error: "File failed image magic-byte check (PNG/JPEG/GIF/WEBP)" };
    }
  } else if (sourceType === "txt" || sourceType === "md") {
    if (!looksLikeText(buffer)) {
      return { valid: false, error: "Binary null bytes detected inside text/markdown file" };
    }
  } else if (sourceType === "audio" || sourceType === "video") {
    const isId3 = buffer.subarray(0, 3).toString("ascii") === "ID3";
    const isMp3Sync = buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
    const isRiff = buffer.subarray(0, 4).toString("ascii") === "RIFF";
    const isOgg = buffer.subarray(0, 4).toString("ascii") === "OggS";
    const isWebm = hasMagicBytes(buffer, "1a45dfa3");
    const isFtyp = buffer.length >= 8 && buffer.subarray(4, 8).toString("ascii") === "ftyp";
    if (!isId3 && !isMp3Sync && !isRiff && !isOgg && !isWebm && !isFtyp) {
      return { valid: false, error: "Media file failed container header signature check" };
    }
  }

  return { valid: true, sourceType, normalizedMime };
}
