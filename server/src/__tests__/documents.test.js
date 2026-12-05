import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MongoStore } from 'connect-mongo';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadEnvFiles } from '../config/env.js';
import { Driver } from '../models/Driver.js';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { Shipment } from '../models/Shipment.js';
import { ShipmentAssignment } from '../models/ShipmentAssignment.js';
import { ShipmentCounter } from '../models/ShipmentCounter.js';
import { ShipmentDocument } from '../models/ShipmentDocument.js';
import { ShipmentEvent } from '../models/ShipmentEvent.js';
import { TransportProvider } from '../models/TransportProvider.js';
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
import {
  createLocalDocumentStorage,
  setDocumentStorage,
} from '../services/storage/localDocumentStorage.js';
import { hashPassword } from '../utils/password.js';

function resolveTestMongoDbUri() {
  loadEnvFiles();

  const devUri = process.env.MONGODB_URI?.trim();
  const explicitTestUri = process.env.TEST_MONGODB_URI?.trim();

  if (explicitTestUri) {
    const parsedTest = new URL(explicitTestUri);
    const testDbName = parsedTest.pathname.replace(/^\/+/, '');
    if (!testDbName || !testDbName.toLowerCase().includes('test')) {
      throw new Error('TEST_MONGODB_URI must point to an explicit test database name.');
    }
    if (devUri) {
      const parsedDev = new URL(devUri);
      if (parsedTest.origin === parsedDev.origin && parsedTest.pathname === parsedDev.pathname) {
        throw new Error('TEST_MONGODB_URI cannot match the development MONGODB_URI database.');
      }
    }
    return explicitTestUri;
  }

  if (!devUri) {
    throw new Error(
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_documents_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_documents_test`;
  return parsed.toString();
}

const SAMPLE_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
  'ascii',
);
const SAMPLE_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
  0xff, 0xd9,
]);
const SAMPLE_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

async function countStoredFiles(rootDir) {
  let count = 0;
  try {
    const entries = await fsp.readdir(rootDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(rootDir, entry.name);
      if (entry.isDirectory()) {
        count += await countStoredFiles(fullPath);
      } else if (entry.isFile()) {
        count += 1;
      }
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      throw error;
    }
  }
  return count;
}

describe('Organization-Scoped Proof of Delivery & Shipment Documents API (MongoDB integration)', () => {
  let app;
  let mongoUri;
  let sessionStore;
  let tempStorageDir;

  beforeAll(async () => {
    mongoUri = resolveTestMongoDbUri();
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      User.syncIndexes(),
      Organization.syncIndexes(),
      OrganizationMembership.syncIndexes(),
      TransportProvider.syncIndexes(),
      Vehicle.syncIndexes(),
      Driver.syncIndexes(),
      Shipment.syncIndexes(),
      ShipmentCounter.syncIndexes(),
      ShipmentAssignment.syncIndexes(),
      ShipmentEvent.syncIndexes(),
      ShipmentDocument.syncIndexes(),
    ]);

    tempStorageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cargomesh-docs-test-'));
    setDocumentStorage(createLocalDocumentStorage({ rootDir: tempStorageDir }));

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'document_test_sessions',
      ttl: 3600,
    });

    app = createApp({
      corsOrigins: ['http://localhost:5173'],
      sessionSecret: 'test-session-secret-that-is-at-least-32-characters-long',
      sessionStore,
      nodeEnv: 'test',
      bcryptWorkFactor: 10,
      enableRateLimiting: false,
    });
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Organization.deleteMany({}),
      OrganizationMembership.deleteMany({}),
      TransportProvider.deleteMany({}),
      Vehicle.deleteMany({}),
      Driver.deleteMany({}),
      Shipment.deleteMany({}),
      ShipmentCounter.deleteMany({}),
      ShipmentAssignment.deleteMany({}),
      ShipmentEvent.collection.deleteMany({}),
      ShipmentDocument.collection.deleteMany({}),
      mongoose.connection.collection('document_test_sessions').deleteMany({}),
    ]);
    if (tempStorageDir) {
      await fsp.rm(tempStorageDir, { recursive: true, force: true });
      await fsp.mkdir(tempStorageDir, { recursive: true });
    }
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    setDocumentStorage(null);
    if (tempStorageDir) {
      await fsp.rm(tempStorageDir, { recursive: true, force: true });
    }
    await mongoose.connection.dropDatabase();
    await sessionStore?.close?.();
    await mongoose.disconnect();
  });

  async function registerAndLogin({ fullName, email, organizationName, role = null }) {
    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf-token').expect(200);
    const csrfToken = csrfRes.body.csrfToken;

    const regRes = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName,
        email,
        password: 'StrongPassword!2026',
        organizationName,
      })
      .expect(201);

    if (role && role !== 'organization_owner') {
      await OrganizationMembership.updateOne(
        { _id: regRes.body.membership.id },
        { $set: { role } },
      );
    }

    const meRes = await agent.get('/api/v1/auth/me').expect(200);
    const postCsrfRes = await agent.get('/api/v1/auth/csrf-token').expect(200);

    return {
      agent,
      csrfToken: postCsrfRes.body.csrfToken,
      user: meRes.body.user,
      organization: meRes.body.organization,
    };
  }

  async function addMemberToOrg({ organizationId, fullName, email, role }) {
    const passwordHash = await hashPassword('StrongPassword!2026', 10);
    const user = await User.create({
      fullName,
      email,
      normalizedEmail: email.toLowerCase(),
      passwordHash,
      accountStatus: 'active',
    });
    await OrganizationMembership.create({
      organization: organizationId,
      user: user._id,
      role,
      status: 'active',
    });

    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf-token').expect(200);
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({ email, password: 'StrongPassword!2026' })
      .expect(200);

    return {
      agent,
      csrfToken: loginRes.body.csrfToken,
      user: loginRes.body.user,
    };
  }

  async function createAssignedWorkflowFixtures(agent, csrfToken, suffix = '1') {
    const phoneDigit = Number.isFinite(Number(suffix)) ? suffix : String(suffix.charCodeAt(0) % 10);
    const provRes = await agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: `Awash Carrier ${suffix}`,
        contactName: 'Kebede Tadesse',
        phone: `+25191100001${phoneDigit}`,
        email: `carrier${suffix}@example.com`,
      })
      .expect(201);
    const providerId = provRes.body.provider.id;

    const vehRes = await agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', csrfToken)
      .send({
        transportProvider: providerId,
        registrationNumber: `ET-3-9001${suffix}`,
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
      })
      .expect(201);
    const vehicleId = vehRes.body.vehicle.id;

    const drvRes = await agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', csrfToken)
      .send({
        transportProvider: providerId,
        fullName: `Abebe Driver ${suffix}`,
        phone: `+25192200001${phoneDigit}`,
        licenseNumber: `LIC-DOC-${suffix}`,
        licenseClass: 'CE',
        licenseExpiryDate: '2099-01-01',
      })
      .expect(201);
    const driverId = drvRes.body.driver.id;

    const shipRes = await agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', csrfToken)
      .send({
        description: `Cargo ${suffix}`,
        cargoType: 'general_freight',
        weightKg: 6000,
        origin: { address: 'Bole Hub', city: 'Addis Ababa' },
        destination: { address: 'Dry Port', city: 'Modjo' },
        pickupDate: '2099-01-10',
        expectedDeliveryDate: '2099-01-12',
      })
      .expect(201);
    const shipmentId = shipRes.body.shipment.id;

    await agent
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('X-CSRF-Token', csrfToken)
      .send({ status: 'pending' })
      .expect(200);

    const asgRes = await agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', csrfToken)
      .send({
        shipment: shipmentId,
        transportProvider: providerId,
        vehicle: vehicleId,
        driver: driverId,
      })
      .expect(201);

    return {
      providerId,
      vehicleId,
      driverId,
      shipmentId,
      assignmentId: asgRes.body.assignment.id,
    };
  }

  async function advanceShipmentToInTransit(agent, csrfToken, shipmentId) {
    await agent
      .post(`/api/v1/shipments/${shipmentId}/pickup`)
      .set('X-CSRF-Token', csrfToken)
      .send({ driverConfirmed: true, notes: 'Picked up' })
      .expect(200);

    await agent
      .post(`/api/v1/shipments/${shipmentId}/in-transit`)
      .set('X-CSRF-Token', csrfToken)
      .send({ notes: 'En route to dry port' })
      .expect(200);
  }

  it('uploads valid PDF, JPEG, and PNG documents safely, verifies checksums & assignment links, and preserves delivery without required documents', async () => {
    const owner = await registerAndLogin({
      fullName: 'Owner Alpha',
      email: 'owner.docs1@example.com',
      organizationName: 'Alpha Freight',
    });

    const { shipmentId, assignmentId } = await createAssignedWorkflowFixtures(
      owner.agent,
      owner.csrfToken,
      'A',
    );
    await advanceShipmentToInTransit(owner.agent, owner.csrfToken, shipmentId);

    // 1. Upload JPEG cargo photo while shipment is in_transit
    const jpegUploadRes = await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'cargo_photo')
      .field('description', 'Loaded pallet seal check')
      .attach('file', SAMPLE_JPEG_BYTES, {
        filename: 'pallet-seal.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);

    const jpegDoc = jpegUploadRes.body.document;
    expect(jpegDoc).toMatchObject({
      shipmentId,
      assignmentId,
      documentType: 'cargo_photo',
      originalFilename: 'pallet-seal.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: SAMPLE_JPEG_BYTES.length,
      checksum: crypto.createHash('sha256').update(SAMPLE_JPEG_BYTES).digest('hex'),
      description: 'Loaded pallet seal check',
    });
    expect(jpegDoc).not.toHaveProperty('storageKey');
    expect(JSON.stringify(jpegDoc)).not.toContain(tempStorageDir);

    // 2. Confirm delivery WITHOUT uploading a POD first — existing flow still succeeds cleanly
    await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ receiverName: 'Solomon Desta', deliveryNotes: 'Delivered clean' })
      .expect(200);

    // 3. Upload PDF POD and PNG receipt AFTER delivery (associates with completed assignment)
    const pdfUploadRes = await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'proof_of_delivery')
      .field('description', 'Signed waybill')
      .attach('file', SAMPLE_PDF_BYTES, {
        filename: 'signed-waybill.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const pngUploadRes = await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'delivery_receipt')
      .attach('file', SAMPLE_PNG_BYTES, {
        filename: 'stamp-receipt.png',
        contentType: 'image/png',
      })
      .expect(201);

    expect(pdfUploadRes.body.document.assignmentId).toBe(assignmentId);
    expect(pngUploadRes.body.document.mimeType).toBe('image/png');
    expect(await countStoredFiles(tempStorageDir)).toBe(3);

    // Verify stored filename on disk is UUID-based rather than client filename
    const storedOrgFiles = await fsp.readdir(
      path.join(tempStorageDir, owner.organization.id),
    );
    expect(storedOrgFiles).toHaveLength(3);
    for (const storedName of storedOrgFiles) {
      expect(storedName).toMatch(/^[0-9a-f-]{36}\.(pdf|jpg|png)$/);
    }

    // 4. List documents metadata cleanly
    const listRes = await owner.agent
      .get(`/api/v1/shipments/${shipmentId}/documents`)
      .expect(200);
    expect(listRes.body.documents).toHaveLength(3);
    expect(listRes.body.pagination.total).toBe(3);

    // 5. Authenticated secure download with strict headers and exact byte match
    const downloadRes = await owner.agent
      .get(`/api/v1/documents/${pdfUploadRes.body.document.id}/download`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(downloadRes.headers['content-type']).toBe('application/pdf');
    expect(downloadRes.headers['content-disposition']).toContain('attachment;');
    expect(downloadRes.headers['content-disposition']).toContain('signed-waybill.pdf');
    expect(downloadRes.headers['x-content-type-options']).toBe('nosniff');
    expect(downloadRes.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(downloadRes.body, SAMPLE_PDF_BYTES)).toBe(0);

    // 6. Verify ShipmentDocument records are immutable at model & route level
    await expect(
      ShipmentDocument.updateOne(
        { _id: pdfUploadRes.body.document.id },
        { $set: { description: 'tampered' } },
      ),
    ).rejects.toThrow(/immutable/i);
  });

  it('rejects invalid signatures, executables, mismatched types, oversized/empty files, path traversal, and invalid shipment states', async () => {
    const owner = await registerAndLogin({
      fullName: 'Security Admin',
      email: 'security.docs@example.com',
      organizationName: 'Secure Logistics',
    });

    const { shipmentId } = await createAssignedWorkflowFixtures(
      owner.agent,
      owner.csrfToken,
      'B',
    );

    // Reject upload while shipment is only 'assigned' (not in_transit or delivered)
    const preTransitRes = await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'proof_of_delivery')
      .attach('file', SAMPLE_PDF_BYTES, 'early.pdf')
      .expect(409);
    expect(preTransitRes.body.error.code).toBe('INVALID_SHIPMENT_STATUS_FOR_DOCUMENT');

    await advanceShipmentToInTransit(owner.agent, owner.csrfToken, shipmentId);

    // Reject empty file
    const emptyRes = await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'other')
      .attach('file', Buffer.alloc(0), {
        filename: 'empty.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
    expect(emptyRes.body.error.code).toBe('EMPTY_DOCUMENT_FILE');

    // Reject executable MZ payload disguised as PDF
    const mzFakePdf = Buffer.from('MZ\x90\x00This is an executable pretending to be PDF %%EOF');
    const exeRes = await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'other')
      .attach('file', mzFakePdf, {
        filename: 'malware.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
    expect(exeRes.body.error.code).toBe('INVALID_DOCUMENT_SIGNATURE');

    // Reject SVG/HTML script payload disguised as PNG
    const svgFakePng = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'cargo_photo')
      .attach('file', svgFakePng, {
        filename: 'xss.png',
        contentType: 'image/png',
      })
      .expect(400);

    // Reject unsupported extension (.svg or .exe)
    await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'other')
      .attach('file', SAMPLE_PNG_BYTES, {
        filename: 'diagram.svg',
        contentType: 'image/png',
      })
      .expect(400);

    // Reject MIME mismatch (valid PNG bytes with PDF extension or wrong Content-Type)
    await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'other')
      .attach('file', SAMPLE_PNG_BYTES, {
        filename: 'disguised.pdf',
        contentType: 'image/png',
      })
      .expect(400);

    // Reject truncated PDF missing %%EOF
    await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'other')
      .attach('file', Buffer.from('%PDF-1.4\ntruncated content'), {
        filename: 'truncated.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);

    // Reject path traversal filenames in raw multipart Content-Disposition payloads
    const traversalBoundary = '----CargoMeshTraversalBoundary';
    const rawTraversalPayload = Buffer.concat([
      Buffer.from(
        `--${traversalBoundary}\r\nContent-Disposition: form-data; name="documentType"\r\n\r\nother\r\n` +
          `--${traversalBoundary}\r\nContent-Disposition: form-data; name="file"; filename="../../etc/passwd.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
        'utf8',
      ),
      SAMPLE_PDF_BYTES,
      Buffer.from(`\r\n--${traversalBoundary}--\r\n`, 'utf8'),
    ]);
    const traversalRes = await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .set('Content-Type', `multipart/form-data; boundary=${traversalBoundary}`)
      .send(rawTraversalPayload)
      .expect(400);
    expect(traversalRes.body.error.code).toBe('INVALID_FILENAME');

    // Reject oversized file (> 10 MB)
    const oversizedPayload = Buffer.alloc(10 * 1024 * 1024 + 512, 0x41);
    const largeRes = await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'other')
      .attach('file', oversizedPayload, {
        filename: 'huge.pdf',
        contentType: 'application/pdf',
      })
      .expect(413);
    expect(largeRes.body.error.code).toBe('FILE_TOO_LARGE');

    // Confirm zero invalid files persisted to DB or tempStorageDir
    expect(await ShipmentDocument.countDocuments({})).toBe(0);
    expect(await countStoredFiles(tempStorageDir)).toBe(0);

    // Storage adapter rejects path traversal & refuses to overwrite existing keys directly
    const isolatedStorage = createLocalDocumentStorage({ rootDir: tempStorageDir });
    await expect(
      isolatedStorage.putObject({ key: '../escape.pdf', buffer: SAMPLE_PDF_BYTES }),
    ).rejects.toMatchObject({ code: 'INVALID_STORAGE_KEY' });

    await isolatedStorage.putObject({
      key: `${owner.organization.id}/unique-test.pdf`,
      buffer: SAMPLE_PDF_BYTES,
    });
    await expect(
      isolatedStorage.putObject({
        key: `${owner.organization.id}/unique-test.pdf`,
        buffer: SAMPLE_PDF_BYTES,
      }),
    ).rejects.toMatchObject({ code: 'STORAGE_KEY_COLLISION' });
  });

  it('cleans up stored file safely when DB persistence fails and handles missing storage files on download', async () => {
    const owner = await registerAndLogin({
      fullName: 'Rollback Tester',
      email: 'rollback.docs@example.com',
      organizationName: 'Rollback Freight',
    });

    const { shipmentId } = await createAssignedWorkflowFixtures(
      owner.agent,
      owner.csrfToken,
      'C',
    );
    await advanceShipmentToInTransit(owner.agent, owner.csrfToken, shipmentId);

    // Simulate DB failure after file write -> file must be cleaned up automatically
    vi.spyOn(ShipmentDocument, 'create').mockRejectedValueOnce(new Error('Simulated DB error'));

    await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'proof_of_delivery')
      .attach('file', SAMPLE_PDF_BYTES, 'pod.pdf')
      .expect(500);

    expect(await ShipmentDocument.countDocuments({})).toBe(0);
    expect(await countStoredFiles(tempStorageDir)).toBe(0);

    // Upload valid file, remove file from storage manually, then verify download reports 404 DOCUMENT_FILE_MISSING
    const uploadRes = await owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', owner.csrfToken)
      .field('documentType', 'proof_of_delivery')
      .attach('file', SAMPLE_PDF_BYTES, 'pod.pdf')
      .expect(201);

    const docId = uploadRes.body.document.id;
    const rawDoc = await ShipmentDocument.findById(docId).lean();
    await fsp.unlink(path.join(tempStorageDir, rawDoc.storageKey));

    const missingRes = await owner.agent
      .get(`/api/v1/documents/${docId}/download`)
      .expect(404);
    expect(missingRes.body.error.code).toBe('DOCUMENT_FILE_MISSING');
  });

  it('enforces multi-tenant isolation, RBAC (viewer read/download only), CSRF, and invalid ID rejection', async () => {
    const org1Owner = await registerAndLogin({
      fullName: 'Org1 Owner',
      email: 'org1.docowner@example.com',
      organizationName: 'Org One Freight',
    });
    const org1Viewer = await addMemberToOrg({
      organizationId: org1Owner.organization.id,
      fullName: 'Org1 Viewer',
      email: 'org1.docviewer@example.com',
      role: 'viewer',
    });
    const org2Owner = await registerAndLogin({
      fullName: 'Org2 Owner',
      email: 'org2.docowner@example.com',
      organizationName: 'Org Two Freight',
    });

    const { shipmentId } = await createAssignedWorkflowFixtures(
      org1Owner.agent,
      org1Owner.csrfToken,
      'D',
    );
    await advanceShipmentToInTransit(org1Owner.agent, org1Owner.csrfToken, shipmentId);

    // CSRF rejection
    await org1Owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .field('documentType', 'proof_of_delivery')
      .attach('file', SAMPLE_PDF_BYTES, 'nocsrf.pdf')
      .expect(403);

    // Viewer write rejection (rejected before/at authorization)
    await org1Viewer.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', org1Viewer.csrfToken)
      .field('documentType', 'proof_of_delivery')
      .attach('file', SAMPLE_PDF_BYTES, 'viewer-blocked.pdf')
      .expect(403);

    // Owner uploads a document
    const uploadRes = await org1Owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', org1Owner.csrfToken)
      .field('documentType', 'proof_of_delivery')
      .attach('file', SAMPLE_PDF_BYTES, 'org1-pod.pdf')
      .expect(201);
    const docId = uploadRes.body.document.id;

    // Viewer CAN list and download within same organization
    const viewerList = await org1Viewer.agent
      .get(`/api/v1/shipments/${shipmentId}/documents`)
      .expect(200);
    expect(viewerList.body.documents).toHaveLength(1);

    await org1Viewer.agent.get(`/api/v1/documents/${docId}/download`).expect(200);

    // Cross-organization upload, list, and download are strictly blocked
    await org2Owner.agent
      .post(`/api/v1/shipments/${shipmentId}/documents`)
      .set('X-CSRF-Token', org2Owner.csrfToken)
      .field('documentType', 'proof_of_delivery')
      .attach('file', SAMPLE_PDF_BYTES, 'cross-org.pdf')
      .expect(404);

    await org2Owner.agent.get(`/api/v1/shipments/${shipmentId}/documents`).expect(404);
    await org2Owner.agent.get(`/api/v1/documents/${docId}/download`).expect(404);

    // Unauthenticated download rejected
    await request(app).get(`/api/v1/documents/${docId}/download`).expect(401);

    // Invalid IDs rejected
    await org1Owner.agent.get('/api/v1/documents/not-a-valid-id/download').expect(400);
  });
});
