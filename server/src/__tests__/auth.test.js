import bcrypt from 'bcryptjs';
import { MongoStore } from 'connect-mongo';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnvFiles } from '../config/env.js';
import { verifyPassword } from '../utils/password.js';
import { requireAuth, requireOrganizationMembership, requireOrganizationRole } from '../middleware/auth.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { createSessionMiddleware } from '../middleware/session.js';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { User } from '../models/User.js';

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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_identity_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_identity_test`;
  return parsed.toString();
}

const TEST_MONGODB_URI = resolveTestMongoDbUri();
const TEST_SESSION_SECRET = 'cargomesh-test-session-secret-0123456789abcdef';

function extractSessionCookieValue(setCookieHeaders) {
  if (!Array.isArray(setCookieHeaders)) {
    return null;
  }
  const sidCookie = setCookieHeaders.find((header) => header.startsWith('cargomesh.sid='));
  return sidCookie ? sidCookie.split(';')[0] : null;
}

describe('Identity and Organization API (MongoDB integration)', () => {
  let app;
  let sessionStore;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      User.syncIndexes(),
      Organization.syncIndexes(),
      OrganizationMembership.syncIndexes(),
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'test_sessions',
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
      mongoose.connection.collection('test_sessions').deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  async function obtainCsrf(agent) {
    const res = await agent.get('/api/v1/auth/csrf-token');
    expect(res.status).toBe(200);
    expect(typeof res.body.csrfToken).toBe('string');
    return res.body.csrfToken;
  }

  it('registers user, hashes password, creates organization & owner membership, and persists session', async () => {
    const agent = request.agent(app);
    const csrfToken = await obtainCsrf(agent);

    const payload = {
      fullName: 'Selamawit Tadesse',
      email: '  Selam.Tadesse@Example.COM ',
      password: 'long passphrase without symbols',
      organizationName: 'Ethio Haul Logistics',
    };

    const res = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send(payload);

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      fullName: 'Selamawit Tadesse',
      email: 'selam.tadesse@example.com',
      accountStatus: 'active',
      emailVerified: false,
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.organization).toMatchObject({
      name: 'Ethio Haul Logistics',
      slug: 'ethio-haul-logistics',
      status: 'active',
    });
    expect(res.body.membership).toMatchObject({
      role: 'organization_owner',
      status: 'active',
    });

    const cookies = res.headers['set-cookie'];
    expect(cookies.some((c) => c.includes('cargomesh.sid=') && c.includes('HttpOnly') && c.includes('SameSite=Lax'))).toBe(true);

    const savedUser = await User.findOne({ email: 'selam.tadesse@example.com' }).select('+passwordHash');
    expect(savedUser).toBeTruthy();
    expect(savedUser.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(savedUser.passwordHash).not.toBe(payload.password);
    expect(await bcrypt.compare(payload.password, savedUser.passwordHash)).toBe(false);
    expect(await verifyPassword(payload.password, savedUser.passwordHash)).toBe(true);

    // Session survives a simulated server restart (new Express app instance sharing the same MongoStore)
    const restartedApp = createApp({
      corsOrigins: ['http://localhost:5173'],
      sessionSecret: TEST_SESSION_SECRET,
      sessionStore,
      nodeEnv: 'test',
      enableRateLimiting: false,
    });

    const sidCookie = extractSessionCookieValue(cookies);
    const meAfterRestart = await request(restartedApp)
      .get('/api/v1/auth/me')
      .set('Cookie', sidCookie);

    expect(meAfterRestart.status).toBe(200);
    expect(meAfterRestart.body.user.email).toBe('selam.tadesse@example.com');
    expect(meAfterRestart.body.organization.name).toBe('Ethio Haul Logistics');
    expect(meAfterRestart.body.membership.role).toBe('organization_owner');
  });

  it('rejects duplicate email registration and handles concurrent registrations safely', async () => {
    const agent1 = request.agent(app);
    const agent2 = request.agent(app);
    const [csrf1, csrf2] = await Promise.all([obtainCsrf(agent1), obtainCsrf(agent2)]);

    const payload = {
      fullName: 'Dawit Bekele',
      email: 'dawit@example.com',
      password: 'twelve-plus-characters',
      organizationName: 'Rift Valley Freight',
    };

    const [res1, res2] = await Promise.all([
      agent1.post('/api/v1/auth/register').set('X-CSRF-Token', csrf1).send(payload),
      agent2.post('/api/v1/auth/register').set('X-CSRF-Token', csrf2).send(payload),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const conflict = res1.status === 409 ? res1 : res2;
    expect(conflict.body.error.code).toBe('EMAIL_ALREADY_EXISTS');

    expect(await User.countDocuments({ email: 'dawit@example.com' })).toBe(1);
    expect(await Organization.countDocuments({})).toBe(1);
    expect(await OrganizationMembership.countDocuments({})).toBe(1);
  });

  it('validates registration data and enforces 12-128 character password policy', async () => {
    const agent = request.agent(app);
    const csrfToken = await obtainCsrf(agent);

    const shortRes = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'A',
        email: 'not-an-email',
        password: 'short',
        organizationName: '',
      });

    expect(shortRes.status).toBe(400);
    expect(shortRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(shortRes.body.error.details.length).toBeGreaterThanOrEqual(3);
  });

  it('authenticates via login with session regeneration, generic errors, and logout invalidation', async () => {
    const regAgent = request.agent(app);
    const regCsrf = await obtainCsrf(regAgent);
    await regAgent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', regCsrf)
      .send({
        fullName: 'Hanna Girma',
        email: 'hanna@example.com',
        password: 'my-secure-passphrase',
        organizationName: 'Horn Transport',
      });

    // Wrong password & unknown email return identical generic 401 errors
    const wrongAgent = request.agent(app);
    const wrongCsrf = await obtainCsrf(wrongAgent);

    const wrongPasswordRes = await wrongAgent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', wrongCsrf)
      .send({ email: 'hanna@example.com', password: 'wrong-password-123' });

    const unknownEmailRes = await wrongAgent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', wrongCsrf)
      .send({ email: 'nobody@example.com', password: 'wrong-password-123' });

    expect(wrongPasswordRes.status).toBe(401);
    expect(unknownEmailRes.status).toBe(401);
    expect(wrongPasswordRes.body).toEqual(unknownEmailRes.body);
    expect(wrongPasswordRes.body.error.message).toBe('Invalid email or password.');

    // Successful login regenerates session ID
    const loginAgent = request.agent(app);
    const preLoginCsrfRes = await loginAgent.get('/api/v1/auth/csrf-token');
    const preLoginCookie = extractSessionCookieValue(preLoginCsrfRes.headers['set-cookie']);

    const loginRes = await loginAgent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', preLoginCsrfRes.body.csrfToken)
      .send({ email: 'HANNA@example.com', password: 'my-secure-passphrase' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.passwordHash).toBeUndefined();
    const postLoginCookie = extractSessionCookieValue(loginRes.headers['set-cookie']);
    expect(postLoginCookie).toBeTruthy();
    expect(postLoginCookie).not.toBe(preLoginCookie);

    // Protected endpoints succeed while logged in
    const meRes = await loginAgent.get('/api/v1/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.organization.name).toBe('Horn Transport');

    const orgRes = await loginAgent.get('/api/v1/organizations/current');
    expect(orgRes.status).toBe(200);
    expect(orgRes.body).toMatchObject({
      role: 'organization_owner',
      organization: { name: 'Horn Transport' },
    });

    // Logout destroys session and invalidates old cookie
    const logoutRes = await loginAgent
      .post('/api/v1/auth/logout')
      .set('X-CSRF-Token', loginRes.body.csrfToken);

    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await loginAgent.get('/api/v1/auth/me');
    expect(meAfterLogout.status).toBe(401);

    const replayOldCookie = await request(app)
      .get('/api/v1/organizations/current')
      .set('Cookie', postLoginCookie);
    expect(replayOldCookie.status).toBe(401);
  });

  it('rejects unauthenticated access and blocks missing/invalid CSRF tokens', async () => {
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/v1/organizations/current')).status).toBe(401);

    const agent = request.agent(app);
    await obtainCsrf(agent);

    const missingCsrf = await agent.post('/api/v1/auth/login').send({
      email: 'user@example.com',
      password: 'some-password',
    });
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.error.code).toBe('INVALID_CSRF_TOKEN');

    const badCsrf = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', 'bad-token')
      .send({
        email: 'user@example.com',
        password: 'some-password',
      });
    expect(badCsrf.status).toBe(403);
    expect(badCsrf.body.error.code).toBe('INVALID_CSRF_TOKEN');
  });

  it('prevents accessing another organization via manipulated identifiers', async () => {
    const agentA = request.agent(app);
    const csrfA = await obtainCsrf(agentA);
    const regA = await agentA
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfA)
      .send({
        fullName: 'Owner A',
        email: 'ownera@example.com',
        password: 'passphrase-alpha',
        organizationName: 'Org Alpha',
      });

    const agentB = request.agent(app);
    const csrfB = await obtainCsrf(agentB);
    const regB = await agentB
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfB)
      .send({
        fullName: 'Owner B',
        email: 'ownerb@example.com',
        password: 'passphrase-beta',
        organizationName: 'Org Beta',
      });

    const orgBId = regB.body.organization.id;

    // Manipulated query/header on /organizations/current cannot switch to Org B
    const manipulatedCurrent = await agentA
      .get(`/api/v1/organizations/current?organizationId=${orgBId}`)
      .set('X-Organization-Id', orgBId);
    expect(manipulatedCurrent.status).toBe(200);
    expect(manipulatedCurrent.body.organization.id).toBe(regA.body.organization.id);
    expect(manipulatedCurrent.body.organization.id).not.toBe(orgBId);

    // Parameterized organization-scoped route enforces DB membership
    const isolatedScopedApp = express();
    isolatedScopedApp.use(
      createSessionMiddleware({
        secret: TEST_SESSION_SECRET,
        store: sessionStore,
        nodeEnv: 'test',
      }),
    );
    isolatedScopedApp.get(
      '/api/v1/test-orgs/:organizationId/protected',
      requireAuth,
      requireOrganizationMembership,
      requireOrganizationRole('organization_owner'),
      (req, res) => {
        res.status(200).json({ orgId: req.auth.organizationId });
      },
    );
    isolatedScopedApp.use(errorHandler);

    const cookieA = extractSessionCookieValue(regA.headers['set-cookie']);
    const crossTenantAttempt = await request(isolatedScopedApp)
      .get(`/api/v1/test-orgs/${orgBId}/protected`)
      .set('Cookie', cookieA);

    expect(crossTenantAttempt.status).toBe(403);
    expect(crossTenantAttempt.body.error.code).toBe('ORGANIZATION_ACCESS_DENIED');
  });

  it('enforces unique compound index on OrganizationMembership (user + organization)', async () => {
    const user = await User.create({
      fullName: 'Index Tester',
      email: 'index@example.com',
      passwordHash: '$2b$10$C6UzMDM.H6dfI/f/IKcEeO6v7kS3lF6qQ5p2R7G0aJ1P2Q3R4S5T6',
    });
    const org = await Organization.create({
      name: 'Index Org',
      slug: 'index-org',
      createdBy: user._id,
    });

    await OrganizationMembership.create({
      user: user._id,
      organization: org._id,
      role: 'organization_owner',
    });

    await expect(
      OrganizationMembership.create({
        user: user._id,
        organization: org._id,
        role: 'viewer',
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it(
    'enforces rate limiting on authentication endpoints when enabled',
    async () => {
      const limitedApp = createApp({
        corsOrigins: ['http://localhost:5173'],
        sessionSecret: TEST_SESSION_SECRET,
        sessionStore,
        nodeEnv: 'development',
        trustProxy: 1,
        enableRateLimiting: true,
      });

      const agent = request.agent(limitedApp);
      const csrfRes = await agent.get('/api/v1/auth/csrf-token');
      const csrfToken = csrfRes.body.csrfToken;

      let lastResponse;
      for (let i = 0; i < 16; i += 1) {
        lastResponse = await agent
          .post('/api/v1/auth/login')
          .set('X-CSRF-Token', csrfToken)
          .send({ email: 'rate@example.com', password: 'wrong-password-123' });
      }

      expect(lastResponse.status).toBe(429);
      expect(lastResponse.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    },
    15000,
  );

  it('rejects suspended users, inactive/invited memberships, inactive organizations, and expired sessions', async () => {
    const agent = request.agent(app);
    const csrf = await obtainCsrf(agent);

    const reg = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrf)
      .send({
        fullName: 'Tenant Status User',
        email: 'status@example.com',
        password: 'status-check-passphrase',
        organizationName: 'Status Freight',
        // Attempted privilege escalation / spoofing fields must be ignored:
        role: 'viewer',
        emailVerified: true,
        accountStatus: 'suspended',
        organizationId: '507f1f77bcf86cd799439011',
      });

    expect(reg.status).toBe(201);
    expect(reg.body.membership.role).toBe('organization_owner');
    expect(reg.body.user.emailVerified).toBe(false);
    expect(reg.body.user.accountStatus).toBe('active');

    // Inactive organization blocks access
    await Organization.updateOne(
      { _id: reg.body.organization.id },
      { $set: { status: 'inactive' } },
    );
    const inactiveOrgRes = await agent.get('/api/v1/organizations/current');
    expect(inactiveOrgRes.status).toBe(403);
    expect(inactiveOrgRes.body.error.code).toBe('ORGANIZATION_INACTIVE');

    await Organization.updateOne(
      { _id: reg.body.organization.id },
      { $set: { status: 'active' } },
    );

    // Suspended membership blocks access
    await OrganizationMembership.updateOne(
      { _id: reg.body.membership.id },
      { $set: { status: 'suspended' } },
    );
    const suspendedMemberRes = await agent.get('/api/v1/auth/me');
    expect(suspendedMemberRes.status).toBe(403);
    expect(suspendedMemberRes.body.error.code).toBe('ORGANIZATION_ACCESS_DENIED');

    // Invited (not yet active) membership blocks access
    await OrganizationMembership.updateOne(
      { _id: reg.body.membership.id },
      { $set: { status: 'invited' } },
    );
    const invitedMemberRes = await agent.get('/api/v1/organizations/current');
    expect(invitedMemberRes.status).toBe(403);
    expect(invitedMemberRes.body.error.code).toBe('ORGANIZATION_ACCESS_DENIED');

    await OrganizationMembership.updateOne(
      { _id: reg.body.membership.id },
      { $set: { status: 'active' } },
    );

    // Suspended user returns 401 on protected endpoint and generic 401 on login
    await User.updateOne({ _id: reg.body.user.id }, { $set: { accountStatus: 'suspended' } });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);

    const loginAttempt = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', extractSessionCookieValue(reg.headers['set-cookie']))
      .set('X-CSRF-Token', reg.body.csrfToken)
      .send({ email: 'status@example.com', password: 'status-check-passphrase' });
    expect(loginAttempt.status).toBe(401);
    expect(loginAttempt.body.error.message).toBe('Invalid email or password.');

    await User.updateOne({ _id: reg.body.user.id }, { $set: { accountStatus: 'active' } });

    // Expired server-side session in MongoDB cannot authenticate
    await mongoose.connection.collection('test_sessions').deleteMany({});
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('sets Secure, HttpOnly, SameSite=Lax session cookies in production behind a trusted proxy', async () => {
    const prodApp = createApp({
      corsOrigins: ['https://app.cargomesh.example'],
      sessionSecret: TEST_SESSION_SECRET,
      sessionStore,
      nodeEnv: 'production',
      trustProxy: 1,
      bcryptWorkFactor: 10,
      enableRateLimiting: false,
    });

    const csrfRes = await request(prodApp)
      .get('/api/v1/auth/csrf-token')
      .set('X-Forwarded-Proto', 'https');
    expect(csrfRes.status).toBe(200);
    const csrfCookie = extractSessionCookieValue(csrfRes.headers['set-cookie']);
    expect(csrfCookie).toBeTruthy();

    const regRes = await request(prodApp)
      .post('/api/v1/auth/register')
      .set('X-Forwarded-Proto', 'https')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({
        fullName: 'Prod Proxy Tester',
        email: 'prodproxy@example.com',
        password: 'a'.repeat(72) + 'unique-tail-for-prod',
        organizationName: 'Prod Freight',
      });

    expect(regRes.status).toBe(201);
    const sidHeader = regRes.headers['set-cookie'].find((c) => c.startsWith('cargomesh.sid='));
    expect(sidHeader).toContain('HttpOnly');
    expect(sidHeader).toContain('SameSite=Lax');
    expect(sidHeader).toContain('Secure');

    const regCookie = extractSessionCookieValue(regRes.headers['set-cookie']);

    // Verify >72-byte password boundary via HTTP login
    const loginWrongRes = await request(prodApp)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-Proto', 'https')
      .set('Cookie', regCookie)
      .set('X-CSRF-Token', regRes.body.csrfToken)
      .send({
        email: 'prodproxy@example.com',
        password: 'a'.repeat(72) + 'different-tail',
      });
    expect(loginWrongRes.status).toBe(401);
  });
});
