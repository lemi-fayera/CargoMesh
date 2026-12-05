import { formatOrganizationContext } from '../services/organization.service.js';

export function getCurrentOrganization(req, res) {
  res.status(200).json(
    formatOrganizationContext({
      organization: req.auth.organization,
      membership: req.auth.membership,
    }),
  );
}
