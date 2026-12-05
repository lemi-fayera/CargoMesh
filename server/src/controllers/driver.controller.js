import {
  createDriver,
  getDriverById,
  listDrivers,
  updateDriver,
  updateDriverStatus,
} from '../services/driver.service.js';

export async function createDriverHandler(req, res, next) {
  try {
    const driver = await createDriver({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      input: req.body,
    });
    res.status(201).json({ driver });
  } catch (error) {
    next(error);
  }
}

export async function listDriversHandler(req, res, next) {
  try {
    const result = await listDrivers({
      organizationId: req.auth.organizationId,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listProviderDriversHandler(req, res, next) {
  try {
    const result = await listDrivers({
      organizationId: req.auth.organizationId,
      query: req.query,
      fixedProviderId: req.params.providerId,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getDriverHandler(req, res, next) {
  try {
    const driver = await getDriverById({
      organizationId: req.auth.organizationId,
      driverId: req.params.driverId,
    });
    res.status(200).json({ driver });
  } catch (error) {
    next(error);
  }
}

export async function updateDriverHandler(req, res, next) {
  try {
    const driver = await updateDriver({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      driverId: req.params.driverId,
      input: req.body,
    });
    res.status(200).json({ driver });
  } catch (error) {
    next(error);
  }
}

export async function updateDriverStatusHandler(req, res, next) {
  try {
    const driver = await updateDriverStatus({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      driverId: req.params.driverId,
      input: req.body,
    });
    res.status(200).json({ driver });
  } catch (error) {
    next(error);
  }
}
