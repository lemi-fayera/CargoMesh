import {
  createVehicle,
  getVehicleById,
  listVehicles,
  updateVehicle,
  updateVehicleStatus,
} from '../services/vehicle.service.js';

export async function createVehicleHandler(req, res, next) {
  try {
    const vehicle = await createVehicle({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      input: req.body,
    });
    res.status(201).json({ vehicle });
  } catch (error) {
    next(error);
  }
}

export async function listVehiclesHandler(req, res, next) {
  try {
    const result = await listVehicles({
      organizationId: req.auth.organizationId,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listProviderVehiclesHandler(req, res, next) {
  try {
    const result = await listVehicles({
      organizationId: req.auth.organizationId,
      query: req.query,
      fixedProviderId: req.params.providerId,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getVehicleHandler(req, res, next) {
  try {
    const vehicle = await getVehicleById({
      organizationId: req.auth.organizationId,
      vehicleId: req.params.vehicleId,
    });
    res.status(200).json({ vehicle });
  } catch (error) {
    next(error);
  }
}

export async function updateVehicleHandler(req, res, next) {
  try {
    const vehicle = await updateVehicle({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      vehicleId: req.params.vehicleId,
      input: req.body,
    });
    res.status(200).json({ vehicle });
  } catch (error) {
    next(error);
  }
}

export async function updateVehicleStatusHandler(req, res, next) {
  try {
    const vehicle = await updateVehicleStatus({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      vehicleId: req.params.vehicleId,
      input: req.body,
    });
    res.status(200).json({ vehicle });
  } catch (error) {
    next(error);
  }
}
