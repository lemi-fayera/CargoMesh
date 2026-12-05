import { MongoStore } from 'connect-mongo';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnvFiles } from '../config/env.js';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { TransportProvider } from '../models/TransportProvider.js';
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
import { requireAssignableVehicle } from '../services/vehicle.service.js';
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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_vehicles_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_vehicles_test`;
  return parsed.toString();
}

const TEST_MONGODB_URI = resolveTestMongoDbUri();
const TEST_SESSION_SECRET = 'cargomesh-vehicles-test-secret-0123456789abcdef';

describe('Organization-Scoped Vehicle & Fleet API (MongoDB integration)', () => {
  let app;
  let sessionStore;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      User.syncIndexes(),
      Organization.syncIndexes(),
      OrganizationMembership.syncIndexes(),
      TransportProvider.syncIndexes(),
      Vehicle.syncIndexes(),
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'vehicle_test_sessions',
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
      TransportProvider.deleteMany({}),
      Vehicle.deleteMany({}),
      mongoose.connection.collection('vehicle_test_sessions').deleteMany({}),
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
        password: 'vehicle-test-passphrase',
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

  async function createProvider(sessionCtx, name) {
    const res = await sessionCtx.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', sessionCtx.csrfToken)
      .send({ name });
    expect(res.status).toBe(201);
    return res.body.provider;
  }

  async function createOrgMemberAgent({ organizationId, email, role }) {
    const password = 'member-vehicle-passphrase';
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

  it('creates a vehicle, validates required fields and capacity, and rejects privileged fields', async () => {
    const owner = await registerSession({
      fullName: 'Fleet Owner',
      email: 'fleet1@example.com',
      organizationName: 'Awash Shippers',
    });
    const provider = await createProvider(owner, 'Abay Transport');

    // Missing/invalid fields and capacity boundary checks
    for (const badCapacity of [0, -500, '15000', 250000]) {
      const badRes = await owner.agent
        .post('/api/v1/vehicles')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: provider.id,
          registrationNumber: 'ET 3-11111',
          vehicleType: 'heavy_truck',
          capacityKg: badCapacity,
        });
      expect(badRes.status).toBe(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    }

    const invalidOtherFields = await owner.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        transportProvider: 'bad-id',
        registrationNumber: '!',
        vehicleType: 'spaceship',
        manufactureYear: 1800,
        capacityKg: 10000,
      });
    expect(invalidOtherFields.status).toBe(400);
    expect(invalidOtherFields.body.error.details.length).toBeGreaterThanOrEqual(4);

    // Privileged fields rejected
    const privilegedAttempt = await owner.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        transportProvider: provider.id,
        registrationNumber: 'ET 3-22222',
        vehicleType: 'flatbed',
        capacityKg: 20000,
        organization: '507f1f77bcf86cd799439011',
        createdBy: '507f1f77bcf86cd799439012',
        operationalStatus: 'retired',
      });
    expect(privilegedAttempt.status).toBe(400);
    expect(privilegedAttempt.body.error.code).toBe('VALIDATION_ERROR');

    // Valid vehicle creation
    const createRes = await owner.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        transportProvider: provider.id,
        registrationNumber: '  et 3-45821 ',
        vehicleType: 'semi_trailer',
        make: 'Iveco',
        model: 'Trakker',
        manufactureYear: 2022,
        capacityKg: 35000,
        notes: '40ft container chassis',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.vehicle).toMatchObject({
      organizationId: owner.organization.id,
      transportProviderId: provider.id,
      transportProvider: {
        id: provider.id,
        name: 'Abay Transport',
        status: 'active',
      },
      registrationNumber: 'ET 3-45821',
      vehicleType: 'semi_trailer',
      make: 'Iveco',
      model: 'Trakker',
      manufactureYear: 2022,
      capacityKg: 35000,
      operationalStatus: 'operational',
      availabilityStatus: 'available',
      notes: '40ft container chassis',
      createdBy: owner.user.id,
      updatedBy: owner.user.id,
    });
    expect(createRes.body.vehicle.normalizedRegistrationNumber).toBeUndefined();
  });

  it('prevents duplicate registration numbers in the same organization but allows them across organizations', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'vega@example.com',
      organizationName: 'Org Alpha',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'vegb@example.com',
      organizationName: 'Org Beta',
    });

    const provA = await createProvider(orgA, 'Provider A');
    const provB = await createProvider(orgB, 'Provider B');

    const createA = await orgA.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: provA.id,
        registrationNumber: 'ET 3-99887',
        vehicleType: 'medium_truck',
        capacityKg: 12000,
      });
    expect(createA.status).toBe(201);

    // Same plate with different casing/spacing/hyphen rejected in Org A
    const dupA = await orgA.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: provA.id,
        registrationNumber: 'et399887',
        vehicleType: 'medium_truck',
        capacityKg: 12000,
      });
    expect(dupA.status).toBe(409);
    expect(dupA.body.error.code).toBe('VEHICLE_ALREADY_EXISTS');

    // Same plate allowed in Org B
    const createB = await orgB.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({
        transportProvider: provB.id,
        registrationNumber: 'ET 3-99887',
        vehicleType: 'medium_truck',
        capacityKg: 12000,
      });
    expect(createB.status).toBe(201);
  });

  it('rejects inactive or cross-organization providers on creation/reassignment and preserves vehicles when provider is deactivated', async () => {
    const orgA = await registerSession({
      fullName: 'Alpha Owner',
      email: 'provalpha@example.com',
      organizationName: 'Alpha Co',
    });
    const orgB = await registerSession({
      fullName: 'Beta Owner',
      email: 'provbeta@example.com',
      organizationName: 'Beta Co',
    });

    const activeProvA = await createProvider(orgA, 'Active Carrier A');
    const inactiveProvA = await createProvider(orgA, 'Inactive Carrier A');
    const provB = await createProvider(orgB, 'Foreign Carrier B');

    await orgA.agent
      .patch(`/api/v1/transport-providers/${inactiveProvA.id}/status`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ status: 'inactive' });

    // Inactive provider rejected on creation
    const inactiveCreate = await orgA.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: inactiveProvA.id,
        registrationNumber: 'ET 3-10101',
        vehicleType: 'light_truck',
        capacityKg: 5000,
      });
    expect(inactiveCreate.status).toBe(409);
    expect(inactiveCreate.body.error.code).toBe('PROVIDER_INACTIVE');

    // Cross-organization provider rejected on creation
    const foreignCreate = await orgA.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: provB.id,
        registrationNumber: 'ET 3-10102',
        vehicleType: 'light_truck',
        capacityKg: 5000,
      });
    expect(foreignCreate.status).toBe(404);
    expect(foreignCreate.body.error.code).toBe('PROVIDER_NOT_FOUND');

    // Create vehicle under active provider, then reassign to inactive fails
    const validCreate = await orgA.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: activeProvA.id,
        registrationNumber: 'ET 3-10103',
        vehicleType: 'heavy_truck',
        capacityKg: 18000,
      });
    expect(validCreate.status).toBe(201);
    const vehicleId = validCreate.body.vehicle.id;

    const reassignInactive = await orgA.agent
      .patch(`/api/v1/vehicles/${vehicleId}`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ transportProvider: inactiveProvA.id });
    expect(reassignInactive.status).toBe(409);
    expect(reassignInactive.body.error.code).toBe('PROVIDER_INACTIVE');

    // Deactivating the vehicle's own provider keeps the vehicle in historical records & allows unrelated edits
    await orgA.agent
      .patch(`/api/v1/transport-providers/${activeProvA.id}/status`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ status: 'inactive' });

    const providerVehiclesRes = await orgA.agent.get(
      `/api/v1/transport-providers/${activeProvA.id}/vehicles`,
    );
    expect(providerVehiclesRes.status).toBe(200);
    expect(providerVehiclesRes.body.vehicles).toHaveLength(1);
    expect(providerVehiclesRes.body.vehicles[0].transportProvider.status).toBe('inactive');

    const editNotesRes = await orgA.agent
      .patch(`/api/v1/vehicles/${vehicleId}`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ notes: 'Provider later deactivated' });
    expect(editNotesRes.status).toBe(200);
    expect(editNotesRes.body.vehicle.notes).toBe('Provider later deactivated');
  });

  it('supports listing, search, filters, pagination, updates without altering availability, and retired status rules', async () => {
    const owner = await registerSession({
      fullName: 'Fleet Manager',
      email: 'mgr@example.com',
      organizationName: 'Fleet Co',
    });
    const prov1 = await createProvider(owner, 'Carrier One');
    const prov2 = await createProvider(owner, 'Carrier Two');

    const created = {};
    for (const spec of [
      { reg: 'ET 3-40001', prov: prov1.id, type: 'heavy_truck', cap: 20000 },
      { reg: 'ET 3-10001', prov: prov1.id, type: 'light_truck', cap: 4000 },
      { reg: 'ET 3-20001', prov: prov2.id, type: 'refrigerated', cap: 15000 },
      { reg: 'ET 3-30001', prov: prov2.id, type: 'flatbed', cap: 30000 },
    ]) {
      const res = await owner.agent
        .post('/api/v1/vehicles')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: spec.prov,
          registrationNumber: spec.reg,
          vehicleType: spec.type,
          capacityKg: spec.cap,
        });
      expect(res.status).toBe(201);
      created[spec.reg] = res.body.vehicle;
    }

    // Put ET 3-20001 in maintenance -> automatically unavailable, cannot be marked available while in maintenance
    const maintRes = await owner.agent
      .patch(`/api/v1/vehicles/${created['ET 3-20001'].id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ operationalStatus: 'maintenance' });
    expect(maintRes.status).toBe(200);
    expect(maintRes.body.vehicle.operationalStatus).toBe('maintenance');
    expect(maintRes.body.vehicle.availabilityStatus).toBe('unavailable');

    const availInMaint = await owner.agent
      .patch(`/api/v1/vehicles/${created['ET 3-20001'].id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ availabilityStatus: 'available' });
    expect(availInMaint.status).toBe(409);
    expect(availInMaint.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Retire ET 3-30001 -> automatically unavailable; cannot become available without explicit operational transition
    const retireWithAvail = await owner.agent
      .patch(`/api/v1/vehicles/${created['ET 3-30001'].id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ operationalStatus: 'retired', availabilityStatus: 'available' });
    expect(retireWithAvail.status).toBe(409);

    const retireRes = await owner.agent
      .patch(`/api/v1/vehicles/${created['ET 3-30001'].id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ operationalStatus: 'retired' });
    expect(retireRes.status).toBe(200);
    expect(retireRes.body.vehicle.operationalStatus).toBe('retired');
    expect(retireRes.body.vehicle.availabilityStatus).toBe('unavailable');

    const retiredAvailAttempt = await owner.agent
      .patch(`/api/v1/vehicles/${created['ET 3-30001'].id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ availabilityStatus: 'available' });
    expect(retiredAvailAttempt.status).toBe(409);
    expect(retiredAvailAttempt.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Retired vehicle rejected by assignment eligibility guard
    await expect(
      requireAssignableVehicle({
        organizationId: owner.organization.id,
        vehicleId: created['ET 3-30001'].id,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'VEHICLE_NOT_ASSIGNABLE',
    });

    // Editing unrelated vehicle fields does NOT change availabilityStatus
    const makeUnavailable = await owner.agent
      .patch(`/api/v1/vehicles/${created['ET 3-10001'].id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ availabilityStatus: 'unavailable' });
    expect(makeUnavailable.status).toBe(200);
    expect(makeUnavailable.body.vehicle.availabilityStatus).toBe('unavailable');

    const editAfterUnavailable = await owner.agent
      .patch(`/api/v1/vehicles/${created['ET 3-10001'].id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ make: 'Isuzu', model: 'FSR' });
    expect(editAfterUnavailable.status).toBe(200);
    expect(editAfterUnavailable.body.vehicle.availabilityStatus).toBe('unavailable');

    // Deterministic pagination & listing
    const page1 = await owner.agent.get('/api/v1/vehicles?page=1&limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.vehicles.map((v) => v.registrationNumber)).toEqual([
      'ET 3-10001',
      'ET 3-20001',
    ]);
    expect(page1.body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 4,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    // Search + provider filter + operational/availability filters
    const searchRes = await owner.agent.get('/api/v1/vehicles?search=40001');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.vehicles.map((v) => v.registrationNumber)).toEqual(['ET 3-40001']);

    const providerFilterRes = await owner.agent.get(`/api/v1/vehicles?providerId=${prov2.id}`);
    expect(providerFilterRes.status).toBe(200);
    expect(providerFilterRes.body.vehicles.map((v) => v.registrationNumber)).toEqual([
      'ET 3-20001',
      'ET 3-30001',
    ]);

    const statusFilterRes = await owner.agent.get(
      '/api/v1/vehicles?operationalStatus=operational&availabilityStatus=available',
    );
    expect(statusFilterRes.status).toBe(200);
    expect(statusFilterRes.body.vehicles.map((v) => v.registrationNumber)).toEqual(['ET 3-40001']);

    // Detail + invalid ID checks
    const detailRes = await owner.agent.get(`/api/v1/vehicles/${created['ET 3-40001'].id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.vehicle.registrationNumber).toBe('ET 3-40001');

    const badIdRes = await owner.agent.get('/api/v1/vehicles/not-an-object-id');
    expect(badIdRes.status).toBe(400);
    expect(badIdRes.body.error.code).toBe('INVALID_VEHICLE_ID');
  });

  it('enforces multi-tenant isolation and RBAC permissions on vehicles and provider vehicle listings', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'isoa@example.com',
      organizationName: 'Iso Org A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'isob@example.com',
      organizationName: 'Iso Org B',
    });

    const provA = await createProvider(orgA, 'Iso Provider A');
    const vehicleA = (
      await orgA.agent
        .post('/api/v1/vehicles')
        .set('X-CSRF-Token', orgA.csrfToken)
        .send({
          transportProvider: provA.id,
          registrationNumber: 'ET 3-77777',
          vehicleType: 'tanker',
          capacityKg: 25000,
        })
    ).body.vehicle;

    // Cross-tenant isolation
    expect(
      (
        await orgB.agent
          .get(`/api/v1/vehicles?organizationId=${orgA.organization.id}`)
          .set('X-Organization-Id', orgA.organization.id)
      ).body.vehicles,
    ).toEqual([]);
    expect((await orgB.agent.get(`/api/v1/vehicles/${vehicleA.id}`)).status).toBe(404);
    expect(
      (
        await orgB.agent
          .patch(`/api/v1/vehicles/${vehicleA.id}`)
          .set('X-CSRF-Token', orgB.csrfToken)
          .send({ notes: 'Tamper' })
      ).status,
    ).toBe(404);
    expect(
      (
        await orgB.agent
          .patch(`/api/v1/vehicles/${vehicleA.id}/status`)
          .set('X-CSRF-Token', orgB.csrfToken)
          .send({ availabilityStatus: 'unavailable' })
      ).status,
    ).toBe(404);
    expect(
      (await orgB.agent.get(`/api/v1/transport-providers/${provA.id}/vehicles`)).status,
    ).toBe(404);

    // Role checks within Org A
    const viewer = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'vviewer@example.com',
      role: 'viewer',
    });
    const dispatcher = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'vdisp@example.com',
      role: 'dispatcher',
    });
    const opsManager = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'vops@example.com',
      role: 'operations_manager',
    });

    // Read allowed for viewer & dispatcher
    expect((await viewer.agent.get('/api/v1/vehicles')).status).toBe(200);
    expect((await viewer.agent.get(`/api/v1/vehicles/${vehicleA.id}`)).status).toBe(200);
    expect(
      (await dispatcher.agent.get(`/api/v1/transport-providers/${provA.id}/vehicles`)).status,
    ).toBe(200);

    // Mutations blocked for viewer & dispatcher
    for (const actor of [viewer, dispatcher]) {
      expect(
        (
          await actor.agent
            .post('/api/v1/vehicles')
            .set('X-CSRF-Token', actor.csrfToken)
            .send({
              transportProvider: provA.id,
              registrationNumber: 'ET 3-88888',
              vehicleType: 'van',
              capacityKg: 2500,
            })
        ).status,
      ).toBe(403);

      expect(
        (
          await actor.agent
            .patch(`/api/v1/vehicles/${vehicleA.id}`)
            .set('X-CSRF-Token', actor.csrfToken)
            .send({ notes: 'Denied' })
        ).status,
      ).toBe(403);

      expect(
        (
          await actor.agent
            .patch(`/api/v1/vehicles/${vehicleA.id}/status`)
            .set('X-CSRF-Token', actor.csrfToken)
            .send({ availabilityStatus: 'unavailable' })
        ).status,
      ).toBe(403);
    }

    // Operations manager can manage vehicles
    const opsUpdate = await opsManager.agent
      .patch(`/api/v1/vehicles/${vehicleA.id}`)
      .set('X-CSRF-Token', opsManager.csrfToken)
      .send({ notes: 'Verified by ops' });
    expect(opsUpdate.status).toBe(200);
    expect(opsUpdate.body.vehicle.updatedBy).toBe(opsManager.userId);
  });
});
