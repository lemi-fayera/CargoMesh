import { afterEach, describe, expect, it, vi } from 'vitest';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { User } from '../models/User.js';
import { registerUserAndOrganization } from '../services/auth.service.js';

describe('registerUserAndOrganization compensating rollback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deletes created User and Organization when membership creation fails on standalone MongoDB', async () => {
    vi.spyOn(User, 'exists').mockResolvedValue(null);
    vi.spyOn(User, 'create').mockResolvedValue({ _id: 'user-123' });
    const userDeleteSpy = vi.spyOn(User, 'deleteOne').mockResolvedValue({ deletedCount: 1 });

    vi.spyOn(Organization, 'create').mockResolvedValue({ _id: 'org-456' });
    const orgDeleteSpy = vi.spyOn(Organization, 'deleteOne').mockResolvedValue({ deletedCount: 1 });

    vi.spyOn(OrganizationMembership, 'create').mockRejectedValue(
      new Error('Simulated membership write failure'),
    );
    const membershipDeleteSpy = vi
      .spyOn(OrganizationMembership, 'deleteOne')
      .mockResolvedValue({ deletedCount: 0 });

    await expect(
      registerUserAndOrganization(
        {
          fullName: 'Abebe Bikila',
          email: 'abebe@example.com',
          password: 'correct horse battery staple',
          organizationName: 'Addis Freight PLC',
        },
        { bcryptWorkFactor: 10 },
      ),
    ).rejects.toThrow('Simulated membership write failure');

    expect(membershipDeleteSpy).not.toHaveBeenCalled();
    expect(orgDeleteSpy).toHaveBeenCalledWith({ _id: 'org-456' });
    expect(userDeleteSpy).toHaveBeenCalledWith({ _id: 'user-123' });
  });
});
