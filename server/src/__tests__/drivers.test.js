import { MongoStore } from 'connect-mongo';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnvFiles } from '../config/env.js';
import { Driver } from '../models/Driver.js';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { TransportProvider } from '../models/TransportProvider.js';
import { User } from '../models/User.js';
import { requireAssignableDriver } from '../services/driver.service.js';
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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_drivers_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_drivers_test`;
  return parsed.toString();
}

const TEST_MONGODB_URI = resolveTestMongoDbUri();
const TEST_SESSION_SECRET = 'cargomesh-drivers-test-secret-0123456789abcdef';

describe('Organization-Scoped Driver Management API (MongoDB integration)', () => {
  let app;
  let sessionStore;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      User.syncIndexes(),
      Organization.syncIndexes(),
      OrganizationMembership.syncIndexes(),
      TransportProvider.syncIndexes(),
      Driver.syncIndexes(),
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'driver_test_sessions',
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
      Driver.deleteMany({}),
      mongoose.connection.collection('driver_test_sessions').deleteMany({}),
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
        password: 'driver-test-passphrase',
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
    const password = 'member-driver-passphrase';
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

  it('creates a driver, validates fields cleanly, and rejects privileged fields', async () => {
    const owner = await registerSession({
      fullName: 'Driver Owner',
      email: 'driverowner1@example.com',
      organizationName: 'Awash Shippers',
    });
    const provider = await createProvider(owner, 'Abyssinia Haulage');

    const createRes = await owner.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        transportProvider: provider.id,
        fullName: '  Abebe   Bikila  ',
        phone: ' +251 911  223344 ',
        email: '  ABEBE.BIKILA@Example.COM ',
        licenseNumber: 'et-dl 4455/26',
        licenseClass: '  Heavy Truck CE ',
        licenseExpiryDate: '2029-08-15',
        notes: '  Certified for refrigerated corridor  ',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.driver).toMatchObject({
      organizationId: owner.organization.id,
      transportProviderId: provider.id,
      transportProvider: {
        id: provider.id,
        name: 'Abyssinia Haulage',
        status: 'active',
      },
      fullName: 'Abebe Bikila',
      phone: '+251 911 223344',
      email: 'abebe.bikila@example.com',
      licenseNumber: 'ET-DL 4455/26',
      licenseClass: 'Heavy Truck CE',
      licenseExpiryDate: '2029-08-15',
      isLicenseExpired: false,
      notes: 'Certified for refrigerated corridor',
      status: 'active',
    });
    expect(createRes.body.driver).not.toHaveProperty('normalizedName');
    expect(createRes.body.driver).not.toHaveProperty('normalizedLicenseNumber');
    expect(createRes.body.driver).not.toHaveProperty('__v');

    const invalidCalendarRes = await owner.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        transportProvider: provider.id,
        fullName: 'Bad Date Driver',
        phone: '+251911000001',
        licenseNumber: 'ET-BAD-DATE-1',
        licenseClass: 'Class C',
        licenseExpiryDate: '2026-02-30',
      });
    expect(invalidCalendarRes.status).toBe(400);
    expect(invalidCalendarRes.body.error.code).toBe('VALIDATION_ERROR');

    const invalidFieldsRes = await owner.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        transportProvider: 'invalid-id',
        fullName: 'A',
        phone: '------',
        email: 'not-an-email',
        licenseNumber: 'X',
        licenseClass: '',
        licenseExpiryDate: 'not-a-date',
      });
    expect(invalidFieldsRes.status).toBe(400);
    expect(invalidFieldsRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidFieldsRes.body.error.details.map((d) => d.field)).toEqual(
      expect.arrayContaining([
        'transportProvider',
        'fullName',
        'phone',
        'email',
        'licenseNumber',
        'licenseClass',
        'licenseExpiryDate',
      ]),
    );

    const privilegedRes = await owner.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        transportProvider: provider.id,
        fullName: 'Valid Name',
        phone: '+251911000002',
        licenseNumber: 'ET-990011',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-01-01',
        organization: new mongoose.Types.ObjectId().toString(),
        normalizedLicenseNumber: 'SPOOFED',
        status: 'inactive',
      });
    expect(privilegedRes.status).toBe(400);
    expect(privilegedRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces organization-scoped normalized licence uniqueness while allowing reuse across organizations', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'drv_orga@example.com',
      organizationName: 'Org A Freight',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'drv_orgb@example.com',
      organizationName: 'Org B Freight',
    });

    const providerA1 = await createProvider(orgA, 'Provider A1');
    const providerA2 = await createProvider(orgA, 'Provider A2');
    const providerB1 = await createProvider(orgB, 'Provider B1');

    const firstA = await orgA.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: providerA1.id,
        fullName: 'Dawit Tadesse',
        phone: '+251911111111',
        licenseNumber: 'et-dl 4455/26',
        licenseClass: 'Heavy CE',
        licenseExpiryDate: '2029-12-31',
      });
    expect(firstA.status).toBe(201);

    const dupA = await orgA.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: providerA2.id,
        fullName: 'Another Driver',
        phone: '+251911222222',
        licenseNumber: 'ETDL445526',
        licenseClass: 'Heavy CE',
        licenseExpiryDate: '2030-01-01',
      });
    expect(dupA.status).toBe(409);
    expect(dupA.body.error.code).toBe('DRIVER_LICENSE_ALREADY_EXISTS');

    const secondA = await orgA.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: providerA2.id,
        fullName: 'Kebede Alemu',
        phone: '+251911333333',
        licenseNumber: 'ET-DL-8899',
        licenseClass: 'Medium C',
        licenseExpiryDate: '2029-06-01',
      });
    expect(secondA.status).toBe(201);

    const updateConflict = await orgA.agent
      .patch(`/api/v1/drivers/${secondA.body.driver.id}`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ licenseNumber: 'et dl 4455-26' });
    expect(updateConflict.status).toBe(409);
    expect(updateConflict.body.error.code).toBe('DRIVER_LICENSE_ALREADY_EXISTS');

    const sameInOrgB = await orgB.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({
        transportProvider: providerB1.id,
        fullName: 'Cross Org Driver',
        phone: '+251922111111',
        licenseNumber: 'ETDL445526',
        licenseClass: 'Heavy CE',
        licenseExpiryDate: '2029-12-31',
      });
    expect(sameInOrgB.status).toBe(201);
  });

  it('requires active same-organization provider on create/reassignment and keeps historical drivers readable/editable when provider becomes inactive', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'drv_prov_a@example.com',
      organizationName: 'Provider Link Org A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'drv_prov_b@example.com',
      organizationName: 'Provider Link Org B',
    });

    const activeProvider = await createProvider(orgA, 'Active Carrier');
    const deactivatedProvider = await createProvider(orgA, 'Retiring Carrier');
    const foreignProvider = await createProvider(orgB, 'Foreign Carrier');

    const driverRes = await orgA.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: deactivatedProvider.id,
        fullName: 'Historical Driver',
        phone: '+251911555555',
        licenseNumber: 'ETH-HIST-01',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-09-01',
      });
    expect(driverRes.status).toBe(201);
    const driverId = driverRes.body.driver.id;

    // Deactivate provider
    const deactivateProvRes = await orgA.agent
      .patch(`/api/v1/transport-providers/${deactivatedProvider.id}/status`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ status: 'inactive' });
    expect(deactivateProvRes.status).toBe(200);

    // Creating new driver for inactive provider fails
    const createInactiveProvRes = await orgA.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: deactivatedProvider.id,
        fullName: 'Blocked New Driver',
        phone: '+251911555556',
        licenseNumber: 'ETH-HIST-02',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-09-01',
      });
    expect(createInactiveProvRes.status).toBe(409);
    expect(createInactiveProvRes.body.error.code).toBe('PROVIDER_INACTIVE');

    // Cross-org provider rejected with 404
    const createForeignProvRes = await orgA.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: foreignProvider.id,
        fullName: 'Foreign Provider Driver',
        phone: '+251911555557',
        licenseNumber: 'ETH-HIST-03',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-09-01',
      });
    expect(createForeignProvRes.status).toBe(404);
    expect(createForeignProvRes.body.error.code).toBe('PROVIDER_NOT_FOUND');

    // Existing historical driver remains readable and editable (for non-provider fields)
    const getHistRes = await orgA.agent.get(`/api/v1/drivers/${driverId}`);
    expect(getHistRes.status).toBe(200);
    expect(getHistRes.body.driver.transportProvider.status).toBe('inactive');

    const editNotesRes = await orgA.agent
      .patch(`/api/v1/drivers/${driverId}`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ notes: 'Provider retired but driver record preserved' });
    expect(editNotesRes.status).toBe(200);
    expect(editNotesRes.body.driver.notes).toBe('Provider retired but driver record preserved');

    // Cannot reassign another driver onto an inactive provider
    const secondDriver = await orgA.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: activeProvider.id,
        fullName: 'Active Provider Driver',
        phone: '+251911555558',
        licenseNumber: 'ETH-ACT-01',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-09-01',
      });
    expect(secondDriver.status).toBe(201);

    const reassignInactiveRes = await orgA.agent
      .patch(`/api/v1/drivers/${secondDriver.body.driver.id}`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ transportProvider: deactivatedProvider.id });
    expect(reassignInactiveRes.status).toBe(409);
    expect(reassignInactiveRes.body.error.code).toBe('PROVIDER_INACTIVE');

    // Can reassign historical driver onto an active provider
    const reassignActiveRes = await orgA.agent
      .patch(`/api/v1/drivers/${driverId}`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ transportProvider: activeProvider.id });
    expect(reassignActiveRes.status).toBe(200);
    expect(reassignActiveRes.body.driver.transportProviderId).toBe(activeProvider.id);
  });

  it('supports search by name/licence/phone/email, provider and status filters, provider-scoped listing, and pagination', async () => {
    const owner = await registerSession({
      fullName: 'List Owner',
      email: 'drv_list@example.com',
      organizationName: 'Directory Freight Co',
    });
    const providerA = await createProvider(owner, 'Alpha Transport');
    const providerB = await createProvider(owner, 'Beta Transport');

    const seedDrivers = [
      {
        transportProvider: providerA.id,
        fullName: 'Zekarias Tekle',
        phone: '+251911700001',
        email: 'zekarias@alphatrans.com',
        licenseNumber: 'ET-1001-AA',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-01-01',
      },
      {
        transportProvider: providerA.id,
        fullName: 'Bekele Mulu',
        phone: '+251922800002',
        email: 'bekele@alphatrans.com',
        licenseNumber: 'ET-2002-BB',
        licenseClass: 'C1',
        licenseExpiryDate: '2029-05-01',
      },
      {
        transportProvider: providerB.id,
        fullName: 'Chaltu Lemma',
        phone: '+251933900003',
        email: 'chaltu@betahaul.io',
        licenseNumber: 'ET-3003-CC',
        licenseClass: 'CE',
        licenseExpiryDate: '2028-11-15',
      },
    ];

    const created = [];
    for (const payload of seedDrivers) {
      const res = await owner.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', owner.csrfToken)
        .send(payload);
      expect(res.status).toBe(201);
      created.push(res.body.driver);
    }

    // Deactivate Chaltu
    await owner.agent
      .patch(`/api/v1/drivers/${created[2].id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'inactive' });

    // Sorted alphabetically by normalizedName, paginated limit=2
    const page1Res = await owner.agent.get('/api/v1/drivers?page=1&limit=2');
    expect(page1Res.status).toBe(200);
    expect(page1Res.body.drivers.map((d) => d.fullName)).toEqual([
      'Bekele Mulu',
      'Chaltu Lemma',
    ]);
    expect(page1Res.body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    const page2Res = await owner.agent.get('/api/v1/drivers?page=2&limit=2');
    expect(page2Res.status).toBe(200);
    expect(page2Res.body.drivers.map((d) => d.fullName)).toEqual(['Zekarias Tekle']);

    // Search by normalized licence number (no dashes)
    const licSearchRes = await owner.agent.get('/api/v1/drivers?search=2002bb');
    expect(licSearchRes.status).toBe(200);
    expect(licSearchRes.body.drivers).toHaveLength(1);
    expect(licSearchRes.body.drivers[0].fullName).toBe('Bekele Mulu');

    // Search by phone
    const phoneSearchRes = await owner.agent.get('/api/v1/drivers?search=700001');
    expect(phoneSearchRes.status).toBe(200);
    expect(phoneSearchRes.body.drivers).toHaveLength(1);
    expect(phoneSearchRes.body.drivers[0].fullName).toBe('Zekarias Tekle');

    // Search by email
    const emailSearchRes = await owner.agent.get('/api/v1/drivers?search=betahaul');
    expect(emailSearchRes.status).toBe(200);
    expect(emailSearchRes.body.drivers).toHaveLength(1);
    expect(emailSearchRes.body.drivers[0].fullName).toBe('Chaltu Lemma');

    // Filter by status=inactive
    const inactiveRes = await owner.agent.get('/api/v1/drivers?status=inactive');
    expect(inactiveRes.status).toBe(200);
    expect(inactiveRes.body.drivers).toHaveLength(1);
    expect(inactiveRes.body.drivers[0].fullName).toBe('Chaltu Lemma');

    // Filter by providerId
    const provFilterRes = await owner.agent.get(`/api/v1/drivers?providerId=${providerA.id}`);
    expect(provFilterRes.status).toBe(200);
    expect(provFilterRes.body.drivers).toHaveLength(2);

    // Provider-scoped drivers route
    const provScopedRes = await owner.agent.get(
      `/api/v1/transport-providers/${providerB.id}/drivers`,
    );
    expect(provScopedRes.status).toBe(200);
    expect(provScopedRes.body.provider.id).toBe(providerB.id);
    expect(provScopedRes.body.drivers).toHaveLength(1);
    expect(provScopedRes.body.drivers[0].fullName).toBe('Chaltu Lemma');
  });

  it('preserves status during profile edits, cleanly transitions status, and validates assignability including expired licence', async () => {
    const owner = await registerSession({
      fullName: 'Lifecycle Owner',
      email: 'drv_life@example.com',
      organizationName: 'Lifecycle Freight',
    });
    const provider = await createProvider(owner, 'Lifecycle Transport');

    const activeValidRes = await owner.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        transportProvider: provider.id,
        fullName: 'Valid Active Driver',
        phone: '+251911400001',
        licenseNumber: 'LIC-VALID-1',
        licenseClass: 'CE',
        licenseExpiryDate: '2030-05-01',
      });
    expect(activeValidRes.status).toBe(201);
    const validDriverId = activeValidRes.body.driver.id;

    // Deactivate driver
    const deactivateRes = await owner.agent
      .patch(`/api/v1/drivers/${validDriverId}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'inactive' });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.driver.status).toBe('inactive');

    // Profile edit preserves inactive status
    const editRes = await owner.agent
      .patch(`/api/v1/drivers/${validDriverId}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ notes: 'Temporarily off roster' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.driver.status).toBe('inactive');

    // Status endpoint rejects unexpected fields
    const badStatusRes = await owner.agent
      .patch(`/api/v1/drivers/${validDriverId}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'active', fullName: 'Hack' });
    expect(badStatusRes.status).toBe(400);

    // requireAssignableDriver rejects inactive driver
    await expect(
      requireAssignableDriver({
        organizationId: owner.organization.id,
        driverId: validDriverId,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DRIVER_INACTIVE' });

    // Reactivate driver -> assignable succeeds
    await owner.agent
      .patch(`/api/v1/drivers/${validDriverId}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'active' });

    const assignable = await requireAssignableDriver({
      organizationId: owner.organization.id,
      driverId: validDriverId,
      referenceDate: new Date('2026-12-05T12:00:00Z'),
    });
    expect(assignable.id).toBe(validDriverId);

    // Expired licence driver stays active in directory, flags isLicenseExpired=true, fails assignability
    const expiredRes = await owner.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        transportProvider: provider.id,
        fullName: 'Expired Licence Driver',
        phone: '+251911400002',
        licenseNumber: 'LIC-EXP-1',
        licenseClass: 'CE',
        licenseExpiryDate: '2020-01-15',
      });
    expect(expiredRes.status).toBe(201);
    expect(expiredRes.body.driver.status).toBe('active');
    expect(expiredRes.body.driver.isLicenseExpired).toBe(true);

    await expect(
      requireAssignableDriver({
        organizationId: owner.organization.id,
        driverId: expiredRes.body.driver.id,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DRIVER_LICENSE_EXPIRED' });

    // Deactivating provider blocks assignability for active, non-expired driver
    await owner.agent
      .patch(`/api/v1/transport-providers/${provider.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'inactive' });

    await expect(
      requireAssignableDriver({
        organizationId: owner.organization.id,
        driverId: validDriverId,
        referenceDate: new Date('2026-12-05T12:00:00Z'),
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'PROVIDER_INACTIVE' });
  });

  it('enforces organization isolation, RBAC, invalid ID handling, and CSRF protection', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'rbac_drv_a@example.com',
      organizationName: 'RBAC Org A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'rbac_drv_b@example.com',
      organizationName: 'RBAC Org B',
    });

    const providerA = await createProvider(orgA, 'RBAC Carrier A');
    const createRes = await orgA.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: providerA.id,
        fullName: 'RBAC Driver One',
        phone: '+251911600001',
        licenseNumber: 'RBAC-DRV-1',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-10-10',
      });
    expect(createRes.status).toBe(201);
    const driverAId = createRes.body.driver.id;

    // Cross-org access denied cleanly (404)
    const crossGet = await orgB.agent.get(`/api/v1/drivers/${driverAId}`);
    expect(crossGet.status).toBe(404);
    expect(crossGet.body.error.code).toBe('DRIVER_NOT_FOUND');

    const crossPatch = await orgB.agent
      .patch(`/api/v1/drivers/${driverAId}`)
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({ fullName: 'Hacked' });
    expect(crossPatch.status).toBe(404);

    const crossStatus = await orgB.agent
      .patch(`/api/v1/drivers/${driverAId}/status`)
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({ status: 'inactive' });
    expect(crossStatus.status).toBe(404);

    const crossProviderList = await orgB.agent.get(
      `/api/v1/transport-providers/${providerA.id}/drivers`,
    );
    expect(crossProviderList.status).toBe(404);

    // Invalid ObjectId
    const badIdRes = await orgA.agent.get('/api/v1/drivers/not-a-valid-id');
    expect(badIdRes.status).toBe(400);
    expect(badIdRes.body.error.code).toBe('INVALID_DRIVER_ID');

    // Missing CSRF token
    const missingCsrf = await orgA.agent
      .post('/api/v1/drivers')
      .send({
        transportProvider: providerA.id,
        fullName: 'No CSRF',
        phone: '+251911600099',
        licenseNumber: 'NOCSRF1',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-10-10',
      });
    expect(missingCsrf.status).toBe(403);

    // Viewer & Dispatcher: read allowed, write forbidden
    for (const role of ['viewer', 'dispatcher']) {
      const member = await createOrgMemberAgent({
        organizationId: orgA.organization.id,
        email: `${role}_drv@example.com`,
        role,
      });

      const listRes = await member.agent.get('/api/v1/drivers');
      expect(listRes.status).toBe(200);
      expect(listRes.body.drivers).toHaveLength(1);

      const getRes = await member.agent.get(`/api/v1/drivers/${driverAId}`);
      expect(getRes.status).toBe(200);

      const postRes = await member.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', member.csrfToken)
        .send({
          transportProvider: providerA.id,
          fullName: 'Denied Driver',
          phone: '+251911600002',
          licenseNumber: 'DENY-1',
          licenseClass: 'CE',
          licenseExpiryDate: '2029-10-10',
        });
      expect(postRes.status).toBe(403);

      const patchRes = await member.agent
        .patch(`/api/v1/drivers/${driverAId}`)
        .set('X-CSRF-Token', member.csrfToken)
        .send({ notes: 'Denied edit' });
      expect(patchRes.status).toBe(403);

      const statusRes = await member.agent
        .patch(`/api/v1/drivers/${driverAId}/status`)
        .set('X-CSRF-Token', member.csrfToken)
        .send({ status: 'inactive' });
      expect(statusRes.status).toBe(403);
    }

    // Operations manager & organization admin can manage drivers
    for (const role of ['operations_manager', 'organization_admin']) {
      const manager = await createOrgMemberAgent({
        organizationId: orgA.organization.id,
        email: `${role}_drv@example.com`,
        role,
      });

      const createByMgr = await manager.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', manager.csrfToken)
        .send({
          transportProvider: providerA.id,
          fullName: `Created By ${role}`,
          phone: role === 'operations_manager' ? '+251911700010' : '+251911700011',
          licenseNumber: role === 'operations_manager' ? 'OPMGR-1' : 'ORGADM-1',
          licenseClass: 'CE',
          licenseExpiryDate: '2029-10-10',
        });
      expect(createByMgr.status).toBe(201);
    }
  });
});
