import {
  cancelAssignment,
  createAssignment,
  getAssignmentById,
  listAssignments,
} from '../services/assignment.service.js';

export async function createAssignmentHandler(req, res, next) {
  try {
    const assignment = await createAssignment({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      input: req.body,
    });
    res.status(201).json({ assignment });
  } catch (error) {
    next(error);
  }
}

export async function listAssignmentsHandler(req, res, next) {
  try {
    const result = await listAssignments({
      organizationId: req.auth.organizationId,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listShipmentAssignmentsHandler(req, res, next) {
  try {
    const result = await listAssignments({
      organizationId: req.auth.organizationId,
      query: req.query,
      fixedShipmentId: req.params.shipmentId,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getAssignmentHandler(req, res, next) {
  try {
    const assignment = await getAssignmentById({
      organizationId: req.auth.organizationId,
      assignmentId: req.params.assignmentId,
    });
    res.status(200).json({ assignment });
  } catch (error) {
    next(error);
  }
}

export async function cancelAssignmentHandler(req, res, next) {
  try {
    const assignment = await cancelAssignment({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      assignmentId: req.params.assignmentId,
      input: req.body,
    });
    res.status(200).json({ assignment });
  } catch (error) {
    next(error);
  }
}
