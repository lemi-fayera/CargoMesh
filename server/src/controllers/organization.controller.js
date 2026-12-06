import {
  addOrganizationMember,
  formatOrganizationContext,
  getOrganizationSettings,
  listOrganizationMembers,
  removeOrganizationMember,
  updateOrganizationMemberRole,
  updateOrganizationSettings,
} from '../services/organization.service.js';

export function getCurrentOrganization(req, res) {
  res.status(200).json(
    formatOrganizationContext({
      organization: req.auth.organization,
      membership: req.auth.membership,
    }),
  );
}

export async function getOrganizationHandler(req, res, next) {
  try {
    const result = await getOrganizationSettings({
      organizationId: req.auth.organizationId,
      membership: req.auth.membership,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function updateOrganizationHandler(req, res, next) {
  try {
    const result = await updateOrganizationSettings({
      organizationId: req.auth.organizationId,
      membership: req.auth.membership,
      input: req.body,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listOrganizationMembersHandler(req, res, next) {
  try {
    const result = await listOrganizationMembers({
      organizationId: req.auth.organizationId,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function addOrganizationMemberHandler(req, res, next) {
  try {
    const result = await addOrganizationMember({
      organizationId: req.auth.organizationId,
      actorUserId: req.auth.user._id,
      actorRole: req.auth.membership.role,
      input: req.body,
    });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function updateOrganizationMemberRoleHandler(req, res, next) {
  try {
    const result = await updateOrganizationMemberRole({
      organizationId: req.auth.organizationId,
      actorRole: req.auth.membership.role,
      membershipId: req.params.membershipId,
      input: req.body,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function removeOrganizationMemberHandler(req, res, next) {
  try {
    const result = await removeOrganizationMember({
      organizationId: req.auth.organizationId,
      actorUserId: req.auth.user._id,
      actorRole: req.auth.membership.role,
      membershipId: req.params.membershipId,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
