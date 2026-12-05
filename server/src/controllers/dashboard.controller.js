import { getDashboardOverview } from '../services/dashboard.service.js';

export async function getDashboardOverviewHandler(req, res, next) {
  try {
    const overview = await getDashboardOverview({
      organizationId: req.auth.organizationId,
    });
    res.status(200).json(overview);
  } catch (error) {
    next(error);
  }
}
