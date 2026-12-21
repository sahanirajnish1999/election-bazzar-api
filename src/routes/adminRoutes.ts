import { Router } from "express";
import {
  registerAdmin,
  loginAdmin,
  getAdminProfile,
  getAllAdmins,
  getAllUsers,
  getUserById,
  getAllPayments,
  getPaymentById,
  getAllRatingsAdmin,
  getRatingsByCustomerIdAdmin,
} from "../controllers/adminController";
import {
  getOrders,
  getCancelledOrders,
  getOrderById,
  updateOrderStatus,
  cancelOrder,
} from "../controllers/orderController";
import { getAdminDashboard } from "../controllers/dashboardController";
import {
  getAllOrderChangeRequestsAdmin,
  getOrderChangeRequestByIdAdmin,
  updateOrderChangeRequestAdmin,
} from "../controllers/orderChangeRequestController";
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
router.get("/dashboard", authenticateAdmin, getAdminDashboard);
router.get("/all", authenticateAdmin, getAllAdmins);
router.get("/users", authenticateAdmin, getAllUsers);
router.get("/users/:id", authenticateAdmin, getUserById);
router.get("/orders", authenticateAdmin, getOrders);
router.get("/orders/cancelled", authenticateAdmin, getCancelledOrders);
router.get("/orders/:id", authenticateAdmin, getOrderById);
router.patch("/orders/:id", authenticateAdmin, updateOrderStatus);
router.put("/orders/:id", authenticateAdmin, updateOrderStatus);
router.patch("/orders/:id/status", authenticateAdmin, updateOrderStatus);
router.put("/orders/:id/status", authenticateAdmin, updateOrderStatus);
router.patch("/orders/:id/cancel", authenticateAdmin, cancelOrder);
router.post("/orders/:id/cancel", authenticateAdmin, cancelOrder);
router.get("/payments", authenticateAdmin, getAllPayments);
router.get("/payments/:id", authenticateAdmin, getPaymentById);
router.get("/ratings", authenticateAdmin, getAllRatingsAdmin);
router.get("/ratings/customer/:customerId", authenticateAdmin, getRatingsByCustomerIdAdmin);
router.get("/order-change-requests", authenticateAdmin, getAllOrderChangeRequestsAdmin);
router.get("/order-change-requests/:requestId", authenticateAdmin, getOrderChangeRequestByIdAdmin);
router.patch("/order-change-requests/:requestId", authenticateAdmin, updateOrderChangeRequestAdmin);
router.put("/order-change-requests/:requestId", authenticateAdmin, updateOrderChangeRequestAdmin);
router.get("/offers", getAllOffers);
router.get("/complaints", authenticateAdmin, getAdminComplaints);
router.get("/complaints/:id", authenticateAdmin, getComplaintById);
router.patch("/complaints/:id/status", authenticateAdmin, updateComplaintStatus);
router.put("/complaints/:id/status", authenticateAdmin, updateComplaintStatus);

export default router;
