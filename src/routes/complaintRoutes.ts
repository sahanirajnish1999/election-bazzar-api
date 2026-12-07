import { Router } from "express";
import {
  submitComplaint,
  getCustomerComplaints,
  getAdminComplaints,
  getComplaintById,
  updateComplaintStatus,
} from "../controllers/complaintController";
import {
  authenticateAdmin,
  authenticateUser,
  optionalAuthenticateUser,
} from "../middlewares/authMiddleware";
import { handleComplaintImageUploadMiddleware } from "../middlewares/uploadMiddleware";

const router = Router();

// Customer: Submit a complaint with up to 5 images (multipart/form-data -> S3)
router.post("/", authenticateUser, handleComplaintImageUploadMiddleware, submitComplaint);

// Customer: Fetch logged-in customer's complaints
router.get("/my", authenticateUser, getCustomerComplaints);
router.get("/customer", authenticateUser, getCustomerComplaints);

// Admin: Fetch all complaints
router.get("/admin", authenticateAdmin, getAdminComplaints);
router.get("/admin/all", authenticateAdmin, getAdminComplaints);

// Smart root GET: Admin gets all complaints, authenticated customer gets own complaints
router.get("/", optionalAuthenticateUser, (req, res, next) => {
  if (req.admin) {
    return getAdminComplaints(req, res, next);
  }
  if (req.user) {
    return getCustomerComplaints(req, res, next);
  }
  res.status(401).json({
    success: false,
    message: "Authentication required.",
  });
});

// Customer owner or Admin: Fetch complaint details
router.get("/:id", optionalAuthenticateUser, getComplaintById);

// Admin: Update complaint status and admin remarks
router.patch("/:id/status", authenticateAdmin, updateComplaintStatus);
router.put("/:id/status", authenticateAdmin, updateComplaintStatus);

export default router;
