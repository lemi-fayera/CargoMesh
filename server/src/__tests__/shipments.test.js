import { MongoStore } from 'connect-mongo';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnvFiles } from '../config/env.js';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { Shipment } from '../models/Shipment.js';
import { ShipmentCounter } from '../models/ShipmentCounter.js';
import { ShipmentEvent } from '../models/ShipmentEvent.js';
import { User } from '../models/User.js';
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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_shipments_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_shipments_test`;
  return parsed.toString();
}

const TEST_MONGODB_URI = resolveTestMongoDbUri();
const TEST_SESSION_SECRET = 'cargomesh-shipments-test-secret-0123456789abcdef';

function buildValidShipmentPayload(overrides = {}) {
  return {
    description: 'Roasted Coffee Beans Export Lot 42',
    cargoType: 'palletized',
    weightKg: 12500,
    origin: {
      address: 'Bole Cargo Warehouse 4',
      city: 'Addis Ababa',
      region: 'Addis Ababa',
    },
    destination: {
      address: 'Port Terminal Gate 7',
      city: 'Djibouti City',
      region: 'Djibouti',
    },
    pickupDate: '2026-12-10',
    expectedDeliveryDate: '2026-12-14',
    notes: 'Requires moisture-sealed tarpaulin',
    ...overrides,
  };
}

describe('Organization-Scoped Shipment Management API (MongoDB integration)', () => {
  let app;
  let sessionStore;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      User.syncIndexes(),
      Organization.syncIndexes(),
      OrganizationMembership.syncIndexes(),
      Shipment.syncIndexes(),
      ShipmentCounter.syncIndexes(),
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'shipment_test_sessions',
      ttl: 3600,
    });

    app = createApp({
      corsOrigins: ['http://localhost:5173'],
      sessionSecret: TEST_SESSION_SECRET,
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
      Shipment.deleteMany({}),
      ShipmentCounter.deleteMany({}),
      ShipmentEvent.collection.deleteMany({}),
      mongoose.connection.collection('shipment_test_sessions').deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  async function registerSession({ fullName, email, organizationName }) {
    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf-token');
    const regRes = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({
        fullName,
        email,
        password: 'shipment-test-passphrase',
        organizationName,
      });

    expect(regRes.status).toBe(201);
    return {
      agent,
      csrfToken: regRes.body.csrfToken,
      user: regRes.body.user,
      organization: regRes.body.organization,
    };
  }

  async function createOrgMemberAgent({ organizationId, email, role }) {
    const password = 'member-shipment-passphrase';
    const passwordHash = await hashPassword(password, 10);
    const user = await User.create({
      fullName: `Role ${role}`,
      email,
      passwordHash,
      accountStatus: 'active',
      emailVerified: false,
    });
    await OrganizationMembership.create({
      user: user._id,
      organization: organizationId,
      role,
      status: 'active',
    });

    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf-token');
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({ email, password });

    expect(loginRes.status).toBe(200);
    return {
      agent,
      csrfToken: loginRes.body.csrfToken,
      userId: String(user._id),
    };
  }

  it('creates a draft shipment with server-generated shipmentNumber and enforces weight, date, and operator validation', async () => {
    const owner = await registerSession({
      fullName: 'Shipment Owner',
      email: 'ship_owner1@example.com',
      organizationName: 'Awash Exporters',
    });

    const createRes = await owner.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send(
        buildValidShipmentPayload({
          description: '  Roasted  Coffee  Lot 42 ',
          origin: {
            address: '  Bole Cargo Terminal 4 ',
            city: '  Addis Ababa ',
            region: ' Addis Ababa ',
          },
        }),
      );

    expect(createRes.status).toBe(201);
    const year = new Date().getUTCFullYear();
    expect(createRes.body.shipment).toMatchObject({
      organizationId: owner.organization.id,
      shipmentNumber: `SHP-${year}-00001`,
      description: 'Roasted Coffee Lot 42',
      cargoType: 'palletized',
      weightKg: 12500,
      origin: {
        address: 'Bole Cargo Terminal 4',
        city: 'Addis Ababa',
        region: 'Addis Ababa',
      },
      destination: {
        address: 'Port Terminal Gate 7',
        city: 'Djibouti City',
        region: 'Djibouti',
      },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-14',
      status: 'draft',
      notes: 'Requires moisture-sealed tarpaulin',
    });
    expect(createRes.body.shipment).not.toHaveProperty('normalizedDescription');
    expect(createRes.body.shipment).not.toHaveProperty('__v');
    expect(createRes.body.shipment.origin).not.toHaveProperty('normalizedCity');

    // Invalid weight, bad calendar date, invalid cargoType, missing city
    const invalidRes = await owner.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        description: 'No',
        cargoType: 'spaceship',
        weightKg: -10,
        origin: { address: 'X', city: '' },
        destination: { address: 'Dest St 1', city: 'Adama' },
        pickupDate: '2026-02-30',
        expectedDeliveryDate: '2026-12-10Tgarbage',
      });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidRes.body.error.details.map((d) => d.field)).toEqual(
      expect.arrayContaining([
        'description',
        'cargoType',
        'weightKg',
        'origin.address',
        'origin.city',
        'pickupDate',
        'expectedDeliveryDate',
      ]),
    );

    // Excess weight & non-numeric weight
    const overweightRes = await owner.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send(buildValidShipmentPayload({ weightKg: 999999 }));
    expect(overweightRes.status).toBe(400);

    const stringWeightRes = await owner.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send(buildValidShipmentPayload({ weightKg: '1500' }));
    expect(stringWeightRes.status).toBe(400);

    // Expected delivery date preceding pickup date
    const badDateOrderRes = await owner.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send(
        buildValidShipmentPayload({
          pickupDate: '2026-12-20',
          expectedDeliveryDate: '2026-12-18',
        }),
      );
    expect(badDateOrderRes.status).toBe(400);
    expect(badDateOrderRes.body.error.details[0].field).toBe('expectedDeliveryDate');

    // Privileged fields rejected
    const privRes = await owner.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send(
        buildValidShipmentPayload({
          shipmentNumber: 'CLIENT-SUPPLIED-999',
          status: 'pending',
          organization: new mongoose.Types.ObjectId().toString(),
        }),
      );
    expect(privRes.status).toBe(400);

    // Arbitrary MongoDB operators rejected
    const operatorRes = await owner.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send(
        buildValidShipmentPayload({
          origin: { address: 'Gate 1', city: { $ne: '' } },
        }),
      );
    expect(operatorRes.status).toBe(400);
  });

  it('generates unique sequential shipment numbers safely under concurrent bursts per organization', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'ship_conc_a@example.com',
      organizationName: 'Concurrent Org A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'ship_conc_b@example.com',
      organizationName: 'Concurrent Org B',
    });

    const concurrentA = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        orgA.agent
          .post('/api/v1/shipments')
          .set('X-CSRF-Token', orgA.csrfToken)
          .send(buildValidShipmentPayload({ description: `Concurrent Batch A #${idx}` })),
      ),
    );

    expect(concurrentA.every((r) => r.status === 201)).toBe(true);
    const numbersA = concurrentA.map((r) => r.body.shipment.shipmentNumber);
    expect(new Set(numbersA).size).toBe(8);
    expect([...numbersA].sort()).toEqual(
      Array.from({ length: 8 }, (_, i) => `SHP-${new Date().getUTCFullYear()}-${String(i + 1).padStart(5, '0')}`),
    );

    // Organization B has an isolated independent sequence starting at 00001
    const firstB = await orgB.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', orgB.csrfToken)
      .send(buildValidShipmentPayload({ description: 'Org B First Shipment' }));
    expect(firstB.status).toBe(201);
    expect(firstB.body.shipment.shipmentNumber).toBe(`SHP-${new Date().getUTCFullYear()}-00001`);
  });

  it('enforces lifecycle status transitions, prevents invalid/backward transitions, and blocks edits to cancelled shipments', async () => {
    const owner = await registerSession({
      fullName: 'Lifecycle Owner',
      email: 'ship_life@example.com',
      organizationName: 'Lifecycle Freight Co',
    });

    const createRes = await owner.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send(buildValidShipmentPayload());
    expect(createRes.status).toBe(201);
    const shipmentId = createRes.body.shipment.id;
    expect(createRes.body.shipment.status).toBe('draft');

    // Ordinary PATCH preserves draft status and checks date invariant against stored dates
    const badPartialDatePatch = await owner.agent
      .patch(`/api/v1/shipments/${shipmentId}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ pickupDate: '2026-12-25' }); // existing expectedDeliveryDate is 2026-12-14
    expect(badPartialDatePatch.status).toBe(400);

    const editDraft = await owner.agent
      .patch(`/api/v1/shipments/${shipmentId}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ weightKg: 14250.5, notes: 'Updated pallet count' });
    expect(editDraft.status).toBe(200);
    expect(editDraft.body.shipment.weightKg).toBe(14250.5);
    expect(editDraft.body.shipment.status).toBe('draft');

    // Cannot pass status on ordinary PATCH
    const hijackStatusPatch = await owner.agent
      .patch(`/api/v1/shipments/${shipmentId}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'pending' });
    expect(hijackStatusPatch.status).toBe(400);

    // Submit draft -> pending
    const submitRes = await owner.agent
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'pending' });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.shipment.status).toBe('pending');

    // Unsupported lifecycle statuses rejected as validation error
    const unsupportedStatusRes = await owner.agent
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'in_transit' });
    expect(unsupportedStatusRes.status).toBe(400);

    // Invalid transition pending -> draft rejected with 409
    const revertToDraftRes = await owner.agent
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'draft' });
    expect(revertToDraftRes.status).toBe(409);
    expect(revertToDraftRes.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Cancel pending -> cancelled
    const cancelRes = await owner.agent
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'cancelled' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.shipment.status).toBe('cancelled');

    // Cancelled shipments cannot be edited
    const editCancelledRes = await owner.agent
      .patch(`/api/v1/shipments/${shipmentId}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ description: 'Cannot mutate cancelled shipment' });
    expect(editCancelledRes.status).toBe(409);
    expect(editCancelledRes.body.error.code).toBe('SHIPMENT_CANCELLED_IMMUTABLE');

    // Cancelled shipments cannot transition back
    const reactivateCancelledRes = await owner.agent
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'pending' });
    expect(reactivateCancelledRes.status).toBe(409);
    expect(reactivateCancelledRes.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('supports search by shipmentNumber/description, filtering by status, cargoType, originCity, destinationCity, and pagination', async () => {
    const owner = await registerSession({
      fullName: 'Search Owner',
      email: 'ship_search@example.com',
      organizationName: 'Search Logistics PLC',
    });

    const s1 = (
      await owner.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send(
          buildValidShipmentPayload({
            description: 'Medical Cold Storage Vaccines',
            cargoType: 'cold_chain',
            origin: { address: 'Pharma Hub 1', city: 'Addis Ababa' },
            destination: { address: 'Clinic Depot', city: 'Hawassa' },
          }),
        )
    ).body.shipment;

    const s2 = (
      await owner.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send(
          buildValidShipmentPayload({
            description: 'Cement Bulk Bags 40T',
            cargoType: 'bulk_dry',
            weightKg: 40000,
            origin: { address: 'Quarry Plant', city: 'Mugher' },
            destination: { address: 'Site 9', city: 'Adama' },
          }),
        )
    ).body.shipment;

    const s3 = (
      await owner.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send(
          buildValidShipmentPayload({
            description: 'Industrial Excavator Parts',
            cargoType: 'machinery',
            origin: { address: 'Dry Port Gate 2', city: 'Modjo' },
            destination: { address: 'Plant 3', city: 'Adama' },
          }),
        )
    ).body.shipment;

    await owner.agent
      .patch(`/api/v1/shipments/${s2.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'pending' });

    await owner.agent
      .patch(`/api/v1/shipments/${s3.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'cancelled' });

    // Pagination & newest-first sort
    const page1 = await owner.agent.get('/api/v1/shipments?page=1&limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.shipments.map((s) => s.id)).toEqual([s3.id, s2.id]);
    expect(page1.body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    const page2 = await owner.agent.get('/api/v1/shipments?page=2&limit=2');
    expect(page2.status).toBe(200);
    expect(page2.body.shipments.map((s) => s.id)).toEqual([s1.id]);

    // Search by shipmentNumber
    const numSearch = await owner.agent.get(
      `/api/v1/shipments?search=${encodeURIComponent(s2.shipmentNumber)}`,
    );
    expect(numSearch.status).toBe(200);
    expect(numSearch.body.shipments).toHaveLength(1);
    expect(numSearch.body.shipments[0].id).toBe(s2.id);

    // Search by cargo description
    const descSearch = await owner.agent.get('/api/v1/shipments?search=vaccines');
    expect(descSearch.status).toBe(200);
    expect(descSearch.body.shipments).toHaveLength(1);
    expect(descSearch.body.shipments[0].id).toBe(s1.id);

    // Filter by status & cargoType
    const pendingRes = await owner.agent.get('/api/v1/shipments?status=pending&cargoType=bulk_dry');
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.shipments.map((s) => s.id)).toEqual([s2.id]);

    // Filter by originCity & destinationCity
    const cityFilterRes = await owner.agent.get(
      '/api/v1/shipments?originCity=modjo&destinationCity=adama',
    );
    expect(cityFilterRes.status).toBe(200);
    expect(cityFilterRes.body.shipments.map((s) => s.id)).toEqual([s3.id]);
  });

  it('enforces organization isolation, RBAC (only viewer is read-only; dispatcher can manage), invalid IDs, and CSRF', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'ship_rbac_a@example.com',
      organizationName: 'RBAC Shippers A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'ship_rbac_b@example.com',
      organizationName: 'RBAC Shippers B',
    });

    const shipmentA = (
      await orgA.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', orgA.csrfToken)
        .send(buildValidShipmentPayload())
    ).body.shipment;

    // Cross-organization access returns 404
    const crossGet = await orgB.agent.get(`/api/v1/shipments/${shipmentA.id}`);
    expect(crossGet.status).toBe(404);
    expect(crossGet.body.error.code).toBe('SHIPMENT_NOT_FOUND');

    const crossPatch = await orgB.agent
      .patch(`/api/v1/shipments/${shipmentA.id}`)
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({ description: 'Cross org hack' });
    expect(crossPatch.status).toBe(404);

    const crossStatus = await orgB.agent
      .patch(`/api/v1/shipments/${shipmentA.id}/status`)
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({ status: 'pending' });
    expect(crossStatus.status).toBe(404);

    // Invalid ID returns 400 INVALID_SHIPMENT_ID
    const invalidIdRes = await orgA.agent.get('/api/v1/shipments/invalid-id');
    expect(invalidIdRes.status).toBe(400);
    expect(invalidIdRes.body.error.code).toBe('INVALID_SHIPMENT_ID');

    // Missing CSRF fails with 403
    const missingCsrf = await orgA.agent
      .post('/api/v1/shipments')
      .send(buildValidShipmentPayload());
    expect(missingCsrf.status).toBe(403);

    // Viewer is read-only
    const viewer = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'viewer_ship@example.com',
      role: 'viewer',
    });
    expect((await viewer.agent.get('/api/v1/shipments')).status).toBe(200);
    expect((await viewer.agent.get(`/api/v1/shipments/${shipmentA.id}`)).status).toBe(200);
    expect(
      (
        await viewer.agent
          .post('/api/v1/shipments')
          .set('X-CSRF-Token', viewer.csrfToken)
          .send(buildValidShipmentPayload())
      ).status,
    ).toBe(403);
    expect(
      (
        await viewer.agent
          .patch(`/api/v1/shipments/${shipmentA.id}`)
          .set('X-CSRF-Token', viewer.csrfToken)
          .send({ notes: 'Viewer blocked' })
      ).status,
    ).toBe(403);
    expect(
      (
        await viewer.agent
          .patch(`/api/v1/shipments/${shipmentA.id}/status`)
          .set('X-CSRF-Token', viewer.csrfToken)
          .send({ status: 'pending' })
      ).status,
    ).toBe(403);

    // Dispatcher, operations_manager, organization_admin CAN manage shipments
    for (const role of ['dispatcher', 'operations_manager', 'organization_admin']) {
      const manager = await createOrgMemberAgent({
        organizationId: orgA.organization.id,
        email: `${role}_ship@example.com`,
        role,
      });

      const created = await manager.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', manager.csrfToken)
        .send(buildValidShipmentPayload({ description: `Managed by ${role}` }));
      expect(created.status).toBe(201);

      const patched = await manager.agent
        .patch(`/api/v1/shipments/${created.body.shipment.id}`)
        .set('X-CSRF-Token', manager.csrfToken)
        .send({ notes: `Updated by ${role}` });
      expect(patched.status).toBe(200);

      const transitioned = await manager.agent
        .patch(`/api/v1/shipments/${created.body.shipment.id}/status`)
        .set('X-CSRF-Token', manager.csrfToken)
        .send({ status: 'pending' });
      expect(transitioned.status).toBe(200);
      expect(transitioned.body.shipment.status).toBe('pending');
    }
  });
});
