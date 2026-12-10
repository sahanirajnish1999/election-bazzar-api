import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Request, Response } from "express";
import { TempImage, ITempImage } from "../models/TempImage.Schema";

export const TEMP_UPLOAD_DIR = path.join(process.cwd(), "temp_uploads");
export const TEMP_IMAGE_TTL_MS = 30 * 60 * 1000; // 30 minutes of inactivity
export const CLEANUP_INTERVAL_MS = 60 * 1000; // Run sweep every 60 seconds
export const SESSION_COOKIE_NAME = "canvas_session";

const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{16,128}$/;

let cleanupTimer: NodeJS.Timeout | null = null;

export const ensureTempUploadDir = (): void => {
  if (!fs.existsSync(TEMP_UPLOAD_DIR)) {
    fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });
  }
};

export const parseCookies = (req: Request): Record<string, string> => {
  const rawCookie = req.headers.cookie;
  const parsed: Record<string, string> = {};
  if (!rawCookie || typeof rawCookie !== "string") return parsed;

  for (const part of rawCookie.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      parsed[key] = decodeURIComponent(rawVal);
    } catch {
      parsed[key] = rawVal;
    }
  }
  return parsed;
};

export const getSessionIdFromRequest = (req: Request): string | null => {
  const cookies = parseCookies(req);
  const cookieSession = cookies[SESSION_COOKIE_NAME]?.trim();
  if (cookieSession && SESSION_ID_REGEX.test(cookieSession)) {
    return cookieSession;
  }

  const headerSession = (
    (req.headers["x-session-id"] as string) ||
    (req.headers["session-id"] as string) ||
    ""
  ).trim();
  if (headerSession && SESSION_ID_REGEX.test(headerSession)) {
    return headerSession;
  }

  return null;
};

export const generateSessionId = (): string => {
  return crypto.randomBytes(24).toString("hex");
};

export const setSessionCookie = (req: Request, res: Response, sessionId: string): void => {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  const isHttps = req.secure || forwardedProto === "https";

  const cookieParts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}`,
    "Path=/",
    "HttpOnly",
    "Max-Age=86400",
    isHttps ? "SameSite=None; Secure" : "SameSite=Lax",
  ];

  const serialized = cookieParts.join("; ");
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", serialized);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, serialized]);
  } else {
    res.setHeader("Set-Cookie", [String(existing), serialized]);
  }

  res.setHeader("X-Canvas-Session", sessionId);
};

export const ensureSessionId = (req: Request, res: Response): string => {
  const existing = getSessionIdFromRequest(req);
  if (existing) {
    setSessionCookie(req, res, existing);
    return existing;
  }

  const created = generateSessionId();
  setSessionCookie(req, res, created);
  return created;
};

const safeUnlink = async (targetPath: string): Promise<void> => {
  try {
    if (targetPath && fs.existsSync(targetPath)) {
      await fs.promises.unlink(targetPath);
    }
  } catch (err: any) {
    if (err?.code !== "ENOENT") {
      console.warn(`[TempImage] Failed to delete file ${targetPath}:`, err?.message || err);
    }
  }
};

export const createTempImageFromMulterFile = async (
  file: Express.Multer.File,
  sessionId: string,
  userId?: string | null,
): Promise<ITempImage> => {
  ensureTempUploadDir();

  const imageId = crypto.randomUUID();
  const ext = path.extname(file.originalname || file.filename).toLowerCase() || ".png";
  const safeFilename = `${imageId}${ext}`;
  const targetPath = path.join(TEMP_UPLOAD_DIR, safeFilename);

  if (file.path && path.resolve(file.path) !== path.resolve(targetPath)) {
    await fs.promises.rename(file.path, targetPath);
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + TEMP_IMAGE_TTL_MS);

  return TempImage.create({
    imageId,
    sessionId,
    userId: userId || null,
    filename: safeFilename,
    originalName: file.originalname || safeFilename,
    mimetype: file.mimetype || "image/png",
    size: file.size || 0,
    storagePath: targetPath,
    lastActivityAt: now,
    expiresAt,
  });
};

export const createTempImageFromBase64 = async (
  base64String: string,
  sessionId: string,
  userId?: string | null,
): Promise<ITempImage> => {
  if (!base64String) {
    throw new Error("Base64 string is required");
  }

  ensureTempUploadDir();

  let mimetype = "image/png";
  let extension = "png";
  let base64Data = base64String;

  if (base64String.startsWith("data:")) {
    const base64Index = base64String.indexOf(";base64,");
    if (base64Index !== -1) {
      mimetype = base64String.slice(5, base64Index) || "image/png";
      base64Data = base64String.slice(base64Index + 8);
      const mimeToExt: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/jpg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/gif": "gif",
        "image/svg+xml": "svg",
        "application/pdf": "pdf",
      };
      extension = mimeToExt[mimetype] || mimetype.split("/")[1] || "png";
    }
  }

  const imageId = crypto.randomUUID();
  const safeFilename = `${imageId}.${extension}`;
  const targetPath = path.join(TEMP_UPLOAD_DIR, safeFilename);

  const buffer = Buffer.from(base64Data, "base64");
  await fs.promises.writeFile(targetPath, buffer);

  const now = new Date();
  const expiresAt = new Date(now.getTime() + TEMP_IMAGE_TTL_MS);

  return TempImage.create({
    imageId,
    sessionId,
    userId: userId || null,
    filename: safeFilename,
    originalName: safeFilename,
    mimetype,
    size: buffer.length,
    storagePath: targetPath,
    lastActivityAt: now,
    expiresAt,
  });
};

export const isOwnerOfTempImage = (
  doc: Pick<ITempImage, "sessionId" | "userId">,
  sessionId: string | null,
  userId?: string | null,
): boolean => {
  if (sessionId && doc.sessionId === sessionId) return true;
  if (userId && doc.userId && doc.userId === userId) return true;
  return false;
};

export const listSessionTempImages = async (
  sessionId: string | null,
  userId?: string | null,
): Promise<ITempImage[]> => {
  if (!sessionId && !userId) return [];

  const now = new Date();
  const ownerFilter: any[] = [];
  if (sessionId) ownerFilter.push({ sessionId });
  if (userId) ownerFilter.push({ userId });

  const docs = await TempImage.find({
    $or: ownerFilter,
    expiresAt: { $gt: now },
  }).sort({ updatedAt: -1 });

  const activeDocs: ITempImage[] = [];
  const missingIds: string[] = [];

  for (const doc of docs) {
    if (fs.existsSync(doc.storagePath)) {
      activeDocs.push(doc);
    } else {
      missingIds.push(doc.imageId);
    }
  }

  if (missingIds.length > 0) {
    await TempImage.deleteMany({ imageId: { $in: missingIds } });
  }

  if (activeDocs.length > 0) {
    const newExpiresAt = new Date(now.getTime() + TEMP_IMAGE_TTL_MS);
    await TempImage.updateMany(
      { imageId: { $in: activeDocs.map((d) => d.imageId) } },
      { $set: { lastActivityAt: now, expiresAt: newExpiresAt } },
    );
    for (const d of activeDocs) {
      d.lastActivityAt = now;
      d.expiresAt = newExpiresAt;
    }
  }

  return activeDocs;
};

export type TempImageLookupResult =
  | { status: "ok"; doc: ITempImage }
  | { status: "not_found" }
  | { status: "expired" }
  | { status: "forbidden" };

export const getAuthorizedTempImage = async (
  imageIdOrFilename: string,
  sessionId: string | null,
  userId?: string | null,
): Promise<TempImageLookupResult> => {
  const cleanId = path.basename(String(imageIdOrFilename || "").trim());
  if (!cleanId) return { status: "not_found" };

  const doc = await TempImage.findOne({
    $or: [{ imageId: cleanId }, { filename: cleanId }],
  });

  if (!doc) {
    return { status: "not_found" };
  }

  const now = new Date();
  if (doc.expiresAt.getTime() <= now.getTime()) {
    await safeUnlink(doc.storagePath);
    await TempImage.deleteOne({ _id: doc._id });
    return { status: "expired" };
  }

  if (!isOwnerOfTempImage(doc, sessionId, userId)) {
    return { status: "forbidden" };
  }

  if (!fs.existsSync(doc.storagePath)) {
    await TempImage.deleteOne({ _id: doc._id });
    return { status: "not_found" };
  }

  // Refresh 30-minute inactivity timer on access/preview
  const newExpiresAt = new Date(now.getTime() + TEMP_IMAGE_TTL_MS);
  doc.lastActivityAt = now;
  doc.expiresAt = newExpiresAt;
  await TempImage.updateOne(
    { _id: doc._id },
    { $set: { lastActivityAt: now, expiresAt: newExpiresAt } },
  );

  return { status: "ok", doc };
};

export const deleteSingleAuthorizedTempImage = async (
  imageIdOrFilename: string,
  sessionId: string | null,
  userId?: string | null,
): Promise<{ status: "deleted" | "not_found" | "forbidden"; imageId?: string }> => {
  const cleanId = path.basename(String(imageIdOrFilename || "").trim());
  if (!cleanId) return { status: "not_found" };

  const doc = await TempImage.findOne({
    $or: [{ imageId: cleanId }, { filename: cleanId }],
  });

  if (!doc) return { status: "not_found" };

  if (!isOwnerOfTempImage(doc, sessionId, userId)) {
    return { status: "forbidden" };
  }

  await safeUnlink(doc.storagePath);
  await TempImage.deleteOne({ _id: doc._id });

  return { status: "deleted", imageId: doc.imageId };
};

export const deleteSessionTempImages = async (
  sessionId: string | null,
  userId?: string | null,
  targetIds?: string[],
): Promise<{ deletedCount: number; deletedIds: string[] }> => {
  if (!sessionId && !userId) {
    return { deletedCount: 0, deletedIds: [] };
  }

  const ownerFilter: any[] = [];
  if (sessionId) ownerFilter.push({ sessionId });
  if (userId) ownerFilter.push({ userId });

  const query: Record<string, any> = { $or: ownerFilter };

  if (Array.isArray(targetIds) && targetIds.length > 0) {
    const cleanIds = targetIds
      .map((id) => path.basename(String(id || "").trim()))
      .filter(Boolean);
    if (cleanIds.length === 0) {
      return { deletedCount: 0, deletedIds: [] };
    }
    query.$and = [
      {
        $or: [{ imageId: { $in: cleanIds } }, { filename: { $in: cleanIds } }],
      },
    ];
  }

  const docs = await TempImage.find(query);
  if (docs.length === 0) {
    return { deletedCount: 0, deletedIds: [] };
  }

  await Promise.all(docs.map((doc) => safeUnlink(doc.storagePath)));
  const deletedIds = docs.map((d) => d.imageId);
  await TempImage.deleteMany({ _id: { $in: docs.map((d) => d._id) } });

  return { deletedCount: docs.length, deletedIds };
};

export const claimTempImagesForUser = async (
  sessionId: string | null,
  userId: string,
): Promise<number> => {
  if (!sessionId || !userId) return 0;
  const now = new Date();
  const newExpiresAt = new Date(now.getTime() + TEMP_IMAGE_TTL_MS);

  const result = await TempImage.updateMany(
    { sessionId, expiresAt: { $gt: now } },
    { $set: { userId, lastActivityAt: now, expiresAt: newExpiresAt } },
  );
  return result.modifiedCount || 0;
};

/**
 * Copies a private temporary image to a permanent uploads folder when added to cart/order
 * so order fulfillment still retains the artwork after temporary session cleanup.
 */
export const promoteTempImageUrlToPermanent = (
  value: string,
  folderName = "orders",
): string => {
  if (!value || typeof value !== "string") return value;
  const match = value.match(/\/api\/v1\/images\/([^/?#]+)(?:\/(?:file|preview|raw))?/i);
  if (!match || !match[1]) return value;

  const candidateId = path.basename(match[1]);
  if (!fs.existsSync(TEMP_UPLOAD_DIR)) return value;

  try {
    const files = fs.readdirSync(TEMP_UPLOAD_DIR);
    const matchedFile = files.find(
      (f) => f === candidateId || f.startsWith(`${candidateId}.`),
    );
    if (!matchedFile) return value;

    const sourcePath = path.join(TEMP_UPLOAD_DIR, matchedFile);
    const permanentDir = path.join(process.cwd(), "uploads", folderName);
    if (!fs.existsSync(permanentDir)) {
      fs.mkdirSync(permanentDir, { recursive: true });
    }

    const ext = path.extname(matchedFile) || ".png";
    const destName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    const destPath = path.join(permanentDir, destName);
    fs.copyFileSync(sourcePath, destPath);
    return `/uploads/${folderName}/${destName}`;
  } catch (err: any) {
    console.warn("[TempImage] Failed to promote temp image:", err?.message || err);
    return value;
  }
};

export const cleanupExpiredTempImages = async (): Promise<number> => {
  try {
    const now = new Date();
    const expiredDocs = await TempImage.find({ expiresAt: { $lte: now } });
    let deletedCount = 0;

    if (expiredDocs.length > 0) {
      await Promise.all(expiredDocs.map((doc) => safeUnlink(doc.storagePath)));
      await TempImage.deleteMany({ _id: { $in: expiredDocs.map((d) => d._id) } });
      deletedCount += expiredDocs.length;
    }

    // Sweep orphaned files inside temp_uploads older than 30 minutes
    if (fs.existsSync(TEMP_UPLOAD_DIR)) {
      const files = await fs.promises.readdir(TEMP_UPLOAD_DIR);
      const cutoffMs = Date.now() - TEMP_IMAGE_TTL_MS;
      for (const fileName of files) {
        if (fileName.startsWith(".")) continue;
        const fullPath = path.join(TEMP_UPLOAD_DIR, fileName);
        try {
          const stat = await fs.promises.stat(fullPath);
          if (stat.isFile() && stat.mtimeMs < cutoffMs) {
            const linked = await TempImage.findOne({ filename: fileName, expiresAt: { $gt: now } }).lean();
            if (!linked) {
              await safeUnlink(fullPath);
              deletedCount += 1;
            }
          }
        } catch {
          // ignore individual file stat errors
        }
      }
    }

    if (deletedCount > 0) {
      console.log(`[TempImage Cleanup] Deleted ${deletedCount} expired temporary image(s)`);
    }
    return deletedCount;
  } catch (err: any) {
    console.warn("[TempImage Cleanup] Sweep error:", err?.message || err);
    return 0;
  }
};

export const startTempImageCleanupScheduler = (): void => {
  ensureTempUploadDir();
  if (cleanupTimer) return;

  // Immediate sweep on startup, then every 60 seconds
  void cleanupExpiredTempImages();
  cleanupTimer = setInterval(() => {
    void cleanupExpiredTempImages();
  }, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref();
  console.log("[TempImage Cleanup] Auto-cleanup scheduler active (30-minute inactivity TTL)");
};
