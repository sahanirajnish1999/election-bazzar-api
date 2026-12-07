import { Router } from "express";
import {
  sendOtp,
  verifyOtp,
  getProfile,
  updateProfile,
  uploadProfileImage,
} from "../controllers/authController";
import { authenticateUser } from "../middlewares/authMiddleware";
import { handleUploadMiddleware } from "../middlewares/uploadMiddleware";
import ratingRoutes from "./ratingRoutes";

const router = Router();

// POST /api/v1/auth/send-otp - Sends an OTP via SMS/Email to user mobile
router.post("/send-otp", sendOtp);

// POST /api/v1/auth/verify-otp - Verifies OTP and returns JWT token + user profile
router.post("/verify-otp", verifyOtp);

// GET /api/v1/auth/profile & /api/v1/auth/me - Fetches authenticated user profile
router.get("/profile", authenticateUser, getProfile);
router.get("/me", authenticateUser, getProfile);

// PUT / POST /api/v1/auth/profile - Updates user profile details & address
router.put("/profile", authenticateUser, updateProfile);
router.post("/profile", authenticateUser, updateProfile);
router.put("/profile/address", authenticateUser, updateProfile);

// POST /api/v1/auth/profile/image - Uploads user avatar / profile image
router.post("/profile/image", authenticateUser, handleUploadMiddleware, uploadProfileImage);

// Token-scoped product ratings inside accounts (/api/v1/auth/ratings)
router.use("/ratings", ratingRoutes);

export default router;
