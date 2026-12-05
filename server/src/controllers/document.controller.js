import {
  getShipmentDocumentForDownload,
  listShipmentDocuments,
  uploadShipmentDocument,
} from '../services/document.service.js';

export async function uploadShipmentDocumentHandler(req, res, next) {
  try {
    const document = await uploadShipmentDocument({
      organizationId: req.auth.organizationId,
      userId: req.auth.user._id,
      shipmentId: req.params.shipmentId,
      input: req.body,
      file: req.uploadedDocument,
    });
    res.status(201).json({ document });
  } catch (error) {
    next(error);
  }
}

export async function listShipmentDocumentsHandler(req, res, next) {
  try {
    const result = await listShipmentDocuments({
      organizationId: req.auth.organizationId,
      shipmentId: req.params.shipmentId,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function downloadDocumentHandler(req, res, next) {
  let fileStream = null;
  try {
    const { document, stream, mimeType, sizeBytes, contentDisposition } =
      await getShipmentDocumentForDownload({
        organizationId: req.auth.organizationId,
        documentId: req.params.documentId,
      });
    fileStream = stream;

    res.status(200);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', String(sizeBytes));
    res.setHeader('Content-Disposition', contentDisposition);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Document-Checksum-Sha256', document.checksum);

    res.on('close', () => {
      if (!fileStream.destroyed) {
        fileStream.destroy();
      }
    });

    fileStream.on('error', (streamErr) => {
      if (!res.headersSent) {
        next(streamErr);
        return;
      }
      res.destroy(streamErr);
    });

    fileStream.pipe(res);
  } catch (error) {
    if (fileStream && !fileStream.destroyed) {
      fileStream.destroy();
    }
    next(error);
  }
}
