import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { Admin } from "../models/Admin.Schema";
import { User } from "../models/User.Schema";
import { Order } from "../models/Order.Schema";
import { ProductRating } from "../models/ProductRating.Schema";
import { generateAdminToken } from "../utils/jwtHelper";

export const registerAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { name, email, password, role } = req.body;

    if (!name || typeof name !== "string" || !name.trim()) {
      res.status(400).json({
        success: false,
        message: "Admin name is required",
      });
      return;
    }

    if (!email || typeof email !== "string" || !email.trim()) {
      res.status(400).json({
        success: false,
        message: "Valid email is required",
      });
      return;
    }

    if (!password || typeof password !== "string" || password.length < 6) {
      res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters long",
      });
      return;
    }

    const normalizedEmail = email.toLowerCase().trim();

    const existingAdmin = await Admin.findOne({ email: normalizedEmail });
    if (existingAdmin) {
      res.status(409).json({
        success: false,
        message: "Admin with this email already exists",
      });
      return;
    }

    const isFirstAdmin = (await Admin.countDocuments()) === 0;
    const assignedRole = isFirstAdmin ? "superadmin" : role || "admin";

    const admin = await Admin.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: assignedRole,
    });

    const token = generateAdminToken({
      id: admin._id.toString(),
      role: admin.role,
      email: admin.email,
    });

    res.status(201).json({
      success: true,
      message: "Admin registered successfully",
      token,
      data: {
        _id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        status: admin.status,
        createdAt: admin.createdAt,
      },
    });
  } catch (error: any) {
    if (error.code === 11000) {
      res.status(409).json({
        success: false,
        message: "Admin with this email already exists",
      });
      return;
    }
    next(error);
  }
};

export const loginAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
      return;
    }

    const normalizedEmail = email.toLowerCase().trim();

    const admin = await Admin.findOne({ email: normalizedEmail }).select(
      "+password",
    );

    if (!admin) {
      res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
      return;
    }

    const isMatch = await admin.comparePassword(password);
    if (!isMatch) {
      res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
      return;
    }

    if (admin.status !== "active") {
      res.status(403).json({
        success: false,
        message: "Your admin account is inactive. Please contact support",
      });
      return;
    }

    const token = generateAdminToken({
      id: admin._id.toString(),
      role: admin.role,
      email: admin.email,
    });

    res.status(200).json({
      success: true,
      message: "Login successful",
      token,
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminProfile = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const admin = req.admin;

    if (!admin) {
      res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        _id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        status: admin.status,
        createdAt: admin.createdAt,
        updatedAt: admin.updatedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAllAdmins = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const admins = await Admin.find().sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: admins.length,
      data: admins,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/users
 * Returns all registered users with their full profile & address details.
 */
export const getAllUsers = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { search, isVerified, role } = req.query;
    const query: Record<string, any> = {};

    if (typeof isVerified === "string" && (isVerified === "true" || isVerified === "false")) {
      query.isVerified = isVerified === "true";
    }

    if (typeof role === "string" && role.trim()) {
      query.role = role.trim();
    }

    if (typeof search === "string" && search.trim()) {
      const regex = new RegExp(search.trim(), "i");
      query.$or = [
        { name: regex },
        { firstName: regex },
        { lastName: regex },
        { email: regex },
        { mobile: regex },
      ];
    }

    const users = await User.find(query).sort({ createdAt: -1 }).lean();

    const userIds = users.map((u) => u._id.toString());
    const lastOrders =
      userIds.length > 0
        ? await Order.aggregate([
            { $match: { userId: { $in: userIds } } },
            { $group: { _id: "$userId", lastOrderDate: { $max: "$createdAt" } } },
          ])
        : [];
    const lastOrderMap = new Map(
      lastOrders.map((o) => [String(o._id), o.lastOrderDate]),
    );

    const enrichedUsers = users.map((user) => ({
      ...user,
      lastOrderDate: lastOrderMap.get(user._id.toString()) || null,
    }));

    res.status(200).json({
      success: true,
      count: enrichedUsers.length,
      data: enrichedUsers,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/users/:id
 * Returns a single registered user's details by MongoDB _id.
 */
export const getUserById = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Valid User ID is required",
      });
      return;
    }

    const user = await User.findById(id).lean();
    if (!user) {
      res.status(404).json({
        success: false,
        message: "User not found",
      });
      return;
    }

    const lastOrder = await Order.findOne({ userId: user._id.toString() })
      .sort({ createdAt: -1 })
      .select("createdAt")
      .lean();

    res.status(200).json({
      success: true,
      data: {
        ...user,
        lastOrderDate: lastOrder?.createdAt || null,
      },
    });
  } catch (error) {
    next(error);
  }
};

const formatOrderPayment = (order: any) => ({
  _id: order._id,
  orderId: order.orderId,
  userId: order.userId || null,
  sessionId: order.sessionId || null,
  customer: {
    fullName: order.shippingAddress?.fullName || null,
    email: order.shippingAddress?.email || null,
    phone: order.shippingAddress?.phone || null,
  },
  paymentMethod: order.paymentDetails?.paymentMethod || "COD",
  paymentStatus: order.paymentDetails?.paymentStatus || "pending",
  transactionId: order.paymentDetails?.transactionId || null,
  paidAt: order.paymentDetails?.paidAt || null,
  amount: order.totalAmount,
  subtotal: order.subtotal,
  discount: order.discount || 0,
  shippingFee: order.shippingFee || 0,
  tax: order.tax || 0,
  couponCode: order.couponCode || null,
  orderStatus: order.orderStatus,
  createdAt: order.createdAt,
  updatedAt: order.updatedAt,
});

/**
 * GET /api/v1/admin/payments
 * Returns payment details across all orders with optional status/method/user filters.
 */
export const getAllPayments = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { paymentStatus, paymentMethod, userId, orderId } = req.query;
    const query: Record<string, any> = {};

    if (typeof paymentStatus === "string" && paymentStatus.trim()) {
      query["paymentDetails.paymentStatus"] = paymentStatus.trim();
    }
    if (typeof paymentMethod === "string" && paymentMethod.trim()) {
      query["paymentDetails.paymentMethod"] = new RegExp(`^${paymentMethod.trim()}$`, "i");
    }
    if (typeof userId === "string" && userId.trim()) {
      query.userId = userId.trim();
    }
    if (typeof orderId === "string" && orderId.trim()) {
      query.orderId = orderId.trim();
    }

    const orders = await Order.find(query).sort({ createdAt: -1 }).lean();
    const payments = orders.map(formatOrderPayment);

    const summary = payments.reduce(
      (acc, p) => {
        acc.totalAmount += Number(p.amount || 0);
        if (p.paymentStatus === "completed") acc.completedCount += 1;
        else if (p.paymentStatus === "pending") acc.pendingCount += 1;
        else if (p.paymentStatus === "failed") acc.failedCount += 1;
        else if (p.paymentStatus === "refunded") acc.refundedCount += 1;
        return acc;
      },
      {
        totalTransactions: payments.length,
        totalAmount: 0,
        completedCount: 0,
        pendingCount: 0,
        failedCount: 0,
        refundedCount: 0,
      },
    );

    res.status(200).json({
      success: true,
      count: payments.length,
      summary,
      data: payments,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/payments/:id
 * Returns payment details for a single order by MongoDB _id, orderId, or transactionId.
 */
export const getPaymentById = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;

    let order = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      order = await Order.findById(id).lean();
    }
    if (!order) {
      order = await Order.findOne({
        $or: [{ orderId: id }, { "paymentDetails.transactionId": id }],
      }).lean();
    }

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Payment record not found",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: formatOrderPayment(order),
    });
  } catch (error) {
    next(error);
  }
};

const attachCustomersToRatings = async (ratings: any[]) => {
  const userIds = Array.from(
    new Set(
      ratings
        .map((r) => (r.userId ? String(r.userId) : ""))
        .filter((id) => mongoose.Types.ObjectId.isValid(id)),
    ),
  );

  const users =
    userIds.length > 0
      ? await User.find({ _id: { $in: userIds } })
          .select("name firstName lastName email mobile profileImage")
          .lean()
      : [];

  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  return ratings.map((r) => ({
    ...r,
    customer: userMap.get(String(r.userId)) || null,
  }));
};

const buildRatingSummary = (ratings: any[]) => {
  const totalRatings = ratings.length;
  const averageRating =
    totalRatings > 0
      ? Math.round(
          (ratings.reduce((sum, r) => sum + Number(r.rating || 0), 0) / totalRatings) * 10,
        ) / 10
      : 0;
  return { totalRatings, averageRating };
};

/**
 * GET /api/v1/admin/ratings
 * Returns all product ratings (optionally filtered by customerId/userId, productId, categoryId, rating).
 */
export const getAllRatingsAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { customerId, userId, productId, categoryId, rating, minRating } = req.query;
    const query: Record<string, any> = {};

    const targetUser =
      (typeof customerId === "string" && customerId.trim()) ||
      (typeof userId === "string" && userId.trim()) ||
      "";
    if (targetUser) {
      query.userId = targetUser;
    }

    if (typeof productId === "string" && productId.trim()) {
      query.productId = productId.trim();
    }

    if (typeof categoryId === "string" && mongoose.Types.ObjectId.isValid(categoryId.trim())) {
      query.categoryId = categoryId.trim();
    }

    if (rating !== undefined && !isNaN(Number(rating))) {
      query.rating = Number(rating);
    } else if (minRating !== undefined && !isNaN(Number(minRating))) {
      query.rating = { $gte: Number(minRating) };
    }

    const ratings = await ProductRating.find(query)
      .populate("categoryId", "name slug image status")
      .populate("shapeId", "name slug image status")
      .sort({ updatedAt: -1 })
      .lean();

    const enrichedRatings = await attachCustomersToRatings(ratings);

    res.status(200).json({
      success: true,
      count: enrichedRatings.length,
      summary: buildRatingSummary(enrichedRatings),
      data: enrichedRatings,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/ratings/customer/:customerId
 * Returns all ratings submitted by a specific customer ID.
 */
export const getRatingsByCustomerIdAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const rawId = req.params.customerId;
    const customerId = (Array.isArray(rawId) ? rawId[0] : String(rawId || "")).trim();

    if (!customerId) {
      res.status(400).json({
        success: false,
        message: "Customer ID is required",
      });
      return;
    }

    const [ratings, customer] = await Promise.all([
      ProductRating.find({ userId: customerId })
        .populate("categoryId", "name slug image status")
        .populate("shapeId", "name slug image status")
        .sort({ updatedAt: -1 })
        .lean(),
      mongoose.Types.ObjectId.isValid(customerId)
        ? User.findById(customerId)
            .select("name firstName lastName email mobile profileImage")
            .lean()
        : Promise.resolve(null),
    ]);

    const enrichedRatings = ratings.map((r) => ({
      ...r,
      customer: customer || null,
    }));

    res.status(200).json({
      success: true,
      customerId,
      customer: customer || null,
      count: enrichedRatings.length,
      summary: buildRatingSummary(enrichedRatings),
      data: enrichedRatings,
    });
  } catch (error) {
    next(error);
  }
};
