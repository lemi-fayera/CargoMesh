import { MongoStore } from 'connect-mongo';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnvFiles } from '../config/env.js';
import { Driver } from '../models/Driver.js';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { Shipment } from '../models/Shipment.js';
import { ShipmentAssignment } from '../models/ShipmentAssignment.js';
import { ShipmentCounter } from '../models/ShipmentCounter.js';
import { ShipmentEvent } from '../models/ShipmentEvent.js';
import { TransportProvider } from '../models/TransportProvider.js';
import { TransportQuotation } from '../models/TransportQuotation.js';
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_quotations_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_quotations_test`;
  return parsed.toString();
}

const TEST_MONGODB_URI = resolveTestMongoDbUri();
const TEST_SESSION_SECRET = 'cargomesh-quotations-test-secret-0123456789abcdef';

describe('Organization-Scoped Transport Quotation Management API (MongoDB integration)', () => {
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
      Driver.syncIndexes(),
      Shipment.syncIndexes(),
      ShipmentCounter.syncIndexes(),
      ShipmentAssignment.syncIndexes(),
      ShipmentEvent.syncIndexes(),
      TransportQuotation.syncIndexes(),
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'quotation_test_sessions',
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
      Driver.deleteMany({}),
      Shipment.deleteMany({}),
      ShipmentCounter.deleteMany({}),
      ShipmentAssignment.deleteMany({}),
      ShipmentEvent.collection.deleteMany({}),
      TransportQuotation.deleteMany({}),
      mongoose.connection.collection('quotation_test_sessions').deleteMany({}),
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
        password: 'quotation-test-passphrase',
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
    const password = 'member-quotation-passphrase';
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

  async function seedContext(sessionCtx, suffix = '1') {
    const providerA = (
      await sessionCtx.agent
        .post('/api/v1/transport-providers')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({ name: `Alpha Carrier ${suffix}` })
    ).body.provider;

    const providerB = (
      await sessionCtx.agent
        .post('/api/v1/transport-providers')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({ name: `Beta Carrier ${suffix}` })
    ).body.provider;

    const vehicleA = (
      await sessionCtx.agent
        .post('/api/v1/vehicles')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({
          transportProvider: providerA.id,
          registrationNumber: `ET-3-Q${suffix}01`,
          vehicleType: 'heavy_truck',
          capacityKg: 20000,
        })
    ).body.vehicle;

    const vehicleB = (
      await sessionCtx.agent
        .post('/api/v1/vehicles')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({
          transportProvider: providerB.id,
          registrationNumber: `ET-3-Q${suffix}02`,
          vehicleType: 'heavy_truck',
          capacityKg: 20000,
        })
    ).body.vehicle;

    const driverA = (
      await sessionCtx.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({
          transportProvider: providerA.id,
          fullName: `Driver Alpha ${suffix}`,
          phone: `+2519111100${suffix.padStart(2, '0')}`,
          licenseNumber: `Q-LIC-A-${suffix}`,
          licenseClass: 'CE',
          licenseExpiryDate: '2030-01-01',
        })
    ).body.driver;

    const driverB = (
      await sessionCtx.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({
          transportProvider: providerB.id,
          fullName: `Driver Beta ${suffix}`,
          phone: `+2519221100${suffix.padStart(2, '0')}`,
          licenseNumber: `Q-LIC-B-${suffix}`,
          licenseClass: 'CE',
          licenseExpiryDate: '2030-01-01',
        })
    ).body.driver;

    const draftShipment = (
      await sessionCtx.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({
          description: `Quotation Shipment ${suffix}`,
          cargoType: 'palletized',
          weightKg: 15000,
          origin: { address: 'Warehouse 1', city: 'Addis Ababa' },
          destination: { address: 'Port Gate 7', city: 'Djibouti City' },
          pickupDate: '2026-12-10',
          expectedDeliveryDate: '2026-12-14',
        })
    ).body.shipment;

    const pendingShipment = (
      await sessionCtx.agent
        .patch(`/api/v1/shipments/${draftShipment.id}/status`)
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({ status: 'pending' })
    ).body.shipment;

    return {
      providerA,
      providerB,
      vehicleA,
      vehicleB,
      driverA,
      driverB,
      shipment: pendingShipment,
    };
  }

  it('validates quotation fields, minor-unit amounts, active providers, pending shipments, and privileged fields', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'qt_val_a@example.com',
      organizationName: 'Quotation Org A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'qt_val_b@example.com',
      organizationName: 'Quotation Org B',
    });

    const ctxA = await seedContext(orgA, '1');
    const ctxB = await seedContext(orgB, '2');

    // Inactive provider rejected
    const inactiveProv = (
      await orgA.agent
        .post('/api/v1/transport-providers')
        .set('X-CSRF-Token', orgA.csrfToken)
        .send({ name: 'Retired Carrier' })
    ).body.provider;
    await orgA.agent
      .patch(`/api/v1/transport-providers/${inactiveProv.id}/status`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ status: 'inactive' });

    const inactiveProvRes = await orgA.agent
      .post(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: inactiveProv.id,
        quotedAmount: 150000,
        currency: 'ETB',
        estimatedTransitDays: 4,
        validUntil: '2029-12-20',
      });
    expect(inactiveProvRes.status).toBe(409);
    expect(inactiveProvRes.body.error.code).toBe('PROVIDER_INACTIVE');

    // Draft shipment cannot receive quotations
    const draftShip = (
      await orgA.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', orgA.csrfToken)
        .send({
          description: 'Draft Only',
          cargoType: 'bulk_dry',
          weightKg: 5000,
          origin: { address: 'Origin 1', city: 'Adama' },
          destination: { address: 'Dest 1', city: 'Modjo' },
          pickupDate: '2026-12-10',
          expectedDeliveryDate: '2026-12-12',
        })
    ).body.shipment;

    const draftShipRes = await orgA.agent
      .post(`/api/v1/shipments/${draftShip.id}/quotations`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: ctxA.providerA.id,
        quotedAmount: 120000,
        currency: 'ETB',
        estimatedTransitDays: 2,
        validUntil: '2029-12-20',
      });
    expect(draftShipRes.status).toBe(409);
    expect(draftShipRes.body.error.code).toBe('SHIPMENT_NOT_PENDING');

    // Cross-organization provider / shipment rejected cleanly
    expect(
      (
        await orgA.agent
          .post(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)
          .set('X-CSRF-Token', orgA.csrfToken)
          .send({
            transportProvider: ctxB.providerA.id,
            quotedAmount: 100000,
            currency: 'USD',
            estimatedTransitDays: 3,
            validUntil: '2029-12-20',
          })
      ).status,
    ).toBe(404);

    // Invalid amount (float/zero), currency (EUR), duration (0), invalid date, privileged field, Mongo operator
    const invalidRes = await orgA.agent
      .post(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: ctxA.providerA.id,
        quotedAmount: 1250.5, // float disallowed
        currency: 'EUR',
        estimatedTransitDays: 0,
        validUntil: '2026-02-30',
      });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.details.map((d) => d.field)).toEqual(
      expect.arrayContaining(['quotedAmount', 'currency', 'estimatedTransitDays', 'validUntil']),
    );

    const privRes = await orgA.agent
      .post(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: ctxA.providerA.id,
        quotedAmount: 125000,
        currency: 'ETB',
        estimatedTransitDays: 3,
        validUntil: '2029-12-20',
        selectedAt: '2026-12-05T00:00:00.000Z',
        organization: orgB.organization.id,
      });
    expect(privRes.status).toBe(400);

    const opRes = await orgA.agent
      .post(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: ctxA.providerA.id,
        quotedAmount: { $gt: 0 },
        currency: 'ETB',
        estimatedTransitDays: 3,
        validUntil: '2029-12-20',
      });
    expect(opRes.status).toBe(400);

    // Valid quotation created as draft
    const validRes = await orgA.agent
      .post(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        transportProvider: ctxA.providerA.id,
        quotedAmount: 145050, // 1,450.50 ETB
        currency: 'ETB',
        estimatedTransitDays: 4,
        validUntil: '2029-12-20',
        terms: '  Net 15 upon POD ',
        notes: '  Includes border clearance ',
      });
    expect(validRes.status).toBe(201);
    expect(validRes.body.quotation).toMatchObject({
      organizationId: orgA.organization.id,
      shipmentId: ctxA.shipment.id,
      transportProviderId: ctxA.providerA.id,
      quotedAmount: 145050,
      currency: 'ETB',
      estimatedTransitDays: 4,
      validUntil: '2029-12-20',
      isExpired: false,
      terms: 'Net 15 upon POD',
      notes: 'Includes border clearance',
      status: 'draft',
    });
  });

  it('enforces draft editing, submission, rejection, withdrawal, expiration, comparison sorting, and single concurrent-safe selection', async () => {
    const owner = await registerSession({
      fullName: 'Lifecycle Owner',
      email: 'qt_life@example.com',
      organizationName: 'Quotation Lifecycle Org',
    });
    const ctx = await seedContext(owner, '3');

    // 1. Draft quotation -> edit -> submit
    const q1 = (
      await owner.agent
        .post(`/api/v1/shipments/${ctx.shipment.id}/quotations`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: ctx.providerA.id,
          quotedAmount: 200000,
          currency: 'USD',
          estimatedTransitDays: 5,
          validUntil: '2029-12-30',
        })
    ).body.quotation;

    const editDraft = await owner.agent
      .patch(`/api/v1/quotations/${q1.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ quotedAmount: 185000, estimatedTransitDays: 4 });
    expect(editDraft.status).toBe(200);
    expect(editDraft.body.quotation.quotedAmount).toBe(185000);

    // Cannot select draft directly
    expect(
      (
        await owner.agent
          .post(`/api/v1/quotations/${q1.id}/select`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({})
      ).status,
    ).toBe(409);

    const submitQ1 = await owner.agent
      .post(`/api/v1/quotations/${q1.id}/submit`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(submitQ1.status).toBe(200);
    expect(submitQ1.body.quotation.status).toBe('submitted');
    expect(submitQ1.body.quotation.submittedAt).toBeTruthy();

    // Submitted quotation cannot have commercial terms edited
    const editSubmitted = await owner.agent
      .patch(`/api/v1/quotations/${q1.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ quotedAmount: 100000 });
    expect(editSubmitted.status).toBe(409);
    expect(editSubmitted.body.error.code).toBe('QUOTATION_NOT_EDITABLE');

    // 2. Second submitted quotation (lower amount for comparison sort)
    const q2 = (
      await owner.agent
        .post(`/api/v1/shipments/${ctx.shipment.id}/quotations`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: ctx.providerB.id,
          quotedAmount: 150000,
          currency: 'USD',
          estimatedTransitDays: 3,
          validUntil: '2029-12-30',
        })
    ).body.quotation;
    await owner.agent
      .post(`/api/v1/quotations/${q2.id}/submit`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});

    // 3. Rejected & Withdrawn quotations cannot be selected
    const qRejected = (
      await owner.agent
        .post(`/api/v1/shipments/${ctx.shipment.id}/quotations`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: ctx.providerA.id,
          quotedAmount: 300000,
          currency: 'USD',
          estimatedTransitDays: 7,
          validUntil: '2029-12-30',
        })
    ).body.quotation;
    await owner.agent
      .post(`/api/v1/quotations/${qRejected.id}/submit`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    const rejectRes = await owner.agent
      .post(`/api/v1/quotations/${qRejected.id}/reject`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.quotation.status).toBe('rejected');
    expect(rejectRes.body.quotation.rejectedAt).toBeTruthy();
    expect(
      (
        await owner.agent
          .post(`/api/v1/quotations/${qRejected.id}/select`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({})
      ).status,
    ).toBe(409);

    const qWithdrawn = (
      await owner.agent
        .post(`/api/v1/shipments/${ctx.shipment.id}/quotations`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: ctx.providerB.id,
          quotedAmount: 250000,
          currency: 'ETB',
          estimatedTransitDays: 6,
          validUntil: '2029-12-30',
        })
    ).body.quotation;
    const withdrawRes = await owner.agent
      .post(`/api/v1/quotations/${qWithdrawn.id}/withdraw`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(withdrawRes.status).toBe(200);
    expect(withdrawRes.body.quotation.status).toBe('withdrawn');
    expect(withdrawRes.body.quotation.withdrawnAt).toBeTruthy();

    // 4. Expired quotation handling (past validUntil)
    const qExpiredDraft = (
      await owner.agent
        .post(`/api/v1/shipments/${ctx.shipment.id}/quotations`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: ctx.providerA.id,
          quotedAmount: 110000,
          currency: 'USD',
          estimatedTransitDays: 2,
          validUntil: '2020-01-01',
        })
    ).body.quotation;
    expect(qExpiredDraft.status).toBe('expired');
    expect(qExpiredDraft.isExpired).toBe(true);

    const submitExp = await owner.agent
      .post(`/api/v1/quotations/${qExpiredDraft.id}/submit`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(submitExp.status).toBe(409);
    expect(submitExp.body.error.code).toBe('QUOTATION_EXPIRED');

    // Verify status filter returns expired quotation
    const expFilter = await owner.agent.get(
      `/api/v1/shipments/${ctx.shipment.id}/quotations?status=expired`,
    );
    expect(expFilter.status).toBe(200);
    expect(expFilter.body.quotations.map((q) => q.id)).toEqual([qExpiredDraft.id]);

    // Comparison sorting by lowest amount (USD submitted)
    const compareAsc = await owner.agent.get(
      `/api/v1/shipments/${ctx.shipment.id}/quotations?status=submitted&currency=USD&sortBy=amount_asc`,
    );
    expect(compareAsc.status).toBe(200);
    expect(compareAsc.body.quotations.map((q) => q.id)).toEqual([q2.id, q1.id]);

    // 5. Concurrent selection attempts -> strictly 1 succeeds, 1 rejected 409
    const [sel1, sel2] = await Promise.all([
      owner.agent
        .post(`/api/v1/quotations/${q1.id}/select`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({}),
      owner.agent
        .post(`/api/v1/quotations/${q2.id}/select`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({}),
    ]);
    expect([sel1.status, sel2.status].sort()).toEqual([200, 409]);

    const winner = sel1.status === 200 ? sel1.body.quotation : sel2.body.quotation;
    const loserId = winner.id === q1.id ? q2.id : q1.id;
    expect(winner.selectedAt).toBeTruthy();

    // Selecting loser sequentially fails with SHIPMENT_QUOTATION_ALREADY_SELECTED
    const seqSecondSelect = await owner.agent
      .post(`/api/v1/quotations/${loserId}/select`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(seqSecondSelect.status).toBe(409);
    expect(seqSecondSelect.body.error.code).toBe('SHIPMENT_QUOTATION_ALREADY_SELECTED');

    // Database partial unique index enforces at most 1 selected quotation directly at DB layer
    await expect(
      TransportQuotation.create({
        organization: owner.organization.id,
        shipment: ctx.shipment.id,
        transportProvider: ctx.providerA.id,
        quotedAmount: 100000,
        currency: 'ETB',
        estimatedTransitDays: 2,
        validUntil: new Date('2030-01-01'),
        status: 'selected',
        createdBy: owner.user.id,
        updatedBy: owner.user.id,
      }),
    ).rejects.toMatchObject({ code: 11000 });

    // Preserved history across all statuses
    const allRes = await owner.agent.get(
      `/api/v1/shipments/${ctx.shipment.id}/quotations?page=1&limit=10`,
    );
    expect(allRes.body.pagination.total).toBe(5);
  });

  it('integrates with shipment cancellation and assignment creation/cancellation cleanly', async () => {
    const owner = await registerSession({
      fullName: 'Integration Owner',
      email: 'qt_int@example.com',
      organizationName: 'Quotation Integration Org',
    });
    const ctx = await seedContext(owner, '4');

    const quoteA = (
      await owner.agent
        .post(`/api/v1/shipments/${ctx.shipment.id}/quotations`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: ctx.providerA.id,
          quotedAmount: 175000,
          currency: 'ETB',
          estimatedTransitDays: 3,
          validUntil: '2029-12-25',
        })
    ).body.quotation;
    await owner.agent
      .post(`/api/v1/quotations/${quoteA.id}/submit`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});

    const selectRes = await owner.agent
      .post(`/api/v1/quotations/${quoteA.id}/select`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(selectRes.status).toBe(200);

    // Cannot cancel shipment while quotation is selected
    const cancelShipBlocked = await owner.agent
      .patch(`/api/v1/shipments/${ctx.shipment.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'cancelled' });
    expect(cancelShipBlocked.status).toBe(409);
    expect(cancelShipBlocked.body.error.code).toBe('SHIPMENT_HAS_SELECTED_QUOTATION');

    // Assignment to a different provider than the selected quotation's provider fails
    const wrongProvAssign = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: ctx.shipment.id,
        transportProvider: ctx.providerB.id,
        vehicle: ctx.vehicleB.id,
        driver: ctx.driverB.id,
      });
    expect(wrongProvAssign.status).toBe(409);
    expect(wrongProvAssign.body.error.code).toBe('ASSIGNMENT_QUOTATION_PROVIDER_MISMATCH');

    // Assignment to matching provider succeeds and records selectedQuotation
    const okAssign = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: ctx.shipment.id,
        transportProvider: ctx.providerA.id,
        vehicle: ctx.vehicleA.id,
        driver: ctx.driverA.id,
      });
    expect(okAssign.status).toBe(201);
    expect(okAssign.body.assignment.selectedQuotationId).toBe(quoteA.id);
    expect(okAssign.body.assignment.selectedQuotation).toMatchObject({
      id: quoteA.id,
      quotedAmount: 175000,
      currency: 'ETB',
      status: 'selected',
    });

    // Cancelling the assignment preserves the selected quotation intact
    const cancelAsg = await owner.agent
      .post(`/api/v1/assignments/${okAssign.body.assignment.id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ cancellationReason: 'Swapping vehicle' });
    expect(cancelAsg.status).toBe(200);

    const quoteAfterAsgCancel = await owner.agent.get(`/api/v1/quotations/${quoteA.id}`);
    expect(quoteAfterAsgCancel.status).toBe(200);
    expect(quoteAfterAsgCancel.body.quotation.status).toBe('selected');

    // Reassigning remains bound to quoteA's provider and still records selectedQuotationId
    const reassign = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: ctx.shipment.id,
        transportProvider: ctx.providerA.id,
        vehicle: ctx.vehicleA.id,
        driver: ctx.driverA.id,
      });
    expect(reassign.status).toBe(201);
    expect(reassign.body.assignment.selectedQuotationId).toBe(quoteA.id);
  });

  it('enforces organization isolation, RBAC (viewer read-only, dispatcher manages), invalid IDs, and CSRF', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'qt_rbac_a@example.com',
      organizationName: 'RBAC Quote Org A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'qt_rbac_b@example.com',
      organizationName: 'RBAC Quote Org B',
    });

    const ctxA = await seedContext(orgA, '5');
    const qA = (
      await orgA.agent
        .post(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)
        .set('X-CSRF-Token', orgA.csrfToken)
        .send({
          transportProvider: ctxA.providerA.id,
          quotedAmount: 100000,
          currency: 'ETB',
          estimatedTransitDays: 3,
          validUntil: '2029-12-30',
        })
    ).body.quotation;

    // Cross-tenant isolation (404)
    expect((await orgB.agent.get(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)).status).toBe(404);
    expect((await orgB.agent.get(`/api/v1/quotations/${qA.id}`)).status).toBe(404);
    expect(
      (
        await orgB.agent
          .post(`/api/v1/quotations/${qA.id}/submit`)
          .set('X-CSRF-Token', orgB.csrfToken)
          .send({})
      ).status,
    ).toBe(404);

    // Invalid IDs & missing CSRF
    expect((await orgA.agent.get('/api/v1/quotations/bad-id')).status).toBe(400);
    expect(
      (
        await orgA.agent
          .post(`/api/v1/quotations/${qA.id}/submit`)
          .send({})
      ).status,
    ).toBe(403);

    // Viewer is read-only
    const viewer = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'viewer_qt@example.com',
      role: 'viewer',
    });
    expect(
      (await viewer.agent.get(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)).status,
    ).toBe(200);
    expect((await viewer.agent.get(`/api/v1/quotations/${qA.id}`)).status).toBe(200);
    expect(
      (
        await viewer.agent
          .post(`/api/v1/shipments/${ctxA.shipment.id}/quotations`)
          .set('X-CSRF-Token', viewer.csrfToken)
          .send({
            transportProvider: ctxA.providerA.id,
            quotedAmount: 90000,
            currency: 'ETB',
            estimatedTransitDays: 2,
            validUntil: '2029-12-30',
          })
      ).status,
    ).toBe(403);
    expect(
      (
        await viewer.agent
          .patch(`/api/v1/quotations/${qA.id}`)
          .set('X-CSRF-Token', viewer.csrfToken)
          .send({ quotedAmount: 95000 })
      ).status,
    ).toBe(403);

    // Dispatcher can create, edit, submit, and select
    const dispatcher = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'dispatcher_qt@example.com',
      role: 'dispatcher',
    });
    expect(
      (
        await dispatcher.agent
          .patch(`/api/v1/quotations/${qA.id}`)
          .set('X-CSRF-Token', dispatcher.csrfToken)
          .send({ quotedAmount: 98000 })
      ).status,
    ).toBe(200);
    expect(
      (
        await dispatcher.agent
          .post(`/api/v1/quotations/${qA.id}/submit`)
          .set('X-CSRF-Token', dispatcher.csrfToken)
          .send({})
      ).status,
    ).toBe(200);
    expect(
      (
        await dispatcher.agent
          .post(`/api/v1/quotations/${qA.id}/select`)
          .set('X-CSRF-Token', dispatcher.csrfToken)
          .send({})
      ).status,
    ).toBe(200);
  });
});
