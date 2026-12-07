import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { Request, Response, NextFunction } from "express";
import { TEMP_UPLOAD_DIR, ensureTempUploadDir } from "../services/tempImageService";

const UPLOAD_DIR = path.join(process.cwd(), "uploads", "images");

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || ".png";
    const rawBaseName = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 40);
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${rawBaseName || "img"}-${uniqueSuffix}${ext}`);
  },
});

const fileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
) => {
  // Allow all standard image types
  const allowedMimes = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/svg+xml",
    "image/bmp",
    "image/tiff",
    "application/pdf",
  ];

  if (allowedMimes.includes(file.mimetype) || file.mimetype.startsWith("image/")) {
    cb(null, true);
  } else {
    cb(new Error(`Unsupported file type: ${file.mimetype}`));
  }
};

export const multerUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB
  },
});

// Middleware that accepts any of the common field names
export const handleUploadMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const contentType = req.headers["content-type"] || "";
  // If it's application/json, skip multer so express.json can parse base64
  if (contentType.includes("application/json")) {
    return next();
  }

  // Multer handles multipart/form-data with any common field names
  const uploadHandler = multerUpload.fields([
    { name: "image", maxCount: 10 },
    { name: "file", maxCount: 10 },
    { name: "images", maxCount: 10 },
    { name: "files", maxCount: 10 },
    { name: "photo", maxCount: 10 },
    { name: "photos", maxCount: 10 },
    { name: "upload", maxCount: 10 },
  ]);

  uploadHandler(req, res, (err: any) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        return res.status(400).json({
          success: false,
          message: `Upload error: ${err.message}`,
        });
      }
      return res.status(400).json({
        success: false,
        message: err.message || "Failed to upload file",
      });
    }
    next();
  });
};

const tempStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureTempUploadDir();
    cb(null, TEMP_UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || ".png";
    cb(null, `tmp-${crypto.randomUUID()}${ext}`);
  },
});

export const multerTempUpload = multer({
  storage: tempStorage,
  fileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB
    files: 10,
  },
});

// Middleware for private temporary session image uploads (stored outside public /uploads)
export const handleTempImageUploadMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const contentType = req.headers["content-type"] || "";
  if (contentType.includes("application/json")) {
    return next();
  }

  const uploadHandler = multerTempUpload.any();

  uploadHandler(req, res, (err: any) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        return res.status(400).json({
          success: false,
          message: `Upload error: ${err.message}`,
        });
      }
      return res.status(400).json({
        success: false,
        message: err.message || "Failed to upload image",
      });
    }
    next();
  });
};

const COMPLAINT_ALLOWED_MIMES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
];
const COMPLAINT_ALLOWED_EXTS = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
export const COMPLAINT_MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB per image
export const COMPLAINT_MAX_FILES = 5;

const complaintFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
) => {
  const ext = path.extname(file.originalname || "").toLowerCase();
  const validMime = COMPLAINT_ALLOWED_MIMES.includes((file.mimetype || "").toLowerCase());
  const validExt = !ext || COMPLAINT_ALLOWED_EXTS.includes(ext);

  if (validMime && validExt) {
    cb(null, true);
  } else {
    cb(
      new Error(
        `Invalid image type "${file.mimetype || ext}". Allowed formats: JPG, JPEG, PNG, WEBP, GIF.`,
      ),
    );
  }
};

export const multerComplaintUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: complaintFileFilter,
  limits: {
    fileSize: COMPLAINT_MAX_FILE_SIZE,
    files: COMPLAINT_MAX_FILES,
  },
});

export const handleComplaintImageUploadMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const contentType = req.headers["content-type"] || "";
  if (contentType.includes("application/json")) {
    return next();
  }

  const uploadHandler = multerComplaintUpload.any();

  uploadHandler(req, res, (err: any) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(400).json({
            success: false,
            message: "Each complaint image must be 5MB or smaller.",
          });
        }
        if (err.code === "LIMIT_FILE_COUNT") {
          return res.status(400).json({
            success: false,
            message: "You can upload a maximum of 5 images per complaint.",
          });
        }
        return res.status(400).json({
          success: false,
          message: `Upload error: ${err.message}`,
        });
      }
      return res.status(400).json({
        success: false,
        message: err.message || "Invalid complaint image upload.",
      });
    }

    const uploaded = Array.isArray(req.files) ? req.files : [];
    if (uploaded.length > COMPLAINT_MAX_FILES) {
      return res.status(400).json({
        success: false,
        message: "You can upload a maximum of 5 images per complaint.",
      });
    }

    next();
  });
};
