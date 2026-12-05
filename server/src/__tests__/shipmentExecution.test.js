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
import { ShipmentEvent } from '../models/ShipmentEvent.js';
import { TransportProvider } from '../models/TransportProvider.js';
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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_execution_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_execution_test`;
  return parsed.toString();
}

const TEST_MONGODB_URI = resolveTestMongoDbUri();
const TEST_SESSION_SECRET = 'cargomesh-execution-test-secret-0123456789abcdef';

describe('Shipment Execution & Delivery Tracking API (MongoDB integration)', () => {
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
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'execution_test_sessions',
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
    vi.restoreAllMocks();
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
      mongoose.connection.collection('execution_test_sessions').deleteMany({}),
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
        password: 'execution-test-passphrase',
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
    const password = 'member-execution-passphrase';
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

  async function seedExecutionContext(sessionCtx, suffix = '1') {
    const provider = (
      await sessionCtx.agent
        .post('/api/v1/transport-providers')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({ name: `Carrier ${suffix}` })
    ).body.provider;

    const vehicle = (
      await sessionCtx.agent
        .post('/api/v1/vehicles')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({
          transportProvider: provider.id,
          registrationNumber: `ET-3-${suffix}0001`,
          vehicleType: 'heavy_truck',
          capacityKg: 20000,
        })
    ).body.vehicle;

    const driver = (
      await sessionCtx.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({
          transportProvider: provider.id,
          fullName: `Driver ${suffix}`,
          phone: `+2519110000${suffix.padStart(2, '0')}`,
          licenseNumber: `EXEC-LIC-${suffix}`,
          licenseClass: 'CE',
          licenseExpiryDate: '2030-01-01',
        })
    ).body.driver;

    const draftShipment = (
      await sessionCtx.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({
          description: `Execution Lot ${suffix}`,
          cargoType: 'palletized',
          weightKg: 12000,
          origin: { address: 'Warehouse 1', city: 'Addis Ababa' },
          destination: { address: 'Port Gate 2', city: 'Djibouti City' },
          pickupDate: '2026-12-10',
          expectedDeliveryDate: '2026-12-15',
        })
    ).body.shipment;

    const pendingShipment = (
      await sessionCtx.agent
        .patch(`/api/v1/shipments/${draftShipment.id}/status`)
        .set('X-CSRF-Token', sessionCtx.csrfToken)
        .send({ status: 'pending' })
    ).body.shipment;

    return { provider, vehicle, driver, shipment: pendingShipment };
  }

  it('executes full shipment lifecycle from draft through delivery, completes assignment, releases vehicle, and preserves chronological events', async () => {
    const owner = await registerSession({
      fullName: 'Execution Owner',
      email: 'exec_owner@example.com',
      organizationName: 'Execution Logistics',
    });

    const { provider, vehicle, driver, shipment } = await seedExecutionContext(owner, '10');
    expect(shipment.status).toBe('pending');

    // Assign pending shipment -> shipment becomes assigned
    const asg1Res = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: shipment.id,
        transportProvider: provider.id,
        vehicle: vehicle.id,
        driver: driver.id,
      });
    expect(asg1Res.status).toBe(201);
    const asg1Id = asg1Res.body.assignment.id;

    const afterAssign = await owner.agent.get(`/api/v1/shipments/${shipment.id}`);
    expect(afterAssign.body.shipment.status).toBe('assigned');

    // Cancel assignment before pickup -> shipment returns to pending & vehicle released
    const cancelAsgRes = await owner.agent
      .post(`/api/v1/assignments/${asg1Id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ cancellationReason: 'Delay at loading dock' });
    expect(cancelAsgRes.status).toBe(200);
    expect(
      (await owner.agent.get(`/api/v1/shipments/${shipment.id}`)).body.shipment.status,
    ).toBe('pending');

    // Cannot skip lifecycle steps directly from pending -> in_transit or deliver
    expect(
      (
        await owner.agent
          .post(`/api/v1/shipments/${shipment.id}/pickup`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({})
      ).status,
    ).toBe(409);

    // Reassign shipment -> becomes assigned again
    const asg2Res = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: shipment.id,
        transportProvider: provider.id,
        vehicle: vehicle.id,
        driver: driver.id,
      });
    expect(asg2Res.status).toBe(201);
    const asg2Id = asg2Res.body.assignment.id;

    // Cannot mark in_transit or deliver before pickup confirmation
    expect(
      (
        await owner.agent
          .post(`/api/v1/shipments/${shipment.id}/in-transit`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({})
      ).status,
    ).toBe(409);
    expect(
      (
        await owner.agent
          .post(`/api/v1/shipments/${shipment.id}/deliver`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({ receiverName: 'Premature Receiver' })
      ).status,
    ).toBe(409);

    // Generic /status PATCH cannot bypass dedicated operational endpoints
    expect(
      (
        await owner.agent
          .patch(`/api/v1/shipments/${shipment.id}/status`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({ status: 'delivered' })
      ).status,
    ).toBe(400);

    // Confirm pickup
    const pickupRes = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/pickup`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        driverConfirmed: true,
        notes: 'Loaded 24 pallets with seal #A88',
      });
    expect(pickupRes.status).toBe(200);
    expect(pickupRes.body.shipment.status).toBe('picked_up');
    expect(pickupRes.body.shipment.pickupConfirmedAt).toBeTruthy();

    // Duplicate pickup attempt rejected with PICKUP_ALREADY_CONFIRMED
    const dupPickup = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/pickup`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(dupPickup.status).toBe(409);
    expect(dupPickup.body.error.code).toBe('PICKUP_ALREADY_CONFIRMED');

    // Assignment cannot be cancelled after pickup
    const cancelPostPickup = await owner.agent
      .post(`/api/v1/assignments/${asg2Id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ cancellationReason: 'Too late' });
    expect(cancelPostPickup.status).toBe(409);
    expect(cancelPostPickup.body.error.code).toBe('CANNOT_CANCEL_ASSIGNMENT_AFTER_PICKUP');

    // Ordinary shipment cancellation after pickup rejected
    const cancelShipPostPickup = await owner.agent
      .patch(`/api/v1/shipments/${shipment.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'cancelled' });
    expect(cancelShipPostPickup.status).toBe(409);

    // Mark in_transit
    const transitRes = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/in-transit`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ notes: 'Departed Modjo dry port corridor' });
    expect(transitRes.status).toBe(200);
    expect(transitRes.body.shipment.status).toBe('in_transit');
    expect(transitRes.body.shipment.inTransitAt).toBeTruthy();

    // Delivery requires valid receiverName and timestamp
    const missingReceiverRes = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ deliveryNotes: 'Dropped at gate' });
    expect(missingReceiverRes.status).toBe(400);

    const invalidDeliveredAt = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ receiverName: 'Solomon Desta', deliveredAt: '2026-02-30' });
    expect(invalidDeliveredAt.status).toBe(400);

    // Confirm delivery
    const deliverRes = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        receiverName: '  Solomon  Desta ',
        deliveryNotes: 'Received intact at port warehouse',
      });
    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.shipment).toMatchObject({
      status: 'delivered',
      receiverName: 'Solomon Desta',
      deliveryNotes: 'Received intact at port warehouse',
      deliveryConfirmedBy: owner.user.id,
    });
    expect(deliverRes.body.shipment.deliveredAt).toBeTruthy();

    // Duplicate delivery confirmation rejected
    const dupDeliver = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ receiverName: 'Solomon Desta' });
    expect(dupDeliver.status).toBe(409);
    expect(dupDeliver.body.error.code).toBe('SHIPMENT_ALREADY_DELIVERED');

    // Delivered shipment cannot be edited or cancelled
    expect(
      (
        await owner.agent
          .patch(`/api/v1/shipments/${shipment.id}`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({ notes: 'Should fail' })
      ).status,
    ).toBe(409);

    // Assignment is completed and vehicle is safely released back to available
    const completedAsg = (await owner.agent.get(`/api/v1/assignments/${asg2Id}`)).body.assignment;
    expect(completedAsg.status).toBe('completed');
    expect(completedAsg.completedAt).toBeTruthy();

    const releasedVehicle = (await owner.agent.get(`/api/v1/vehicles/${vehicle.id}`)).body.vehicle;
    expect(releasedVehicle.availabilityStatus).toBe('available');

    // Vehicle and driver are eligible for future shipment assignments
    const { shipment: nextShipment } = await seedExecutionContext(owner, '11');
    const reuseRes = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: nextShipment.id,
        transportProvider: provider.id,
        vehicle: vehicle.id,
        driver: driver.id,
      });
    expect(reuseRes.status).toBe(201);

    // Event history contains exact chronological lifecycle audit trail
    const eventsRes = await owner.agent.get(`/api/v1/shipments/${shipment.id}/events`);
    expect(eventsRes.status).toBe(200);
    expect(eventsRes.body.events.map((e) => e.eventType)).toEqual([
      'shipment_created',
      'shipment_submitted',
      'assignment_created',
      'assignment_cancelled',
      'assignment_created',
      'pickup_confirmed',
      'in_transit_marked',
      'delivery_confirmed',
    ]);
    expect(eventsRes.body.events[7].recordedBy).toMatchObject({
      id: owner.user.id,
      fullName: 'Execution Owner',
    });
    expect(eventsRes.body.events[7].metadata).toEqual({
      receiverName: 'Solomon Desta',
      deliveryNotes: 'Received intact at port warehouse',
    });

    // ShipmentEvent records are immutable at the model layer
    await expect(
      ShipmentEvent.updateOne({ _id: eventsRes.body.events[0].id }, { $set: { description: 'Tampered' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      ShipmentEvent.deleteOne({ _id: eventsRes.body.events[0].id }),
    ).rejects.toThrow(/append-only/i);
  });

  it('enforces eligibility on pickup, safe vehicle release for maintenance vehicles, and rejects delivery without active assignment', async () => {
    const owner = await registerSession({
      fullName: 'Guard Owner',
      email: 'exec_guard@example.com',
      organizationName: 'Guard Freight',
    });

    const { provider, vehicle, driver, shipment } = await seedExecutionContext(owner, '20');
    const {
      provider: provider2,
      shipment: shipment2,
      vehicle: v2,
      driver: d2,
    } = await seedExecutionContext(owner, '21');

    await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: shipment.id,
        transportProvider: provider.id,
        vehicle: vehicle.id,
        driver: driver.id,
      });

    // Deactivate driver before pickup -> pickup rejected cleanly
    await owner.agent
      .patch(`/api/v1/drivers/${driver.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'inactive' });

    const pickupInactiveDrv = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/pickup`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(pickupInactiveDrv.status).toBe(409);
    expect(pickupInactiveDrv.body.error.code).toBe('DRIVER_INACTIVE');

    // Reactivate driver, run pickup -> maintenance vehicle during transit -> deliver keeps vehicle unavailable!
    await owner.agent
      .patch(`/api/v1/drivers/${driver.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'active' });

    expect(
      (
        await owner.agent
          .post(`/api/v1/shipments/${shipment.id}/pickup`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({})
      ).status,
    ).toBe(200);
    expect(
      (
        await owner.agent
          .post(`/api/v1/shipments/${shipment.id}/in-transit`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({})
      ).status,
    ).toBe(200);

    await owner.agent
      .patch(`/api/v1/vehicles/${vehicle.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ operationalStatus: 'maintenance' });

    const deliverMaint = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ receiverName: 'Maintenance Yard Lead' });
    expect(deliverMaint.status).toBe(200);

    const maintVehicleAfter = (await owner.agent.get(`/api/v1/vehicles/${vehicle.id}`)).body.vehicle;
    expect(maintVehicleAfter.operationalStatus).toBe('maintenance');
    expect(maintVehicleAfter.availabilityStatus).toBe('unavailable');

    // Delivery without an active assignment (anomalous state) rejected cleanly
    const assign2 = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: shipment2.id,
        transportProvider: provider2.id,
        vehicle: v2.id,
        driver: d2.id,
      });
    expect(assign2.status).toBe(201);
    expect(
      (
        await owner.agent
          .post(`/api/v1/shipments/${shipment2.id}/pickup`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({})
      ).status,
    ).toBe(200);
    expect(
      (
        await owner.agent
          .post(`/api/v1/shipments/${shipment2.id}/in-transit`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({})
      ).status,
    ).toBe(200);
    await ShipmentAssignment.deleteMany({ shipment: shipment2.id });

    const deliverNoAsg = await owner.agent
      .post(`/api/v1/shipments/${shipment2.id}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ receiverName: 'Orphan Receiver' });
    expect(deliverNoAsg.status).toBe(409);
    expect(deliverNoAsg.body.error.code).toBe('ACTIVE_ASSIGNMENT_REQUIRED');
  });

  it('prevents concurrent duplicate pickup/delivery races and safely recovers partial failures', async () => {
    const owner = await registerSession({
      fullName: 'Recovery Owner',
      email: 'exec_rec@example.com',
      organizationName: 'Recovery Transport',
    });

    const { provider, vehicle, driver, shipment } = await seedExecutionContext(owner, '30');
    const asgRes = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: shipment.id,
        transportProvider: provider.id,
        vehicle: vehicle.id,
        driver: driver.id,
      });
    const asgId = asgRes.body.assignment.id;

    // Simulate ShipmentEvent.create failing mid-pickup -> shipment rolls back cleanly to assigned
    vi.spyOn(ShipmentEvent, 'create').mockRejectedValueOnce(new Error('Simulated event log failure'));
    const failedPickup = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/pickup`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(failedPickup.status).toBe(500);
    expect((await owner.agent.get(`/api/v1/shipments/${shipment.id}`)).body.shipment.status).toBe('assigned');

    // Concurrent pickup attempts -> strictly 1 succeeds, 1 fails 409
    const [p1, p2] = await Promise.all([
      owner.agent
        .post(`/api/v1/shipments/${shipment.id}/pickup`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ driverConfirmed: true }),
      owner.agent
        .post(`/api/v1/shipments/${shipment.id}/pickup`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ driverConfirmed: false }),
    ]);
    expect([p1.status, p2.status].sort()).toEqual([200, 409]);

    // Transition to in_transit
    expect(
      (
        await owner.agent
          .post(`/api/v1/shipments/${shipment.id}/in-transit`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({})
      ).status,
    ).toBe(200);

    // Simulate ShipmentEvent.create failing mid-delivery -> shipment rolls back to in_transit and assignment back to active!
    vi.spyOn(ShipmentEvent, 'create').mockRejectedValueOnce(new Error('Simulated delivery event outage'));
    const failedDeliver = await owner.agent
      .post(`/api/v1/shipments/${shipment.id}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ receiverName: 'Recovery Receiver' });
    expect(failedDeliver.status).toBe(500);
    expect((await owner.agent.get(`/api/v1/shipments/${shipment.id}`)).body.shipment.status).toBe('in_transit');
    expect((await owner.agent.get(`/api/v1/assignments/${asgId}`)).body.assignment.status).toBe('active');
    expect((await owner.agent.get(`/api/v1/vehicles/${vehicle.id}`)).body.vehicle.availabilityStatus).toBe('unavailable');

    // Concurrent delivery attempts -> strictly 1 wins (200), 1 rejected (409), 1 delivery_confirmed event total
    const [d1, d2] = await Promise.all([
      owner.agent
        .post(`/api/v1/shipments/${shipment.id}/deliver`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ receiverName: 'Receiver A' }),
      owner.agent
        .post(`/api/v1/shipments/${shipment.id}/deliver`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ receiverName: 'Receiver B' }),
    ]);
    expect([d1.status, d2.status].sort()).toEqual([200, 409]);

    const deliverEvents = await ShipmentEvent.countDocuments({
      shipment: shipment.id,
      eventType: 'delivery_confirmed',
    });
    expect(deliverEvents).toBe(1);
    expect((await owner.agent.get(`/api/v1/vehicles/${vehicle.id}`)).body.vehicle.availabilityStatus).toBe('available');
  });

  it('enforces cross-tenant event isolation, RBAC (viewer read-only, dispatcher manages), invalid IDs, and CSRF', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'exec_rbac_a@example.com',
      organizationName: 'Exec Org A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'exec_rbac_b@example.com',
      organizationName: 'Exec Org B',
    });

    const { provider, vehicle, driver, shipment } = await seedExecutionContext(orgA, '40');
    await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: shipment.id,
        transportProvider: provider.id,
        vehicle: vehicle.id,
        driver: driver.id,
      });

    // Cross-tenant access blocked (404)
    expect((await orgB.agent.get(`/api/v1/shipments/${shipment.id}/events`)).status).toBe(404);
    expect(
      (
        await orgB.agent
          .post(`/api/v1/shipments/${shipment.id}/pickup`)
          .set('X-CSRF-Token', orgB.csrfToken)
          .send({})
      ).status,
    ).toBe(404);

    // Invalid IDs & missing CSRF
    expect((await orgA.agent.get('/api/v1/shipments/invalid-id/events')).status).toBe(400);
    expect((await orgA.agent.post(`/api/v1/shipments/${shipment.id}/pickup`).send({})).status).toBe(403);

    // Viewer can read events, cannot run execution endpoints
    const viewer = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'viewer_exec@example.com',
      role: 'viewer',
    });
    expect((await viewer.agent.get(`/api/v1/shipments/${shipment.id}/events`)).status).toBe(200);
    expect(
      (
        await viewer.agent
          .post(`/api/v1/shipments/${shipment.id}/pickup`)
          .set('X-CSRF-Token', viewer.csrfToken)
          .send({})
      ).status,
    ).toBe(403);

    // Dispatcher CAN execute pickup -> in-transit -> delivery
    const dispatcher = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'dispatcher_exec@example.com',
      role: 'dispatcher',
    });
    expect(
      (
        await dispatcher.agent
          .post(`/api/v1/shipments/${shipment.id}/pickup`)
          .set('X-CSRF-Token', dispatcher.csrfToken)
          .send({ driverConfirmed: true })
      ).status,
    ).toBe(200);
    expect(
      (
        await dispatcher.agent
          .post(`/api/v1/shipments/${shipment.id}/in-transit`)
          .set('X-CSRF-Token', dispatcher.csrfToken)
          .send({})
      ).status,
    ).toBe(200);
    expect(
      (
        await dispatcher.agent
          .post(`/api/v1/shipments/${shipment.id}/deliver`)
          .set('X-CSRF-Token', dispatcher.csrfToken)
          .send({ receiverName: 'Warehouse Receiver' })
      ).status,
    ).toBe(200);
  });
});
