import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '../../utils/errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LOCAL_STORAGE_ROOT = path.resolve(__dirname, '../../../storage/shipment-documents');
const SAFE_STORAGE_KEY_REGEX = /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)+$/;

function assertSafeStorageKey(key) {
  if (
    typeof key !== 'string' ||
    !SAFE_STORAGE_KEY_REGEX.test(key) ||
    key.includes('..') ||
    key.includes('\\') ||
    key.includes('\0')
  ) {
    throw new AppError('Invalid storage key.', {
      statusCode: 400,
      code: 'INVALID_STORAGE_KEY',
    });
  }
}

function resolveContainedPath(rootDir, key) {
  assertSafeStorageKey(key);
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, key);

  if (!resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new AppError('Storage path escapes configured root directory.', {
      statusCode: 400,
      code: 'INVALID_STORAGE_KEY',
    });
  }

  return resolvedTarget;
}

/**
 * Create a local filesystem storage adapter behind a clean object-storage interface.
 * Swappable for S3/GCS/Azure object storage without changing document business logic.
 *
 * NOTE: Local disk storage is intended for development and non-ephemeral single-node setups;
 * ephemeral container filesystems do not persist local uploads across restarts/redeploys.
 */
export function createLocalDocumentStorage({ rootDir = DEFAULT_LOCAL_STORAGE_ROOT } = {}) {
  const resolvedRoot = path.resolve(rootDir);

  return {
    rootDir: resolvedRoot,

    async putObject({ key, buffer }) {
      const targetPath = resolveContainedPath(resolvedRoot, key);
      const targetDir = path.dirname(targetPath);
      await fsp.mkdir(targetDir, { recursive: true, mode: 0o700 });
      const realRoot = await fsp.realpath(resolvedRoot);
      const realDir = await fsp.realpath(targetDir);
      if (realDir !== realRoot && !realDir.startsWith(`${realRoot}${path.sep}`)) {
        throw new AppError('Storage path escapes configured root directory.', {
          statusCode: 400,
          code: 'INVALID_STORAGE_KEY',
        });
      }

      try {
        // Exclusive creation ('wx') guarantees we never overwrite an existing file.
        await fsp.writeFile(targetPath, buffer, { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if (error?.code === 'EEXIST') {
          throw new AppError('Storage collision prevented overwriting an existing file.', {
            statusCode: 409,
            code: 'STORAGE_KEY_COLLISION',
          });
        }
        throw error;
      }

      return { key };
    },

    async openObject({ key }) {
      const targetPath = resolveContainedPath(resolvedRoot, key);

      let stat;
      try {
        stat = await fsp.lstat(targetPath);
      } catch (error) {
        if (error?.code === 'ENOENT') {
          throw new AppError('Document file could not be found in storage.', {
            statusCode: 404,
            code: 'DOCUMENT_FILE_MISSING',
          });
        }
        throw error;
      }

      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new AppError('Stored document entry is not a valid file.', {
          statusCode: 404,
          code: 'DOCUMENT_FILE_MISSING',
        });
      }

      return {
        stream: fs.createReadStream(targetPath),
        sizeBytes: stat.size,
      };
    },

    async deleteObject({ key }) {
      const targetPath = resolveContainedPath(resolvedRoot, key);
      try {
        await fsp.unlink(targetPath);
      } catch (error) {
        if (error?.code !== 'ENOENT') {
          throw error;
        }
      }
    },
  };
}

let activeDocumentStorage = createLocalDocumentStorage();

export function getDocumentStorage() {
  if (process.env.DOCUMENT_STORAGE_DIR?.trim()) {
    return createLocalDocumentStorage({
      rootDir: path.resolve(process.env.DOCUMENT_STORAGE_DIR.trim()),
    });
  }
  return activeDocumentStorage;
}

export function setDocumentStorage(storageAdapter) {
  activeDocumentStorage = storageAdapter || createLocalDocumentStorage();
}
