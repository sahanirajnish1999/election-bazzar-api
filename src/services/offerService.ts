import mongoose, { Types } from "mongoose";
import { Offer, IOffer } from "../models/Offer.Schema";
import { Coupon, ICoupon } from "../models/Coupon.Schema";
import { generateUniqueCouponCode } from "./couponService";
import { deleteImage } from "../utils/fileUpload";

export interface CreateOfferInput {
  festivalName: string;
  title: string;
  description?: string;
  startDate: Date | string;
  expiryDate: Date | string;
  image?: string | null;
  redirectUrl?: string;
  discountType?: "percentage" | "flat";
  discountValue?: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
  couponCode?: string;
  isActive?: boolean;
}

export interface UpdateOfferInput {
  festivalName?: string;
  title?: string;
  description?: string;
  startDate?: Date | string;
  expiryDate?: Date | string;
  image?: string | null;
  redirectUrl?: string;
  discountType?: "percentage" | "flat";
  discountValue?: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
  couponCode?: string;
  isActive?: boolean;
}

export interface GetOffersFilter {
  festival?: string;
  status?: "active" | "upcoming" | "expired" | "disabled" | "all";
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

/**
 * Compute the dynamic status of an offer based on current time
 */
export const computeOfferStatus = (
  offer: Partial<IOffer>,
): "upcoming" | "active" | "expired" | "disabled" => {
  if (offer.isActive === false) return "disabled";
  const now = new Date();
  if (offer.startDate && new Date(offer.startDate) > now) return "upcoming";
  if (offer.expiryDate && new Date(offer.expiryDate) < now) return "expired";
  if (
    offer.usageLimit &&
    typeof offer.usageCount === "number" &&
    offer.usageCount >= offer.usageLimit
  ) {
    return "expired";
  }
  return "active";
};

/**
 * Create a new festival offer and automatically generate/link its unique coupon
 */
export const createOfferWithCoupon = async (
  input: CreateOfferInput,
  adminId?: Types.ObjectId | string,
): Promise<{ offer: IOffer; coupon: ICoupon }> => {
  const parsedStartDate = new Date(input.startDate);
  const parsedExpiryDate = new Date(input.expiryDate);

  if (isNaN(parsedStartDate.getTime())) {
    throw new Error("Invalid start date format");
  }
  if (isNaN(parsedExpiryDate.getTime())) {
    throw new Error("Invalid expiry date format");
  }
  if (parsedExpiryDate <= parsedStartDate) {
    throw new Error("Expiry date & time must be strictly after the start date");
  }

  // Generate unique coupon code
  const couponCode = await generateUniqueCouponCode(
    input.festivalName,
    input.couponCode,
  );

  const discountType = input.discountType || "percentage";
  const discountValue = Number(input.discountValue ?? 10);
  const minOrderAmount = Number(input.minOrderAmount ?? 0);
  const maxDiscountAmount =
    input.maxDiscountAmount !== undefined && input.maxDiscountAmount !== null
      ? Number(input.maxDiscountAmount)
      : null;
  const usageLimit =
    input.usageLimit !== undefined && input.usageLimit !== null
      ? Number(input.usageLimit)
      : null;
  const isActive = input.isActive !== undefined ? Boolean(input.isActive) : true;

  const adminObjectId =
    adminId && mongoose.Types.ObjectId.isValid(adminId.toString())
      ? new mongoose.Types.ObjectId(adminId.toString())
      : undefined;

  // 1. Create Coupon document first
  const coupon = new Coupon({
    code: couponCode,
    discountType,
    discountValue,
    minOrderAmount,
    maxDiscountAmount,
    startDate: parsedStartDate,
    expiryDate: parsedExpiryDate,
    usageLimit,
    usageCount: 0,
    isActive,
    festivalName: input.festivalName.trim(),
    title: input.title.trim(),
    description: input.description ? input.description.trim() : "",
    createdBy: adminObjectId,
  });

  await coupon.save();

  // 2. Create Offer document with foreign key to coupon
  const offer = new Offer({
    festivalName: input.festivalName.trim(),
    title: input.title.trim(),
    description: input.description ? input.description.trim() : "",
    startDate: parsedStartDate,
    expiryDate: parsedExpiryDate,
    coupon: coupon._id,
    couponCode: coupon.code,
    image: input.image || null,
    redirectUrl: input.redirectUrl ? input.redirectUrl.trim() : "",
    discountType,
    discountValue,
    minOrderAmount,
    maxDiscountAmount,
    usageLimit,
    usageCount: 0,
    isActive,
    createdBy: adminObjectId,
  });

  await offer.save();

  // Link offerId back to coupon
  coupon.offerId = offer._id;
  await coupon.save();

  return { offer, coupon };
};

/**
 * Update an existing offer and synchronize its coupon without duplication
 */
export const updateOfferAndCoupon = async (
  offerId: string,
  input: UpdateOfferInput,
  _adminId?: Types.ObjectId | string,
): Promise<{ offer: IOffer; coupon: ICoupon }> => {
  if (!mongoose.Types.ObjectId.isValid(offerId)) {
    throw new Error("Invalid offer ID format");
  }

  const offer = await Offer.findById(offerId);
  if (!offer) {
    throw new Error("Offer not found");
  }

  // Find linked coupon
  let coupon = await Coupon.findOne({
    $or: [{ offerId: offer._id }, { _id: offer.coupon }, { code: offer.couponCode }],
  });

  // Validate dates if modified
  const newStartDate = input.startDate ? new Date(input.startDate) : offer.startDate;
  const newExpiryDate = input.expiryDate ? new Date(input.expiryDate) : offer.expiryDate;

  if (isNaN(newStartDate.getTime()) || isNaN(newExpiryDate.getTime())) {
    throw new Error("Invalid start or expiry date format");
  }
  if (newExpiryDate <= newStartDate) {
    throw new Error("Expiry date & time must be strictly after the start date");
  }

  // Handle coupon code updates or regenerating if festival name changed
  let updatedCode = offer.couponCode;
  if (input.couponCode && input.couponCode.trim()) {
    const cleanCode = input.couponCode.trim().toUpperCase();
    if (cleanCode !== offer.couponCode) {
      // Check collision
      const existing = await Coupon.findOne({
        code: cleanCode,
        _id: { $ne: coupon?._id },
      });
      if (existing) {
        throw new Error(`Coupon code '${cleanCode}' is already in use by another offer`);
      }
      updatedCode = cleanCode;
    }
  }

  // Image handling
  if (input.image !== undefined && input.image !== offer.image) {
    if (offer.image && offer.image.startsWith("/uploads/") && !input.image) {
      deleteImage(offer.image);
    }
    offer.image = input.image;
  }

  // Update offer fields
  if (input.festivalName !== undefined) offer.festivalName = input.festivalName.trim();
  if (input.title !== undefined) offer.title = input.title.trim();
  if (input.description !== undefined) offer.description = input.description.trim();
  offer.startDate = newStartDate;
  offer.expiryDate = newExpiryDate;
  if (input.redirectUrl !== undefined) offer.redirectUrl = input.redirectUrl.trim();
  if (input.discountType !== undefined) offer.discountType = input.discountType;
  if (input.discountValue !== undefined) offer.discountValue = Number(input.discountValue);
  if (input.minOrderAmount !== undefined) offer.minOrderAmount = Number(input.minOrderAmount);
  if (input.maxDiscountAmount !== undefined) {
    offer.maxDiscountAmount =
      input.maxDiscountAmount !== null ? Number(input.maxDiscountAmount) : null;
  }
  if (input.usageLimit !== undefined) {
    offer.usageLimit = input.usageLimit !== null ? Number(input.usageLimit) : null;
  }
  if (input.isActive !== undefined) offer.isActive = Boolean(input.isActive);
  offer.couponCode = updatedCode;

  await offer.save();

  // Synchronize or recreate coupon
  if (!coupon) {
    coupon = new Coupon({
      code: updatedCode,
      offerId: offer._id,
      discountType: offer.discountType,
      discountValue: offer.discountValue,
      minOrderAmount: offer.minOrderAmount,
      maxDiscountAmount: offer.maxDiscountAmount,
      startDate: offer.startDate,
      expiryDate: offer.expiryDate,
      usageLimit: offer.usageLimit,
      usageCount: offer.usageCount || 0,
      isActive: offer.isActive,
      festivalName: offer.festivalName,
      title: offer.title,
      description: offer.description,
    });
  } else {
    coupon.code = updatedCode;
    coupon.discountType = offer.discountType;
    coupon.discountValue = offer.discountValue;
    coupon.minOrderAmount = offer.minOrderAmount;
    coupon.maxDiscountAmount = offer.maxDiscountAmount;
    coupon.startDate = offer.startDate;
    coupon.expiryDate = offer.expiryDate;
    coupon.usageLimit = offer.usageLimit;
    coupon.isActive = offer.isActive;
    coupon.festivalName = offer.festivalName;
    coupon.title = offer.title;
    coupon.description = offer.description;
    coupon.offerId = offer._id;
  }

  await coupon.save();

  if (!offer.coupon || offer.coupon.toString() !== coupon._id.toString()) {
    offer.coupon = coupon._id;
    await offer.save();
  }

  return { offer, coupon };
};

/**
 * Delete an offer and delete/invalidate its associated coupon so it can no longer be used
 */
export const deleteOfferAndCoupon = async (
  offerId: string,
): Promise<{ deletedOfferId: string; deletedCouponCode?: string }> => {
  if (!mongoose.Types.ObjectId.isValid(offerId)) {
    throw new Error("Invalid offer ID format");
  }

  const offer = await Offer.findById(offerId);
  if (!offer) {
    throw new Error("Offer not found");
  }

  const couponCode = offer.couponCode;

  // Clean up banner image if local
  if (offer.image && offer.image.startsWith("/uploads/")) {
    deleteImage(offer.image);
  }

  // Delete all associated coupons pointing to this offer or having this code
  await Coupon.deleteMany({
    $or: [{ offerId: offer._id }, { _id: offer.coupon }, { code: couponCode }],
  });

  await Offer.findByIdAndDelete(offer._id);

  return {
    deletedOfferId: offerId,
    deletedCouponCode: couponCode,
  };
};

/**
 * Query offers with search, filter, pagination, and status calculation
 */
export const getAllOffers = async (
  filters: GetOffersFilter,
): Promise<{
  offers: any[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats: {
    total: number;
    active: number;
    upcoming: number;
    expired: number;
    disabled: number;
  };
}> => {
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.max(1, Math.min(100, Number(filters.limit) || 10));
  const skip = (page - 1) * limit;

  const mongoQuery: Record<string, any> = {};

  // Search keyword in festivalName, title, description, couponCode
  if (filters.search && filters.search.trim()) {
    const searchRegex = new RegExp(filters.search.trim(), "i");
    mongoQuery.$or = [
      { festivalName: searchRegex },
      { title: searchRegex },
      { description: searchRegex },
      { couponCode: searchRegex },
    ];
  }

  // Festival exact or partial filter
  if (filters.festival && filters.festival.trim() && filters.festival !== "all") {
    mongoQuery.festivalName = new RegExp(`^${filters.festival.trim()}$`, "i");
  }

  const now = new Date();

  // Status filtering
  if (filters.status && filters.status !== "all") {
    switch (filters.status) {
      case "active":
        mongoQuery.isActive = true;
        mongoQuery.startDate = { $lte: now };
        mongoQuery.expiryDate = { $gte: now };
        break;
      case "upcoming":
        mongoQuery.isActive = true;
        mongoQuery.startDate = { $gt: now };
        break;
      case "expired":
        mongoQuery.$or = [
          { expiryDate: { $lt: now } },
          {
            $and: [
              { usageLimit: { $ne: null } },
              { $expr: { $gte: ["$usageCount", "$usageLimit"] } },
            ],
          },
        ];
        break;
      case "disabled":
        mongoQuery.isActive = false;
        break;
    }
  }

  const sortField = filters.sortBy || "createdAt";
  const sortDirection = filters.sortOrder === "asc" ? 1 : -1;
  const sortOptions: Record<string, 1 | -1> = { [sortField]: sortDirection };

  const [rawOffers, total] = await Promise.all([
    Offer.find(mongoQuery)
      .populate("coupon")
      .sort(sortOptions)
      .skip(skip)
      .limit(limit)
      .lean(),
    Offer.countDocuments(mongoQuery),
  ]);

  // Global counts for dashboard stats
  const [allCount, activeCount, upcomingCount, expiredCount, disabledCount] =
    await Promise.all([
      Offer.countDocuments(),
      Offer.countDocuments({
        isActive: true,
        startDate: { $lte: now },
        expiryDate: { $gte: now },
      }),
      Offer.countDocuments({
        isActive: true,
        startDate: { $gt: now },
      }),
      Offer.countDocuments({
        $or: [
          { expiryDate: { $lt: now } },
          {
            $and: [
              { usageLimit: { $ne: null } },
              { $expr: { $gte: ["$usageCount", "$usageLimit"] } },
            ],
          },
        ],
      }),
      Offer.countDocuments({ isActive: false }),
    ]);

  const offersWithComputedStatus = rawOffers.map((o: any) => ({
    ...o,
    status: computeOfferStatus(o),
  }));

  return {
    offers: offersWithComputedStatus,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
    stats: {
      total: allCount,
      active: activeCount,
      upcoming: upcomingCount,
      expired: expiredCount,
      disabled: disabledCount,
    },
  };
};

/**
 * Fetch a single offer with populated coupon details
 */
export const getOfferById = async (id: string): Promise<any> => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }
  const offer = await Offer.findById(id).populate("coupon").lean();
  if (!offer) return null;

  return {
    ...offer,
    status: computeOfferStatus(offer),
  };
};

/**
 * Fetch currently active promotional offers for public customer facing views
 */
export const getActivePromotionalOffers = async (festival?: string): Promise<any[]> => {
  const now = new Date();
  const query: Record<string, any> = {
    isActive: true,
    startDate: { $lte: now },
    expiryDate: { $gte: now },
  };

  if (festival && festival.trim() && festival !== "all") {
    query.festivalName = new RegExp(`^${festival.trim()}$`, "i");
  }

  const offers = await Offer.find(query)
    .sort({ startDate: -1, createdAt: -1 })
    .lean();

  return offers
    .filter((o) => !o.usageLimit || o.usageCount < o.usageLimit)
    .map((o) => ({
      ...o,
      status: computeOfferStatus(o),
    }));
};

export default {
  createOfferWithCoupon,
  updateOfferAndCoupon,
  deleteOfferAndCoupon,
  getAllOffers,
  getOfferById,
  getActivePromotionalOffers,
  computeOfferStatus,
};
