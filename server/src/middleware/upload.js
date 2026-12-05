import {
  MAX_DOCUMENT_SIZE_BYTES,
  MULTIPART_OVERHEAD_BYTES,
} from '../constants/documents.js';
import { AppError } from '../utils/errors.js';

const MAX_MULTIPART_REQUEST_BYTES = MAX_DOCUMENT_SIZE_BYTES + MULTIPART_OVERHEAD_BYTES;
const HARD_ABORT_STREAM_BYTES = MAX_MULTIPART_REQUEST_BYTES * 2;

/**
 * Bounded multipart/form-data parser middleware backed by Node's native Web Fetch FormData parser.
 * Avoids third-party upload dependencies while enforcing strict size and single-file caps.
 */
export function parseSingleDocumentUpload(req, res, next) {
  const contentType = req.get('content-type') || '';
  if (!/^multipart\/form-data\b/i.test(contentType) || !/boundary=/i.test(contentType)) {
    next(
      new AppError('Request Content-Type must be multipart/form-data with a boundary.', {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        details: [
          {
            field: 'file',
            message: 'Upload request must use multipart/form-data.',
          },
        ],
      }),
    );
    return;
  }

  const rawContentLength = req.get('content-length');
  if (rawContentLength !== undefined) {
    const declaredBytes = Number(rawContentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_MULTIPART_REQUEST_BYTES) {
      res.set('Connection', 'close');
      next(
        new AppError('Uploaded file exceeds the 10 MB maximum size limit.', {
          statusCode: 413,
          code: 'FILE_TOO_LARGE',
        }),
      );
      return;
    }
  }

  const chunks = [];
  let totalBytes = 0;
  let exceeded = false;
  let completed = false;

  const failOnce = (err) => {
    if (completed) {
      return;
    }
    completed = true;
    next(err);
  };

  req.on('data', (chunk) => {
    if (completed) {
      return;
    }
    totalBytes += chunk.length;
    if (totalBytes > MAX_MULTIPART_REQUEST_BYTES) {
      exceeded = true;
      chunks.length = 0;
      if (totalBytes > HARD_ABORT_STREAM_BYTES) {
        res.set('Connection', 'close');
        req.destroy();
        failOnce(
          new AppError('Uploaded file exceeds the 10 MB maximum size limit.', {
            statusCode: 413,
            code: 'FILE_TOO_LARGE',
          }),
        );
      }
      return;
    }
    chunks.push(chunk);
  });

  req.on('error', (streamError) => {
    if (exceeded) {
      failOnce(
        new AppError('Uploaded file exceeds the 10 MB maximum size limit.', {
          statusCode: 413,
          code: 'FILE_TOO_LARGE',
        }),
      );
      return;
    }
    failOnce(
      new AppError(streamError?.message || 'Failed to read upload stream.', {
        statusCode: 400,
        code: 'UPLOAD_STREAM_ERROR',
      }),
    );
  });

  req.on('end', async () => {
    if (completed) {
      return;
    }
    if (exceeded) {
      failOnce(
        new AppError('Uploaded file exceeds the 10 MB maximum size limit.', {
          statusCode: 413,
          code: 'FILE_TOO_LARGE',
        }),
      );
      return;
    }

    try {
      const bodyBuffer = Buffer.concat(chunks, totalBytes);
      chunks.length = 0;

      const formData = await new Response(bodyBuffer, {
        headers: { 'content-type': contentType },
      }).formData();

      const fields = {};
      let uploadedFile = null;
      let fileCount = 0;

      for (const [key, value] of formData.entries()) {
        const isFileLike =
          value && typeof value === 'object' && typeof value.arrayBuffer === 'function';

        if (isFileLike) {
          fileCount += 1;
          if (key !== 'file') {
            failOnce(
              new AppError(`Unexpected file field "${key}". Use field name "file".`, {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
                details: [{ field: key, message: 'Upload file must use the "file" field.' }],
              }),
            );
            return;
          }
          if (fileCount > 1) {
            failOnce(
              new AppError('Only one file can be uploaded per request.', {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
                details: [{ field: 'file', message: 'Only one file can be uploaded per request.' }],
              }),
            );
            return;
          }
          uploadedFile = value;
        } else {
          if (Object.hasOwn(fields, key)) {
            failOnce(
              new AppError(`Duplicate form field "${key}" is not allowed.`, {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              }),
            );
            return;
          }
          fields[key] = typeof value === 'string' ? value : String(value);
        }
      }

      if (!uploadedFile) {
        failOnce(
          new AppError('No document file was uploaded in field "file".', {
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            details: [{ field: 'file', message: 'Select a document file to upload.' }],
          }),
        );
        return;
      }

      const fileBuffer = Buffer.from(await uploadedFile.arrayBuffer());
      if (fileBuffer.length > MAX_DOCUMENT_SIZE_BYTES) {
        failOnce(
          new AppError('Uploaded file exceeds the 10 MB maximum size limit.', {
            statusCode: 413,
            code: 'FILE_TOO_LARGE',
          }),
        );
        return;
      }

      req.body = fields;
      req.uploadedDocument = {
        buffer: fileBuffer,
        originalFilename: uploadedFile.name || '',
        claimedMimeType: uploadedFile.type || '',
      };

      completed = true;
      next();
    } catch {
      failOnce(
        new AppError('Malformed multipart/form-data upload payload.', {
          statusCode: 400,
          code: 'INVALID_MULTIPART_BODY',
        }),
      );
    }
  });
}
