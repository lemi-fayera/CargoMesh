import { MongoStore } from 'connect-mongo';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadEnvFiles } from '../config/env.js';
import { Driver } from '../models/Driver.js';
import { Notification } from '../models/Notification.js';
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
import { releaseVehicleIfSafe } from '../services/vehicle.service.js';

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_consistency_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_consistency_test`;
  return parsed.toString();
}

describe('Operational Workflow Concurrency and Partial-Failure Consistency (MongoDB integration)', () => {
  let app;
  let sessionStore;

  beforeAll(async () => {
    const mongoUri = resolveTestMongoDbUri();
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
      TransportQuotation.syncIndexes(),
      Notification.syncIndexes(),
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'consistency_test_sessions',
      ttl: 3600,
    });

    app = createApp({
      corsOrigins: ['http://localhost:5173'],
      sessionSecret: 'cargomesh-consistency-test-secret-0123456789ab',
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
      TransportQuotation.deleteMany({}),
      Notification.deleteMany({}),
      mongoose.connection.collection('consistency_test_sessions').deleteMany({}),
    ]);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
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
        password: 'ConsistencyPassword!2026',
        organizationName,
      })
      .expect(201);

    return {
      agent,
      csrfToken: regRes.body.csrfToken,
      user: regRes.body.user,
      organization: regRes.body.organization,
    };
  }

  async function seedFleetAndShipments(owner, suffix = '1') {
    const provider = (
      await owner.agent
        .post('/api/v1/transport-providers')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ name: `Carrier ${suffix}` })
        .expect(201)
    ).body.provider;

    const v1 = (
      await owner.agent
        .post('/api/v1/vehicles')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: provider.id,
          registrationNumber: `ET-3-${suffix}01`,
          vehicleType: 'heavy_truck',
          capacityKg: 20000,
        })
        .expect(201)
    ).body.vehicle;

    const v2 = (
      await owner.agent
        .post('/api/v1/vehicles')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: provider.id,
          registrationNumber: `ET-3-${suffix}02`,
          vehicleType: 'heavy_truck',
          capacityKg: 20000,
        })
        .expect(201)
    ).body.vehicle;

    const d1 = (
      await owner.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: provider.id,
          fullName: `Driver ${suffix}A`,
          phone: `+2519111000${suffix}1`,
          licenseNumber: `CON-LIC-${suffix}1`,
          licenseClass: 'CE',
          licenseExpiryDate: '2035-01-01',
        })
        .expect(201)
    ).body.driver;

    const d2 = (
      await owner.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: provider.id,
          fullName: `Driver ${suffix}B`,
          phone: `+2519111000${suffix}2`,
          licenseNumber: `CON-LIC-${suffix}2`,
          licenseClass: 'CE',
          licenseExpiryDate: '2035-01-01',
        })
        .expect(201)
    ).body.driver;

    async function createPendingShipment(label) {
      const draft = (
        await owner.agent
          .post('/api/v1/shipments')
          .set('X-CSRF-Token', owner.csrfToken)
          .send({
            description: label,
            cargoType: 'palletized',
            weightKg: 10000,
            origin: { address: 'Hub A', city: 'Addis Ababa' },
            destination: { address: 'Port B', city: 'Djibouti City' },
            pickupDate: '2026-12-10',
            expectedDeliveryDate: '2026-12-15',
          })
          .expect(201)
      ).body.shipment;

      return (
        await owner.agent
          .patch(`/api/v1/shipments/${draft.id}/status`)
          .set('X-CSRF-Token', owner.csrfToken)
          .send({ status: 'pending' })
          .expect(200)
      ).body.shipment;
    }

    const s1 = await createPendingShipment(`Lot ${suffix}A`);
    const s2 = await createPendingShipment(`Lot ${suffix}B`);

    return { provider, v1, v2, d1, d2, s1, s2 };
  }

  it('prevents concurrent duplicate shipment assignments, duplicate vehicle assignments, and inconsistent cancellation races', async () => {
    const owner = await registerOwner({
      fullName: 'Race Owner',
      email: 'race.owner@example.com',
      organizationName: 'Race Logistics',
    });

    const { provider, v1, v2, d1, d2, s1, s2 } = await seedFleetAndShipments(owner, '1');

    // 1. Two concurrent assignment attempts for ONE shipment with distinct vehicles/drivers
    const [asgShipA, asgShipB] = await Promise.all([
      owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id }),
      owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v2.id, driver: d2.id }),
    ]);

    expect([asgShipA.status, asgShipB.status].sort()).toEqual([201, 409]);
    const winningVehicleId = asgShipA.status === 201 ? v1.id : v2.id;
    const losingVehicleId = asgShipA.status === 201 ? v2.id : v1.id;

    expect(await ShipmentAssignment.countDocuments({ shipment: s1.id, status: 'active' })).toBe(1);
    expect((await Shipment.findById(s1.id).lean()).status).toBe('assigned');
    expect((await Vehicle.findById(winningVehicleId).lean()).availabilityStatus).toBe('unavailable');
    expect((await Vehicle.findById(losingVehicleId).lean()).availabilityStatus).toBe('available');
    expect(
      await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'assignment_created' }),
    ).toBe(1);

    // 2. Two concurrent assignment attempts for ONE vehicle across two shipments (use free losingVehicleId)
    const s3 = (
      await owner.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          description: 'Lot 1C',
          cargoType: 'palletized',
          weightKg: 9000,
          origin: { address: 'Hub A', city: 'Addis Ababa' },
          destination: { address: 'Port B', city: 'Djibouti City' },
          pickupDate: '2026-12-10',
          expectedDeliveryDate: '2026-12-15',
        })
        .expect(201)
    ).body.shipment;
    await owner.agent
      .patch(`/api/v1/shipments/${s3.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'pending' })
      .expect(200);

    const freeDriverId = asgShipA.status === 201 ? d2.id : d1.id;
    const d3 = (
      await owner.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: provider.id,
          fullName: 'Driver 1C',
          phone: '+251911100099',
          licenseNumber: 'CON-LIC-13',
          licenseClass: 'CE',
          licenseExpiryDate: '2035-01-01',
        })
        .expect(201)
    ).body.driver;

    const [asgVehA, asgVehB] = await Promise.all([
      owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          shipment: s2.id,
          transportProvider: provider.id,
          vehicle: losingVehicleId,
          driver: freeDriverId,
        }),
      owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          shipment: s3.id,
          transportProvider: provider.id,
          vehicle: losingVehicleId,
          driver: d3.id,
        }),
    ]);

    expect([asgVehA.status, asgVehB.status].sort()).toEqual([201, 409]);
    expect(
      await ShipmentAssignment.countDocuments({ vehicle: losingVehicleId, status: 'active' }),
    ).toBe(1);
    expect((await Vehicle.findById(losingVehicleId).lean()).availabilityStatus).toBe('unavailable');

    const winnerShipmentId = asgVehA.status === 201 ? s2.id : s3.id;
    const loserShipmentId = asgVehA.status === 201 ? s3.id : s2.id;
    expect((await Shipment.findById(winnerShipmentId).lean()).status).toBe('assigned');
    expect((await Shipment.findById(loserShipmentId).lean()).status).toBe('pending');

    // 3. Shipment cancellation racing with assignment creation on loserShipmentId + third vehicle
    const v3 = (
      await owner.agent
        .post('/api/v1/vehicles')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: provider.id,
          registrationNumber: 'ET-3-103',
          vehicleType: 'heavy_truck',
          capacityKg: 20000,
        })
        .expect(201)
    ).body.vehicle;
    const freeDriverForRace = asgVehA.status === 201 ? d3.id : freeDriverId;

    const [cancelRaceRes, assignRaceRes] = await Promise.all([
      owner.agent
        .patch(`/api/v1/shipments/${loserShipmentId}/status`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ status: 'cancelled' }),
      owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          shipment: loserShipmentId,
          transportProvider: provider.id,
          vehicle: v3.id,
          driver: freeDriverForRace,
        }),
    ]);

    expect([cancelRaceRes.status, assignRaceRes.status]).not.toEqual([200, 201]);
    expect(cancelRaceRes.status === 200 || assignRaceRes.status === 201).toBe(true);

    const finalRaceShipment = await Shipment.findById(loserShipmentId).lean();
    const finalRaceAsgCount = await ShipmentAssignment.countDocuments({
      shipment: loserShipmentId,
      status: 'active',
    });
    const finalRaceVehicle = await Vehicle.findById(v3.id).lean();

    if (cancelRaceRes.status === 200) {
      expect(assignRaceRes.status).toBe(409);
      expect(finalRaceShipment.status).toBe('cancelled');
      expect(finalRaceAsgCount).toBe(0);
      expect(finalRaceVehicle.availabilityStatus).toBe('available');
      expect(
        await ShipmentEvent.countDocuments({
          shipment: loserShipmentId,
          eventType: 'assignment_created',
        }),
      ).toBe(0);
    } else {
      expect(cancelRaceRes.status).toBe(409);
      expect(finalRaceShipment.status).toBe('assigned');
      expect(finalRaceAsgCount).toBe(1);
      expect(finalRaceVehicle.availabilityStatus).toBe('unavailable');
      expect(
        await ShipmentEvent.countDocuments({
          shipment: loserShipmentId,
          eventType: 'shipment_cancelled',
        }),
      ).toBe(0);
    }
  });

  it('keeps state consistent under concurrent assignment cancellations, cancel-vs-pickup races, and concurrent transit/delivery transitions', async () => {
    const owner = await registerOwner({
      fullName: 'Lifecycle Owner',
      email: 'lifecycle.race@example.com',
      organizationName: 'Lifecycle Freight',
    });
    const { provider, v1, v2, d1, d2, s1, s2 } = await seedFleetAndShipments(owner, '2');

    // Assign s1 -> concurrent assignment cancellations
    const a1 = (
      await owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id })
        .expect(201)
    ).body.assignment;

    const [c1, c2] = await Promise.all([
      owner.agent
        .post(`/api/v1/assignments/${a1.id}/cancel`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ cancellationReason: 'Cancel 1' }),
      owner.agent
        .post(`/api/v1/assignments/${a1.id}/cancel`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ cancellationReason: 'Cancel 2' }),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([200, 409]);
    expect((await ShipmentAssignment.findById(a1.id).lean()).status).toBe('cancelled');
    expect((await Shipment.findById(s1.id).lean()).status).toBe('pending');
    expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('available');
    expect(
      await ShipmentEvent.countDocuments({
        shipment: s1.id,
        assignment: a1.id,
        eventType: 'assignment_cancelled',
      }),
    ).toBe(1);

    // Concurrent cancelAssignment vs confirmShipmentPickup on s2
    const a2 = (
      await owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s2.id, transportProvider: provider.id, vehicle: v2.id, driver: d2.id })
        .expect(201)
    ).body.assignment;

    const [cancelVsPickupCancel, cancelVsPickupPickup] = await Promise.all([
      owner.agent
        .post(`/api/v1/assignments/${a2.id}/cancel`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ cancellationReason: 'Race cancel' }),
      owner.agent
        .post(`/api/v1/shipments/${s2.id}/pickup`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ driverConfirmed: true }),
    ]);

    expect([cancelVsPickupCancel.status, cancelVsPickupPickup.status].sort()).toEqual([200, 409]);

    let activeShipmentId = s2.id;
    let activeVehicleId = v2.id;
    let activeAsgId = a2.id;

    if (cancelVsPickupCancel.status === 200) {
      expect((await Shipment.findById(s2.id).lean()).status).toBe('pending');
      expect((await ShipmentAssignment.findById(a2.id).lean()).status).toBe('cancelled');
      expect((await Vehicle.findById(v2.id).lean()).availabilityStatus).toBe('available');
      // Re-assign and confirm pickup cleanly so we can test concurrent in-transit & delivery
      const a2Re = (
        await owner.agent
          .post('/api/v1/assignments')
          .set('X-CSRF-Token', owner.csrfToken)
          .send({ shipment: s2.id, transportProvider: provider.id, vehicle: v2.id, driver: d2.id })
          .expect(201)
      ).body.assignment;
      activeAsgId = a2Re.id;
      await owner.agent
        .post(`/api/v1/shipments/${s2.id}/pickup`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ driverConfirmed: true })
        .expect(200);
    } else {
      expect((await Shipment.findById(s2.id).lean()).status).toBe('picked_up');
      expect((await ShipmentAssignment.findById(a2.id).lean()).status).toBe('active');
      expect((await Vehicle.findById(v2.id).lean()).availabilityStatus).toBe('unavailable');
    }

    // Concurrent in-transit attempts -> strictly 1 wins (200), 1 rejected (409), 1 event
    const [t1, t2] = await Promise.all([
      owner.agent
        .post(`/api/v1/shipments/${activeShipmentId}/in-transit`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ notes: 'Transit 1' }),
      owner.agent
        .post(`/api/v1/shipments/${activeShipmentId}/in-transit`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ notes: 'Transit 2' }),
    ]);
    expect([t1.status, t2.status].sort()).toEqual([200, 409]);
    expect((await Shipment.findById(activeShipmentId).lean()).status).toBe('in_transit');
    expect(
      await ShipmentEvent.countDocuments({
        shipment: activeShipmentId,
        assignment: activeAsgId,
        eventType: 'in_transit_marked',
      }),
    ).toBe(1);

    // Concurrent delivery attempts -> strictly 1 wins (200), 1 rejected (409), assignment completed, vehicle released
    const [del1, del2] = await Promise.all([
      owner.agent
        .post(`/api/v1/shipments/${activeShipmentId}/deliver`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ receiverName: 'Receiver One' }),
      owner.agent
        .post(`/api/v1/shipments/${activeShipmentId}/deliver`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ receiverName: 'Receiver Two' }),
    ]);
    expect([del1.status, del2.status].sort()).toEqual([200, 409]);
    expect((await Shipment.findById(activeShipmentId).lean()).status).toBe('delivered');
    expect((await ShipmentAssignment.findById(activeAsgId).lean()).status).toBe('completed');
    expect((await Vehicle.findById(activeVehicleId).lean()).availabilityStatus).toBe('available');
    expect(
      await ShipmentEvent.countDocuments({
        shipment: activeShipmentId,
        eventType: 'delivery_confirmed',
      }),
    ).toBe(1);
  });

  it('recovers cleanly from mid-operation database/event failures without overwriting newer state or stranding vehicles', async () => {
    const owner = await registerOwner({
      fullName: 'Failure Owner',
      email: 'partial.failure@example.com',
      organizationName: 'Resilient Ops',
    });
    const { provider, v1, v2, d1, d2, s1, s2 } = await seedFleetAndShipments(owner, '3');

    // 1. Mid-createAssignment failure at Shipment.findOneAndUpdate -> cleans up created assignment & releases vehicle
    vi.spyOn(Shipment, 'findOneAndUpdate').mockReturnValueOnce({
      lean: () => Promise.reject(new Error('Simulated Shipment update failure during assignment')),
    });
    const failShipUpdate = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id });
    expect(failShipUpdate.status).toBe(500);
    expect(await ShipmentAssignment.countDocuments({ shipment: s1.id, status: 'active' })).toBe(0);
    expect((await Shipment.findById(s1.id).lean()).status).toBe('pending');
    expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('available');
    expect(await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'assignment_created' })).toBe(0);

    // 2. Mid-createAssignment failure at ShipmentEvent.create -> restores Shipment to pending, deletes assignment, releases vehicle
    vi.spyOn(ShipmentEvent, 'create').mockRejectedValueOnce(
      new Error('Simulated event outage during assignment creation'),
    );
    const failAsgEvent = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id });
    expect(failAsgEvent.status).toBe(500);
    expect(await ShipmentAssignment.countDocuments({ shipment: s1.id })).toBe(0);
    expect((await Shipment.findById(s1.id).lean()).status).toBe('pending');
    expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('available');

    // 3. Create assignment normally, then simulate ShipmentEvent.create failure during cancelAssignment
    const a1 = (
      await owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id })
        .expect(201)
    ).body.assignment;

    vi.spyOn(ShipmentEvent, 'create').mockRejectedValueOnce(
      new Error('Simulated event outage during assignment cancellation'),
    );
    const failCancelEvent = await owner.agent
      .post(`/api/v1/assignments/${a1.id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ cancellationReason: 'Event outage' });
    expect(failCancelEvent.status).toBe(500);
    expect((await Shipment.findById(s1.id).lean()).status).toBe('assigned');
    expect((await ShipmentAssignment.findById(a1.id).lean()).status).toBe('active');
    expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('unavailable');
    expect(
      await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'assignment_cancelled' }),
    ).toBe(0);

    // 4. Vehicle release TOCTOU protection: if an active assignment appears between pre-check and post-check, vehicle stays unavailable
    vi.spyOn(ShipmentAssignment, 'exists')
      .mockResolvedValueOnce(null) // before release
      .mockResolvedValueOnce({ _id: a1.id }); // concurrent claim appeared!
    const releaseBlocked = await releaseVehicleIfSafe({
      organizationId: owner.organization.id,
      vehicleId: v1.id,
      userId: owner.user.id,
    });
    expect(releaseBlocked).toBeNull();
    expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('unavailable');

    // 5. Partial failure in Step 4 (vehicle release DB error) after cancelAssignment & confirmShipmentDelivery commits:
    // neither falsely fails or corrupts committed shipment/assignment/event state.
    vi.restoreAllMocks();
    const vehicleUpdateSpy = vi.spyOn(Vehicle, 'findOneAndUpdate').mockReturnValueOnce({
      lean: () => Promise.reject(new Error('Transient vehicle release failure on cancel')),
    });
    const cancelRes = await owner.agent
      .post(`/api/v1/assignments/${a1.id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ cancellationReason: 'Safe despite release error' });
    expect(cancelRes.status).toBe(200);
    expect((await ShipmentAssignment.findById(a1.id).lean()).status).toBe('cancelled');
    expect((await Shipment.findById(s1.id).lean()).status).toBe('pending');
    expect(
      await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'assignment_cancelled' }),
    ).toBe(1);
    vehicleUpdateSpy.mockRestore();

    // Advance s2 through pickup -> in-transit, test Step 2 failure (assignment completion error) rolls back delivery completely
    const a2 = (
      await owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s2.id, transportProvider: provider.id, vehicle: v2.id, driver: d2.id })
        .expect(201)
    ).body.assignment;
    await owner.agent
      .post(`/api/v1/shipments/${s2.id}/pickup`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ driverConfirmed: true })
      .expect(200);
    await owner.agent
      .post(`/api/v1/shipments/${s2.id}/in-transit`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({})
      .expect(200);

    vi.spyOn(ShipmentAssignment, 'findOneAndUpdate').mockReturnValueOnce({
      lean: () => Promise.reject(new Error('Simulated assignment completion DB failure')),
    });
    const failDeliverAsg = await owner.agent
      .post(`/api/v1/shipments/${s2.id}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ receiverName: 'Rollback Receiver' });
    expect(failDeliverAsg.status).toBe(500);
    const rolledBackS2 = await Shipment.findById(s2.id).lean();
    expect(rolledBackS2.status).toBe('in_transit');
    expect(rolledBackS2.receiverName).toBe('');
    expect(rolledBackS2.deliveredAt).toBeNull();
    expect((await ShipmentAssignment.findById(a2.id).lean()).status).toBe('active');

    // Step 4 vehicle release DB failure after delivery succeeds -> returns 200 and keeps delivery/assignment/event committed
    vi.restoreAllMocks();
    vi.spyOn(Vehicle, 'findOneAndUpdate').mockReturnValueOnce({
      lean: () => Promise.reject(new Error('Transient vehicle release failure on delivery')),
    });
    const deliverRes = await owner.agent
      .post(`/api/v1/shipments/${s2.id}/deliver`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ receiverName: 'Solomon Receiver' });
    expect(deliverRes.status).toBe(200);
    expect((await Shipment.findById(s2.id).lean()).status).toBe('delivered');
    expect((await ShipmentAssignment.findById(a2.id).lean()).status).toBe('completed');
    expect(
      await ShipmentEvent.countDocuments({ shipment: s2.id, eventType: 'delivery_confirmed' }),
    ).toBe(1);
    expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('unavailable');

    // 6. Database partial unique index enforces no duplicate operational event for the same assignment & eventType
    await expect(
      ShipmentEvent.create({
        organization: owner.organization.id,
        shipment: s2.id,
        assignment: a2.id,
        eventType: 'pickup_confirmed',
        previousStatus: 'assigned',
        newStatus: 'picked_up',
        description: 'Duplicate pickup attempt',
        occurredAt: new Date(),
        recordedBy: owner.user.id,
      }),
    ).rejects.toMatchObject({ code: 11000 });

    // 7. Compensating rollback must NOT reactivate assignment if shipment moved concurrently to cancelled before rollback
    await Vehicle.updateOne({ _id: v1.id }, { $set: { availabilityStatus: 'available' } });
    const draftS3 = (
      await owner.agent
        .post('/api/v1/shipments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          description: 'Lot 3C',
          cargoType: 'palletized',
          weightKg: 8000,
          origin: { address: 'Hub A', city: 'Addis Ababa' },
          destination: { address: 'Port B', city: 'Djibouti City' },
          pickupDate: '2026-12-10',
          expectedDeliveryDate: '2026-12-15',
        })
        .expect(201)
    ).body.shipment;
    await owner.agent
      .patch(`/api/v1/shipments/${draftS3.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'pending' })
      .expect(200);
    const a3 = (
      await owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: draftS3.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id })
        .expect(201)
    ).body.assignment;

    vi.spyOn(ShipmentEvent, 'create').mockImplementationOnce(async () => {
      await Shipment.updateOne({ _id: draftS3.id }, { $set: { status: 'cancelled' } });
      throw new Error('Event outage after concurrent shipment cancel');
    });
    const rollbackGuardRes = await owner.agent
      .post(`/api/v1/assignments/${a3.id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ cancellationReason: 'Guard check' });
    expect(rollbackGuardRes.status).toBe(500);
    expect((await Shipment.findById(draftS3.id).lean()).status).toBe('cancelled');
    expect((await ShipmentAssignment.findById(a3.id).lean()).status).toBe('cancelled');
  });

  it('preserves active assignment and vehicle reservation when createAssignment event fails after concurrent pickup', async () => {
    const owner = await registerOwner({
      fullName: 'Det Race Owner 1',
      email: 'det.race.1@example.com',
      organizationName: 'Deterministic Ops 1',
    });
    const { provider, v1, d1, s1 } = await seedFleetAndShipments(owner, '4');

    const enteredCreateEvent = createDeferred();
    const releaseCreateEvent = createDeferred();
    const origEventCreate = ShipmentEvent.create.bind(ShipmentEvent);
    const eventSpy = vi.spyOn(ShipmentEvent, 'create').mockImplementation(async (doc, ...rest) => {
      if (doc?.eventType === 'assignment_created' && String(doc.shipment) === String(s1.id)) {
        enteredCreateEvent.resolve();
        await releaseCreateEvent.promise;
        throw new Error('Simulated assignment_created event failure after pickup');
      }
      return origEventCreate(doc, ...rest);
    });

    const createAssignPromise = owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id })
      .then((res) => res);

    await enteredCreateEvent.promise;

    const pickupRes = await owner.agent
      .post(`/api/v1/shipments/${s1.id}/pickup`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ driverConfirmed: true });
    expect(pickupRes.status).toBe(200);

    releaseCreateEvent.resolve();
    const assignRes = await createAssignPromise;
    eventSpy.mockRestore();

    expect(assignRes.status).toBe(500);
    expect((await Shipment.findById(s1.id).lean()).status).toBe('picked_up');
    expect(await ShipmentAssignment.countDocuments({ shipment: s1.id, status: 'active' })).toBe(1);
    expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('unavailable');
    expect(
      await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'pickup_confirmed' }),
    ).toBe(1);
    expect(
      await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'assignment_created' }),
    ).toBe(0);
  });

  it('reconciles vehicle availability when release post-check overlaps a new assignment claim that fails', async () => {
    const owner = await registerOwner({
      fullName: 'Det Race Owner 2',
      email: 'det.race.2@example.com',
      organizationName: 'Deterministic Ops 2',
    });
    const { provider, v1, v2, d1, d2, s1, s2 } = await seedFleetAndShipments(owner, '5');

    const a2 = (
      await owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s2.id, transportProvider: provider.id, vehicle: v2.id, driver: d2.id })
        .expect(201)
    ).body.assignment;

    const d3 = (
      await owner.agent
        .post('/api/v1/drivers')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({
          transportProvider: provider.id,
          fullName: 'Driver 5C',
          phone: '+251911100053',
          licenseNumber: 'CON-LIC-53',
          licenseClass: 'CE',
          licenseExpiryDate: '2035-01-01',
        })
        .expect(201)
    ).body.driver;

    await Shipment.updateOne({ _id: s2.id }, { $set: { status: 'pending' } });
    await ShipmentAssignment.updateOne({ _id: a2.id }, { $set: { status: 'cancelled' } });

    const enteredReleasePostCheck = createDeferred();
    const continueReleasePostCheck = createDeferred();
    const enteredNewAsgStep2 = createDeferred();
    const continueNewAsgStep2 = createDeferred();

    const origExists = ShipmentAssignment.exists.bind(ShipmentAssignment);
    let existsCalls = 0;
    const existsSpy = vi.spyOn(ShipmentAssignment, 'exists').mockImplementation(async (filter) => {
      if (String(filter?.vehicle) === String(v2.id) && filter?.status === 'active') {
        existsCalls += 1;
        if (existsCalls === 2) {
          enteredReleasePostCheck.resolve();
          await continueReleasePostCheck.promise;
        }
      }
      return origExists(filter);
    });

    const origVehUpdate = Vehicle.findOneAndUpdate.bind(Vehicle);
    const vehSpy = vi.spyOn(Vehicle, 'findOneAndUpdate').mockImplementation((filter, update, opts) => {
      const query = origVehUpdate(filter, update, opts);
      if (
        String(filter?._id) === String(v2.id) &&
        filter?.availabilityStatus === 'available' &&
        update?.$set?.availabilityStatus === 'unavailable' &&
        Object.hasOwn(filter, 'transportProvider')
      ) {
        const origExec = query.exec.bind(query);
        query.exec = async () => {
          enteredNewAsgStep2.resolve();
          await continueNewAsgStep2.promise;
          return origExec();
        };
      }
      return query;
    });

    const releasePromise = releaseVehicleIfSafe({
      organizationId: owner.organization.id,
      vehicleId: v2.id,
      userId: owner.user.id,
    });

    await enteredReleasePostCheck.promise;

    const overlappingAssignPromise = owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v2.id, driver: d3.id })
      .then((res) => res);

    await enteredNewAsgStep2.promise;

    // releaseVehicleIfSafe sees new claim and flips v2 unavailable; Step 2 fails & reconciles v2 back to available
    continueReleasePostCheck.resolve();
    const releaseResult = await releasePromise;
    expect(releaseResult).toBeNull();

    continueNewAsgStep2.resolve();
    const overlapRes = await overlappingAssignPromise;
    existsSpy.mockRestore();
    vehSpy.mockRestore();

    expect(overlapRes.status).toBe(409);
    expect(overlapRes.body.error.code).toBe('VEHICLE_NOT_ASSIGNABLE');
    expect(await ShipmentAssignment.countDocuments({ vehicle: v2.id, status: 'active' })).toBe(0);
    expect((await Shipment.findById(s1.id).lean()).status).toBe('pending');
    expect((await Vehicle.findById(v2.id).lean()).availabilityStatus).toBe('available');

    // If a genuine active assignment owns v1, releaseVehicleIfSafe keeps v1 unavailable
    await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ shipment: s2.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id })
      .expect(201);
    const activeBlocked = await releaseVehicleIfSafe({
      organizationId: owner.organization.id,
      vehicleId: v1.id,
      userId: owner.user.id,
    });
    expect(activeBlocked).toBeNull();
    expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('unavailable');
  });

  it('enforces both deterministic orderings of cancellation vs assignment creation and cancellation vs pickup', async () => {
    const owner = await registerOwner({
      fullName: 'Det Race Owner 3',
      email: 'det.race.3@example.com',
      organizationName: 'Deterministic Ops 3',
    });
    const { provider, v1, v2, d1, d2, s1, s2 } = await seedFleetAndShipments(owner, '6');

    // 3A. Shipment cancellation vs assignment creation — Ordering A: cancel commits before assignment insert
    {
      const enteredAssignInsert = createDeferred();
      const continueAssignInsert = createDeferred();
      const origAsgCreate = ShipmentAssignment.create.bind(ShipmentAssignment);
      const asgSpy = vi.spyOn(ShipmentAssignment, 'create').mockImplementation(async (doc, ...rest) => {
        if (String(doc?.shipment) === String(s1.id)) {
          enteredAssignInsert.resolve();
          await continueAssignInsert.promise;
        }
        return origAsgCreate(doc, ...rest);
      });

      const assignPromise = owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id })
        .then((res) => res);

      await enteredAssignInsert.promise;

      const cancelRes = await owner.agent
        .patch(`/api/v1/shipments/${s1.id}/status`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ status: 'cancelled' });
      expect(cancelRes.status).toBe(200);

      continueAssignInsert.resolve();
      const assignRes = await assignPromise;
      asgSpy.mockRestore();

      expect(assignRes.status).toBe(409);
      expect((await Shipment.findById(s1.id).lean()).status).toBe('cancelled');
      expect(await ShipmentAssignment.countDocuments({ shipment: s1.id, status: 'active' })).toBe(0);
      expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('available');
      expect(
        await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'shipment_cancelled' }),
      ).toBe(1);
      expect(
        await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'assignment_created' }),
      ).toBe(0);
    }

    // 3B. Shipment cancellation vs assignment creation — Ordering B: assignment commits Step 1 first -> cancel rolls back
    {
      const enteredAssignShipStep = createDeferred();
      const continueAssignShipStep = createDeferred();
      const origShipUpdate = Shipment.findOneAndUpdate.bind(Shipment);
      const shipSpy = vi.spyOn(Shipment, 'findOneAndUpdate').mockImplementation((filter, update, opts) => {
        const query = origShipUpdate(filter, update, opts);
        if (
          String(filter?._id) === String(s2.id) &&
          filter?.status === 'pending' &&
          update?.$set?.status === 'assigned'
        ) {
          const origExec = query.exec.bind(query);
          query.exec = async () => {
            enteredAssignShipStep.resolve();
            await continueAssignShipStep.promise;
            return origExec();
          };
        }
        return query;
      });

      const assignPromise = owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s2.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id })
        .then((res) => res);

      await enteredAssignShipStep.promise;

      const cancelRes = await owner.agent
        .patch(`/api/v1/shipments/${s2.id}/status`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ status: 'cancelled' });
      expect(cancelRes.status).toBe(409);
      expect(cancelRes.body.error.code).toBe('SHIPMENT_HAS_ACTIVE_ASSIGNMENT');

      continueAssignShipStep.resolve();
      const assignRes = await assignPromise;
      shipSpy.mockRestore();

      expect(assignRes.status).toBe(201);
      expect((await Shipment.findById(s2.id).lean()).status).toBe('assigned');
      expect(await ShipmentAssignment.countDocuments({ shipment: s2.id, status: 'active' })).toBe(1);
      expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('unavailable');
      expect(
        await ShipmentEvent.countDocuments({ shipment: s2.id, eventType: 'shipment_cancelled' }),
      ).toBe(0);

      // 4A. Cancel vs Pickup — Ordering A: cancel claims Shipment first -> pickup fails 409
      const a2Id = assignRes.body.assignment.id;
      const enteredCancelAsgStep = createDeferred();
      const continueCancelAsgStep = createDeferred();
      const origAsgUpdate = ShipmentAssignment.findOneAndUpdate.bind(ShipmentAssignment);
      const asgSpy = vi
        .spyOn(ShipmentAssignment, 'findOneAndUpdate')
        .mockImplementation((filter, update, opts) => {
          const query = origAsgUpdate(filter, update, opts);
          if (
            String(filter?._id) === String(a2Id) &&
            filter?.status === 'active' &&
            update?.$set?.status === 'cancelled'
          ) {
            const origExec = query.exec.bind(query);
            query.exec = async () => {
              enteredCancelAsgStep.resolve();
              await continueCancelAsgStep.promise;
              return origExec();
            };
          }
          return query;
        });

      const cancelPromise = owner.agent
        .post(`/api/v1/assignments/${a2Id}/cancel`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ cancellationReason: 'Ordering A' })
        .then((res) => res);

      await enteredCancelAsgStep.promise;

      const pickupRes = await owner.agent
        .post(`/api/v1/shipments/${s2.id}/pickup`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ driverConfirmed: true });
      expect(pickupRes.status).toBe(409);

      continueCancelAsgStep.resolve();
      const cancelOutcome = await cancelPromise;
      asgSpy.mockRestore();

      expect(cancelOutcome.status).toBe(200);
      expect((await Shipment.findById(s2.id).lean()).status).toBe('pending');
      expect((await ShipmentAssignment.findById(a2Id).lean()).status).toBe('cancelled');
      expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('available');
      expect(
        await ShipmentEvent.countDocuments({ shipment: s2.id, eventType: 'pickup_confirmed' }),
      ).toBe(0);
    }

    // 4B. Cancel vs Pickup — Ordering B: pickup claims Shipment first -> cancel fails 409
    {
      const aPC = (
        await owner.agent
          .post('/api/v1/assignments')
          .set('X-CSRF-Token', owner.csrfToken)
          .send({ shipment: s2.id, transportProvider: provider.id, vehicle: v2.id, driver: d2.id })
          .expect(201)
      ).body.assignment;

      const enteredPickupEvent = createDeferred();
      const continuePickupEvent = createDeferred();
      const origEventCreate = ShipmentEvent.create.bind(ShipmentEvent);
      const eventSpy = vi.spyOn(ShipmentEvent, 'create').mockImplementation(async (doc, ...rest) => {
        if (doc?.eventType === 'pickup_confirmed' && String(doc.shipment) === String(s2.id)) {
          enteredPickupEvent.resolve();
          await continuePickupEvent.promise;
        }
        return origEventCreate(doc, ...rest);
      });

      const pickupPromise = owner.agent
        .post(`/api/v1/shipments/${s2.id}/pickup`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ driverConfirmed: true })
        .then((res) => res);

      await enteredPickupEvent.promise;

      const cancelRes = await owner.agent
        .post(`/api/v1/assignments/${aPC.id}/cancel`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ cancellationReason: 'Too late' });
      expect(cancelRes.status).toBe(409);
      expect(cancelRes.body.error.code).toBe('CANNOT_CANCEL_ASSIGNMENT_AFTER_PICKUP');

      continuePickupEvent.resolve();
      const pickupRes = await pickupPromise;
      eventSpy.mockRestore();

      expect(pickupRes.status).toBe(200);
      expect((await Shipment.findById(s2.id).lean()).status).toBe('picked_up');
      expect((await ShipmentAssignment.findById(aPC.id).lean()).status).toBe('active');
      expect((await Vehicle.findById(v2.id).lean()).availabilityStatus).toBe('unavailable');
      expect(
        await ShipmentEvent.countDocuments({
          shipment: s2.id,
          assignment: aPC.id,
          eventType: 'assignment_cancelled',
        }),
      ).toBe(0);
    }
  });

  it('recovers cleanly from vehicle-claim, Step-2 cancellation, and shipment-cancellation failures', async () => {
    const owner = await registerOwner({
      fullName: 'Det Race Owner 4',
      email: 'det.race.4@example.com',
      organizationName: 'Deterministic Ops 4',
    });
    const { provider, v1, d1, s1, s2 } = await seedFleetAndShipments(owner, '7');

    // 5. Assignment creation vehicle-reservation failure (rejected & null/maintenance) + compensation
    {
      const origVehUpdate = Vehicle.findOneAndUpdate.bind(Vehicle);
      const vehErrSpy = vi.spyOn(Vehicle, 'findOneAndUpdate').mockImplementationOnce(() => ({
        lean: () => Promise.reject(new Error('Simulated vehicle claim DB failure')),
      }));

      const failVehDbRes = await owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id });
      vehErrSpy.mockRestore();

      expect(failVehDbRes.status).toBe(500);
      expect(await ShipmentAssignment.countDocuments({ shipment: s1.id })).toBe(0);
      expect((await Shipment.findById(s1.id).lean()).status).toBe('pending');
      expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('available');

      // Concurrent maintenance transition right before Step 2 -> 409, removes partial assignment, keeps maintenance unavailable
      const vehMaintSpy = vi
        .spyOn(Vehicle, 'findOneAndUpdate')
        .mockImplementation((filter, update, opts) => {
          const query = origVehUpdate(filter, update, opts);
          if (
            String(filter?._id) === String(v1.id) &&
            filter?.availabilityStatus === 'available' &&
            Object.hasOwn(filter, 'transportProvider')
          ) {
            const origExec = query.exec.bind(query);
            query.exec = async () => {
              await origVehUpdate(
                { _id: v1.id },
                { $set: { operationalStatus: 'maintenance', availabilityStatus: 'unavailable' } },
              ).exec();
              return origExec();
            };
          }
          return query;
        });

      const failMaintRes = await owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id });
      vehMaintSpy.mockRestore();

      expect(failMaintRes.status).toBe(409);
      expect(failMaintRes.body.error.code).toBe('VEHICLE_NOT_ASSIGNABLE');
      expect(await ShipmentAssignment.countDocuments({ shipment: s1.id })).toBe(0);
      expect((await Shipment.findById(s1.id).lean()).status).toBe('pending');
      const maintVeh = await Vehicle.findById(v1.id).lean();
      expect(maintVeh.operationalStatus).toBe('maintenance');
      expect(maintVeh.availabilityStatus).toBe('unavailable');

      await owner.agent
        .patch(`/api/v1/vehicles/${v1.id}/status`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ operationalStatus: 'operational', availabilityStatus: 'available' })
        .expect(200);
    }

    // 6. Assignment cancellation failure AFTER Shipment transition (Step 2 failure)
    {
      const a1 = (
        await owner.agent
          .post('/api/v1/assignments')
          .set('X-CSRF-Token', owner.csrfToken)
          .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id })
          .expect(201)
      ).body.assignment;

      const cancelStep2Spy = vi.spyOn(ShipmentAssignment, 'findOneAndUpdate').mockReturnValueOnce({
        lean: () => Promise.reject(new Error('Simulated Step 2 cancel assignment failure')),
      });

      const failCancelStep2 = await owner.agent
        .post(`/api/v1/assignments/${a1.id}/cancel`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ cancellationReason: 'Step 2 DB error' });
      cancelStep2Spy.mockRestore();

      expect(failCancelStep2.status).toBe(500);
      expect((await Shipment.findById(s1.id).lean()).status).toBe('assigned');
      expect((await ShipmentAssignment.findById(a1.id).lean()).status).toBe('active');
      expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('unavailable');
      expect(
        await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'assignment_cancelled' }),
      ).toBe(0);
    }

    // 7. Shipment cancellation concurrent conflict rollback & event-failure rollback (on s2)
    {
      const origExists = ShipmentAssignment.exists.bind(ShipmentAssignment);
      let shipCancelExistsCalls = 0;
      const cancelConflictSpy = vi.spyOn(ShipmentAssignment, 'exists').mockImplementation(async (filter) => {
        if (String(filter?.shipment) === String(s2.id) && filter?.status === 'active') {
          shipCancelExistsCalls += 1;
          // 1st call: pre-check (null -> allows cancel transition); 2nd call: post-check -> concurrent assignment appeared!
          if (shipCancelExistsCalls === 2) {
            return { _id: new mongoose.Types.ObjectId() };
          }
        }
        return origExists(filter);
      });

      const cancelRaceConflict = await owner.agent
        .patch(`/api/v1/shipments/${s2.id}/status`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ status: 'cancelled' });
      cancelConflictSpy.mockRestore();

      expect(cancelRaceConflict.status).toBe(409);
      expect(cancelRaceConflict.body.error.code).toBe('SHIPMENT_HAS_ACTIVE_ASSIGNMENT');
      expect((await Shipment.findById(s2.id).lean()).status).toBe('pending');
      expect(
        await ShipmentEvent.countDocuments({ shipment: s2.id, eventType: 'shipment_cancelled' }),
      ).toBe(0);

      const origEventCreate = ShipmentEvent.create.bind(ShipmentEvent);
      const cancelEventSpy = vi
        .spyOn(ShipmentEvent, 'create')
        .mockImplementationOnce(async (doc, ...rest) => {
          if (doc?.eventType === 'shipment_cancelled') {
            throw new Error('Simulated shipment_cancelled event failure');
          }
          return origEventCreate(doc, ...rest);
        });

      const failShipCancel = await owner.agent
        .patch(`/api/v1/shipments/${s2.id}/status`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ status: 'cancelled' });
      cancelEventSpy.mockRestore();

      expect(failShipCancel.status).toBe(500);
      expect((await Shipment.findById(s2.id).lean()).status).toBe('pending');
      expect(
        await ShipmentEvent.countDocuments({ shipment: s2.id, eventType: 'shipment_cancelled' }),
      ).toBe(0);
    }
  });

  it('protects newer shipment state on transit event failure and enforces concurrent driver uniqueness', async () => {
    const owner = await registerOwner({
      fullName: 'Det Race Owner 5',
      email: 'det.race.5@example.com',
      organizationName: 'Deterministic Ops 5',
    });
    const { provider, v1, v2, d1, d2, s1, s2 } = await seedFleetAndShipments(owner, '8');

    // 8. Transit event failure & protection against overwriting newer delivered shipment state (on s1)
    {
      await owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: provider.id, vehicle: v1.id, driver: d1.id })
        .expect(201);
      await owner.agent
        .post(`/api/v1/shipments/${s1.id}/pickup`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ driverConfirmed: true })
        .expect(200);

      const origEventCreate = ShipmentEvent.create.bind(ShipmentEvent);
      const transitErrSpy = vi
        .spyOn(ShipmentEvent, 'create')
        .mockImplementationOnce(async (doc, ...rest) => {
          if (doc?.eventType === 'in_transit_marked') {
            throw new Error('Simulated transit event failure');
          }
          return origEventCreate(doc, ...rest);
        });

      const failTransitRes = await owner.agent
        .post(`/api/v1/shipments/${s1.id}/in-transit`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ notes: 'Should revert cleanly' });
      transitErrSpy.mockRestore();

      expect(failTransitRes.status).toBe(500);
      const revertedS1 = await Shipment.findById(s1.id).lean();
      expect(revertedS1.status).toBe('picked_up');
      expect(revertedS1.inTransitAt).toBeNull();
      expect(
        await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'in_transit_marked' }),
      ).toBe(0);

      // Transit commits in_transit -> concurrent delivery completes (delivered) -> transit event fails -> must NOT overwrite delivered
      const enteredTransitEvent = createDeferred();
      const continueTransitEvent = createDeferred();
      const transitRaceSpy = vi.spyOn(ShipmentEvent, 'create').mockImplementation(async (doc, ...rest) => {
        if (doc?.eventType === 'in_transit_marked' && String(doc.shipment) === String(s1.id)) {
          enteredTransitEvent.resolve();
          await continueTransitEvent.promise;
          throw new Error('Simulated transit event failure after delivery committed');
        }
        return origEventCreate(doc, ...rest);
      });

      const transitPromise = owner.agent
        .post(`/api/v1/shipments/${s1.id}/in-transit`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ notes: 'Delayed transit event' })
        .then((res) => res);

      await enteredTransitEvent.promise;

      const deliverRes = await owner.agent
        .post(`/api/v1/shipments/${s1.id}/deliver`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ receiverName: 'Fast Receiver' });
      expect(deliverRes.status).toBe(200);

      continueTransitEvent.resolve();
      const transitOutcome = await transitPromise;
      transitRaceSpy.mockRestore();

      expect(transitOutcome.status).toBe(500);
      expect((await Shipment.findById(s1.id).lean()).status).toBe('delivered');
      expect(await ShipmentAssignment.countDocuments({ shipment: s1.id, status: 'completed' })).toBe(1);
      expect((await Vehicle.findById(v1.id).lean()).availabilityStatus).toBe('available');
      expect(
        await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'delivery_confirmed' }),
      ).toBe(1);
      expect(
        await ShipmentEvent.countDocuments({ shipment: s1.id, eventType: 'in_transit_marked' }),
      ).toBe(0);
    }

    // 9. Concurrent driver ownership conflict across two pending shipments & two available vehicles
    {
      const drvShipB = (
        await owner.agent
          .post('/api/v1/shipments')
          .set('X-CSRF-Token', owner.csrfToken)
          .send({
            description: 'Driver Race B',
            cargoType: 'palletized',
            weightKg: 7000,
            origin: { address: 'Hub A', city: 'Addis Ababa' },
            destination: { address: 'Port B', city: 'Djibouti City' },
            pickupDate: '2026-12-10',
            expectedDeliveryDate: '2026-12-15',
          })
          .expect(201)
      ).body.shipment;
      await owner.agent
        .patch(`/api/v1/shipments/${drvShipB.id}/status`)
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ status: 'pending' })
        .expect(200);

      const [drvA, drvB] = await Promise.all([
        owner.agent
          .post('/api/v1/assignments')
          .set('X-CSRF-Token', owner.csrfToken)
          .send({ shipment: s2.id, transportProvider: provider.id, vehicle: v1.id, driver: d2.id }),
        owner.agent
          .post('/api/v1/assignments')
          .set('X-CSRF-Token', owner.csrfToken)
          .send({ shipment: drvShipB.id, transportProvider: provider.id, vehicle: v2.id, driver: d2.id }),
      ]);

      expect([drvA.status, drvB.status].sort()).toEqual([201, 409]);
      expect(await ShipmentAssignment.countDocuments({ driver: d2.id, status: 'active' })).toBe(1);

      const winnerShipId = drvA.status === 201 ? s2.id : drvShipB.id;
      const loserShipId = drvA.status === 201 ? drvShipB.id : s2.id;
      const winnerVehId = drvA.status === 201 ? v1.id : v2.id;
      const loserVehId = drvA.status === 201 ? v2.id : v1.id;

      expect((await Shipment.findById(winnerShipId).lean()).status).toBe('assigned');
      expect((await Shipment.findById(loserShipId).lean()).status).toBe('pending');
      expect((await Vehicle.findById(winnerVehId).lean()).availabilityStatus).toBe('unavailable');
      expect((await Vehicle.findById(loserVehId).lean()).availabilityStatus).toBe('available');
      expect(
        await ShipmentEvent.countDocuments({ shipment: winnerShipId, eventType: 'assignment_created' }),
      ).toBe(1);
      expect(
        await ShipmentEvent.countDocuments({ shipment: loserShipId, eventType: 'assignment_created' }),
      ).toBe(0);
    }
  });
});
