import { Request, Response, NextFunction } from "express";
import { isBase64DataUrl } from "../utils/fileUpload";
import {
  claimTempImagesForUser,
  createTempImageFromBase64,
  createTempImageFromMulterFile,
  deleteSessionTempImages,
  deleteSingleAuthorizedTempImage,
  ensureSessionId,
  getAuthorizedTempImage,
  getSessionIdFromRequest,
  listSessionTempImages,
} from "../services/tempImageService";
import { ITempImage } from "../models/TempImage.Schema";

const getBaseUrl = (req: Request): string => {
  const forwardedProto = req.headers["x-forwarded-proto"] as string;
  const protocol = forwardedProto || req.protocol || "http";
  const host = req.get("host") || "localhost:5001";
  return `${protocol}://${host}`;
};

const formatTempImage = (doc: ITempImage, baseUrl: string) => {
  const relativeUrl = `/api/v1/images/${doc.imageId}/file`;
  const fullUrl = `${baseUrl}${relativeUrl}`;
  return {
    imageId: doc.imageId,
    filename: doc.filename,
    originalName: doc.originalName,
    relativeUrl,
    url: fullUrl,
    imageUrl: fullUrl,
    previewUrl: fullUrl,
    size: doc.size,
    mimetype: doc.mimetype,
    lastActivityAt: doc.lastActivityAt,
    expiresAt: doc.expiresAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
};

const extractBodyPayload = (req: Request): Record<string, any> => {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
};

export const uploadImage = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const baseUrl = getBaseUrl(req);
    const sessionId = ensureSessionId(req, res);
    const userId = req.user?.id || null;

    const uploadedDocs: ITempImage[] = [];

    // 1. Collect files from multipart/form-data (handles multer .any(), .fields(), and .single())
    const multerFiles: Express.Multer.File[] = [];
    if (Array.isArray(req.files)) {
      multerFiles.push(...req.files);
    } else if (req.files && typeof req.files === "object") {
      const filesMap = req.files as { [fieldname: string]: Express.Multer.File[] };
      for (const field of Object.keys(filesMap)) {
        if (Array.isArray(filesMap[field])) {
          multerFiles.push(...filesMap[field]);
        }
      }
    } else if (req.file) {
      multerFiles.push(req.file);
    }

    for (const file of multerFiles) {
      const doc = await createTempImageFromMulterFile(file, sessionId, userId);
      uploadedDocs.push(doc);
    }

    // 2. Fallback: support base64 JSON body if no multipart files were sent
    if (uploadedDocs.length === 0 && req.body) {
      const rawBase64 =
        req.body.image ||
        req.body.file ||
        req.body.base64 ||
        req.body.data ||
        req.body.imageUrl;

      if (rawBase64 && typeof rawBase64 === "string") {
        const doc = await createTempImageFromBase64(rawBase64, sessionId, userId);
        uploadedDocs.push(doc);
      } else if (Array.isArray(req.body.images || req.body.files)) {
        const list = req.body.images || req.body.files;
        for (const item of list) {
          if (typeof item === "string" && (isBase64DataUrl(item) || item.startsWith("data:image/"))) {
            const doc = await createTempImageFromBase64(item, sessionId, userId);
            uploadedDocs.push(doc);
          }
        }
      }
    }

    if (uploadedDocs.length === 0) {
      res.status(400).json({
        success: false,
        message:
          "No image provided. Please upload an image using multipart/form-data (field name: 'image' or 'file') or JSON body ({ image: 'data:image/png;base64,...' })",
      });
      return;
    }

    const formattedFiles = uploadedDocs.map((doc) => formatTempImage(doc, baseUrl));
    const primaryFile = formattedFiles[0];

    res.status(201).json({
      success: true,
      message: "Temporary image uploaded successfully",
      imageId: primaryFile.imageId,
      url: primaryFile.url,
      imageUrl: primaryFile.imageUrl,
      previewUrl: primaryFile.previewUrl,
      relativeUrl: primaryFile.relativeUrl,
      path: primaryFile.relativeUrl,
      filename: primaryFile.filename,
      expiresAt: primaryFile.expiresAt,
      data: primaryFile,
      files: formattedFiles,
      count: formattedFiles.length,
    });
  } catch (error) {
    next(error);
  }
};

export const getAllImages = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const baseUrl = getBaseUrl(req);
    const sessionId = ensureSessionId(req, res);
    const userId = req.user?.id || null;

    const docs = await listSessionTempImages(sessionId, userId);
    const images = docs.map((doc) => formatTempImage(doc, baseUrl));

    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit as string, 10) || 50);
    const skip = (page - 1) * limit;
    const paginatedImages = images.slice(skip, skip + limit);

    res.status(200).json({
      success: true,
      count: paginatedImages.length,
      total: images.length,
      data: paginatedImages,
      pagination: {
        page,
        limit,
        totalPages: Math.ceil(images.length / limit),
      },
    });
  } catch (error) {
    next(error);
  }
};

const sendTempFileResponse = (res: Response, doc: ITempImage): void => {
  res.setHeader("Content-Type", doc.mimetype || "application/octet-stream");
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(doc.storagePath);
};

export const serveTempImageFile = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const rawId = req.params.imageId || req.params.filename;
    const imageId = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!imageId || typeof imageId !== "string") {
      res.status(400).json({ success: false, message: "Image ID is required" });
      return;
    }

    const sessionId = getSessionIdFromRequest(req);
    const userId = req.user?.id || null;
    const result = await getAuthorizedTempImage(imageId, sessionId, userId);

    if (result.status === "not_found" || result.status === "expired") {
      res.status(404).json({
        success: false,
        message: "Temporary image not found or expired",
      });
      return;
    }

    if (result.status === "forbidden") {
      res.status(403).json({
        success: false,
        message: "Access denied. This temporary image belongs to another browser session.",
      });
      return;
    }

    sendTempFileResponse(res, result.doc);
  } catch (error) {
    next(error);
  }
};

export const getImageByName = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const rawFilename = req.params.imageId || req.params.filename;
    const imageId = Array.isArray(rawFilename) ? rawFilename[0] : rawFilename;
    if (!imageId || typeof imageId !== "string") {
      res.status(400).json({ success: false, message: "Image ID is required" });
      return;
    }

    const sessionId = getSessionIdFromRequest(req);
    const userId = req.user?.id || null;
    const result = await getAuthorizedTempImage(imageId, sessionId, userId);

    if (result.status === "not_found" || result.status === "expired") {
      res.status(404).json({
        success: false,
        message: "Temporary image not found or expired",
      });
      return;
    }

    if (result.status === "forbidden") {
      res.status(403).json({
        success: false,
        message: "Access denied. This temporary image belongs to another browser session.",
      });
      return;
    }

    const acceptHeader = String(req.headers.accept || "");
    const wantsRaw =
      req.query.raw === "true" ||
      req.query.download === "true" ||
      (acceptHeader.includes("image/") && !acceptHeader.includes("application/json"));

    if (wantsRaw) {
      sendTempFileResponse(res, result.doc);
      return;
    }

    const baseUrl = getBaseUrl(req);
    res.status(200).json({
      success: true,
      data: formatTempImage(result.doc, baseUrl),
    });
  } catch (error) {
    next(error);
  }
};

export const deleteImageByName = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const rawFilename = req.params.imageId || req.params.filename;
    const imageId = Array.isArray(rawFilename) ? rawFilename[0] : rawFilename;
    if (!imageId || typeof imageId !== "string") {
      res.status(400).json({ success: false, message: "Image ID is required" });
      return;
    }

    const sessionId = getSessionIdFromRequest(req);
    const userId = req.user?.id || null;
    const result = await deleteSingleAuthorizedTempImage(imageId, sessionId, userId);

    if (result.status === "forbidden") {
      res.status(403).json({
        success: false,
        message: "Access denied. Only the uploading browser session can delete this image.",
      });
      return;
    }

    if (result.status === "not_found") {
      res.status(404).json({ success: false, message: "Temporary image not found" });
      return;
    }

    res.status(200).json({
      success: true,
      message: `Image ${result.imageId} deleted successfully`,
      imageId: result.imageId,
    });
  } catch (error) {
    next(error);
  }
};

export const bulkDeleteImages = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const sessionId = getSessionIdFromRequest(req);
    const userId = req.user?.id || null;
    const payload = extractBodyPayload(req);
    const ids = payload.imageIds || payload.ids || payload.filenames || [];

    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({
        success: false,
        message: "imageIds array is required",
      });
      return;
    }

    const { deletedCount, deletedIds } = await deleteSessionTempImages(sessionId, userId, ids);

    res.status(200).json({
      success: true,
      message: `Deleted ${deletedCount} temporary image(s)`,
      deletedCount,
      deletedIds,
    });
  } catch (error) {
    next(error);
  }
};

export const cleanupSessionImages = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const sessionId = getSessionIdFromRequest(req);
    const userId = req.user?.id || null;
    const payload = extractBodyPayload(req);
    const ids = Array.isArray(payload.imageIds) ? payload.imageIds : undefined;

    const { deletedCount, deletedIds } = await deleteSessionTempImages(sessionId, userId, ids);

    res.status(200).json({
      success: true,
      message: `Cleaned up ${deletedCount} session temporary image(s)`,
      deletedCount,
      deletedIds,
    });
  } catch (error) {
    next(error);
  }
};

export const claimSessionImages = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const sessionId = getSessionIdFromRequest(req);
    const payload = extractBodyPayload(req);
    const userId = req.user?.id || (payload.userId ? String(payload.userId).trim() : "");

    if (!userId) {
      res.status(400).json({ success: false, message: "userId is required" });
      return;
    }

    const claimedCount = await claimTempImagesForUser(sessionId, userId);

    res.status(200).json({
      success: true,
      message: `Claimed ${claimedCount} temporary image(s)`,
      claimedCount,
    });
  } catch (error) {
    next(error);
  }
};
