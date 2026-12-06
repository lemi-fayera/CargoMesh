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
import { createNotificationsForEvent } from '../services/notification.service.js';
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
      'TEST_MONGODB_URI (or MONGODB_URI to derive an isolated *_notifications_test DB) must be configured.',
    );
  }

  const parsed = new URL(devUri);
  const devDbName = parsed.pathname.replace(/^\/+/, '') || 'cargomesh';
  parsed.pathname = `/${devDbName}_notifications_test`;
  return parsed.toString();
}

describe('Organization-Scoped In-App Notification System (MongoDB integration)', () => {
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
      collectionName: 'notification_test_sessions',
      ttl: 3600,
    });

    app = createApp({
      corsOrigins: ['http://localhost:5173'],
      sessionSecret: 'cargomesh-notifications-test-secret-0123456789ab',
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
      mongoose.connection.collection('notification_test_sessions').deleteMany({}),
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
        password: 'NotificationPassword!2026',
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

  async function addMember({
    organizationId,
    fullName,
    email,
    role,
    membershipStatus = 'active',
    accountStatus = 'active',
    login = true,
  }) {
    const passwordHash = await hashPassword('NotificationPassword!2026', 10);
    const user = await User.create({
      fullName,
      email,
      normalizedEmail: email.toLowerCase(),
      passwordHash,
      accountStatus,
    });
    await OrganizationMembership.create({
      organization: organizationId,
      user: user._id,
      role,
      status: membershipStatus,
    });

    if (!login || membershipStatus !== 'active' || accountStatus !== 'active') {
      return { user: { id: String(user._id), fullName, email } };
    }

    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf-token').expect(200);
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({ email, password: 'NotificationPassword!2026' })
      .expect(200);

    return {
      agent,
      csrfToken: loginRes.body.csrfToken,
      user: loginRes.body.user,
    };
  }

  it('generates notifications for all 8 operational workflows, selects active eligible recipients, excludes actor, and prevents cross-org delivery', async () => {
    const actor = await registerOwner({
      fullName: 'Dispatch Actor',
      email: 'actor.notif@example.com',
      organizationName: 'Awash Freight',
    });
    const manager = await addMember({
      organizationId: actor.organization.id,
      fullName: 'Ops Recipient',
      email: 'ops.notif@example.com',
      role: 'operations_manager',
    });
    const viewer = await addMember({
      organizationId: actor.organization.id,
      fullName: 'Viewer Recipient',
      email: 'viewer.notif@example.com',
      role: 'viewer',
    });
    const suspendedMember = await addMember({
      organizationId: actor.organization.id,
      fullName: 'Suspended Member',
      email: 'suspended.notif@example.com',
      role: 'dispatcher',
      membershipStatus: 'suspended',
      login: false,
    });
    const suspendedUser = await addMember({
      organizationId: actor.organization.id,
      fullName: 'Suspended User',
      email: 'suspendeduser.notif@example.com',
      role: 'dispatcher',
      accountStatus: 'suspended',
      login: false,
    });
    const otherOrgOwner = await registerOwner({
      fullName: 'Other Org Owner',
      email: 'other.notif@example.com',
      organizationName: 'Other Freight',
    });

    // Setup fleet & providers
    const p1Res = await actor.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        name: 'Ethio Carrier 1',
        contactName: 'Kebede',
        phone: '+251911000011',
      })
      .expect(201);
    const p2Res = await actor.agent
      .post('/api/v1/transport-providers')
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        name: 'Ethio Carrier 2',
        contactName: 'Tadesse',
        phone: '+251911000012',
      })
      .expect(201);
    const vRes = await actor.agent
      .post('/api/v1/vehicles')
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        transportProvider: p1Res.body.provider.id,
        registrationNumber: 'ET-3-77701',
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
      })
      .expect(201);
    const dRes = await actor.agent
      .post('/api/v1/drivers')
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        transportProvider: p1Res.body.provider.id,
        fullName: 'Abebe Driver',
        phone: '+251922000011',
        licenseNumber: 'LIC-NOTIF-1',
        licenseClass: 'CE',
        licenseExpiryDate: '2099-01-01',
      })
      .expect(201);

    // 1. Shipment created (draft) -> submitted to pending (`shipment_submitted`)
    const sRes = await actor.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        description: 'Notification Cargo',
        cargoType: 'general_freight',
        weightKg: 8000,
        origin: { address: 'Hub A', city: 'Addis Ababa' },
        destination: { address: 'Hub B', city: 'Modjo' },
        pickupDate: '2099-01-10',
        expectedDeliveryDate: '2099-01-12',
      })
      .expect(201);
    const shipmentId = sRes.body.shipment.id;

    await actor.agent
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({ status: 'pending' })
      .expect(200);

    // Quotations: create two drafts -> submit both -> reject p2 (`quotation_rejected`) -> select p1 (`quotation_selected`)
    const q1Res = await actor.agent
      .post(`/api/v1/shipments/${shipmentId}/quotations`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        transportProvider: p1Res.body.provider.id,
        quotedAmount: 150000,
        currency: 'ETB',
        estimatedTransitDays: 3,
        validUntil: '2099-01-15',
      })
      .expect(201);
    const q2Res = await actor.agent
      .post(`/api/v1/shipments/${shipmentId}/quotations`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        transportProvider: p2Res.body.provider.id,
        quotedAmount: 190000,
        currency: 'ETB',
        estimatedTransitDays: 4,
        validUntil: '2099-01-15',
      })
      .expect(201);
    await actor.agent
      .post(`/api/v1/quotations/${q1Res.body.quotation.id}/submit`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({})
      .expect(200);
    await actor.agent
      .post(`/api/v1/quotations/${q2Res.body.quotation.id}/submit`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({})
      .expect(200);

    // 2. Quotation rejected
    await actor.agent
      .post(`/api/v1/quotations/${q2Res.body.quotation.id}/reject`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({})
      .expect(200);

    // 3. Quotation selected
    await actor.agent
      .post(`/api/v1/quotations/${q1Res.body.quotation.id}/select`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({})
      .expect(200);

    // 4. Assignment created -> 5. Assignment cancelled -> Re-assigned
    const asg1Res = await actor.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        shipment: shipmentId,
        transportProvider: p1Res.body.provider.id,
        vehicle: vRes.body.vehicle.id,
        driver: dRes.body.driver.id,
      })
      .expect(201);
    await actor.agent
      .post(`/api/v1/assignments/${asg1Res.body.assignment.id}/cancel`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({ cancellationReason: 'Schedule adjustment' })
      .expect(200);
    await actor.agent
      .post('/api/v1/assignments')
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        shipment: shipmentId,
        transportProvider: p1Res.body.provider.id,
        vehicle: vRes.body.vehicle.id,
        driver: dRes.body.driver.id,
      })
      .expect(201);

    // 6. Pickup confirmed -> 7. Marked in transit -> 8. Delivery confirmed
    await actor.agent
      .post(`/api/v1/shipments/${shipmentId}/pickup`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({ driverConfirmed: true })
      .expect(200);
    await actor.agent
      .post(`/api/v1/shipments/${shipmentId}/in-transit`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({})
      .expect(200);
    await actor.agent
      .post(`/api/v1/shipments/${shipmentId}/deliver`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({ receiverName: 'Solomon Desta' })
      .expect(200);

    // Acting user receives ZERO notifications for their own actions
    const actorUnread = await actor.agent.get('/api/v1/notifications/unread-count').expect(200);
    expect(actorUnread.body.unreadCount).toBe(0);

    // Manager & Viewer each received all 9 notifications (covering all 8 distinct types)
    const managerList = await manager.agent.get('/api/v1/notifications?limit=20').expect(200);
    expect(managerList.body.unreadCount).toBe(9);
    expect(managerList.body.notifications).toHaveLength(9);

    const observedTypes = managerList.body.notifications.map((n) => n.type);
    expect(new Set(observedTypes)).toEqual(
      new Set([
        'shipment_submitted',
        'quotation_rejected',
        'quotation_selected',
        'assignment_created',
        'assignment_cancelled',
        'pickup_confirmed',
        'in_transit_marked',
        'delivery_confirmed',
      ]),
    );
    // Newest-first ordering: delivery_confirmed is first
    expect(managerList.body.notifications[0].type).toBe('delivery_confirmed');
    expect(managerList.body.notifications[0]).not.toHaveProperty('dedupeKey');

    const quotationSelectedNotif = managerList.body.notifications.find(
      (n) => n.type === 'quotation_selected',
    );
    expect(quotationSelectedNotif.resourceType).toBe('quotation');
    expect(quotationSelectedNotif.resourceId).toBe(q1Res.body.quotation.id);
    expect(quotationSelectedNotif.shipmentId).toBe(shipmentId);

    const viewerUnread = await viewer.agent.get('/api/v1/notifications/unread-count').expect(200);
    expect(viewerUnread.body.unreadCount).toBe(9);

    // Suspended users and other organizations received zero notifications
    expect(
      await Notification.countDocuments({ recipientUser: suspendedMember.user.id }),
    ).toBe(0);
    expect(
      await Notification.countDocuments({ recipientUser: suspendedUser.user.id }),
    ).toBe(0);
    const otherOrgNotifs = await otherOrgOwner.agent.get('/api/v1/notifications').expect(200);
    expect(otherOrgNotifs.body.notifications).toEqual([]);
  });

  it('prevents duplicates on retries, supports pagination, unread filter, read / read-all isolation, CSRF, and validation', async () => {
    const owner = await registerOwner({
      fullName: 'Org Owner',
      email: 'owner.read@example.com',
      organizationName: 'Read Freight',
    });
    const recipientA = await addMember({
      organizationId: owner.organization.id,
      fullName: 'Recipient A',
      email: 'recipa@example.com',
      role: 'dispatcher',
    });
    const recipientB = await addMember({
      organizationId: owner.organization.id,
      fullName: 'Recipient B',
      email: 'recipb@example.com',
      role: 'viewer',
    });
    const org2 = await registerOwner({
      fullName: 'Other Tenant',
      email: 'org2.read@example.com',
      organizationName: 'Other Tenant Freight',
    });

    const fakeShipmentId = new mongoose.Types.ObjectId();

    // Create 6 distinct notifications + verify retry with identical dedupeKey does not duplicate
    for (let i = 1; i <= 6; i += 1) {
      await createNotificationsForEvent({
        organizationId: owner.organization.id,
        actorUserId: owner.user.id,
        type: 'shipment_submitted',
        title: `Notice ${i}`,
        message: `Message ${i}`,
        resourceType: 'shipment',
        resourceId: fakeShipmentId,
        relatedShipmentId: fakeShipmentId,
        dedupeKey: `retry-test-${i}`,
      });
    }
    const retryRes = await createNotificationsForEvent({
      organizationId: owner.organization.id,
      actorUserId: owner.user.id,
      type: 'shipment_submitted',
      title: 'Notice 1',
      message: 'Message 1',
      resourceType: 'shipment',
      resourceId: fakeShipmentId,
      relatedShipmentId: fakeShipmentId,
      dedupeKey: 'retry-test-1',
    });
    expect(retryRes.createdCount).toBe(0);

    // Unauthenticated & invalid query checks
    await request(app).get('/api/v1/notifications').expect(401);
    await request(app).get('/api/v1/notifications/unread-count').expect(401);
    await recipientA.agent.get('/api/v1/notifications?unreadOnly=maybe').expect(400);
    await recipientA.agent.get('/api/v1/notifications?page=0').expect(400);
    await recipientA.agent
      .patch('/api/v1/notifications/not-a-valid-id/read')
      .set('X-CSRF-Token', recipientA.csrfToken)
      .send({})
      .expect(400);

    // Pagination page=1 & page=2
    const page1 = await recipientA.agent
      .get('/api/v1/notifications?page=1&limit=4')
      .expect(200);
    expect(page1.body.notifications).toHaveLength(4);
    expect(page1.body.unreadCount).toBe(6);
    expect(page1.body.pagination).toMatchObject({
      page: 1,
      limit: 4,
      total: 6,
      totalPages: 2,
      hasNextPage: true,
    });

    const page2 = await recipientA.agent
      .get('/api/v1/notifications?page=2&limit=4')
      .expect(200);
    expect(page2.body.notifications).toHaveLength(2);
    const targetId = page1.body.notifications[0].id;

    // CSRF rejection
    await recipientA.agent.patch(`/api/v1/notifications/${targetId}/read`).send({}).expect(403);
    await recipientA.agent.patch('/api/v1/notifications/read-all').send({}).expect(403);

    // Cross-user & cross-organization isolation on single mark-read
    await recipientB.agent
      .patch(`/api/v1/notifications/${targetId}/read`)
      .set('X-CSRF-Token', recipientB.csrfToken)
      .send({})
      .expect(404);
    await org2.agent
      .patch(`/api/v1/notifications/${targetId}/read`)
      .set('X-CSRF-Token', org2.csrfToken)
      .send({})
      .expect(404);

    // Recipient A marks single notification read -> unreadCount decrements to 5
    const readRes = await recipientA.agent
      .patch(`/api/v1/notifications/${targetId}/read`)
      .set('X-CSRF-Token', recipientA.csrfToken)
      .send({})
      .expect(200);
    expect(readRes.body.notification.isRead).toBe(true);
    expect(readRes.body.notification.readAt).toBeTruthy();

    // Unread filter returns strictly 5 items
    const unreadFiltered = await recipientA.agent
      .get('/api/v1/notifications?unreadOnly=true&limit=20')
      .expect(200);
    expect(unreadFiltered.body.unreadCount).toBe(5);
    expect(unreadFiltered.body.notifications).toHaveLength(5);
    expect(unreadFiltered.body.notifications.some((n) => n.id === targetId)).toBe(false);

    // Mark all read for Recipient A leaves Recipient B's unread count untouched (still 6!)
    const readAllRes = await recipientA.agent
      .patch('/api/v1/notifications/read-all')
      .set('X-CSRF-Token', recipientA.csrfToken)
      .send({})
      .expect(200);
    expect(readAllRes.body).toEqual({ updatedCount: 5, unreadCount: 0 });

    const recipBCount = await recipientB.agent
      .get('/api/v1/notifications/unread-count')
      .expect(200);
    expect(recipBCount.body.unreadCount).toBe(6);
  });

  it('never fails or rolls back a succeeded operational action when notification persistence fails', async () => {
    const owner = await registerOwner({
      fullName: 'Fault Owner',
      email: 'fault.notif@example.com',
      organizationName: 'Resilient Freight',
    });
    await addMember({
      organizationId: owner.organization.id,
      fullName: 'Peer Member',
      email: 'peer.notif@example.com',
      role: 'viewer',
      login: false,
    });

    const sRes = await owner.agent
      .post('/api/v1/shipments')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        description: 'Resilient Cargo',
        cargoType: 'general_freight',
        weightKg: 4000,
        origin: { address: 'Hub 1', city: 'Addis Ababa' },
        destination: { address: 'Hub 2', city: 'Adama' },
        pickupDate: '2099-01-10',
        expectedDeliveryDate: '2099-01-12',
      })
      .expect(201);

    vi.spyOn(Notification, 'insertMany').mockRejectedValueOnce(
      new Error('Simulated notification write failure'),
    );

    // Business operation still returns 200 and commits shipment status transition!
    const submitRes = await owner.agent
      .patch(`/api/v1/shipments/${sRes.body.shipment.id}/status`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ status: 'pending' })
      .expect(200);

    expect(submitRes.body.shipment.status).toBe('pending');
  });
});
