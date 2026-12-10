import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import {
  Complaint,
  COMPLAINT_REASONS,
  COMPLAINT_STATUSES,
  ComplaintReason,
  ComplaintStatus,
} from "../models/Complaint.Schema";
import { Order } from "../models/Order.Schema";
import { User } from "../models/User.Schema";
import {
  deleteComplaintImagesFromStorage,
  uploadComplaintImagesToStorage,
} from "../services/s3UploadService";
import { COMPLAINT_MAX_FILES } from "../middlewares/uploadMiddleware";

const getBaseUrl = (req: Request): string => {
  const rawProto = req.headers["x-forwarded-proto"] as string | undefined;
  const forwardedProto = rawProto ? rawProto.split(",")[0].trim() : "";
  const protocol = forwardedProto || req.protocol || "http";
  const host = req.get("host") || "localhost:5001";
  return `${protocol}://${host}`;
};

const generateComplaintId = (): string => {
  const timestamp = Date.now().toString().slice(-6);
  const randomNum = Math.floor(1000 + Math.random() * 9000);
  return `CMP-${timestamp}-${randomNum}`;
};

const resolveIdParam = (raw: string | string[] | undefined): string => {
  return Array.isArray(raw) ? raw[0] : String(raw || "").trim();
};

const extractMulterFiles = (req: Request): Express.Multer.File[] => {
  if (Array.isArray(req.files)) return req.files;
  if (req.files && typeof req.files === "object") {
    const filesMap = req.files as { [fieldname: string]: Express.Multer.File[] };
    const collected: Express.Multer.File[] = [];
    for (const key of Object.keys(filesMap)) {
      if (Array.isArray(filesMap[key])) collected.push(...filesMap[key]);
    }
    return collected;
  }
  if (req.file) return [req.file];
  return [];
};

/**
 * POST /api/v1/complaints
 * Authenticated customer submits a complaint for a specific ordered product
 */
export const submitComplaint = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  let uploadedImageFiles: any[] = [];

  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required to submit a complaint.",
      });
      return;
    }

    const { orderId, orderItemId, itemIndex, reason, description } = req.body;

    if (!orderId || typeof orderId !== "string" || !orderId.trim()) {
      res.status(400).json({
        success: false,
        message: "orderId is required.",
      });
      return;
    }

    if (!reason || !COMPLAINT_REASONS.includes(reason as ComplaintReason)) {
      res.status(400).json({
        success: false,
        message: `Invalid complaint reason. Allowed values: ${COMPLAINT_REASONS.join(", ")}.`,
      });
      return;
    }

    const cleanDescription = typeof description === "string" ? description.trim() : "";
    if (cleanDescription.length < 10) {
      res.status(400).json({
        success: false,
        message: "Please provide a detailed description (at least 10 characters).",
      });
      return;
    }
    if (cleanDescription.length > 2500) {
      res.status(400).json({
        success: false,
        message: "Description cannot exceed 2500 characters.",
      });
      return;
    }

    const files = extractMulterFiles(req);
    if (files.length > COMPLAINT_MAX_FILES) {
      res.status(400).json({
        success: false,
        message: `You can upload a maximum of ${COMPLAINT_MAX_FILES} images per complaint.`,
      });
      return;
    }

    // 1. Lookup Order
    const cleanOrderId = orderId.trim();
    let order = null;
    if (mongoose.Types.ObjectId.isValid(cleanOrderId)) {
      order = await Order.findById(cleanOrderId);
    }
    if (!order) {
      order = await Order.findOne({ orderId: cleanOrderId });
    }

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Order not found.",
      });
      return;
    }

    // 2. Validate Order Ownership
    const userEmail = req.user?.email?.toLowerCase().trim();
    const orderEmail = order.shippingAddress?.email?.toLowerCase().trim();
    const isDirectOwner = Boolean(order.userId && order.userId === userId);
    const isEmailFallbackOwner = Boolean(!order.userId && userEmail && orderEmail && orderEmail === userEmail);

    if (!isDirectOwner && !isEmailFallbackOwner) {
      res.status(403).json({
        success: false,
        message: "Access denied. You can only submit complaints for your own orders.",
      });
      return;
    }

    // 3. Locate the specific ordered product inside order.items
    const items = Array.isArray(order.items) ? order.items : [];
    let matchedItem: any = null;
    let resolvedItemId = "";

    if (orderItemId && String(orderItemId).trim()) {
      const targetItemId = String(orderItemId).trim();
      matchedItem = items.find((it: any) => it._id && it._id.toString() === targetItemId);
      if (matchedItem) {
        resolvedItemId = matchedItem._id.toString();
      }
    }

    if (!matchedItem && itemIndex !== undefined && itemIndex !== null && itemIndex !== "") {
      const idx = Number(itemIndex);
      if (Number.isInteger(idx) && idx >= 0 && idx < items.length) {
        matchedItem = items[idx];
        resolvedItemId = matchedItem._id ? matchedItem._id.toString() : `item-${idx}`;
      }
    }

    if (!matchedItem || !resolvedItemId) {
      res.status(404).json({
        success: false,
        message: "Ordered product not found inside this order.",
      });
      return;
    }

    // 4. Duplicate Complaint Validation (per order + ordered item)
    const existingComplaint = await Complaint.findOne({
      order: order._id,
      orderItemId: resolvedItemId,
    });

    if (existingComplaint) {
      res.status(409).json({
        success: false,
        message: `A complaint (${existingComplaint.complaintId}) has already been submitted for this ordered product.`,
        existingComplaintId: existingComplaint.complaintId,
        existingStatus: existingComplaint.status,
      });
      return;
    }

    // 5. Fetch customer profile snapshot & upload images to S3
    const userDoc = mongoose.Types.ObjectId.isValid(userId)
      ? await User.findById(userId).select("name email mobile").lean()
      : null;

    const complaintId = generateComplaintId();
    const baseUrl = getBaseUrl(req);

    if (files.length > 0) {
      uploadedImageFiles = await uploadComplaintImagesToStorage(files, {
        complaintId,
        orderNumber: order.orderId,
        baseUrl,
      });
    }

    const imageUrls = uploadedImageFiles.map((f) => f.url);

    const productSpecs: Record<string, any> = {};
    if (matchedItem.dimensions || matchedItem.size) {
      productSpecs.size = matchedItem.dimensions || matchedItem.size;
    }
    if (matchedItem.shape) productSpecs.shape = matchedItem.shape;
    if (matchedItem.color) productSpecs.color = matchedItem.color;
    if (matchedItem.surface) productSpecs.surface = matchedItem.surface;
    if (matchedItem.finishing || matchedItem.frame) {
      productSpecs.frame = matchedItem.finishing || matchedItem.frame;
    }

    const complaint = new Complaint({
      complaintId,
      order: order._id,
      orderNumber: order.orderId,
      orderItemId: resolvedItemId,
      customer: mongoose.Types.ObjectId.isValid(userId)
        ? new mongoose.Types.ObjectId(userId)
        : userId,
      customerId: userId,
      customerName:
        userDoc?.name ||
        req.user?.name ||
        order.shippingAddress?.fullName ||
        order.shippingAddress?.name ||
        "Customer",
      customerEmail:
        userDoc?.email ||
        req.user?.email ||
        order.shippingAddress?.email ||
        "",
      customerPhone: userDoc?.mobile || order.shippingAddress?.phone || "",
      productName: matchedItem.itemName || "Custom Print Item",
      productImage: matchedItem.image || matchedItem.previewImage || matchedItem.allImages?.[0] || null,
      productPrice: Number(matchedItem.price || 0),
      productQuantity: Math.max(1, Number(matchedItem.quantity || 1)),
      productSpecs,
      reason,
      description: cleanDescription,
      images: imageUrls,
      imageFiles: uploadedImageFiles,
      status: "Pending",
      adminRemarks: "",
    });

    await complaint.save();

    res.status(201).json({
      success: true,
      message: "Your complaint has been submitted successfully.",
      data: complaint,
    });
  } catch (error: any) {
    // Clean up uploaded S3 objects if DB save failed (e.g., concurrent duplicate index error)
    if (uploadedImageFiles.length > 0) {
      await deleteComplaintImagesFromStorage(uploadedImageFiles).catch(() => {});
    }
    if (error?.code === 11000) {
      res.status(409).json({
        success: false,
        message: "A complaint has already been submitted for this ordered product.",
      });
      return;
    }
    next(error);
  }
};

/**
 * GET /api/v1/complaints/my
 * Fetch complaints belonging to the authenticated customer
 */
export const getCustomerComplaints = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    const query: Record<string, any> = { customerId: userId };

    if (req.query.status && req.query.status !== "all") {
      query.status = String(req.query.status);
    }
    if (req.query.orderId) {
      const targetOrderId = String(req.query.orderId).trim();
      if (mongoose.Types.ObjectId.isValid(targetOrderId)) {
        query.$or = [{ order: targetOrderId }, { orderNumber: targetOrderId }];
      } else {
        query.orderNumber = targetOrderId;
      }
    }

    const complaints = await Complaint.find(query)
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      count: complaints.length,
      data: complaints,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/complaints/admin (or /api/v1/admin/complaints)
 * Admin list of all complaints with search, filters, pagination & summary counts
 */
export const getAdminComplaints = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const query: Record<string, any> = {};

    if (req.query.status && req.query.status !== "all") {
      query.status = String(req.query.status);
    }

    if (req.query.reason && req.query.reason !== "all") {
      query.reason = String(req.query.reason);
    }

    if (req.query.search && String(req.query.search).trim()) {
      const regex = new RegExp(String(req.query.search).trim(), "i");
      query.$or = [
        { complaintId: regex },
        { orderNumber: regex },
        { productName: regex },
        { customerName: regex },
        { customerEmail: regex },
        { description: regex },
      ];
    }

    const [complaints, total, totalAll, pending, underReview, approved, rejected, resolved] =
      await Promise.all([
        Complaint.find(query)
          .populate("order", "orderId totalAmount orderStatus shippingAddress createdAt")
          .populate("reviewedBy", "name email")
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Complaint.countDocuments(query),
        Complaint.countDocuments(),
        Complaint.countDocuments({ status: "Pending" }),
        Complaint.countDocuments({ status: "Under Review" }),
        Complaint.countDocuments({ status: "Approved" }),
        Complaint.countDocuments({ status: "Rejected" }),
        Complaint.countDocuments({ status: "Resolved" }),
      ]);

    res.status(200).json({
      success: true,
      data: complaints,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      stats: {
        total: totalAll,
        pending,
        underReview,
        approved,
        rejected,
        resolved,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/complaints/:id
 * Fetch single complaint detail (customer owner or admin)
 */
export const getComplaintById = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const isAdmin = Boolean(
      req.admin ||
      req.user?.role === "admin" ||
      req.user?.role === "superadmin",
    );
    const userId = req.user?.id || null;

    if (!isAdmin && !userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    const id = resolveIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, message: "Complaint ID is required." });
      return;
    }

    let complaint = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      complaint = await Complaint.findById(id)
        .populate("order", "orderId totalAmount orderStatus shippingAddress paymentDetails createdAt")
        .populate("reviewedBy", "name email")
        .lean();
    }
    if (!complaint) {
      complaint = await Complaint.findOne({ complaintId: id })
        .populate("order", "orderId totalAmount orderStatus shippingAddress paymentDetails createdAt")
        .populate("reviewedBy", "name email")
        .lean();
    }

    if (!complaint) {
      res.status(404).json({
        success: false,
        message: "Complaint not found.",
      });
      return;
    }

    if (!isAdmin && complaint.customerId !== userId) {
      res.status(403).json({
        success: false,
        message: "Access denied. You do not have permission to view this complaint.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: complaint,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH / PUT /api/v1/complaints/:id/status
 * Admin updates complaint status and adds optional remarks
 */
export const updateComplaintStatus = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.admin) {
      res.status(403).json({
        success: false,
        message: "Admin privileges required to update complaint status.",
      });
      return;
    }

    const id = resolveIdParam(req.params.id);
    const { status, adminRemarks } = req.body;

    if (!status || !COMPLAINT_STATUSES.includes(status as ComplaintStatus)) {
      res.status(400).json({
        success: false,
        message: `Invalid status. Allowed values: ${COMPLAINT_STATUSES.join(", ")}.`,
      });
      return;
    }

    let complaint = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      complaint = await Complaint.findById(id);
    }
    if (!complaint) {
      complaint = await Complaint.findOne({ complaintId: id });
    }

    if (!complaint) {
      res.status(404).json({
        success: false,
        message: "Complaint not found.",
      });
      return;
    }

    complaint.status = status as ComplaintStatus;
    if (adminRemarks !== undefined) {
      complaint.adminRemarks = String(adminRemarks).trim().slice(0, 2000);
    }
    complaint.reviewedBy = req.admin._id;
    complaint.reviewedAt = new Date();
    if (status === "Resolved") {
      complaint.resolvedAt = new Date();
    }

    await complaint.save();

    const populated = await Complaint.findById(complaint._id)
      .populate("order", "orderId totalAmount orderStatus shippingAddress createdAt")
      .populate("reviewedBy", "name email")
      .lean();

    res.status(200).json({
      success: true,
      message: `Complaint status updated to "${status}".`,
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};
