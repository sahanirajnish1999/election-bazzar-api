import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { Order, IOrderItem } from "../models/Order.Schema";
import { Cart } from "../models/Cart.Schema";
import { User } from "../models/User.Schema";
import { saveIfBase64, sanitizeImages } from "../utils/fileUpload";
import { upsertUserAddress } from "../utils/addressHelper";
import {
  validateAndCalculateCoupon,
  recordCouponRedemption,
} from "../services/couponService";

// Generate unique order ID helper
const generateOrderId = (): string => {
  const timestamp = Date.now().toString().slice(-6);
  const randomNum = Math.floor(1000 + Math.random() * 9000);
  return `ORD-${timestamp}-${randomNum}`;
};

export const createOrder = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const {
      items: inputItems,
      shippingAddress: inputShippingAddress,
      address,
      name,
      fullName,
      email,
      phone,
      city,
      state,
      pincode,
      zipCode,
      country,
      paymentDetails: inputPaymentDetails,
      paymentMethod,
      paymentStatus,
      transactionId,
      subtotal: inputSubtotal,
      tax: inputTax,
      shippingFee: inputShippingFee,
      totalAmount: inputTotalAmount,
      totalPrice: inputTotalPrice,
      pricing,
      userId,
      sessionId,
      clearCartAfterOrder = true,
    } = req.body;

    const authenticatedUserId = req.user?.id || null;
    const queryUserId = authenticatedUserId || (userId || req.body.user?._id || null);
    const querySessionId = (
      (req.headers["x-session-id"] as string) ||
      (req.headers["session-id"] as string) ||
      sessionId
    )?.toString().trim() || null;

    let orderItems: IOrderItem[] = [];
    let cartToClear: any = null;

    // If explicit items array passed in body, use that
    if (Array.isArray(inputItems) && inputItems.length > 0) {
      orderItems = inputItems.map((item: any) => {
        const rawPrimaryImage = item.image || (Array.isArray(item.allImages) ? item.allImages[0] : null);
        const processedImage = rawPrimaryImage ? saveIfBase64(rawPrimaryImage, "orders") : null;
        const processedAllImages = Array.isArray(item.allImages)
          ? item.allImages.map((img: string) => saveIfBase64(img, "orders"))
          : processedImage ? [processedImage] : [];

        return {
          _id: new mongoose.Types.ObjectId(),
          itemName: item.itemName || item.name || "Custom Print Item",
          price: Number(item.price || 0),
          quantity: Math.max(1, Number(item.quantity || item.numberOfItem || 1)),
          dimensions: item.dimensions ? String(item.dimensions) : undefined,
          size: item.size ? String(item.size) : undefined,
          surface: item.surface ? String(item.surface) : undefined,
          finishing: item.finishing ? String(item.finishing) : undefined,
          frame: item.frame || item.frameFinish ? String(item.frame || item.frameFinish) : undefined,
          frameFinish: item.frameFinish || item.frame ? String(item.frameFinish || item.frame) : undefined,
          wrapStyle: item.wrapStyle ? String(item.wrapStyle) : undefined,
          color: item.color ? String(item.color) : undefined,
          borderWidth: item.borderWidth ? String(item.borderWidth) : undefined,
          chooseFormat: item.chooseFormat ? String(item.chooseFormat) : undefined,
          shape: item.shape ? String(item.shape) : undefined,
          mattingStyle: item.mattingStyle ? String(item.mattingStyle) : undefined,
          hardware: item.hardware || item.hangingHardware ? String(item.hardware || item.hangingHardware) : undefined,
          hangingHardware: item.hangingHardware || item.hardware ? String(item.hangingHardware || item.hardware) : undefined,
          backingMaterial: item.backingMaterial || item.displayOption ? String(item.backingMaterial || item.displayOption) : undefined,
          displayOption: item.displayOption || item.backingMaterial ? String(item.displayOption || item.backingMaterial) : undefined,
          photoFilter: item.photoFilter || item.colorFinish ? String(item.photoFilter || item.colorFinish) : undefined,
          lamination: item.lamination ? String(item.lamination) : undefined,
          retouchServices: item.retouchServices ? String(item.retouchServices) : undefined,
          majorRetouchNotes: item.majorRetouchNotes ? String(item.majorRetouchNotes) : undefined,
          isProofRequested: item.isProofRequested !== undefined ? Boolean(item.isProofRequested) : false,
          image: processedImage,
          previewImage: item.previewImage ? saveIfBase64(item.previewImage, "orders") : processedImage,
          allImages: processedAllImages,
          textLayers: Array.isArray(item.textLayers) ? item.textLayers : (Array.isArray(item.state?.textLayers) ? item.state.textLayers : []),
          clipartLayers: Array.isArray(item.clipartLayers) ? item.clipartLayers : (Array.isArray(item.state?.clipartLayers) ? item.state.clipartLayers : []),
          designState: item.designState ? sanitizeImages(item.designState, "orders") : (item.state ? sanitizeImages(item.state, "orders") : {}),
          state: item.state ? sanitizeImages(item.state, "orders") : (item.designState ? sanitizeImages(item.designState, "orders") : {}),
          specifications: item.specifications ? sanitizeImages(item.specifications, "orders") : {},
        };
      });
    } else {
      // Fetch items from user's active cart
      const cartQuery: Record<string, any> = {};
      if (queryUserId) cartQuery.userId = queryUserId;
      else if (querySessionId) cartQuery.sessionId = querySessionId;

      if (Object.keys(cartQuery).length > 0) {
        cartToClear = await Cart.findOne(cartQuery);
      }

      if (!cartToClear || !cartToClear.items || cartToClear.items.length === 0) {
        res.status(400).json({
          success: false,
          message: "Order cannot be created: No items provided and your cart is empty",
        });
        return;
      }

      orderItems = cartToClear.items.map((item: any) => ({
        _id: new mongoose.Types.ObjectId(),
        itemName: item.itemName,
        price: item.price,
        quantity: item.quantity,
        dimensions: item.dimensions,
        size: item.size,
        surface: item.surface,
        finishing: item.finishing,
        wrapStyle: item.wrapStyle,
        color: item.color,
        borderWidth: item.borderWidth,
        chooseFormat: item.chooseFormat,
        shape: item.shape,
        mattingStyle: item.mattingStyle,
        image: item.image,
        allImages: item.allImages,
        designState: item.designState,
        specifications: item.specifications,
      }));
    }

    if (orderItems.length === 0) {
      res.status(400).json({
        success: false,
        message: "Order cannot be created: No items provided and cart is empty",
      });
      return;
    }

    // Construct shipping address
    const shippingAddress = {
      fullName:
        inputShippingAddress?.fullName ||
        inputShippingAddress?.name ||
        fullName ||
        name ||
        "Customer",
      name:
        inputShippingAddress?.name ||
        inputShippingAddress?.fullName ||
        name ||
        fullName ||
        "Customer",
      email: inputShippingAddress?.email || email || "",
      phone: inputShippingAddress?.phone || phone || "",
      address:
        inputShippingAddress?.streetAddress ||
        inputShippingAddress?.address ||
        inputShippingAddress?.street ||
        address ||
        "",
      street:
        inputShippingAddress?.streetAddress ||
        inputShippingAddress?.street ||
        inputShippingAddress?.address ||
        address ||
        "",
      locality: inputShippingAddress?.locality || req.body.locality || "",
      city: inputShippingAddress?.city || city || "",
      state: inputShippingAddress?.state || state || "",
      pincode: inputShippingAddress?.pincode || inputShippingAddress?.zipCode || pincode || zipCode || "",
      zipCode: inputShippingAddress?.zipCode || inputShippingAddress?.pincode || zipCode || pincode || "",
      country: inputShippingAddress?.country || country || "India",
    };

    // Construct payment details
    const paymentDetails = {
      paymentMethod:
        inputPaymentDetails?.paymentMethod || paymentMethod || "COD",
      paymentStatus:
        inputPaymentDetails?.paymentStatus || paymentStatus || "pending",
      transactionId:
        inputPaymentDetails?.transactionId || transactionId || undefined,
      paidAt:
        inputPaymentDetails?.paymentStatus === "completed" || paymentStatus === "completed"
          ? new Date()
          : undefined,
    };

    // Calculate subtotal, taxes, shipping, discount, and total
    const computedSubtotal = orderItems.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );
    const subtotal =
      pricing?.subtotal !== undefined
        ? Number(pricing.subtotal)
        : inputSubtotal !== undefined
          ? Number(inputSubtotal)
          : computedSubtotal;

    // Coupon validation & discount calculation
    const rawCouponCode =
      req.body.couponCode ||
      pricing?.couponCode ||
      req.body.code ||
      null;

    let discount = pricing?.discount !== undefined ? Number(pricing.discount) : 0;
    let appliedCouponCode: string | null = null;
    let appliedCouponId: mongoose.Types.ObjectId | null = null;

    if (rawCouponCode && typeof rawCouponCode === "string" && rawCouponCode.trim()) {
      const validation = await validateAndCalculateCoupon(rawCouponCode, subtotal);
      if (!validation.isValid) {
        res.status(400).json({
          success: false,
          message: `Cannot place order: ${validation.message}`,
        });
        return;
      }
      discount = validation.discountAmount;
      appliedCouponCode = validation.coupon?.code || rawCouponCode.trim().toUpperCase();
      if (validation.coupon?._id) {
        appliedCouponId = new mongoose.Types.ObjectId(validation.coupon._id);
      }
    }

    const tax =
      pricing?.taxes !== undefined
        ? Number(pricing.taxes)
        : inputTax !== undefined
          ? Number(inputTax)
          : 0;

    const shippingFee =
      pricing?.shipping !== undefined
        ? Number(pricing.shipping)
        : inputShippingFee !== undefined
          ? Number(inputShippingFee)
          : 0;

    const totalAmount =
      pricing?.total !== undefined && !rawCouponCode
        ? Number(pricing.total)
        : inputTotalAmount !== undefined && !rawCouponCode
          ? Number(inputTotalAmount)
          : inputTotalPrice !== undefined && !rawCouponCode
            ? Number(inputTotalPrice)
            : Math.max(0, Number((subtotal - discount + tax + shippingFee).toFixed(2)));

    const orderId = generateOrderId();

    const order = new Order({
      orderId,
      userId: queryUserId || undefined,
      sessionId: querySessionId || undefined,
      items: orderItems,
      shippingAddress,
      paymentDetails,
      subtotal,
      discount,
      couponCode: appliedCouponCode,
      couponId: appliedCouponId,
      tax,
      shippingFee,
      totalAmount,
      orderStatus: "pending",
    });

    await order.save();

    // Sync shippingAddress to the authenticated user's profile addresses
    if (queryUserId && mongoose.Types.ObjectId.isValid(String(queryUserId))) {
      try {
        const userDoc = await User.findById(queryUserId);
        if (userDoc) {
          const modified = upsertUserAddress(userDoc, shippingAddress, {
            setDefault: userDoc.addresses.length === 0,
          });
          if (modified) {
            await userDoc.save();
          }
        }
      } catch (addrSyncErr: any) {
        console.error("Failed to sync shipping address to user profile:", addrSyncErr.message);
      }
    }

    // Increment coupon and offer usage count if a coupon was used
    if (appliedCouponCode) {
      try {
        await recordCouponRedemption(appliedCouponCode);
      } catch (redemptionErr: any) {
        console.error("Failed to record coupon redemption:", redemptionErr.message);
      }
    }

    // Clear cart if requested and cart exists
    if (clearCartAfterOrder) {
      if (!cartToClear && (queryUserId || querySessionId)) {
        const query: Record<string, any> = {};
        if (queryUserId) query.userId = queryUserId;
        else if (querySessionId) query.sessionId = querySessionId;
        cartToClear = await Cart.findOne(query);
      }

      if (cartToClear) {
        cartToClear.items = [] as any;
        await cartToClear.save();
      }
    }

    res.status(201).json({
      success: true,
      message: "Order placed successfully",
      data: {
        _id: order._id,
        orderNumber: order.orderId,
        orderId: order.orderId,
        status: "Confirmed",
        orderStatus: order.orderStatus,
        total: order.totalAmount,
        totalAmount: order.totalAmount,
        subtotal: order.subtotal,
        pricing: {
          subtotal: order.subtotal,
          discount: order.discount !== undefined ? order.discount : discount,
          shipping: order.shippingFee,
          taxes: order.tax,
          total: order.totalAmount,
          couponCode: order.couponCode || pricing?.couponCode || null,
        },
        items: order.items,
        shippingAddress: order.shippingAddress,
        paymentDetails: order.paymentDetails,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

const computeOrderSummary = async (scopeFilter: Record<string, any>) => {
  const [agg] = await Order.aggregate([
    { $match: scopeFilter },
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        deliveredOrders: {
          $sum: { $cond: [{ $eq: ["$orderStatus", "delivered"] }, 1, 0] },
        },
        cancelledOrders: {
          $sum: { $cond: [{ $eq: ["$orderStatus", "cancelled"] }, 1, 0] },
        },
        totalSpend: {
          $sum: {
            $cond: [{ $ne: ["$orderStatus", "cancelled"] }, "$totalAmount", 0],
          },
        },
      },
    },
  ]);

  const totalOrders = agg?.totalOrders || 0;
  const deliveredOrders = agg?.deliveredOrders || 0;
  const cancelledOrders = agg?.cancelledOrders || 0;

  return {
    totalSpend: Number((agg?.totalSpend || 0).toFixed(2)),
    totalOrders,
    deliveredOrders,
    cancelledOrders,
    activeOrders: Math.max(0, totalOrders - deliveredOrders - cancelledOrders),
  };
};

const formatOrderSummary = (order: any) => {
  const obj = order.toObject ? order.toObject() : { ...order };
  return {
    ...obj,
    orderNumber: obj.orderId,
    status: obj.orderStatus === "pending" ? "Confirmed" : obj.orderStatus,
    pricing: {
      total: obj.totalAmount,
      subtotal: obj.subtotal,
      shipping: obj.shippingFee,
      taxes: obj.tax,
    },
    total: obj.totalAmount,
  };
};

export const getOrders = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const isAdmin = Boolean(
      req.admin ||
      req.user?.role === "admin" ||
      req.user?.role === "superadmin"
    );

    const authenticatedUserId = req.user?.id || null;
    const sessionId = (
      (req.headers["x-session-id"] as string) ||
      (req.headers["session-id"] as string) ||
      req.query.sessionId
    )?.toString().trim() || null;

    const status = req.query.status as string;

    const query: Record<string, any> = {};

    if (isAdmin) {
      // Admin can view all orders, or filter by userId / sessionId
      if (req.query.userId) query.userId = req.query.userId;
      else if (sessionId) query.sessionId = sessionId;
    } else if (authenticatedUserId) {
      // Authenticated user: strictly view their own orders!
      query.userId = authenticatedUserId;
    } else if (sessionId) {
      // Guest user: strictly view orders for this session!
      query.sessionId = sessionId;
    } else {
      res.status(200).json({
        success: true,
        count: 0,
        summary: {
          totalSpend: 0,
          totalOrders: 0,
          deliveredOrders: 0,
          cancelledOrders: 0,
          activeOrders: 0,
        },
        data: [],
      });
      return;
    }

    const scopeFilter = { ...query };

    if (status) {
      query.orderStatus = status;
    }

    const [orders, summary] = await Promise.all([
      Order.find(query).sort({ createdAt: -1 }),
      computeOrderSummary(scopeFilter),
    ]);

    const formattedOrders = orders.map(formatOrderSummary);

    res.status(200).json({
      success: true,
      count: formattedOrders.length,
      summary,
      data: formattedOrders,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/orders/summary
 * Returns lightweight order KPIs (totalSpend, totalOrders, deliveredOrders) for the user/session
 */
export const getOrderSummary = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const isAdmin = Boolean(
      req.admin ||
      req.user?.role === "admin" ||
      req.user?.role === "superadmin"
    );
    const authenticatedUserId = req.user?.id || null;
    const sessionId = (
      (req.headers["x-session-id"] as string) ||
      (req.headers["session-id"] as string) ||
      req.query.sessionId
    )?.toString().trim() || null;

    const scopeFilter: Record<string, any> = {};
    if (isAdmin) {
      if (req.query.userId) scopeFilter.userId = req.query.userId;
      else if (sessionId) scopeFilter.sessionId = sessionId;
    } else if (authenticatedUserId) {
      scopeFilter.userId = authenticatedUserId;
    } else if (sessionId) {
      scopeFilter.sessionId = sessionId;
    } else {
      res.status(200).json({
        success: true,
        data: {
          totalSpend: 0,
          totalOrders: 0,
          deliveredOrders: 0,
          cancelledOrders: 0,
          activeOrders: 0,
        },
      });
      return;
    }

    const summary = await computeOrderSummary(scopeFilter);

    res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/orders/cancelled
 * Admin endpoint to retrieve all cancelled orders
 */
export const getCancelledOrders = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const query: Record<string, any> = { orderStatus: "cancelled" };
    if (typeof req.query.userId === "string" && req.query.userId.trim()) {
      query.userId = req.query.userId.trim();
    }

    const orders = await Order.find(query).sort({
      cancelledAt: -1,
      updatedAt: -1,
      createdAt: -1,
    });

    const formattedOrders = orders.map(formatOrderSummary);

    res.status(200).json({
      success: true,
      count: formattedOrders.length,
      data: formattedOrders,
    });
  } catch (error) {
    next(error);
  }
};

export const getOrderById = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;

    let order = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      order = await Order.findById(id);
    }
    if (!order) {
      order = await Order.findOne({ orderId: id });
    }

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Order not found",
      });
      return;
    }

    const isAdmin = Boolean(
      req.admin ||
      req.user?.role === "admin" ||
      req.user?.role === "superadmin"
    );
    const authenticatedUserId = req.user?.id || null;
    const sessionId = (
      (req.headers["x-session-id"] as string) ||
      (req.headers["session-id"] as string) ||
      req.query.sessionId
    )?.toString().trim() || null;

    const isOwner = Boolean(authenticatedUserId && order.userId && order.userId === authenticatedUserId);
    const isSessionOwner = Boolean(!order.userId && order.sessionId && sessionId && order.sessionId === sessionId);

    if (!isAdmin && !isOwner && !isSessionOwner) {
      res.status(403).json({
        success: false,
        message: "Access denied. You do not have permission to view this order",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: formatOrderSummary(order),
    });
  } catch (error) {
    next(error);
  }
};

const VALID_ORDER_STATUSES = [
  "pending",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
] as const;

const normalizeOrderStatusInput = (raw: unknown): (typeof VALID_ORDER_STATUSES)[number] | null => {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === "confirmed") return "pending";
  if (cleaned === "dispatched") return "shipped";
  if ((VALID_ORDER_STATUSES as readonly string[]).includes(cleaned)) {
    return cleaned as (typeof VALID_ORDER_STATUSES)[number];
  }
  return null;
};

export const updateOrderStatus = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;
    const { orderStatus, status, paymentStatus, transactionId } = req.body || {};
    const rawStatus = orderStatus ?? status;
    const normalizedStatus = rawStatus !== undefined ? normalizeOrderStatusInput(rawStatus) : undefined;

    if (rawStatus !== undefined && !normalizedStatus) {
      res.status(400).json({
        success: false,
        message: `Invalid orderStatus. Allowed values: ${VALID_ORDER_STATUSES.join(", ")}`,
      });
      return;
    }

    let order = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      order = await Order.findById(id);
    }
    if (!order) {
      order = await Order.findOne({ orderId: id });
    }

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Order not found",
      });
      return;
    }

    const isAdmin = Boolean(
      req.admin ||
      req.user?.role === "admin" ||
      req.user?.role === "superadmin"
    );
    const authenticatedUserId = req.user?.id || null;
    const isOwner = Boolean(authenticatedUserId && order.userId && order.userId === authenticatedUserId);

    if (!isAdmin && !isOwner) {
      res.status(403).json({
        success: false,
        message: "Access denied. You do not have permission to update this order",
      });
      return;
    }

    if (!isAdmin && normalizedStatus && normalizedStatus !== "cancelled") {
      res.status(403).json({
        success: false,
        message: "Only administrators can update order fulfillment status",
      });
      return;
    }

    if (normalizedStatus) {
      order.orderStatus = normalizedStatus;
      if (normalizedStatus === "cancelled") {
        if (!order.cancelledAt) order.cancelledAt = new Date();
        if (!order.cancelledBy) order.cancelledBy = isAdmin ? "admin" : "user";
        const reason = req.body?.reason ?? req.body?.cancellationReason;
        if (typeof reason === "string" && reason.trim()) {
          order.cancellationReason = reason.trim();
        }
      }
    }
    if (paymentStatus) {
      order.paymentDetails.paymentStatus = paymentStatus;
      if (paymentStatus === "completed" && !order.paymentDetails.paidAt) {
        order.paymentDetails.paidAt = new Date();
      }
    }
    if (transactionId) {
      order.paymentDetails.transactionId = transactionId;
    }

    await order.save();

    res.status(200).json({
      success: true,
      message: "Order updated successfully",
      data: formatOrderSummary(order),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH / POST /api/v1/orders/:id/cancel
 * Cancels an order by MongoDB _id or orderId, enforcing ownership/admin permissions
 */
export const cancelOrder = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;

    let order = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      order = await Order.findById(id);
    }
    if (!order) {
      order = await Order.findOne({ orderId: id });
    }

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Order not found",
      });
      return;
    }

    const isAdmin = Boolean(
      req.admin ||
      req.user?.role === "admin" ||
      req.user?.role === "superadmin"
    );
    const authenticatedUserId = req.user?.id || null;
    const sessionId = (
      (req.headers["x-session-id"] as string) ||
      (req.headers["session-id"] as string) ||
      req.query.sessionId
    )?.toString().trim() || null;

    const isOwner = Boolean(
      authenticatedUserId && order.userId && order.userId === authenticatedUserId
    );
    const isSessionOwner = Boolean(
      !order.userId && order.sessionId && sessionId && order.sessionId === sessionId
    );

    if (!isAdmin && !isOwner && !isSessionOwner) {
      res.status(403).json({
        success: false,
        message: "Access denied. You do not have permission to cancel this order",
      });
      return;
    }

    if (order.orderStatus === "cancelled") {
      res.status(400).json({
        success: false,
        message: "Order is already cancelled",
      });
      return;
    }

    const cancellableStatuses = new Set(["pending", "processing"]);
    if (!cancellableStatuses.has(order.orderStatus)) {
      res.status(400).json({
        success: false,
        message: `Order cannot be cancelled after it has been dispatched (current status: ${order.orderStatus})`,
      });
      return;
    }

    const rawReason = req.body?.reason ?? req.body?.cancellationReason;
    const reason = typeof rawReason === "string" ? rawReason.trim() : "";

    order.orderStatus = "cancelled";
    order.cancelledAt = new Date();
    order.cancelledBy = isAdmin ? "admin" : "user";
    if (reason) {
      order.cancellationReason = reason;
    }

    await order.save();

    res.status(200).json({
      success: true,
      message: "Order cancelled successfully",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteOrder = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;

    let order = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      order = await Order.findById(id);
    }
    if (!order) {
      order = await Order.findOne({ orderId: id });
    }

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Order not found",
      });
      return;
    }

    const isAdmin = Boolean(
      req.admin ||
      req.user?.role === "admin" ||
      req.user?.role === "superadmin"
    );
    const authenticatedUserId = req.user?.id || null;
    const isOwner = Boolean(authenticatedUserId && order.userId && order.userId === authenticatedUserId);

    if (!isAdmin && (!isOwner || (order.orderStatus !== "pending" && order.orderStatus !== "cancelled"))) {
      res.status(403).json({
        success: false,
        message: "Access denied. Only administrators can delete active orders",
      });
      return;
    }

    await Order.deleteOne({ _id: order._id });

    res.status(200).json({
      success: true,
      message: "Order deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};
