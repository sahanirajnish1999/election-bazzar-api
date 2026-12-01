import { Router } from "express";
import {
  createOffer,
  getAllOffers,
  getActiveOffers,
  getOfferById,
  updateOffer,
  deleteOffer,
  generateCouponCodeEndpoint,
  validateCoupon,
} from "../controllers/offerController";
import { authenticateAdmin } from "../middlewares/authMiddleware";
import { handleUploadMiddleware } from "../middlewares/uploadMiddleware";

const router = Router();

// Public & Buyer facing routes
router.get("/active", getActiveOffers);
router.post("/validate-coupon", validateCoupon);
router.post("/apply-coupon", validateCoupon);
router.get("/generate-code", generateCouponCodeEndpoint);

// Read Offers (public / authenticated)
router.get("/", getAllOffers);
router.get("/:id", getOfferById);

// Admin Offer Management CRUD
router.post("/", authenticateAdmin, handleUploadMiddleware, createOffer);
router.put("/:id", authenticateAdmin, handleUploadMiddleware, updateOffer);
router.patch("/:id", authenticateAdmin, handleUploadMiddleware, updateOffer);
router.delete("/:id", authenticateAdmin, deleteOffer);

export default router;
