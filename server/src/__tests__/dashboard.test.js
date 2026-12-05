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
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
import { getDashboardOverview } from '../services/dashboard.service.js';
import {
  DEFAULT_ORGANIZATION_TIMEZONE,
  getOverdueDateOnlyCutoff,
  isShipmentDeliveryOverdue,
} from '../utils/deliveryDeadline.js';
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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_dashboard_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_dashboard_test`;
  return parsed.toString();
}

describe('Organization Operations Dashboard API (MongoDB integration)', () => {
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
    ]);

    sessionStore = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'dashboard_test_sessions',
      ttl: 3600,
    });

    app = createApp({
      corsOrigins: ['http://localhost:5173'],
      sessionSecret: 'cargomesh-dashboard-test-secret-0123456789abcd',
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
      mongoose.connection.collection('dashboard_test_sessions').deleteMany({}),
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
        password: 'DashboardPassword!2026',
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

  async function addViewer({ organizationId, fullName, email }) {
    const passwordHash = await hashPassword('DashboardPassword!2026', 10);
    const user = await User.create({
      fullName,
      email,
      normalizedEmail: email.toLowerCase(),
      passwordHash,
      accountStatus: 'active',
    });
    await OrganizationMembership.create({
      organization: organizationId,
      user: user._id,
      role: 'viewer',
      status: 'active',
    });

    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf-token').expect(200);
    await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({ email, password: 'DashboardPassword!2026' })
      .expect(200);

    return agent;
  }

  async function insertShipment({
    organizationId,
    userId,
    shipmentNumber,
    status,
    expectedDeliveryDate = new Date('2099-01-15T00:00:00.000Z'),
    originCity = 'Addis Ababa',
    destinationCity = 'Modjo',
  }) {
    return Shipment.create({
      organization: organizationId,
      shipmentNumber,
      description: `Freight ${shipmentNumber}`,
      normalizedDescription: `freight ${shipmentNumber.toLowerCase()}`,
      cargoType: 'general_freight',
      weightKg: 5000,
      origin: { address: 'Hub 1', city: originCity, normalizedCity: originCity.toLowerCase() },
      destination: {
        address: 'Hub 2',
        city: destinationCity,
        normalizedCity: destinationCity.toLowerCase(),
      },
      pickupDate: new Date('2026-01-01T00:00:00.000Z'),
      expectedDeliveryDate,
      status,
      createdBy: userId,
      updatedBy: userId,
    });
  }

  it('returns clean zeroed overview for an empty organization and rejects unauthenticated requests', async () => {
    await request(app).get('/api/v1/dashboard/overview').expect(401);

    const owner = await registerOwner({
      fullName: 'Empty Owner',
      email: 'empty.dash@example.com',
      organizationName: 'Empty Freight',
    });

    const res = await owner.agent.get('/api/v1/dashboard/overview').expect(200);

    expect(typeof res.body.generatedAt).toBe('string');
    expect(res.body.shipmentCounts).toEqual({
      total: 0,
      draft: 0,
      pending: 0,
      assigned: 0,
      picked_up: 0,
      in_transit: 0,
      delivered: 0,
      cancelled: 0,
      overdue: 0,
    });
    expect(res.body.fleetCounts).toEqual({
      total: 0,
      available: 0,
      unavailable: 0,
      maintenance: 0,
      retired: 0,
    });
    expect(res.body.attentionItems).toEqual([]);
    expect(res.body.recentActivity).toEqual([]);
    expect(res.body.statusDistribution).toHaveLength(7);
    expect(res.body.statusDistribution.every((item) => item.count === 0 && item.percentage === 0)).toBe(
      true,
    );
  });

  it('computes accurate full-org shipment KPIs, mutually exclusive fleet counts, overdue date boundaries, and attention exclusions', async () => {
    const owner = await registerOwner({
      fullName: 'Ops Manager',
      email: 'ops.dash@example.com',
      organizationName: 'Atlas Freight',
    });
    const orgId = owner.organization.id;
    const userId = owner.user.id;

    const provider = await TransportProvider.create({
      organization: orgId,
      name: 'Carrier Alpha',
      normalizedName: 'carrier alpha',
      contactName: 'Kebede',
      phone: '+251911000001',
      status: 'active',
      createdBy: userId,
      updatedBy: userId,
    });

    const nowRef = new Date('2026-12-05T12:00:00.000Z');

    // Create shipments across every status + boundary expectedDeliveryDate cases
    await Promise.all([
      insertShipment({ organizationId: orgId, userId, shipmentNumber: 'SHP-001', status: 'draft' }),
      insertShipment({ organizationId: orgId, userId, shipmentNumber: 'SHP-002', status: 'pending' }),
      insertShipment({ organizationId: orgId, userId, shipmentNumber: 'SHP-003', status: 'assigned' }),
      insertShipment({ organizationId: orgId, userId, shipmentNumber: 'SHP-004', status: 'picked_up' }),
      // Overdue in-transit (earlier UTC calendar date)
      insertShipment({
        organizationId: orgId,
        userId,
        shipmentNumber: 'SHP-005',
        status: 'in_transit',
        expectedDeliveryDate: new Date('2026-12-04T00:00:00.000Z'),
      }),
      // On-time in-transit (current calendar date 2026-12-05 at UTC midnight & future calendar date) -> NOT overdue at 12:00Z
      insertShipment({
        organizationId: orgId,
        userId,
        shipmentNumber: 'SHP-006',
        status: 'in_transit',
        expectedDeliveryDate: new Date('2026-12-05T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: orgId,
        userId,
        shipmentNumber: 'SHP-007',
        status: 'in_transit',
        expectedDeliveryDate: new Date('2026-12-06T00:00:00.000Z'),
      }),
      // Delivered & cancelled with past expectedDeliveryDate -> MUST NOT appear as exceptions
      insertShipment({
        organizationId: orgId,
        userId,
        shipmentNumber: 'SHP-008',
        status: 'delivered',
        expectedDeliveryDate: new Date('2020-01-01T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: orgId,
        userId,
        shipmentNumber: 'SHP-009',
        status: 'cancelled',
        expectedDeliveryDate: new Date('2020-01-01T00:00:00.000Z'),
      }),
    ]);

    // Insert an in_transit shipment directly bypassing required schema validator if null expectedDeliveryDate exists in legacy records
    await Shipment.collection.insertOne({
      organization: new mongoose.Types.ObjectId(orgId),
      shipmentNumber: 'SHP-010',
      description: 'Missing ETA Shipment',
      normalizedDescription: 'missing eta shipment',
      cargoType: 'general_freight',
      weightKg: 3000,
      origin: { address: 'H1', city: 'Addis Ababa', normalizedCity: 'addis ababa', region: '' },
      destination: { address: 'H2', city: 'Hawassa', normalizedCity: 'hawassa', region: '' },
      pickupDate: new Date('2026-12-01T00:00:00.000Z'),
      expectedDeliveryDate: null,
      status: 'in_transit',
      createdBy: new mongoose.Types.ObjectId(userId),
      updatedBy: new mongoose.Types.ObjectId(userId),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Fleet vehicles covering all operationalStatus/availabilityStatus combinations
    await Vehicle.create([
      {
        organization: orgId,
        transportProvider: provider._id,
        registrationNumber: 'V-AVAIL-1',
        normalizedRegistrationNumber: 'v-avail-1',
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
        operationalStatus: 'operational',
        availabilityStatus: 'available',
        createdBy: userId,
        updatedBy: userId,
      },
      {
        organization: orgId,
        transportProvider: provider._id,
        registrationNumber: 'V-AVAIL-2',
        normalizedRegistrationNumber: 'v-avail-2',
        vehicleType: 'van',
        capacityKg: 3000,
        operationalStatus: 'operational',
        availabilityStatus: 'available',
        createdBy: userId,
        updatedBy: userId,
      },
      {
        organization: orgId,
        transportProvider: provider._id,
        registrationNumber: 'V-UNAVAIL-1',
        normalizedRegistrationNumber: 'v-unavail-1',
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
        operationalStatus: 'operational',
        availabilityStatus: 'unavailable',
        createdBy: userId,
        updatedBy: userId,
      },
      {
        organization: orgId,
        transportProvider: provider._id,
        registrationNumber: 'V-MAINT-1',
        normalizedRegistrationNumber: 'v-maint-1',
        vehicleType: 'flatbed',
        capacityKg: 15000,
        operationalStatus: 'maintenance',
        availabilityStatus: 'unavailable',
        createdBy: userId,
        updatedBy: userId,
      },
      {
        organization: orgId,
        transportProvider: provider._id,
        registrationNumber: 'V-RET-1',
        normalizedRegistrationNumber: 'v-ret-1',
        vehicleType: 'tanker',
        capacityKg: 25000,
        operationalStatus: 'retired',
        availabilityStatus: 'unavailable',
        createdBy: userId,
        updatedBy: userId,
      },
    ]);

    const overview = await getDashboardOverview({ organizationId: orgId, now: nowRef });

    expect(overview.shipmentCounts).toEqual({
      total: 10,
      draft: 1,
      pending: 1,
      assigned: 1,
      picked_up: 1,
      in_transit: 4,
      delivered: 1,
      cancelled: 1,
      overdue: 1,
    });

    expect(overview.fleetCounts).toEqual({
      total: 5,
      available: 2,
      unavailable: 1,
      maintenance: 1,
      retired: 1,
    });

    // Attention queue: overdue SHP-005 first, assigned SHP-003, pending SHP-002; SHP-006/007/008/009/010 excluded!
    expect(overview.attentionItems.map((i) => [i.shipmentNumber, i.attentionType])).toEqual([
      ['SHP-005', 'overdue_delivery'],
      ['SHP-003', 'awaiting_pickup'],
      ['SHP-002', 'awaiting_assignment'],
    ]);
  });

  it('orders bounded recent activity cleanly, enforces multi-tenant isolation, and allows viewer read access', async () => {
    const org1Owner = await registerOwner({
      fullName: 'Org1 Owner',
      email: 'org1.dash@example.com',
      organizationName: 'Org One Freight',
    });
    const org1ViewerAgent = await addViewer({
      organizationId: org1Owner.organization.id,
      fullName: 'Org1 Viewer',
      email: 'org1.dashviewer@example.com',
    });
    const org2Owner = await registerOwner({
      fullName: 'Org2 Owner',
      email: 'org2.dash@example.com',
      organizationName: 'Org Two Freight',
    });

    // Create 18 ShipmentEvents in Org 1 -> dashboard recentActivity should return newest 15 ordered desc
    const ship1 = await insertShipment({
      organizationId: org1Owner.organization.id,
      userId: org1Owner.user.id,
      shipmentNumber: 'SHP-ORG1-001',
      status: 'pending',
    });

    const baseTime = new Date('2026-12-05T10:00:00.000Z').getTime();
    await ShipmentEvent.insertMany(
      Array.from({ length: 18 }, (_, index) => ({
        organization: org1Owner.organization.id,
        shipment: ship1._id,
        eventType: 'shipment_submitted',
        previousStatus: 'draft',
        newStatus: 'pending',
        description: `Event #${index + 1}`,
        occurredAt: new Date(baseTime + index * 60000),
        recordedBy: org1Owner.user.id,
      })),
    );

    // Insert data in Org 2 to ensure complete tenant isolation
    const ship2 = await insertShipment({
      organizationId: org2Owner.organization.id,
      userId: org2Owner.user.id,
      shipmentNumber: 'SHP-ORG2-999',
      status: 'assigned',
    });
    await ShipmentEvent.create({
      organization: org2Owner.organization.id,
      shipment: ship2._id,
      eventType: 'shipment_created',
      previousStatus: null,
      newStatus: 'draft',
      description: 'Org 2 Secret Event',
      occurredAt: new Date(baseTime + 99999999),
      recordedBy: org2Owner.user.id,
    });

    // Viewer can read Org 1 dashboard; spoofing organizationId query param does not leak Org 2 data
    const viewerRes = await org1ViewerAgent
      .get(`/api/v1/dashboard/overview?organizationId=${org2Owner.organization.id}`)
      .expect(200);

    expect(viewerRes.body.shipmentCounts.total).toBe(1);
    expect(viewerRes.body.attentionItems).toHaveLength(1);
    expect(viewerRes.body.attentionItems[0].shipmentNumber).toBe('SHP-ORG1-001');

    expect(viewerRes.body.recentActivity).toHaveLength(15);
    expect(viewerRes.body.recentActivity[0].description).toBe('Event #18');
    expect(viewerRes.body.recentActivity[0].shipmentNumber).toBe('SHP-ORG1-001');
    expect(viewerRes.body.recentActivity[0].actorName).toBe('Org1 Owner');
    expect(viewerRes.body.recentActivity[14].description).toBe('Event #4');
    expect(JSON.stringify(viewerRes.body)).not.toContain('Org 2 Secret Event');
    expect(JSON.stringify(viewerRes.body)).not.toContain('SHP-ORG2-999');
  });

  it('evaluates date-only expectedDeliveryDate deadlines at end-of-calendar-day across UTC and timezone boundaries consistently', async () => {
    const owner = await registerOwner({
      fullName: 'Deadline Verifier',
      email: 'deadlines.dash@example.com',
      organizationName: 'Deadline Freight',
    });
    const orgId = owner.organization.id;
    const userId = owner.user.id;

    expect(DEFAULT_ORGANIZATION_TIMEZONE).toBe('UTC');

    await Promise.all([
      insertShipment({
        organizationId: orgId,
        userId,
        shipmentNumber: 'SHP-DEC04',
        status: 'in_transit',
        expectedDeliveryDate: new Date('2026-12-04T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: orgId,
        userId,
        shipmentNumber: 'SHP-DEC05',
        status: 'in_transit',
        expectedDeliveryDate: new Date('2026-12-05T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: orgId,
        userId,
        shipmentNumber: 'SHP-DEC06',
        status: 'in_transit',
        expectedDeliveryDate: new Date('2026-12-06T00:00:00.000Z'),
      }),
    ]);

    // Missing expectedDeliveryDate must never trigger overdue
    await Shipment.collection.insertOne({
      organization: new mongoose.Types.ObjectId(orgId),
      shipmentNumber: 'SHP-NODATE',
      description: 'No Expected Date',
      normalizedDescription: 'no expected date',
      cargoType: 'general_freight',
      weightKg: 1000,
      origin: { address: 'H1', city: 'Addis Ababa', normalizedCity: 'addis ababa', region: '' },
      destination: { address: 'H2', city: 'Adama', normalizedCity: 'adama', region: '' },
      pickupDate: new Date('2026-12-01T00:00:00.000Z'),
      expectedDeliveryDate: null,
      status: 'in_transit',
      createdBy: new mongoose.Types.ObjectId(userId),
      updatedBy: new mongoose.Types.ObjectId(userId),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // 1. Start and end of current calendar date 2026-12-05 in UTC: ONLY earlier date (2026-12-04) is overdue
    for (const utcInstant of ['2026-12-05T00:00:00.000Z', '2026-12-05T15:30:00.000Z', '2026-12-05T23:59:59.999Z']) {
      const ov = await getDashboardOverview({
        organizationId: orgId,
        now: new Date(utcInstant),
      });
      const overdueItems = ov.attentionItems.filter((i) => i.attentionType === 'overdue_delivery');
      expect(ov.shipmentCounts.overdue).toBe(1);
      expect(overdueItems.map((i) => i.shipmentNumber)).toEqual(['SHP-DEC04']);
    }

    // 2. Immediately after UTC midnight (2026-12-06T00:00:00.000Z): 2026-12-05 becomes overdue; future 2026-12-06 & null remain non-overdue
    const afterMidnightUtc = await getDashboardOverview({
      organizationId: orgId,
      now: new Date('2026-12-06T00:00:00.000Z'),
    });
    const afterMidnightOverdue = afterMidnightUtc.attentionItems.filter(
      (i) => i.attentionType === 'overdue_delivery',
    );
    expect(afterMidnightUtc.shipmentCounts.overdue).toBe(2);
    expect(afterMidnightOverdue.map((i) => i.shipmentNumber)).toEqual(['SHP-DEC04', 'SHP-DEC05']);

    // 3. Timezone boundary at 2026-12-05T22:00:00.000Z:
    //    UTC calendar date = 2026-12-05 (1 overdue) vs Africa/Addis_Ababa UTC+3 local = 2026-12-06 01:00 (2 overdue)
    const utcEvening = await getDashboardOverview({
      organizationId: orgId,
      now: new Date('2026-12-05T22:00:00.000Z'),
      timeZone: 'UTC',
    });
    expect(utcEvening.shipmentCounts.overdue).toBe(1);

    const addisNextDay = await getDashboardOverview({
      organizationId: orgId,
      now: new Date('2026-12-05T22:00:00.000Z'),
      timeZone: 'Africa/Addis_Ababa',
    });
    expect(addisNextDay.shipmentCounts.overdue).toBe(2);
    expect(
      addisNextDay.attentionItems
        .filter((i) => i.attentionType === 'overdue_delivery')
        .map((i) => i.shipmentNumber),
    ).toEqual(['SHP-DEC04', 'SHP-DEC05']);

    // 4. Timezone boundary at 2026-12-06T02:00:00.000Z:
    //    America/New_York UTC-5 local = 2026-12-05 21:00 (still 2026-12-05 -> 1 overdue)
    const newYorkPreviousDay = await getDashboardOverview({
      organizationId: orgId,
      now: new Date('2026-12-06T02:00:00.000Z'),
      timeZone: 'America/New_York',
    });
    expect(newYorkPreviousDay.shipmentCounts.overdue).toBe(1);

    // 5. Pure helper consistency assertions
    expect(
      isShipmentDeliveryOverdue(
        { status: 'in_transit', expectedDeliveryDate: new Date('2026-12-05T00:00:00.000Z') },
        new Date('2026-12-05T23:59:59.999Z'),
      ),
    ).toBe(false);
    expect(
      isShipmentDeliveryOverdue(
        { status: 'in_transit', expectedDeliveryDate: new Date('2026-12-05T00:00:00.000Z') },
        new Date('2026-12-06T00:00:00.000Z'),
      ),
    ).toBe(true);
    expect(
      isShipmentDeliveryOverdue(
        { status: 'in_transit', expectedDeliveryDate: null },
        new Date('2026-12-06T00:00:00.000Z'),
      ),
    ).toBe(false);
    expect(() => getOverdueDateOnlyCutoff(new Date(), 'Invalid/Timezone')).toThrow();
  });

  it('counts overdue across pending, assigned, picked_up, and in_transit without duplicates, assigns status-specific reasons, prioritizes overdue items, and excludes draft/delivered/cancelled', async () => {
    const org1 = await registerOwner({
      fullName: 'Scope Owner 1',
      email: 'scope1.dash@example.com',
      organizationName: 'Scope One Freight',
    });
    const org2 = await registerOwner({
      fullName: 'Scope Owner 2',
      email: 'scope2.dash@example.com',
      organizationName: 'Scope Two Freight',
    });

    const org1Id = org1.organization.id;
    const user1Id = org1.user.id;
    const nowRef = new Date('2026-12-05T14:00:00.000Z');

    // Qualifying overdue shipments (all 4 approved active statuses with past calendar date)
    await Promise.all([
      insertShipment({
        organizationId: org1Id,
        userId: user1Id,
        shipmentNumber: 'SHP-OVR-PENDING',
        status: 'pending',
        expectedDeliveryDate: new Date('2026-12-01T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: org1Id,
        userId: user1Id,
        shipmentNumber: 'SHP-OVR-ASSIGNED',
        status: 'assigned',
        expectedDeliveryDate: new Date('2026-12-02T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: org1Id,
        userId: user1Id,
        shipmentNumber: 'SHP-OVR-PICKED',
        status: 'picked_up',
        expectedDeliveryDate: new Date('2026-12-03T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: org1Id,
        userId: user1Id,
        shipmentNumber: 'SHP-OVR-TRANSIT',
        status: 'in_transit',
        expectedDeliveryDate: new Date('2026-12-04T00:00:00.000Z'),
      }),
      // Excluded statuses even with past expectedDeliveryDate
      insertShipment({
        organizationId: org1Id,
        userId: user1Id,
        shipmentNumber: 'SHP-PAST-DRAFT',
        status: 'draft',
        expectedDeliveryDate: new Date('2026-11-20T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: org1Id,
        userId: user1Id,
        shipmentNumber: 'SHP-PAST-DELIVERED',
        status: 'delivered',
        expectedDeliveryDate: new Date('2026-11-21T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: org1Id,
        userId: user1Id,
        shipmentNumber: 'SHP-PAST-CANCELLED',
        status: 'cancelled',
        expectedDeliveryDate: new Date('2026-11-22T00:00:00.000Z'),
      }),
      // Non-overdue active shipments (current calendar date 2026-12-05 and future 2026-12-08)
      insertShipment({
        organizationId: org1Id,
        userId: user1Id,
        shipmentNumber: 'SHP-OK-ASSIGNED',
        status: 'assigned',
        expectedDeliveryDate: new Date('2026-12-05T00:00:00.000Z'),
      }),
      insertShipment({
        organizationId: org1Id,
        userId: user1Id,
        shipmentNumber: 'SHP-OK-PENDING',
        status: 'pending',
        expectedDeliveryDate: new Date('2026-12-08T00:00:00.000Z'),
      }),
    ]);

    // Missing expectedDeliveryDate on active picked_up must NOT be counted as overdue
    await Shipment.collection.insertOne({
      organization: new mongoose.Types.ObjectId(org1Id),
      shipmentNumber: 'SHP-NULL-PICKED',
      description: 'Null ETA Picked Up',
      normalizedDescription: 'null eta picked up',
      cargoType: 'general_freight',
      weightKg: 2500,
      origin: { address: 'H1', city: 'Addis Ababa', normalizedCity: 'addis ababa', region: '' },
      destination: { address: 'H2', city: 'Modjo', normalizedCity: 'modjo', region: '' },
      pickupDate: new Date('2026-12-01T00:00:00.000Z'),
      expectedDeliveryDate: null,
      status: 'picked_up',
      createdBy: new mongoose.Types.ObjectId(user1Id),
      updatedBy: new mongoose.Types.ObjectId(user1Id),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Org 2 overdue shipments must remain strictly isolated from Org 1
    await insertShipment({
      organizationId: org2.organization.id,
      userId: org2.user.id,
      shipmentNumber: 'SHP-ORG2-OVR',
      status: 'picked_up',
      expectedDeliveryDate: new Date('2020-01-01T00:00:00.000Z'),
    });

    const overview = await getDashboardOverview({ organizationId: org1Id, now: nowRef });

    // KPI counts all 4 qualifying overdue shipments and ignores draft/delivered/cancelled/current/future/null/Org2
    expect(overview.shipmentCounts.overdue).toBe(4);
    expect(overview.shipmentCounts.total).toBe(10);

    // Overdue items appear first (sorted earliest expectedDeliveryDate first), followed by non-overdue awaiting_pickup & awaiting_assignment
    expect(
      overview.attentionItems.map((i) => ({
        shipmentNumber: i.shipmentNumber,
        status: i.status,
        attentionType: i.attentionType,
        attentionReason: i.attentionReason,
        severity: i.severity,
      })),
    ).toEqual([
      {
        shipmentNumber: 'SHP-OVR-PENDING',
        status: 'pending',
        attentionType: 'overdue_delivery',
        attentionReason: 'Awaiting assignment past expected delivery date',
        severity: 'high',
      },
      {
        shipmentNumber: 'SHP-OVR-ASSIGNED',
        status: 'assigned',
        attentionType: 'overdue_delivery',
        attentionReason: 'Awaiting pickup past expected delivery date',
        severity: 'high',
      },
      {
        shipmentNumber: 'SHP-OVR-PICKED',
        status: 'picked_up',
        attentionType: 'overdue_delivery',
        attentionReason: 'Pickup completed but delivery deadline missed',
        severity: 'high',
      },
      {
        shipmentNumber: 'SHP-OVR-TRANSIT',
        status: 'in_transit',
        attentionType: 'overdue_delivery',
        attentionReason: 'Shipment past expected delivery date',
        severity: 'high',
      },
      {
        shipmentNumber: 'SHP-OK-ASSIGNED',
        status: 'assigned',
        attentionType: 'awaiting_pickup',
        attentionReason: 'Assigned and awaiting cargo pickup confirmation',
        severity: 'medium',
      },
      {
        shipmentNumber: 'SHP-OK-PENDING',
        status: 'pending',
        attentionType: 'awaiting_assignment',
        attentionReason: 'Pending shipment awaiting transport assignment',
        severity: 'low',
      },
    ]);

    // Explicitly verify zero duplicate shipment IDs in attentionItems
    const attentionIds = overview.attentionItems.map((i) => i.shipmentId);
    expect(new Set(attentionIds).size).toBe(attentionIds.length);
  });
});
