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
import { requireActiveTransportProvider } from '../services/transportProvider.service.js';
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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_providers_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_providers_test`;
  return parsed.toString();
}

const TEST_MONGODB_URI = resolveTestMongoDbUri();
const TEST_SESSION_SECRET = 'cargomesh-providers-test-secret-0123456789abcdef';

describe('Organization-Scoped Transport Provider API (MongoDB integration)', () => {
  let app;
  let sessionStore;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      User.syncIndexes(),
      Organization.syncIndexes(),
      OrganizationMembership.syncIndexes(),
      TransportProvider.syncIndexes(),
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'provider_test_sessions',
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
      mongoose.connection.collection('provider_test_sessions').deleteMany({}),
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
        password: 'provider-test-passphrase',
        organizationName,
      });

    expect(regRes.status).toBe(201);
    return {
      agent,
      csrfToken: regRes.body.csrfToken,
      user: regRes.body.user,
      organization: regRes.body.organization,
      membership: regRes.body.membership,
    };
  }

  async function createOrgMemberAgent({ organizationId, email, role }) {
    const password = 'member-test-passphrase';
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

  it('rejects unauthenticated requests to all transport provider endpoints', async () => {
    expect((await request(app).get('/api/v1/transport-providers')).status).toBe(401);
    expect((await request(app).get('/api/v1/transport-providers/507f1f77bcf86cd799439011')).status).toBe(401);

    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf-token');

    const createRes = await agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({ name: 'Unauth Carrier' });
    expect(createRes.status).toBe(401);
  });

  it('creates a transport provider, validates required fields, and rejects privileged client fields', async () => {
    const owner = await registerSession({
      fullName: 'Owner One',
      email: 'owner1@example.com',
      organizationName: 'Abay Shippers',
    });

    const invalidRes = await owner.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        name: 'A',
        email: 'bad-email',
        phone: '12',
        serviceAreas: 'not-an-array',
      });

    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidRes.body.error.details.length).toBeGreaterThanOrEqual(4);

    // Rejects attempts to supply privileged fields
    const privilegedRes = await owner.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        name: 'Spoofed Carrier',
        organization: '507f1f77bcf86cd799439011',
        createdBy: '507f1f77bcf86cd799439012',
      });
    expect(privilegedRes.status).toBe(400);
    expect(privilegedRes.body.error.code).toBe('VALIDATION_ERROR');

    // Valid creation
    const createRes = await owner.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        name: '  Awash   Express  PLC ',
        contactPerson: 'Kebede Lemma',
        phone: '+251 911 223344',
        email: 'Dispatch@AwashExpress.ET ',
        serviceAreas: ['Addis Ababa', 'Adama', 'adama', 'Modjo Dry Port'],
        notes: 'Flatbed and dry cargo fleet.',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.provider).toMatchObject({
      organizationId: owner.organization.id,
      name: 'Awash Express PLC',
      contactPerson: 'Kebede Lemma',
      phone: '+251 911 223344',
      email: 'dispatch@awashexpress.et',
      serviceAreas: ['Addis Ababa', 'Adama', 'Modjo Dry Port'],
      notes: 'Flatbed and dry cargo fleet.',
      status: 'active',
      createdBy: owner.user.id,
      updatedBy: owner.user.id,
    });
    expect(createRes.body.provider.normalizedName).toBeUndefined();
    expect(createRes.body.provider.__v).toBeUndefined();
  });

  it('prevents duplicate provider names within the same organization but allows the same name across organizations', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'orga@example.com',
      organizationName: 'Org Alpha',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'orgb@example.com',
      organizationName: 'Org Beta',
    });

    const firstCreate = await orgA.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ name: 'Ethio Haul Freight' });
    expect(firstCreate.status).toBe(201);

    // Case + extra whitespace duplicate in Org A fails with 409
    const duplicateSameOrg = await orgA.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ name: '  ethio   HAUL freight ' });
    expect(duplicateSameOrg.status).toBe(409);
    expect(duplicateSameOrg.body.error.code).toBe('PROVIDER_ALREADY_EXISTS');

    // Same name in Org B succeeds
    const sameNameOtherOrg = await orgB.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({ name: 'Ethio Haul Freight' });
    expect(sameNameOtherOrg.status).toBe(201);
    expect(sameNameOtherOrg.body.provider.organizationId).toBe(orgB.organization.id);
  });

  it('supports deterministic listing, pagination, name search, status filtering, detail retrieval, editing, and soft deactivation', async () => {
    const owner = await registerSession({
      fullName: 'Directory Owner',
      email: 'dir@example.com',
      organizationName: 'Directory Co',
    });

    const names = ['Zebra Haulage', 'Alpha Freight', 'Beta Transport', 'Gamma Cargo'];
    const createdIds = {};

    for (const name of names) {
      const res = await owner.agent
        .post('/api/v1/transport-providers')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ name, serviceAreas: ['Addis Ababa'] });
      expect(res.status).toBe(201);
      createdIds[name] = res.body.provider.id;
    }

    // Deactivate Beta Transport
    const deactivateRes = await owner.agent
      .patch(`/api/v1/transport-providers/${createdIds['Beta Transport']}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'inactive' });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.provider.status).toBe('inactive');

    // Guard prevents inactive provider from being treated as active
    await expect(
      requireActiveTransportProvider({
        organizationId: owner.organization.id,
        providerId: createdIds['Beta Transport'],
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'PROVIDER_INACTIVE',
    });

    // Editing an inactive provider preserves inactive status (never silently reactivates)
    const editInactiveRes = await owner.agent
      .patch(`/api/v1/transport-providers/${createdIds['Beta Transport']}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ notes: 'Temporarily suspended fleet' });
    expect(editInactiveRes.status).toBe(200);
    expect(editInactiveRes.body.provider.status).toBe('inactive');
    expect(editInactiveRes.body.provider.notes).toBe('Temporarily suspended fleet');

    // Pagination page 1 & page 2 deterministic alphabetical order
    const page1 = await owner.agent.get('/api/v1/transport-providers?page=1&limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.providers.map((p) => p.name)).toEqual(['Alpha Freight', 'Beta Transport']);
    expect(page1.body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 4,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    const page2 = await owner.agent.get('/api/v1/transport-providers?page=2&limit=2');
    expect(page2.status).toBe(200);
    expect(page2.body.providers.map((p) => p.name)).toEqual(['Gamma Cargo', 'Zebra Haulage']);
    expect(page2.body.pagination.hasNextPage).toBe(false);
    expect(page2.body.pagination.hasPreviousPage).toBe(true);

    // Search + status filter
    const activeSearch = await owner.agent.get(
      '/api/v1/transport-providers?status=active&search=Freight',
    );
    expect(activeSearch.status).toBe(200);
    expect(activeSearch.body.providers.map((p) => p.name)).toEqual(['Alpha Freight']);

    const inactiveFilter = await owner.agent.get('/api/v1/transport-providers?status=inactive');
    expect(inactiveFilter.status).toBe(200);
    expect(inactiveFilter.body.providers.map((p) => p.name)).toEqual(['Beta Transport']);

    // Read single provider
    const detailRes = await owner.agent.get(
      `/api/v1/transport-providers/${createdIds['Gamma Cargo']}`,
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.provider.name).toBe('Gamma Cargo');

    // Invalid provider ID handled cleanly
    const invalidIdRes = await owner.agent.get('/api/v1/transport-providers/not-a-valid-id');
    expect(invalidIdRes.status).toBe(400);
    expect(invalidIdRes.body.error.code).toBe('INVALID_PROVIDER_ID');
  });

  it('enforces read-only vs management role permissions across organization roles', async () => {
    const owner = await registerSession({
      fullName: 'Org Owner',
      email: 'roleowner@example.com',
      organizationName: 'Role Org',
    });

    const created = await owner.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ name: 'Sheba Carriers' });
    const providerId = created.body.provider.id;

    const viewer = await createOrgMemberAgent({
      organizationId: owner.organization.id,
      email: 'viewer@example.com',
      role: 'viewer',
    });
    const dispatcher = await createOrgMemberAgent({
      organizationId: owner.organization.id,
      email: 'dispatcher@example.com',
      role: 'dispatcher',
    });
    const opsManager = await createOrgMemberAgent({
      organizationId: owner.organization.id,
      email: 'ops@example.com',
      role: 'operations_manager',
    });

    // Viewer & dispatcher can read
    expect((await viewer.agent.get('/api/v1/transport-providers')).status).toBe(200);
    expect((await viewer.agent.get(`/api/v1/transport-providers/${providerId}`)).status).toBe(200);
    expect((await dispatcher.agent.get('/api/v1/transport-providers')).status).toBe(200);

    // Viewer & dispatcher cannot create, edit, or deactivate
    for (const actor of [viewer, dispatcher]) {
      const createAttempt = await actor.agent
        .post('/api/v1/transport-providers')
        .set('X-CSRF-Token', actor.csrfToken)
        .send({ name: 'Unauthorized Carrier' });
      expect(createAttempt.status).toBe(403);
      expect(createAttempt.body.error.code).toBe('FORBIDDEN');

      const updateAttempt = await actor.agent
        .patch(`/api/v1/transport-providers/${providerId}`)
        .set('X-CSRF-Token', actor.csrfToken)
        .send({ notes: 'Blocked edit' });
      expect(updateAttempt.status).toBe(403);

      const statusAttempt = await actor.agent
        .patch(`/api/v1/transport-providers/${providerId}/status`)
        .set('X-CSRF-Token', actor.csrfToken)
        .send({ status: 'inactive' });
      expect(statusAttempt.status).toBe(403);
    }

    // Operations manager can create, update, and deactivate
    const opsCreate = await opsManager.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', opsManager.csrfToken)
      .send({ name: 'Blue Nile Haulage' });
    expect(opsCreate.status).toBe(201);

    const opsUpdate = await opsManager.agent
      .patch(`/api/v1/transport-providers/${opsCreate.body.provider.id}`)
      .set('X-CSRF-Token', opsManager.csrfToken)
      .send({ phone: '+251 911 555666' });
    expect(opsUpdate.status).toBe(200);
    expect(opsUpdate.body.provider.updatedBy).toBe(opsManager.userId);

    const opsDeactivate = await opsManager.agent
      .patch(`/api/v1/transport-providers/${opsCreate.body.provider.id}/status`)
      .set('X-CSRF-Token', opsManager.csrfToken)
      .send({ status: 'inactive' });
    expect(opsDeactivate.status).toBe(200);
    expect(opsDeactivate.body.provider.status).toBe('inactive');
  });

  it('blocks cross-organization access and ignores manipulated organization identifiers', async () => {
    const orgA = await registerSession({
      fullName: 'Tenant A',
      email: 'tenanta@example.com',
      organizationName: 'Tenant Alpha',
    });
    const orgB = await registerSession({
      fullName: 'Tenant B',
      email: 'tenantb@example.com',
      organizationName: 'Tenant Beta',
    });

    const providerA = await orgA.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ name: 'Alpha Exclusive Carrier' });
    const providerAId = providerA.body.provider.id;

    // Org B cannot list Org A's providers even with manipulated query/header organizationId
    const manipulatedList = await orgB.agent
      .get(`/api/v1/transport-providers?organizationId=${orgA.organization.id}`)
      .set('X-Organization-Id', orgA.organization.id);
    expect(manipulatedList.status).toBe(200);
    expect(manipulatedList.body.providers).toEqual([]);

    // Org B cannot read, update, or deactivate Org A's provider
    expect(
      (
        await orgB.agent
          .get(`/api/v1/transport-providers/${providerAId}?organizationId=${orgA.organization.id}`)
          .set('X-Organization-Id', orgA.organization.id)
      ).status,
    ).toBe(404);

    expect(
      (
        await orgB.agent
          .patch(`/api/v1/transport-providers/${providerAId}`)
          .set('X-CSRF-Token', orgB.csrfToken)
          .set('X-Organization-Id', orgA.organization.id)
          .send({ notes: 'Cross tenant hijack' })
      ).status,
    ).toBe(404);

    expect(
      (
        await orgB.agent
          .patch(`/api/v1/transport-providers/${providerAId}/status`)
          .set('X-CSRF-Token', orgB.csrfToken)
          .send({ status: 'inactive' })
      ).status,
    ).toBe(404);

    // Org B cannot pass organizationId in POST body
    const createWithOrgId = await orgB.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({
        name: 'Hijack Attempt',
        organizationId: orgA.organization.id,
      });
    expect(createWithOrgId.status).toBe(400);
    expect(createWithOrgId.body.error.code).toBe('VALIDATION_ERROR');
  });
});
