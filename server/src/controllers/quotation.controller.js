import {
  createQuotation,
  getQuotationById,
  listShipmentQuotations,
  rejectQuotation,
  selectQuotation,
  submitQuotation,
  updateQuotation,
  withdrawQuotation,
} from '../services/quotation.service.js';

export async function createShipmentQuotationHandler(req, res, next) {
  try {
    const quotation = await createQuotation({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      shipmentId: req.params.shipmentId,
      input: req.body,
    });
    res.status(201).json({ quotation });
  } catch (error) {
    next(error);
  }
}

export async function listShipmentQuotationsHandler(req, res, next) {
  try {
    const result = await listShipmentQuotations({
      organizationId: req.auth.organizationId,
      shipmentId: req.params.shipmentId,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getQuotationHandler(req, res, next) {
  try {
    const quotation = await getQuotationById({
      organizationId: req.auth.organizationId,
      quotationId: req.params.quotationId,
    });
    res.status(200).json({ quotation });
  } catch (error) {
    next(error);
  }
}

export async function updateQuotationHandler(req, res, next) {
  try {
    const quotation = await updateQuotation({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      quotationId: req.params.quotationId,
      input: req.body,
    });
    res.status(200).json({ quotation });
  } catch (error) {
    next(error);
  }
}

export async function submitQuotationHandler(req, res, next) {
  try {
    const quotation = await submitQuotation({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      quotationId: req.params.quotationId,
      input: req.body,
    });
    res.status(200).json({ quotation });
  } catch (error) {
    next(error);
  }
}

export async function selectQuotationHandler(req, res, next) {
  try {
    const quotation = await selectQuotation({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      quotationId: req.params.quotationId,
      input: req.body,
    });
    res.status(200).json({ quotation });
  } catch (error) {
    next(error);
  }
}

export async function rejectQuotationHandler(req, res, next) {
  try {
    const quotation = await rejectQuotation({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      quotationId: req.params.quotationId,
      input: req.body,
    });
    res.status(200).json({ quotation });
  } catch (error) {
    next(error);
  }
}

export async function withdrawQuotationHandler(req, res, next) {
  try {
    const quotation = await withdrawQuotation({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      quotationId: req.params.quotationId,
      input: req.body,
    });
    res.status(200).json({ quotation });
  } catch (error) {
    next(error);
  }
}
