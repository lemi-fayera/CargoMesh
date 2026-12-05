import crypto from 'node:crypto';
import path from 'node:path';
import {
  ALLOWED_DOCUMENT_FORMATS,
  MAX_DOCUMENT_FILENAME_LENGTH,
  MAX_DOCUMENT_SIZE_BYTES,
} from '../constants/documents.js';
import { AppError } from './errors.js';

const DANGEROUS_EXTENSIONS = new Set([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.bash',
  '.ps1',
  '.vbs',
  '.js',
  '.mjs',
  '.cjs',
  '.html',
  '.htm',
  '.svg',
  '.xml',
  '.php',
  '.jsp',
  '.asp',
  '.aspx',
  '.py',
  '.rb',
  '.pl',
  '.jar',
]);

const EXECUTABLE_PREFIXES = [
  Buffer.from('MZ'), // PE/COFF Windows executable
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF binary
  Buffer.from('#!'), // Unix script shebang
  Buffer.from('<?php', 'ascii'),
  Buffer.from('<!doctype html', 'ascii'),
  Buffer.from('<html', 'ascii'),
  Buffer.from('<svg', 'ascii'),
  Buffer.from('<script', 'ascii'),
];

function startsWithCaseInsensitivePrefix(buffer, prefixBuffer) {
  if (buffer.length < prefixBuffer.length) {
    return false;
  }
  const sliceText = buffer.subarray(0, Math.min(buffer.length, 64)).toString('ascii').trimStart();
  const targetText = prefixBuffer.toString('ascii');
  if (/^[a-zA-Z<]/.test(targetText)) {
    return sliceText.toLowerCase().startsWith(targetText.toLowerCase());
  }
  return buffer.subarray(0, prefixBuffer.length).equals(prefixBuffer);
}

/**
 * Inspect raw binary magic bytes / container markers and return verified MIME type or null.
 */
export function detectVerifiedMimeType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return null;
  }

  for (const dangerousPrefix of EXECUTABLE_PREFIXES) {
    if (startsWithCaseInsensitivePrefix(buffer, dangerousPrefix)) {
      return null;
    }
  }

  // PNG: 8-byte signature + IHDR chunk header + IEND chunk trailer
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrSig = Buffer.from('IHDR', 'ascii');
  const iendTrailer = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  if (
    buffer.length >= 24 &&
    buffer.subarray(0, 8).equals(pngSig) &&
    buffer.subarray(12, 16).equals(ihdrSig) &&
    buffer.includes(iendTrailer, Math.max(0, buffer.length - 64))
  ) {
    return 'image/png';
  }

  // JPEG: SOI (FF D8 FF + valid JPEG marker tag) and trailing EOI (FF D9)
  if (
    buffer.length >= 12 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff &&
    buffer[3] >= 0xc0 &&
    buffer[buffer.length - 2] === 0xff &&
    buffer[buffer.length - 1] === 0xd9
  ) {
    return 'image/jpeg';
  }

  // PDF: %PDF-1.x / %PDF-2.x header and %%EOF marker within trailer window
  if (buffer.length >= 16) {
    const headerSlice = buffer.subarray(0, 12).toString('ascii');
    if (/^%PDF-[12]\.\d/.test(headerSlice)) {
      const tailSlice = buffer.subarray(Math.max(0, buffer.length - 2048)).toString('latin1');
      if (tailSlice.includes('%%EOF')) {
        return 'application/pdf';
      }
    }
  }

  return null;
}

/**
 * Validate and sanitize a client-supplied filename while rejecting path traversal or active extensions.
 */
export function validateClientFilename(rawFilename) {
  if (typeof rawFilename !== 'string') {
    throw new AppError('Uploaded file must include a valid filename.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'file', message: 'Uploaded file must include a valid filename.' }],
    });
  }

  // Reject NUL bytes, ASCII control chars, path separators, or traversal tokens outright.
  if (
    rawFilename.includes('\0') ||
    /[\x00-\x1f\x7f]/.test(rawFilename) ||
    rawFilename.includes('/') ||
    rawFilename.includes('\\') ||
    rawFilename.includes('..')
  ) {
    throw new AppError('Filename contains invalid path traversal or control characters.', {
      statusCode: 400,
      code: 'INVALID_FILENAME',
      details: [
        {
          field: 'file',
          message: 'Filename contains invalid path traversal or control characters.',
        },
      ],
    });
  }

  const normalizedName = path.posix.basename(rawFilename.trim());
  if (
    !normalizedName ||
    normalizedName === '.' ||
    normalizedName === '..' ||
    normalizedName.length > MAX_DOCUMENT_FILENAME_LENGTH
  ) {
    throw new AppError(`Filename must be between 1 and ${MAX_DOCUMENT_FILENAME_LENGTH} characters.`, {
      statusCode: 400,
      code: 'INVALID_FILENAME',
      details: [
        {
          field: 'file',
          message: `Filename must be between 1 and ${MAX_DOCUMENT_FILENAME_LENGTH} characters.`,
        },
      ],
    });
  }

  const ext = path.posix.extname(normalizedName).toLowerCase();
  if (DANGEROUS_EXTENSIONS.has(ext)) {
    throw new AppError('Executable or active file extensions are not permitted.', {
      statusCode: 400,
      code: 'UNSUPPORTED_DOCUMENT_TYPE',
      details: [
        {
          field: 'file',
          message: 'Executable or active file extensions are not permitted.',
        },
      ],
    });
  }

  return {
    originalFilename: normalizedName,
    extension: ext,
  };
}

/**
 * Validate uploaded file buffer, signature, MIME consistency, size, and compute SHA-256 checksum.
 */
export function validateAndInspectDocumentFile(file) {
  if (!file || typeof file !== 'object' || !Buffer.isBuffer(file.buffer)) {
    throw new AppError('A valid document file upload is required.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'file', message: 'A valid document file upload is required.' }],
    });
  }

  if (file.buffer.length === 0) {
    throw new AppError('Uploaded file cannot be empty.', {
      statusCode: 400,
      code: 'EMPTY_DOCUMENT_FILE',
      details: [{ field: 'file', message: 'Uploaded file cannot be empty.' }],
    });
  }

  if (file.buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
    throw new AppError('Uploaded file exceeds the 10 MB maximum size limit.', {
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
      details: [{ field: 'file', message: 'Uploaded file exceeds the 10 MB maximum size limit.' }],
    });
  }

  const { originalFilename, extension } = validateClientFilename(file.originalFilename);

  const detectedMimeType = detectVerifiedMimeType(file.buffer);
  if (!detectedMimeType) {
    throw new AppError(
      'File signature is invalid or unsupported. Allowed formats: PDF, JPEG, PNG.',
      {
        statusCode: 400,
        code: 'INVALID_DOCUMENT_SIGNATURE',
        details: [
          {
            field: 'file',
            message: 'File signature is invalid or unsupported. Allowed formats: PDF, JPEG, PNG.',
          },
        ],
      },
    );
  }

  const formatSpec = ALLOWED_DOCUMENT_FORMATS[detectedMimeType];
  if (!formatSpec.extensions.includes(extension)) {
    throw new AppError(
      `File extension "${extension || '(none)'}" does not match the detected ${detectedMimeType} file content.`,
      {
        statusCode: 400,
        code: 'UNSUPPORTED_DOCUMENT_TYPE',
        details: [
          {
            field: 'file',
            message: `File extension must match the uploaded ${detectedMimeType} file.`,
          },
        ],
      },
    );
  }

  const claimedMime =
    typeof file.claimedMimeType === 'string'
      ? file.claimedMimeType.split(';')[0].trim().toLowerCase()
      : '';
  if (claimedMime && claimedMime !== 'application/octet-stream' && claimedMime !== detectedMimeType) {
    // Allow image/pjpeg or jpg aliases only if explicitly JPEG? Strictly require exact MIME match for PDF/PNG/JPEG.
    if (!(detectedMimeType === 'image/jpeg' && claimedMime === 'image/jpg')) {
      throw new AppError(
        `Declared Content-Type "${claimedMime}" does not match verified file content "${detectedMimeType}".`,
        {
          statusCode: 400,
          code: 'UNSUPPORTED_DOCUMENT_TYPE',
          details: [
            {
              field: 'file',
              message: `Declared MIME type does not match verified ${detectedMimeType} content.`,
            },
          ],
        },
      );
    }
  }

  const checksum = crypto.createHash('sha256').update(file.buffer).digest('hex');

  return {
    originalFilename,
    mimeType: detectedMimeType,
    canonicalExtension: formatSpec.canonicalExtension,
    sizeBytes: file.buffer.length,
    checksum,
    buffer: file.buffer,
  };
}

/**
 * Produce an RFC 6266 Content-Disposition header value safely sanitized against header injection.
 */
export function buildAttachmentContentDisposition(filename) {
  const safeUnicode = String(filename || 'document')
    .replace(/[\r\n\0/\\]/g, '_')
    .slice(0, MAX_DOCUMENT_FILENAME_LENGTH);
  const safeAscii = safeUnicode.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(safeUnicode)}`;
}
