import { MongoStore } from 'connect-mongo';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnvFiles } from '../config/env.js';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_organization_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_organization_test`;
  return parsed.toString();
}

describe('Organization Settings and Team Management API (MongoDB integration)', () => {
  let app;
  let sessionStore;

  beforeAll(async () => {
    const mongoUri = resolveTestMongoDbUri();
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      User.syncIndexes(),
      Organization.syncIndexes(),
      OrganizationMembership.syncIndexes(),
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'organization_test_sessions',
      ttl: 3600,
    });

    app = createApp({
      corsOrigins: ['http://localhost:5173'],
      sessionSecret: 'cargomesh-organization-test-secret-0123456789ab',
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
      mongoose.connection.collection('organization_test_sessions').deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  async function registerOwner({ fullName, email, organizationName }) {
    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf-token').expect(200);
    const regRes = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({
        fullName,
        email,
        password: 'OrganizationPassword!2026',
        organizationName,
      })
      .expect(201);

    return {
      agent,
      csrfToken: regRes.body.csrfToken,
      user: regRes.body.user,
      organization: regRes.body.organization,
      membership: regRes.body.membership,
    };
  }

  async function createStandaloneUser({ fullName, email, accountStatus = 'active' }) {
    const passwordHash = await hashPassword('OrganizationPassword!2026', 10);
    return User.create({
      fullName,
      email: email.toLowerCase(),
      passwordHash,
      accountStatus,
      emailVerified: false,
    });
  }

  async function addMemberWithSession({
    organizationId,
    fullName,
    email,
    role,
    accountStatus = 'active',
    membershipStatus = 'active',
  }) {
    const user = await createStandaloneUser({ fullName, email, accountStatus });
    const membership = await OrganizationMembership.create({
      user: user._id,
      organization: organizationId,
      role,
      status: membershipStatus,
    });

    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf-token').expect(200);
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({
        email: email.toLowerCase(),
        password: 'OrganizationPassword!2026',
      })
      .expect(200);

    return {
      agent,
      csrfToken: loginRes.body.csrfToken,
      user: loginRes.body.user,
      membership: {
        ...loginRes.body.membership,
        id: String(membership._id),
      },
    };
  }

  it('retrieves organization details safely and updates organization name with owner/admin permissions, validation, and tenant isolation', async () => {
    const owner = await registerOwner({
      fullName: 'Abebe Owner',
      email: 'owner.org@example.com',
      organizationName: 'Awash Transport PLC',
    });
    const admin = await addMemberWithSession({
      organizationId: owner.organization.id,
      fullName: 'Tigist Admin',
      email: 'admin.org@example.com',
      role: 'organization_admin',
    });
    const manager = await addMemberWithSession({
      organizationId: owner.organization.id,
      fullName: 'Dawit Manager',
      email: 'manager.org@example.com',
      role: 'operations_manager',
    });
    const viewer = await addMemberWithSession({
      organizationId: owner.organization.id,
      fullName: 'Sara Viewer',
      email: 'viewer.org@example.com',
      role: 'viewer',
    });
    const otherOrg = await registerOwner({
      fullName: 'Other Owner',
      email: 'other.org@example.com',
      organizationName: 'Rift Valley Logistics',
    });

    // Unauthenticated rejected with 401
    await request(app).get('/api/v1/organization').expect(401);
    await request(app).patch('/api/v1/organization').send({ name: 'Nope' }).expect(401);

    // Owner and viewer can retrieve organization profile with creator metadata
    const getRes = await owner.agent.get('/api/v1/organization').expect(200);
    expect(getRes.body.organization).toMatchObject({
      id: owner.organization.id,
      name: 'Awash Transport PLC',
      slug: 'awash-transport-plc',
      status: 'active',
      createdBy: {
        id: owner.user.id,
        fullName: 'Abebe Owner',
      },
    });
    expect(getRes.body.activeMemberCount).toBe(4);
    expect(getRes.body.role).toBe('organization_owner');
    expect(getRes.body.organization.passwordHash).toBeUndefined();

    const viewerGetRes = await viewer.agent.get('/api/v1/organization').expect(200);
    expect(viewerGetRes.body.role).toBe('viewer');

    // Legacy /organizations/current remains intact
    await owner.agent.get('/api/v1/organizations/current').expect(200);

    // CSRF protection enforced
    await owner.agent
      .patch('/api/v1/organization')
      .send({ name: 'Missing CSRF' })
      .expect(403);

    // Operations manager and viewer cannot update organization settings
    await manager.agent
      .patch('/api/v1/organization')
      .set('X-CSRF-Token', manager.csrfToken)
      .send({ name: 'Blocked Manager Rename' })
      .expect(403);
    await viewer.agent
      .patch('/api/v1/organization')
      .set('X-CSRF-Token', viewer.csrfToken)
      .send({ name: 'Blocked Viewer Rename' })
      .expect(403);

    // Validation & privileged field rejection
    const emptyRes = await owner.agent
      .patch('/api/v1/organization')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ name: ' A ' })
      .expect(400);
    expect(emptyRes.body.error.code).toBe('VALIDATION_ERROR');

    const privRes = await owner.agent
      .patch('/api/v1/organization')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ name: 'Valid Name', createdBy: viewer.user.id, slug: 'hacked', status: 'suspended' })
      .expect(400);
    expect(privRes.body.error.code).toBe('VALIDATION_ERROR');

    // Owner updates organization name (whitespace normalized; slug preserved)
    const ownerUpdateRes = await owner.agent
      .patch('/api/v1/organization')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ name: '  Awash   Freight   Group  ' })
      .expect(200);
    expect(ownerUpdateRes.body.organization).toMatchObject({
      id: owner.organization.id,
      name: 'Awash Freight Group',
      slug: 'awash-transport-plc',
      status: 'active',
    });

    // Admin can also update organization name
    const adminUpdateRes = await admin.agent
      .patch('/api/v1/organization')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ name: 'Awash Freight PLC' })
      .expect(200);
    expect(adminUpdateRes.body.organization.name).toBe('Awash Freight PLC');

    // Cross-org isolation: Other org cannot inspect or update Org 1 even with query params
    const otherGetRes = await otherOrg.agent
      .get(`/api/v1/organization?organizationId=${owner.organization.id}`)
      .expect(200);
    expect(otherGetRes.body.organization.id).toBe(otherOrg.organization.id);
    expect(otherGetRes.body.organization.name).toBe('Rift Valley Logistics');
  });

  it('lists active members safely, enforces add-member validation, user checks, duplicate prevention, and concurrency safety', async () => {
    const owner = await registerOwner({
      fullName: 'Owner One',
      email: 'owner.team@example.com',
      organizationName: 'Sheba Logistics',
    });
    const otherOrg = await registerOwner({
      fullName: 'Foreign Owner',
      email: 'foreign.team@example.com',
      organizationName: 'Foreign Corp',
    });
    const candidateActive = await createStandaloneUser({
      fullName: 'Mekdes Dispatcher',
      email: 'mekdes.team@example.com',
      accountStatus: 'active',
    });
    await createStandaloneUser({
      fullName: 'Suspended Account',
      email: 'suspended.team@example.com',
      accountStatus: 'suspended',
    });

    // Unauthenticated rejected
    await request(app).get('/api/v1/organization/members').expect(401);
    await request(app)
      .post('/api/v1/organization/members')
      .send({ email: 'mekdes.team@example.com', role: 'dispatcher' })
      .expect(401);

    // CSRF rejected
    await owner.agent
      .post('/api/v1/organization/members')
      .send({ email: 'mekdes.team@example.com', role: 'dispatcher' })
      .expect(403);

    // Nonexistent and inactive users rejected cleanly
    await owner.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: 'nobody@example.com', role: 'dispatcher' })
      .expect(404);

    const suspendedUserRes = await owner.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: 'suspended.team@example.com', role: 'dispatcher' })
      .expect(409);
    expect(suspendedUserRes.body.error.code).toBe('USER_ACCOUNT_INACTIVE');

    // Invalid email or role rejected cleanly
    await owner.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: 'invalid-email', role: 'dispatcher' })
      .expect(400);
    await owner.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: 'mekdes.team@example.com', role: 'superadmin' })
      .expect(400);

    // Concurrent duplicate add-member requests only create one membership
    const [add1, add2] = await Promise.all([
      owner.agent
        .post('/api/v1/organization/members')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ email: '  MEKDES.TEAM@Example.com ', role: 'dispatcher' }),
      owner.agent
        .post('/api/v1/organization/members')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ email: 'mekdes.team@example.com', role: 'dispatcher' }),
    ]);

    expect([add1.status, add2.status].sort()).toEqual([201, 409]);
    const createdAdd = add1.status === 201 ? add1 : add2;
    const conflictAdd = add1.status === 409 ? add1 : add2;
    expect(conflictAdd.body.error.code).toBe('DUPLICATE_MEMBERSHIP');
    expect(createdAdd.body.member).toMatchObject({
      organizationId: owner.organization.id,
      userId: String(candidateActive._id),
      role: 'dispatcher',
      status: 'active',
      user: {
        id: String(candidateActive._id),
        fullName: 'Mekdes Dispatcher',
        email: 'mekdes.team@example.com',
      },
    });
    expect(createdAdd.body.member.user.passwordHash).toBeUndefined();

    // Sequential duplicate rejected
    await owner.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: 'mekdes.team@example.com', role: 'viewer' })
      .expect(409);

    // Listing scoped strictly to organization (otherOrg never appears) and supports search & role filter
    const listRes = await owner.agent
      .get('/api/v1/organization/members?search=mekdes&role=dispatcher')
      .expect(200);
    expect(listRes.body.members).toHaveLength(1);
    expect(listRes.body.members[0].user.email).toBe('mekdes.team@example.com');
    expect(listRes.body.activeOwnerCount).toBe(1);

    const otherListRes = await otherOrg.agent.get('/api/v1/organization/members').expect(200);
    expect(otherListRes.body.members).toHaveLength(1);
    expect(otherListRes.body.members[0].user.email).toBe('foreign.team@example.com');
  });

  it('enforces owner/admin permission hierarchy, blocks privilege escalation & cross-org membership edits, and protects the last active owner', async () => {
    const owner = await registerOwner({
      fullName: 'Primary Owner',
      email: 'primary.owner@example.com',
      organizationName: 'Horn Freight',
    });
    const admin = await addMemberWithSession({
      organizationId: owner.organization.id,
      fullName: 'Org Admin',
      email: 'org.admin@example.com',
      role: 'organization_admin',
    });
    const secondAdmin = await addMemberWithSession({
      organizationId: owner.organization.id,
      fullName: 'Peer Admin',
      email: 'peer.admin@example.com',
      role: 'organization_admin',
    });
    const dispatcher = await addMemberWithSession({
      organizationId: owner.organization.id,
      fullName: 'Line Dispatcher',
      email: 'line.dispatch@example.com',
      role: 'dispatcher',
    });
    const otherOrg = await registerOwner({
      fullName: 'Other Tenant Owner',
      email: 'tenant2.owner@example.com',
      organizationName: 'Tenant Two',
    });
    const standaloneUser = await createStandaloneUser({
      fullName: 'New Recruit',
      email: 'recruit@example.com',
      accountStatus: 'active',
    });

    // Non-admin/non-owner operational roles cannot add, update, or remove members
    await dispatcher.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', dispatcher.csrfToken)
      .send({ email: 'recruit@example.com', role: 'viewer' })
      .expect(403);
    await dispatcher.agent
      .patch(`/api/v1/organization/members/${admin.membership.id}`)
      .set('X-CSRF-Token', dispatcher.csrfToken)
      .send({ role: 'viewer' })
      .expect(403);
    await dispatcher.agent
      .delete(`/api/v1/organization/members/${admin.membership.id}`)
      .set('X-CSRF-Token', dispatcher.csrfToken)
      .expect(403);

    // Admin CANNOT add organization_admin or organization_owner (prevents escalation)
    await admin.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ email: 'recruit@example.com', role: 'organization_admin' })
      .expect(403);
    await admin.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ email: 'recruit@example.com', role: 'organization_owner' })
      .expect(403);

    // Admin CAN add viewer / dispatcher / operations_manager
    const adminAddRes = await admin.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ email: 'recruit@example.com', role: 'viewer' })
      .expect(201);
    const recruitMembershipId = adminAddRes.body.member.id;
    expect(adminAddRes.body.member.role).toBe('viewer');

    // Admin CAN update viewer -> operations_manager, CANNOT promote to admin or owner
    const adminPromoteOps = await admin.agent
      .patch(`/api/v1/organization/members/${recruitMembershipId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ role: 'operations_manager' })
      .expect(200);
    expect(adminPromoteOps.body.member.role).toBe('operations_manager');

    await admin.agent
      .patch(`/api/v1/organization/members/${recruitMembershipId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ role: 'organization_admin' })
      .expect(403);
    await admin.agent
      .patch(`/api/v1/organization/members/${recruitMembershipId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ role: 'organization_owner' })
      .expect(403);

    // Admin CANNOT promote themselves to owner or modify peer admin / owner
    await admin.agent
      .patch(`/api/v1/organization/members/${admin.membership.id}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ role: 'organization_owner' })
      .expect(403);
    await admin.agent
      .patch(`/api/v1/organization/members/${secondAdmin.membership.id}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ role: 'viewer' })
      .expect(403);
    await admin.agent
      .patch(`/api/v1/organization/members/${owner.membership.id}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ role: 'viewer' })
      .expect(403);
    await admin.agent
      .delete(`/api/v1/organization/members/${owner.membership.id}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .expect(403);
    await admin.agent
      .delete(`/api/v1/organization/members/${secondAdmin.membership.id}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .expect(403);

    // Owner CANNOT assign organization_owner (explicit ownership-transfer limitation)
    const ownerTransferAttempt = await owner.agent
      .patch(`/api/v1/organization/members/${recruitMembershipId}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ role: 'organization_owner' })
      .expect(409);
    expect(ownerTransferAttempt.body.error.code).toBe('OWNERSHIP_TRANSFER_NOT_SUPPORTED');

    // Owner CAN promote recruit to organization_admin and later demote/remove peer admin
    const ownerPromoteAdmin = await owner.agent
      .patch(`/api/v1/organization/members/${recruitMembershipId}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ role: 'organization_admin' })
      .expect(200);
    expect(ownerPromoteAdmin.body.member.role).toBe('organization_admin');

    // Last active owner CANNOT demote or remove themselves
    const demoteLastOwner = await owner.agent
      .patch(`/api/v1/organization/members/${owner.membership.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ role: 'organization_admin' })
      .expect(409);
    expect(demoteLastOwner.body.error.code).toBe('LAST_OWNER_PROTECTED');

    const removeLastOwner = await owner.agent
      .delete(`/api/v1/organization/members/${owner.membership.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .expect(409);
    expect(removeLastOwner.body.error.code).toBe('LAST_OWNER_PROTECTED');

    // Invalid membership ID returns 400
    await owner.agent
      .patch('/api/v1/organization/members/not-valid-id')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ role: 'viewer' })
      .expect(400);

    // Cross-organization membership isolation returns 404
    await otherOrg.agent
      .patch(`/api/v1/organization/members/${recruitMembershipId}`)
      .set('X-CSRF-Token', otherOrg.csrfToken)
      .send({ role: 'viewer' })
      .expect(404);
    await otherOrg.agent
      .delete(`/api/v1/organization/members/${recruitMembershipId}`)
      .set('X-CSRF-Token', otherOrg.csrfToken)
      .expect(404);

    // Admin removes dispatcher; Owner removes admin (audit record suspended, access immediately revoked, can be re-added cleanly)
    await admin.agent
      .delete(`/api/v1/organization/members/${dispatcher.membership.id}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .expect(200);
    await dispatcher.agent.get('/api/v1/organization').expect(403);

    const removedRec = await OrganizationMembership.findById(dispatcher.membership.id).lean();
    expect(removedRec.status).toBe('suspended');

    await owner.agent
      .delete(`/api/v1/organization/members/${secondAdmin.membership.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .expect(200);

    // Re-adding a previously suspended user reactivates cleanly without duplicate-key 500
    const reactivated = await owner.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: standaloneUser.email, role: 'dispatcher' });
    // First remove recruitMembershipId so we can test reactivation of standaloneUser
    expect(reactivated.status).toBe(409);
    await owner.agent
      .delete(`/api/v1/organization/members/${recruitMembershipId}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .expect(200);
    const readded = await owner.agent
      .post('/api/v1/organization/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ email: standaloneUser.email, role: 'dispatcher' })
      .expect(201);
    expect(readded.body.member.role).toBe('dispatcher');
    expect(readded.body.member.status).toBe('active');
  });

  it('prevents concurrent demotion from leaving zero active organization owners', async () => {
    const owner = await registerOwner({
      fullName: 'Owner Alpha',
      email: 'alpha.concurrent@example.com',
      organizationName: 'Concurrent Guard Org',
    });
    const secondOwner = await addMemberWithSession({
      organizationId: owner.organization.id,
      fullName: 'Owner Beta',
      email: 'beta.concurrent@example.com',
      role: 'organization_owner',
    });

    const [resA, resB] = await Promise.all([
      owner.agent
        .patch(`/api/v1/organization/members/${owner.membership.id}`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ role: 'organization_admin' }),
      secondOwner.agent
        .patch(`/api/v1/organization/members/${secondOwner.membership.id}`)
        .set('X-CSRF-Token', secondOwner.csrfToken)
        .send({ role: 'organization_admin' }),
    ]);

    const remainingActiveOwners = await OrganizationMembership.countDocuments({
      organization: owner.organization.id,
      role: 'organization_owner',
      status: 'active',
    });
    expect(remainingActiveOwners).toBeGreaterThanOrEqual(1);
    expect([resA.status, resB.status]).toContain(409);
  });
});
