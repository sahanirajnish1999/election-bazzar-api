import { Request, Response, NextFunction } from "express";
import { Order } from "../models/Order.Schema";
import { User } from "../models/User.Schema";
import { Category } from "../models/Category.Schema";
import { Offer } from "../models/Offer.Schema";
import { Complaint, COMPLAINT_STATUSES } from "../models/Complaint.Schema";

const ORDER_STATUSES = [
  "pending",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
] as const;

const PAYMENT_STATUSES = ["completed", "pending", "failed", "refunded"] as const;

const computeOfferStatus = (
  offer: { isActive?: boolean; startDate: Date; expiryDate: Date },
  now: Date,
): "upcoming" | "active" | "expired" | "disabled" => {
  if (!offer.isActive) return "disabled";
  if (new Date(offer.expiryDate) <= now) return "expired";
  if (new Date(offer.startDate) > now) return "upcoming";
  return "active";
};

const parseBoundedInt = (
  raw: unknown,
  fallback: number,
  min: number,
  max: number,
): number => {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(num)));
};

const buildDateRangeDays = (days: number, now: Date): string[] => {
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - i);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
};

const buildMonthRange = (months: number, now: Date): Array<{ key: string; label: string }> => {
  const list: Array<{ key: string; label: string }> = [];
  const monthNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const year = d.getUTCFullYear();
    const monthIdx = d.getUTCMonth();
    const key = `${year}-${String(monthIdx + 1).padStart(2, "0")}`;
    list.push({ key, label: `${monthNames[monthIdx]} ${year}` });
  }
  return list;
};

/**
 * GET /api/v1/admin/dashboard
 * Returns summary KPIs, chart datasets (pie/bar/trend graphs), and top N (default 5)
 * recent orders, users, payments, categories, festival offers, and product complaints.
 */
export const getAdminDashboard = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const limit = parseBoundedInt(req.query.limit, 5, 1, 25);
    const days = parseBoundedInt(req.query.days, 14, 7, 90);
    const months = parseBoundedInt(req.query.months, 6, 3, 12);

    const now = new Date();
    const dailyStart = new Date(now);
    dailyStart.setUTCHours(0, 0, 0, 0);
    dailyStart.setUTCDate(dailyStart.getUTCDate() - (days - 1));

    const monthlyStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1),
    );

    const [
      totalOrders,
      totalUsers,
      totalCategories,
      activeCategories,
      totalOffers,
      activeOffers,
      totalComplaints,
      openComplaints,
      orderStatusAgg,
      paymentStatusAgg,
      paymentMethodAgg,
      complaintStatusAgg,
      complaintReasonAgg,
      categoryStatusAgg,
      dailyOrdersAgg,
      monthlyOrdersAgg,
      monthlyUsersAgg,
      recentOrdersRaw,
      recentUsersRaw,
      recentCategoriesRaw,
      recentOffersRaw,
      recentComplaintsRaw,
    ] = await Promise.all([
      Order.countDocuments(),
      User.countDocuments({ role: "user" }),
      Category.countDocuments(),
      Category.countDocuments({ status: "active" }),
      Offer.countDocuments(),
      Offer.countDocuments({
        isActive: true,
        startDate: { $lte: now },
        expiryDate: { $gt: now },
      }),
      Complaint.countDocuments(),
      Complaint.countDocuments({ status: { $in: ["Pending", "Under Review"] } }),

      // Pie: Order status breakdown
      Order.aggregate([
        {
          $group: {
            _id: "$orderStatus",
            count: { $sum: 1 },
            amount: { $sum: "$totalAmount" },
          },
        },
      ]),

      // Pie: Payment status breakdown
      Order.aggregate([
        {
          $group: {
            _id: { $ifNull: ["$paymentDetails.paymentStatus", "pending"] },
            count: { $sum: 1 },
            amount: { $sum: "$totalAmount" },
          },
        },
      ]),

      // Pie: Payment method breakdown
      Order.aggregate([
        {
          $group: {
            _id: { $ifNull: ["$paymentDetails.paymentMethod", "COD"] },
            count: { $sum: 1 },
            amount: { $sum: "$totalAmount" },
          },
        },
        { $sort: { count: -1 } },
      ]),

      // Pie: Complaint status breakdown
      Complaint.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),

      // Bar: Complaint reason breakdown
      Complaint.aggregate([
        {
          $group: {
            _id: "$reason",
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
      ]),

      // Pie: Category status breakdown
      Category.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),

      // Line/Bar: Daily orders & revenue trend
      Order.aggregate([
        { $match: { createdAt: { $gte: dailyStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            orders: { $sum: 1 },
            revenue: {
              $sum: {
                $cond: [{ $ne: ["$orderStatus", "cancelled"] }, "$totalAmount", 0],
              },
            },
            cancelled: {
              $sum: {
                $cond: [{ $eq: ["$orderStatus", "cancelled"] }, 1, 0],
              },
            },
          },
        },
      ]),

      // Line/Bar: Monthly orders & revenue trend
      Order.aggregate([
        { $match: { createdAt: { $gte: monthlyStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            orders: { $sum: 1 },
            revenue: {
              $sum: {
                $cond: [{ $ne: ["$orderStatus", "cancelled"] }, "$totalAmount", 0],
              },
            },
          },
        },
      ]),

      // Line/Bar: Monthly user signups trend
      User.aggregate([
        { $match: { role: "user", createdAt: { $gte: monthlyStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            users: { $sum: 1 },
          },
        },
      ]),

      // Recent orders (also reused for recent payments)
      Order.find().sort({ createdAt: -1 }).limit(limit).lean(),

      // Recent users
      User.find({ role: "user" })
        .select("name email mobile profileImage isVerified createdAt")
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),

      // Recent categories
      Category.find()
        .select("name slug status image createdAt")
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),

      // Recent festival offers
      Offer.find()
        .select(
          "festivalName title couponCode discountType discountValue startDate expiryDate isActive usageCount image createdAt",
        )
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),

      // Recent product complaints
      Complaint.find()
        .select("complaintId orderNumber customerName productName reason status createdAt")
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
    ]);

    const orderStatusMap = new Map(
      orderStatusAgg.map((item) => [String(item._id), item]),
    );
    const orderStatusPie = ORDER_STATUSES.map((status) => {
      const entry = orderStatusMap.get(status);
      return {
        status,
        label: status === "pending" ? "Confirmed" : status,
        count: entry?.count || 0,
        amount: Number((entry?.amount || 0).toFixed(2)),
      };
    });

    const totalRevenue = orderStatusPie
      .filter((item) => item.status !== "cancelled")
      .reduce((sum, item) => sum + item.amount, 0);

    const paymentStatusMap = new Map(
      paymentStatusAgg.map((item) => [String(item._id), item]),
    );
    const paymentStatusPie = PAYMENT_STATUSES.map((status) => {
      const entry = paymentStatusMap.get(status);
      return {
        status,
        count: entry?.count || 0,
        amount: Number((entry?.amount || 0).toFixed(2)),
      };
    });

    const collectedRevenue =
      paymentStatusPie.find((item) => item.status === "completed")?.amount || 0;

    const paymentMethodPie = paymentMethodAgg.map((item) => ({
      method: String(item._id || "COD"),
      count: item.count || 0,
      amount: Number((item.amount || 0).toFixed(2)),
    }));

    const complaintStatusMap = new Map(
      complaintStatusAgg.map((item) => [String(item._id), item.count || 0]),
    );
    const complaintStatusPie = COMPLAINT_STATUSES.map((status) => ({
      status,
      count: complaintStatusMap.get(status) || 0,
    }));

    const complaintReasonBar = complaintReasonAgg.map((item) => ({
      reason: String(item._id || "Other"),
      count: item.count || 0,
    }));

    const categoryStatusMap = new Map(
      categoryStatusAgg.map((item) => [String(item._id), item.count || 0]),
    );
    const categoryStatusPie = (["active", "inactive"] as const).map((status) => ({
      status,
      count: categoryStatusMap.get(status) || 0,
    }));

    const dailyMap = new Map(dailyOrdersAgg.map((item) => [String(item._id), item]));
    const dailyOrdersTrend = buildDateRangeDays(days, now).map((date) => {
      const entry = dailyMap.get(date);
      return {
        date,
        orders: entry?.orders || 0,
        revenue: Number((entry?.revenue || 0).toFixed(2)),
        cancelled: entry?.cancelled || 0,
      };
    });

    const monthlyOrderMap = new Map(
      monthlyOrdersAgg.map((item) => [String(item._id), item]),
    );
    const monthlyUserMap = new Map(
      monthlyUsersAgg.map((item) => [String(item._id), item.users || 0]),
    );
    const monthlyRevenueTrend = buildMonthRange(months, now).map(({ key, label }) => {
      const orderEntry = monthlyOrderMap.get(key);
      return {
        month: key,
        label,
        orders: orderEntry?.orders || 0,
        revenue: Number((orderEntry?.revenue || 0).toFixed(2)),
        users: monthlyUserMap.get(key) || 0,
      };
    });

    const recentOrders = recentOrdersRaw.map((order: any) => ({
      _id: order._id,
      orderId: order.orderId,
      orderNumber: order.orderId,
      customerName: order.shippingAddress?.fullName || order.shippingAddress?.name || "Customer",
      customerEmail: order.shippingAddress?.email || "",
      customerPhone: order.shippingAddress?.phone || "",
      itemsCount: Array.isArray(order.items) ? order.items.length : 0,
      totalAmount: order.totalAmount,
      orderStatus: order.orderStatus,
      status: order.orderStatus === "pending" ? "Confirmed" : order.orderStatus,
      paymentStatus: order.paymentDetails?.paymentStatus || "pending",
      paymentMethod: order.paymentDetails?.paymentMethod || "COD",
      createdAt: order.createdAt,
    }));

    const recentPayments = recentOrdersRaw.map((order: any) => ({
      _id: order._id,
      orderId: order.orderId,
      customer: {
        fullName: order.shippingAddress?.fullName || order.shippingAddress?.name || null,
        email: order.shippingAddress?.email || null,
        phone: order.shippingAddress?.phone || null,
      },
      paymentMethod: order.paymentDetails?.paymentMethod || "COD",
      paymentStatus: order.paymentDetails?.paymentStatus || "pending",
      transactionId: order.paymentDetails?.transactionId || null,
      paidAt: order.paymentDetails?.paidAt || null,
      amount: order.totalAmount,
      orderStatus: order.orderStatus,
      createdAt: order.createdAt,
    }));

    const recentFestivalOffers = recentOffersRaw.map((offer: any) => ({
      ...offer,
      status: computeOfferStatus(offer, now),
    }));

    res.status(200).json({
      success: true,
      data: {
        summary: {
          totalOrders,
          totalUsers,
          totalRevenue: Number(totalRevenue.toFixed(2)),
          collectedRevenue: Number(collectedRevenue.toFixed(2)),
          totalCategories,
          activeCategories,
          totalOffers,
          activeOffers,
          totalComplaints,
          openComplaints,
        },
        charts: {
          orderStatusPie,
          paymentStatusPie,
          paymentMethodPie,
          complaintStatusPie,
          complaintReasonBar,
          categoryStatusPie,
          dailyOrdersTrend,
          monthlyRevenueTrend,
        },
        recent: {
          orders: recentOrders,
          users: recentUsersRaw,
          payments: recentPayments,
          categories: recentCategoriesRaw,
          festivalOffers: recentFestivalOffers,
          complaints: recentComplaintsRaw,
        },
      },
      message: "Admin dashboard data fetched successfully",
    });
  } catch (error) {
    next(error);
  }
};
