import { Router } from "express";
import {
  createOrder,
  getOrders,
  getOrderSummary,
  getOrderById,
  updateOrderStatus,
  cancelOrder,
  deleteOrder,
} from "../controllers/orderController";
import {
  createOrderChangeRequest,
  getOrderChangeRequestsByOrder,
} from "../controllers/orderChangeRequestController";
import {
  authenticateUser,
  optionalAuthenticateUser,
} from "../middlewares/authMiddleware";

const router = Router();

// Apply optionalAuthenticateUser so authenticated users have req.user populated
router.use(optionalAuthenticateUser);

// GET /api/v1/orders - Retrieve orders (includes summary) for user or admin
router.get("/", getOrders);

// GET /api/v1/orders/summary - Lightweight order stats (totalSpend, totalOrders, deliveredOrders)
router.get("/summary", getOrderSummary);

// POST /api/v1/orders - Create a new order (requires authenticated user)
router.post("/", authenticateUser, createOrder);

// GET /api/v1/orders/:id - Retrieve order details by ID or orderId
router.get("/:id", getOrderById);

// POST & GET /api/v1/orders/:id/change-requests - Post-order change requests (image, text, size, address, etc.)
router.post("/:id/change-requests", authenticateUser, createOrderChangeRequest);
router.get("/:id/change-requests", authenticateUser, getOrderChangeRequestsByOrder);

// PATCH & POST /api/v1/orders/:id/cancel - Cancel an order by _id or orderId
router.patch("/:id/cancel", cancelOrder);
router.post("/:id/cancel", cancelOrder);

// PATCH & PUT /api/v1/orders/:id - Update order status or payment status
router.patch("/:id", updateOrderStatus);
router.put("/:id", updateOrderStatus);

// DELETE /api/v1/orders/:id - Delete order
router.delete("/:id", deleteOrder);

export default router;
