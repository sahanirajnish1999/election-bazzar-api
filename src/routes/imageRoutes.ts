import express, { Router } from "express";
import {
  uploadImage,
  getAllImages,
  getImageByName,
  serveTempImageFile,
  deleteImageByName,
  bulkDeleteImages,
  cleanupSessionImages,
  claimSessionImages,
} from "../controllers/imageController";
import { optionalAuthenticateUser } from "../middlewares/authMiddleware";
import { handleTempImageUploadMiddleware } from "../middlewares/uploadMiddleware";

const router = Router();
const textPlainParser = express.text({ type: "text/plain", limit: "1mb" });

// Attach optional user auth on all image routes while keeping session-cookie primary
router.use(optionalAuthenticateUser);

// POST /api/v1/images/upload (Supports multipart/form-data & base64 JSON)
router.post("/upload", handleTempImageUploadMiddleware, uploadImage);
router.post("/upload-multiple", handleTempImageUploadMiddleware, uploadImage);

// POST /api/v1/images
router.post("/", handleTempImageUploadMiddleware, uploadImage);

// GET /api/v1/images (List temporary images belonging ONLY to current browser session)
router.get("/", getAllImages);

// Session-based deletion & keepalive cleanup endpoints
router.post("/bulk-delete", textPlainParser, bulkDeleteImages);
router.post("/cleanup", textPlainParser, cleanupSessionImages);
router.delete("/session", cleanupSessionImages);
router.delete("/", cleanupSessionImages);

// Claim session images for logged-in user
router.post("/claim", claimSessionImages);

// Private image binary stream (only accessible by uploading browser session)
router.get("/:imageId/file", serveTempImageFile);
router.get("/:imageId/preview", serveTempImageFile);
router.get("/:imageId/raw", serveTempImageFile);

// GET /api/v1/images/:imageId (Metadata or raw stream if Accept: image/*)
router.get("/:imageId", getImageByName);

// DELETE /api/v1/images/:imageId (Delete single temporary image)
router.delete("/:imageId", deleteImageByName);

export default router;
