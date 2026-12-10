import { Router } from "express";
import {
  registerAdmin,
  loginAdmin,
  getAdminProfile,
  getAllAdmins,
} from "../controllers/adminController";
import { authenticateAdmin } from "../middlewares/authMiddleware";
import { getAllOffers } from "../controllers/offerController";
import {
  getAdminComplaints,
  getComplaintById,
  updateComplaintStatus,
} from "../controllers/complaintController";

const router = Router();

router.post("/register", registerAdmin);
router.post("/login", loginAdmin);

router.get("/me", authenticateAdmin, getAdminProfile);
router.get("/all", authenticateAdmin, getAllAdmins);
router.get("/offers", getAllOffers);
router.get("/complaints", authenticateAdmin, getAdminComplaints);
router.get("/complaints/:id", authenticateAdmin, getComplaintById);
router.patch("/complaints/:id/status", authenticateAdmin, updateComplaintStatus);
router.put("/complaints/:id/status", authenticateAdmin, updateComplaintStatus);

export default router;
