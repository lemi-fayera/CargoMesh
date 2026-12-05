import {
  confirmShipmentDelivery,
  confirmShipmentPickup,
  createShipment,
  getShipmentById,
  getShipmentEvents,
  listShipments,
  markShipmentInTransit,
  updateShipment,
  updateShipmentStatus,
} from '../services/shipment.service.js';

export async function createShipmentHandler(req, res, next) {
  try {
    const shipment = await createShipment({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      input: req.body,
    });
    res.status(201).json({ shipment });
  } catch (error) {
    next(error);
  }
}

export async function listShipmentsHandler(req, res, next) {
  try {
    const result = await listShipments({
      organizationId: req.auth.organizationId,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getShipmentHandler(req, res, next) {
  try {
    const shipment = await getShipmentById({
      organizationId: req.auth.organizationId,
      shipmentId: req.params.shipmentId,
    });
    res.status(200).json({ shipment });
  } catch (error) {
    next(error);
  }
}

export async function updateShipmentHandler(req, res, next) {
  try {
    const shipment = await updateShipment({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      shipmentId: req.params.shipmentId,
      input: req.body,
    });
    res.status(200).json({ shipment });
  } catch (error) {
    next(error);
  }
}

export async function updateShipmentStatusHandler(req, res, next) {
  try {
    const shipment = await updateShipmentStatus({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      shipmentId: req.params.shipmentId,
      input: req.body,
    });
    res.status(200).json({ shipment });
  } catch (error) {
    next(error);
  }
}

export async function listShipmentEventsHandler(req, res, next) {
  try {
    const result = await getShipmentEvents({
      organizationId: req.auth.organizationId,
      shipmentId: req.params.shipmentId,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function confirmPickupHandler(req, res, next) {
  try {
    const shipment = await confirmShipmentPickup({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      shipmentId: req.params.shipmentId,
      input: req.body,
    });
    res.status(200).json({ shipment });
  } catch (error) {
    next(error);
  }
}

export async function markInTransitHandler(req, res, next) {
  try {
    const shipment = await markShipmentInTransit({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      shipmentId: req.params.shipmentId,
      input: req.body,
    });
    res.status(200).json({ shipment });
  } catch (error) {
    next(error);
  }
}

export async function confirmDeliveryHandler(req, res, next) {
  try {
    const shipment = await confirmShipmentDelivery({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      shipmentId: req.params.shipmentId,
      input: req.body,
    });
    res.status(200).json({ shipment });
  } catch (error) {
    next(error);
  }
}
