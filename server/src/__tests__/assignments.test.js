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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_assignments_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_assignments_test`;
  return parsed.toString();
}

const TEST_MONGODB_URI = resolveTestMongoDbUri();
const TEST_SESSION_SECRET = 'cargomesh-assignments-test-secret-0123456789abcdef';

describe('Organization-Scoped Transport Assignment API (MongoDB integration)', () => {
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
      collectionName: 'assignment_test_sessions',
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
      mongoose.connection.collection('assignment_test_sessions').deleteMany({}),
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
        password: 'assignment-test-passphrase',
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
    const password = 'member-assignment-passphrase';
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

  async function seedProvider(sessionCtx, name) {
    const res = await sessionCtx.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', sessionCtx.csrfToken)
      .send({ name });
    expect(res.status).toBe(201);
    return res.body.provider;
  }

  async function seedVehicle(sessionCtx, providerId, registrationNumber) {
    const res = await sessionCtx.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', sessionCtx.csrfToken)
      .send({
        transportProvider: providerId,
        registrationNumber,
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
      });
    expect(res.status).toBe(201);
    return res.body.vehicle;
  }

  async function seedDriver(sessionCtx, providerId, licenseNumber, overrides = {}) {
    const res = await sessionCtx.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', sessionCtx.csrfToken)
      .send({
        transportProvider: providerId,
        fullName: overrides.fullName || `Driver ${licenseNumber}`,
        phone: overrides.phone || `+251911${Math.floor(100000 + Math.random() * 899999)}`,
        licenseNumber,
        licenseClass: 'CE',
        licenseExpiryDate: overrides.licenseExpiryDate || '2030-01-01',
      });
    expect(res.status).toBe(201);
    return res.body.driver;
  }

  async function seedShipment(sessionCtx, description, { submit = true } = {}) {
    const createRes = await sessionCtx.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', sessionCtx.csrfToken)
      .send({
        description,
        cargoType: 'palletized',
        weightKg: 12000,
        origin: { address: 'Warehouse A', city: 'Addis Ababa' },
        destination: { address: 'Port Gate B', city: 'Djibouti City' },
        pickupDate: '2026-12-10',
        expectedDeliveryDate: '2026-12-14',
      });
    expect(createRes.status).toBe(201);

    if (!submit) {
      return createRes.body.shipment;
    }

    const statusRes = await sessionCtx.agent
      .patch(`/api/v1/shipments/${createRes.body.shipment.id}/status`)
      .set('X-CSRF-Token', sessionCtx.csrfToken)
      .send({ status: 'pending' });
    expect(statusRes.status).toBe(200);
    return statusRes.body.shipment;
  }

  it('creates an active assignment, validates full eligibility & provider consistency, and rejects duplicate/cross-tenant payloads', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'asg_orga@example.com',
      organizationName: 'Assignment Org A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'asg_orgb@example.com',
      organizationName: 'Assignment Org B',
    });

    const provA1 = await seedProvider(orgA, 'Awash Carrier');
    const provA2 = await seedProvider(orgA, 'Nile Carrier');
    const inactiveProv = await seedProvider(orgA, 'Inactive Carrier');
    await orgA.agent
      .patch(`/api/v1/transport-providers/${inactiveProv.id}/status`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ status: 'inactive' });

    const provB = await seedProvider(orgB, 'Foreign Carrier');
    const vehicleB = await seedVehicle(orgB, provB.id, 'ET-9-11111');
    const driverB = await seedDriver(orgB, provB.id, 'LIC-B-1');

    const vA1 = await seedVehicle(orgA, provA1.id, 'ET-3-10001');
    const vA2 = await seedVehicle(orgA, provA2.id, 'ET-3-20002');
    const vMaint = await seedVehicle(orgA, provA1.id, 'ET-3-30003');
    await orgA.agent
      .patch(`/api/v1/vehicles/${vMaint.id}/status`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ operationalStatus: 'maintenance' });

    const dA1 = await seedDriver(orgA, provA1.id, 'LIC-A-1');
    const dA2 = await seedDriver(orgA, provA2.id, 'LIC-A-2');
    const dExpired = await seedDriver(orgA, provA1.id, 'LIC-EXP-1', {
      licenseExpiryDate: '2020-01-01',
    });
    const dInactive = await seedDriver(orgA, provA1.id, 'LIC-INACT-1');
    await orgA.agent
      .patch(`/api/v1/drivers/${dInactive.id}/status`)
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({ status: 'inactive' });

    const draftShipment = await seedShipment(orgA, 'Draft Lot', { submit: false });
    const pendingShipment1 = await seedShipment(orgA, 'Pending Export Lot 1');
    const pendingShipment2 = await seedShipment(orgA, 'Pending Export Lot 2');

    // Draft shipment cannot be assigned
    const draftRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: draftShipment.id,
        transportProvider: provA1.id,
        vehicle: vA1.id,
        driver: dA1.id,
      });
    expect(draftRes.status).toBe(409);
    expect(draftRes.body.error.code).toBe('SHIPMENT_NOT_PENDING');

    // Inactive provider rejected
    const inactiveProvRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment1.id,
        transportProvider: inactiveProv.id,
        vehicle: vA1.id,
        driver: dA1.id,
      });
    expect(inactiveProvRes.status).toBe(409);
    expect(inactiveProvRes.body.error.code).toBe('PROVIDER_INACTIVE');

    // Provider-vehicle mismatch rejected
    const mismatchVehRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment1.id,
        transportProvider: provA1.id,
        vehicle: vA2.id,
        driver: dA1.id,
      });
    expect(mismatchVehRes.status).toBe(409);
    expect(mismatchVehRes.body.error.code).toBe('VEHICLE_PROVIDER_MISMATCH');

    // Provider-driver mismatch rejected
    const mismatchDrvRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment1.id,
        transportProvider: provA1.id,
        vehicle: vA1.id,
        driver: dA2.id,
      });
    expect(mismatchDrvRes.status).toBe(409);
    expect(mismatchDrvRes.body.error.code).toBe('DRIVER_PROVIDER_MISMATCH');

    // Maintenance vehicle rejected
    const maintVehRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment1.id,
        transportProvider: provA1.id,
        vehicle: vMaint.id,
        driver: dA1.id,
      });
    expect(maintVehRes.status).toBe(409);
    expect(maintVehRes.body.error.code).toBe('VEHICLE_NOT_ASSIGNABLE');

    // Expired driver licence rejected
    const expDrvRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment1.id,
        transportProvider: provA1.id,
        vehicle: vA1.id,
        driver: dExpired.id,
      });
    expect(expDrvRes.status).toBe(409);
    expect(expDrvRes.body.error.code).toBe('DRIVER_LICENSE_EXPIRED');

    // Inactive driver rejected
    const inactDrvRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment1.id,
        transportProvider: provA1.id,
        vehicle: vA1.id,
        driver: dInactive.id,
      });
    expect(inactDrvRes.status).toBe(409);
    expect(inactDrvRes.body.error.code).toBe('DRIVER_INACTIVE');

    // Foreign org resource rejected with 404
    const crossVehRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment1.id,
        transportProvider: provA1.id,
        vehicle: vehicleB.id,
        driver: driverB.id,
      });
    expect(crossVehRes.status).toBe(404);

    // Valid assignment creation succeeds and marks vehicle unavailable
    const createRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment1.id,
        transportProvider: provA1.id,
        vehicle: vA1.id,
        driver: dA1.id,
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.assignment).toMatchObject({
      organizationId: orgA.organization.id,
      shipmentId: pendingShipment1.id,
      transportProviderId: provA1.id,
      vehicleId: vA1.id,
      driverId: dA1.id,
      status: 'active',
      shipment: { shipmentNumber: pendingShipment1.shipmentNumber },
      transportProvider: { id: provA1.id, name: 'Awash Carrier' },
      vehicle: {
        id: vA1.id,
        registrationNumber: 'ET-3-10001',
        availabilityStatus: 'unavailable',
      },
      driver: { id: dA1.id, licenseNumber: 'LIC-A-1' },
    });

    // Cannot assign same shipment again
    const vA1Spare = await seedVehicle(orgA, provA1.id, 'ET-3-10099');
    const dA1Spare = await seedDriver(orgA, provA1.id, 'LIC-A-99');
    const dupShipmentRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment1.id,
        transportProvider: provA1.id,
        vehicle: vA1Spare.id,
        driver: dA1Spare.id,
      });
    expect(dupShipmentRes.status).toBe(409);
    expect(dupShipmentRes.body.error.code).toBe('SHIPMENT_ALREADY_ASSIGNED');

    // Spare vehicle remains available after failed assignment check
    const spareVehCheck = await orgA.agent.get(`/api/v1/vehicles/${vA1Spare.id}`);
    expect(spareVehCheck.body.vehicle.availabilityStatus).toBe('available');

    // Cannot assign already-assigned vehicle to another shipment
    const dupVehicleRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment2.id,
        transportProvider: provA1.id,
        vehicle: vA1.id,
        driver: dA1Spare.id,
      });
    expect(dupVehicleRes.status).toBe(409);
    expect(dupVehicleRes.body.error.code).toBe('VEHICLE_NOT_ASSIGNABLE');

    // Cannot assign already-assigned driver to another shipment
    const dupDriverRes = await orgA.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', orgA.csrfToken)
      .send({
        shipment: pendingShipment2.id,
        transportProvider: provA1.id,
        vehicle: vA1Spare.id,
        driver: dA1.id,
      });
    expect(dupDriverRes.status).toBe(409);
    expect(dupDriverRes.body.error.code).toBe('DRIVER_ALREADY_ASSIGNED');

    // Partial unique indexes also enforce uniqueness directly at the MongoDB layer
    await expect(
      ShipmentAssignment.create({
        organization: orgA.organization.id,
        shipment: pendingShipment1.id,
        transportProvider: provA1.id,
        vehicle: vA1Spare.id,
        driver: dA1Spare.id,
        status: 'active',
        createdBy: orgA.user.id,
        updatedBy: orgA.user.id,
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('handles concurrent assignment races cleanly and recovers vehicle availability on insert failure', async () => {
    const owner = await registerSession({
      fullName: 'Race Owner',
      email: 'asg_race@example.com',
      organizationName: 'Race Logistics',
    });

    const prov = await seedProvider(owner, 'Express Fleet');
    const v1 = await seedVehicle(owner, prov.id, 'ET-3-50001');
    const v2 = await seedVehicle(owner, prov.id, 'ET-3-50002');
    const d1 = await seedDriver(owner, prov.id, 'RACE-LIC-1');
    const d2 = await seedDriver(owner, prov.id, 'RACE-LIC-2');

    const s1 = await seedShipment(owner, 'Concurrent Shipment Race');
    const s2 = await seedShipment(owner, 'Driver Race Shipment 2');
    const s3 = await seedShipment(owner, 'Recovery Test Shipment 3');

    // Race 1: Two concurrent assignments using DIFFERENT vehicles/drivers for the SAME shipment
    const [r1, r2] = await Promise.all([
      owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: prov.id, vehicle: v1.id, driver: d1.id }),
      owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: prov.id, vehicle: v2.id, driver: d2.id }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const winner = r1.status === 201 ? r1.body.assignment : r2.body.assignment;
    const loserVehicleId = winner.vehicleId === v1.id ? v2.id : v1.id;

    // Winning vehicle is unavailable; losing vehicle was compensated back to available
    expect((await owner.agent.get(`/api/v1/vehicles/${winner.vehicleId}`)).body.vehicle.availabilityStatus).toBe('unavailable');
    expect((await owner.agent.get(`/api/v1/vehicles/${loserVehicleId}`)).body.vehicle.availabilityStatus).toBe('available');

    // Race 2: Concurrent assignments using the SAME driver (who won s1? Cancel first, then race d1 across s1 & s2)
    await owner.agent
      .post(`/api/v1/assignments/${winner.id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ cancellationReason: 'Reset for driver race' });

    const [drvRace1, drvRace2] = await Promise.all([
      owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s1.id, transportProvider: prov.id, vehicle: v1.id, driver: d1.id }),
      owner.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', owner.csrfToken)
        .send({ shipment: s2.id, transportProvider: prov.id, vehicle: v2.id, driver: d1.id }),
    ]);
    expect([drvRace1.status, drvRace2.status].sort()).toEqual([201, 409]);
    const drvWinner = drvRace1.status === 201 ? drvRace1.body.assignment : drvRace2.body.assignment;
    const drvLoserVehId = drvWinner.vehicleId === v1.id ? v2.id : v1.id;
    expect((await owner.agent.get(`/api/v1/vehicles/${drvLoserVehId}`)).body.vehicle.availabilityStatus).toBe('available');

    // Simulated mid-flight DB insert failure after vehicle reservation cleanly restores vehicle to available
    vi.spyOn(ShipmentAssignment, 'create').mockRejectedValueOnce(
      new Error('Simulated DB connection drop during insert'),
    );
    const failedCreate = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ shipment: s3.id, transportProvider: prov.id, vehicle: drvLoserVehId, driver: d2.id });
    expect(failedCreate.status).toBe(500);

    const recoveredVehicle = await owner.agent.get(`/api/v1/vehicles/${drvLoserVehId}`);
    expect(recoveredVehicle.body.vehicle.availabilityStatus).toBe('available');
  });

  it('synchronizes vehicle availability safely on cancellation & edits, and blocks cancelling shipments with active assignments', async () => {
    const owner = await registerSession({
      fullName: 'Sync Owner',
      email: 'asg_sync@example.com',
      organizationName: 'Sync Freight',
    });

    const prov1 = await seedProvider(owner, 'Sync Carrier 1');
    const prov2 = await seedProvider(owner, 'Sync Carrier 2');
    const v1 = await seedVehicle(owner, prov1.id, 'ET-3-60001');
    const v2 = await seedVehicle(owner, prov1.id, 'ET-3-60002');
    const d1 = await seedDriver(owner, prov1.id, 'SYNC-LIC-1');
    const shipment = await seedShipment(owner, 'Sync Shipment');

    const assignRes = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: shipment.id,
        transportProvider: prov1.id,
        vehicle: v1.id,
        driver: d1.id,
      });
    expect(assignRes.status).toBe(201);
    const asg1Id = assignRes.body.assignment.id;

    // Cannot mark assigned vehicle available via vehicle status endpoint
    const overrideAvail = await owner.agent
      .patch(`/api/v1/vehicles/${v1.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ availabilityStatus: 'available' });
    expect(overrideAvail.status).toBe(409);
    expect(overrideAvail.body.error.code).toBe('VEHICLE_HAS_ACTIVE_ASSIGNMENT');

    // Cannot reassign provider on actively assigned vehicle or driver
    const reassignVehProv = await owner.agent
      .patch(`/api/v1/vehicles/${v1.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ transportProvider: prov2.id });
    expect(reassignVehProv.status).toBe(409);
    expect(reassignVehProv.body.error.code).toBe('VEHICLE_HAS_ACTIVE_ASSIGNMENT');

    const reassignDrvProv = await owner.agent
      .patch(`/api/v1/drivers/${d1.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ transportProvider: prov2.id });
    expect(reassignDrvProv.status).toBe(409);
    expect(reassignDrvProv.body.error.code).toBe('DRIVER_HAS_ACTIVE_ASSIGNMENT');

    // Unrelated vehicle profile edit succeeds without altering unavailable status
    const editVeh = await owner.agent
      .patch(`/api/v1/vehicles/${v1.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ notes: 'Inspected before dispatch' });
    expect(editVeh.status).toBe(200);
    expect(editVeh.body.vehicle.availabilityStatus).toBe('unavailable');

    // Cannot cancel shipment while it has an active assignment
    const cancelShipBlocked = await owner.agent
      .patch(`/api/v1/shipments/${shipment.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'cancelled' });
    expect(cancelShipBlocked.status).toBe(409);
    expect(cancelShipBlocked.body.error.code).toBe('SHIPMENT_HAS_ACTIVE_ASSIGNMENT');

    // Cancel assignment -> preserves historical record and releases operational vehicle
    const cancelAsg1 = await owner.agent
      .post(`/api/v1/assignments/${asg1Id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ cancellationReason: 'Switched to higher capacity truck' });
    expect(cancelAsg1.status).toBe(200);
    expect(cancelAsg1.body.assignment.status).toBe('cancelled');
    expect(cancelAsg1.body.assignment.cancelledAt).toBeTruthy();
    expect(cancelAsg1.body.assignment.cancellationReason).toBe('Switched to higher capacity truck');

    expect((await owner.agent.get(`/api/v1/vehicles/${v1.id}`)).body.vehicle.availabilityStatus).toBe('available');

    // Cancelling an already-cancelled assignment returns 409
    const doubleCancel = await owner.agent
      .post(`/api/v1/assignments/${asg1Id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(doubleCancel.status).toBe(409);
    expect(doubleCancel.body.error.code).toBe('ASSIGNMENT_ALREADY_CANCELLED');

    // Reassign shipment to v2 -> then mark v2 maintenance -> cancelling assignment must NOT release v2!
    const assign2Res = await owner.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        shipment: shipment.id,
        transportProvider: prov1.id,
        vehicle: v2.id,
        driver: d1.id,
      });
    expect(assign2Res.status).toBe(201);

    await owner.agent
      .patch(`/api/v1/vehicles/${v2.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ operationalStatus: 'maintenance' });

    const cancelAsg2 = await owner.agent
      .post(`/api/v1/assignments/${assign2Res.body.assignment.id}/cancel`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ cancellationReason: 'Vehicle entered maintenance' });
    expect(cancelAsg2.status).toBe(200);

    const v2After = (await owner.agent.get(`/api/v1/vehicles/${v2.id}`)).body.vehicle;
    expect(v2After.operationalStatus).toBe('maintenance');
    expect(v2After.availabilityStatus).toBe('unavailable');

    // Shipment assignment history retains both historical cancelled records
    const historyRes = await owner.agent.get(`/api/v1/shipments/${shipment.id}/assignments`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.assignments).toHaveLength(2);
    expect(historyRes.body.assignments.map((a) => a.status)).toEqual(['cancelled', 'cancelled']);

    // Now shipment has no active assignment, so cancelling shipment succeeds
    const cancelShipOk = await owner.agent
      .patch(`/api/v1/shipments/${shipment.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'cancelled' });
    expect(cancelShipOk.status).toBe(200);
    expect(cancelShipOk.body.shipment.status).toBe('cancelled');
  });

  it('supports filtered/paginated directory queries, cross-tenant isolation, RBAC, CSRF, and invalid IDs', async () => {
    const orgA = await registerSession({
      fullName: 'Owner A',
      email: 'asg_rbac_a@example.com',
      organizationName: 'RBAC Asg A',
    });
    const orgB = await registerSession({
      fullName: 'Owner B',
      email: 'asg_rbac_b@example.com',
      organizationName: 'RBAC Asg B',
    });

    const prov1 = await seedProvider(orgA, 'RBAC Carrier 1');
    const v1 = await seedVehicle(orgA, prov1.id, 'ET-3-70001');
    const v2 = await seedVehicle(orgA, prov1.id, 'ET-3-70002');
    const d1 = await seedDriver(orgA, prov1.id, 'RBAC-LIC-1');
    const d2 = await seedDriver(orgA, prov1.id, 'RBAC-LIC-2');
    const s1 = await seedShipment(orgA, 'RBAC Lot 1');
    const s2 = await seedShipment(orgA, 'RBAC Lot 2');

    const a1 = (
      await orgA.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', orgA.csrfToken)
        .send({ shipment: s1.id, transportProvider: prov1.id, vehicle: v1.id, driver: d1.id })
    ).body.assignment;

    const a2 = (
      await orgA.agent
        .post('/api/v1/assignments')
        .set('X-CSRF-Token', orgA.csrfToken)
        .send({ shipment: s2.id, transportProvider: prov1.id, vehicle: v2.id, driver: d2.id })
    ).body.assignment;

    // Filter by status, shipmentId, providerId, vehicleId, driverId
    const filterVeh = await orgA.agent.get(`/api/v1/assignments?vehicleId=${v1.id}`);
    expect(filterVeh.status).toBe(200);
    expect(filterVeh.body.assignments.map((a) => a.id)).toEqual([a1.id]);

    const filterPage = await orgA.agent.get('/api/v1/assignments?page=1&limit=1');
    expect(filterPage.status).toBe(200);
    expect(filterPage.body.assignments).toHaveLength(1);
    expect(filterPage.body.pagination.total).toBe(2);

    // Invalid IDs
    expect((await orgA.agent.get('/api/v1/assignments/bad-id')).status).toBe(400);
    expect((await orgA.agent.get('/api/v1/shipments/bad-id/assignments')).status).toBe(400);

    // Cross-tenant isolation
    expect((await orgB.agent.get(`/api/v1/assignments/${a1.id}`)).status).toBe(404);
    expect((await orgB.agent.get(`/api/v1/shipments/${s1.id}/assignments`)).status).toBe(404);
    expect(
      (
        await orgB.agent
          .post(`/api/v1/assignments/${a1.id}/cancel`)
          .set('X-CSRF-Token', orgB.csrfToken)
          .send({})
      ).status,
    ).toBe(404);

    // Missing CSRF rejected
    expect((await orgA.agent.post(`/api/v1/assignments/${a2.id}/cancel`).send({})).status).toBe(403);

    // Viewer is read-only
    const viewer = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'viewer_asg@example.com',
      role: 'viewer',
    });
    expect((await viewer.agent.get('/api/v1/assignments')).status).toBe(200);
    expect((await viewer.agent.get(`/api/v1/assignments/${a1.id}`)).status).toBe(200);
    expect((await viewer.agent.get(`/api/v1/shipments/${s1.id}/assignments`)).status).toBe(200);
    expect(
      (
        await viewer.agent
          .post('/api/v1/assignments')
          .set('X-CSRF-Token', viewer.csrfToken)
          .send({ shipment: s1.id, transportProvider: prov1.id, vehicle: v1.id, driver: d1.id })
      ).status,
    ).toBe(403);
    expect(
      (
        await viewer.agent
          .post(`/api/v1/assignments/${a1.id}/cancel`)
          .set('X-CSRF-Token', viewer.csrfToken)
          .send({})
      ).status,
    ).toBe(403);

    // Dispatcher CAN create & cancel assignments
    const dispatcher = await createOrgMemberAgent({
      organizationId: orgA.organization.id,
      email: 'dispatcher_asg@example.com',
      role: 'dispatcher',
    });
    const cancelByDisp = await dispatcher.agent
      .post(`/api/v1/assignments/${a2.id}/cancel`)
      .set('X-CSRF-Token', dispatcher.csrfToken)
      .send({ cancellationReason: 'Dispatcher re-planning' });
    expect(cancelByDisp.status).toBe(200);
    expect(cancelByDisp.body.assignment.status).toBe('cancelled');
  });
});
