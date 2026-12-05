import {
  createTransportProvider,
  getTransportProviderById,
  listTransportProviders,
  updateTransportProvider,
  updateTransportProviderStatus,
} from '../services/transportProvider.service.js';

export async function createProvider(req, res, next) {
  try {
    const provider = await createTransportProvider({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      input: req.body,
    });
    res.status(201).json({ provider });
  } catch (error) {
    next(error);
  }
}

export async function listProviders(req, res, next) {
  try {
    const result = await listTransportProviders({
      organizationId: req.auth.organizationId,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getProvider(req, res, next) {
  try {
    const provider = await getTransportProviderById({
      organizationId: req.auth.organizationId,
      providerId: req.params.providerId,
    });
    res.status(200).json({ provider });
  } catch (error) {
    next(error);
  }
}

export async function updateProvider(req, res, next) {
  try {
    const provider = await updateTransportProvider({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      providerId: req.params.providerId,
      input: req.body,
    });
    res.status(200).json({ provider });
  } catch (error) {
    next(error);
  }
}

export async function updateProviderStatus(req, res, next) {
  try {
    const provider = await updateTransportProviderStatus({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      providerId: req.params.providerId,
      input: req.body,
    });
    res.status(200).json({ provider });
  } catch (error) {
    next(error);
  }
}
