import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { Order } from "../models/Order.Schema";
import {
  OrderChangeRequest,
  ORDER_CHANGE_TYPES,
  ORDER_CHANGE_STATUSES,
  OrderChangeType,
  OrderChangeStatus,
} from "../models/OrderChangeRequest.Schema";
import { saveIfBase64, sanitizeImages } from "../utils/fileUpload";

const resolveParam = (raw: string | string[] | undefined): string =>
  (Array.isArray(raw) ? raw[0] : String(raw || "")).trim();

const generateChangeRequestId = (): string => {
  const timestamp = Date.now().toString().slice(-6);
  const randomNum = Math.floor(1000 + Math.random() * 9000);
  return `CHG-${timestamp}-${randomNum}`;
};

const findOrderByParam = async (idOrOrderId: string) => {
  if (!idOrOrderId) return null;
  if (mongoose.Types.ObjectId.isValid(idOrOrderId)) {
    const byId = await Order.findById(idOrOrderId);
    if (byId) return byId;
  }
  return await Order.findOne({ orderId: idOrOrderId });
};

const isAdminReq = (req: Request): boolean =>
  Boolean(req.admin || req.user?.role === "admin" || req.user?.role === "superadmin");

const normalizeNewImages = (rawImages: unknown): string[] => {
  const list = Array.isArray(rawImages)
    ? rawImages
    : typeof rawImages === "string" && rawImages.trim()
      ? [rawImages]
      : [];

  return list
    .filter((img): img is string => typeof img === "string" && img.trim().length > 0)
    .map((img) => saveIfBase64(img.trim(), "order-changes"))
    .filter((img): img is string => Boolean(img));
};

/**
 * POST /api/v1/orders/:id/change-requests
 * Customer (or admin) submits a post-order change request (image change, text, size, address, etc.).
 */
export const createOrderChangeRequest = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const orderParam = resolveParam(req.params.id);
    const order = await findOrderByParam(orderParam);

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Order not found",
      });
      return;
    }

    const admin = isAdminReq(req);
    const authUserId = req.user?.id ? String(req.user.id) : null;
    const isOwner = Boolean(authUserId && order.userId && String(order.userId) === authUserId);

    if (!admin && !isOwner) {
      res.status(403).json({
        success: false,
        message: "Access denied. You can only request changes for your own orders",
      });
      return;
    }

    if (order.orderStatus === "delivered" || order.orderStatus === "cancelled") {
      res.status(400).json({
        success: false,
        message: `Change requests cannot be submitted for ${order.orderStatus} orders`,
      });
      return;
    }

    const rawMessage = req.body.message ?? req.body.instructions ?? req.body.description ?? "";
    const message = typeof rawMessage === "string" ? rawMessage.trim() : "";
    if (!message) {
      res.status(400).json({
        success: false,
        message: "Change instructions (message) are required",
      });
      return;
    }

    const rawType = typeof req.body.changeType === "string" ? req.body.changeType.trim().toLowerCase() : "image_change";
    const changeType: OrderChangeType = (ORDER_CHANGE_TYPES as readonly string[]).includes(rawType)
      ? (rawType as OrderChangeType)
      : "other";

    const orderItemId =
      typeof req.body.orderItemId === "string" && req.body.orderItemId.trim()
        ? req.body.orderItemId.trim()
        : null;

    const imageInput = req.body.newImages ?? req.body.images ?? req.body.newImage ?? req.body.image;
    const newImages = normalizeNewImages(imageInput);

    const requestedChanges =
      req.body.requestedChanges && typeof req.body.requestedChanges === "object"
        ? sanitizeImages(req.body.requestedChanges, "order-changes")
        : {};

    const created = await OrderChangeRequest.create({
      requestId: generateChangeRequestId(),
      order: order._id,
      orderId: order.orderId,
      orderItemId,
      userId: order.userId || authUserId,
      customerName: order.shippingAddress?.fullName || order.shippingAddress?.name || null,
      customerEmail: order.shippingAddress?.email || req.user?.email || null,
      customerPhone: order.shippingAddress?.phone || null,
      changeType,
      message,
      newImages,
      requestedChanges,
      status: "pending",
    });

    res.status(201).json({
      success: true,
      message: "Order change request submitted successfully",
      data: created,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/orders/:id/change-requests
 * Returns all change requests for a specific order (customer owner or admin).
 */
export const getOrderChangeRequestsByOrder = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const orderParam = resolveParam(req.params.id);
    const order = await findOrderByParam(orderParam);

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Order not found",
      });
      return;
    }

    const admin = isAdminReq(req);
    const authUserId = req.user?.id ? String(req.user.id) : null;
    const isOwner = Boolean(authUserId && order.userId && String(order.userId) === authUserId);

    if (!admin && !isOwner) {
      res.status(403).json({
        success: false,
        message: "Access denied. You do not have permission to view change requests for this order",
      });
      return;
    }

    const requests = await OrderChangeRequest.find({ order: order._id })
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      count: requests.length,
      data: requests,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/order-change-requests
 * Admin lists all post-order change requests with optional filters.
 */
export const getAllOrderChangeRequestsAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { status, orderId, userId, changeType } = req.query;
    const query: Record<string, any> = {};

    if (typeof status === "string" && status.trim()) {
      query.status = status.trim();
    }
    if (typeof orderId === "string" && orderId.trim()) {
      query.orderId = orderId.trim();
    }
    if (typeof userId === "string" && userId.trim()) {
      query.userId = userId.trim();
    }
    if (typeof changeType === "string" && changeType.trim()) {
      query.changeType = changeType.trim();
    }

    const requests = await OrderChangeRequest.find(query)
      .populate("order", "orderId orderStatus totalAmount shippingAddress items createdAt")
      .populate("reviewedBy", "name email")
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      count: requests.length,
      data: requests,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/order-change-requests/:requestId
 * Admin fetches a single change request by MongoDB _id or requestId (CHG-...).
 */
export const getOrderChangeRequestByIdAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const param = resolveParam(req.params.requestId);
    const query = mongoose.Types.ObjectId.isValid(param)
      ? { _id: param }
      : { requestId: param };

    const changeRequest = await OrderChangeRequest.findOne(query)
      .populate("order", "orderId orderStatus totalAmount shippingAddress items paymentDetails createdAt")
      .populate("reviewedBy", "name email")
      .lean();

    if (!changeRequest) {
      res.status(404).json({
        success: false,
        message: "Order change request not found",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: changeRequest,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH / PUT /api/v1/admin/order-change-requests/:requestId
 * Admin updates change request status/adminNotes and optionally applies newImages/requestedChanges to the order.
 */
export const updateOrderChangeRequestAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const param = resolveParam(req.params.requestId);
    const query = mongoose.Types.ObjectId.isValid(param)
      ? { _id: param }
      : { requestId: param };

    const changeRequest = await OrderChangeRequest.findOne(query);
    if (!changeRequest) {
      res.status(404).json({
        success: false,
        message: "Order change request not found",
      });
      return;
    }

    const { status, adminNotes, applyToOrder } = req.body;

    if (status !== undefined) {
      if (!(ORDER_CHANGE_STATUSES as readonly string[]).includes(String(status))) {
        res.status(400).json({
          success: false,
          message: `Invalid status. Allowed values: ${ORDER_CHANGE_STATUSES.join(", ")}`,
        });
        return;
      }
      changeRequest.status = status as OrderChangeStatus;
    }

    if (typeof adminNotes === "string") {
      changeRequest.adminNotes = adminNotes.trim();
    }

    if (req.admin?._id) {
      changeRequest.reviewedBy = req.admin._id;
    }
    changeRequest.reviewedAt = new Date();

    if (applyToOrder === true) {
      const order = await Order.findById(changeRequest.order);
      if (order) {
        const targetItem = changeRequest.orderItemId
          ? order.items.find((it) => it._id && String(it._id) === changeRequest.orderItemId)
          : order.items[0];

        if (targetItem) {
          if (changeRequest.newImages.length > 0) {
            targetItem.image = changeRequest.newImages[0];
            targetItem.previewImage = changeRequest.newImages[0];
            targetItem.allImages = changeRequest.newImages;
          }
          if (changeRequest.requestedChanges && typeof changeRequest.requestedChanges === "object") {
            const { shippingAddress: newAddr, ...itemUpdates } = changeRequest.requestedChanges;
            Object.assign(targetItem, itemUpdates);
            if (newAddr && typeof newAddr === "object") {
              order.shippingAddress = { ...order.shippingAddress, ...newAddr };
            }
          }
        }
        await order.save();
      }
    }

    await changeRequest.save();

    res.status(200).json({
      success: true,
      message: "Order change request updated successfully",
      data: changeRequest,
    });
  } catch (error) {
    next(error);
  }
};
