import crypto from "crypto";
import { Coupon, ICoupon } from "../models/Coupon.Schema";
import { Offer } from "../models/Offer.Schema";

export interface CouponValidationResult {
  isValid: boolean;
  message: string;
  coupon?: {
    _id: string;
    code: string;
    discountType: "percentage" | "flat";
    discountValue: number;
    minOrderAmount: number;
    maxDiscountAmount?: number | null;
    startDate: Date;
    expiryDate: Date;
    festivalName?: string;
    title?: string;
    description?: string;
  };
  subtotal: number;
  discountAmount: number;
  finalAmount: number;
  offerId?: string;
}

/**
 * Generate a unique coupon code with prefix based on festival name or custom keyword.
 * Format: [PREFIX]-[YEAR]-[RANDOM_4_UPPERCASE] or [PREFIX]-[RANDOM_6_UPPERCASE]
 */
export const generateUniqueCouponCode = async (
  prefixName?: string,
  preferredCode?: string,
): Promise<string> => {
  // If preferred custom code was provided, check if unique
  if (preferredCode && typeof preferredCode === "string" && preferredCode.trim()) {
    const sanitized = preferredCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (sanitized.length >= 3) {
      const existing = await Coupon.findOne({ code: sanitized });
      if (!existing) {
        return sanitized;
      }
    }
  }

  // Format prefix from festival name
  let cleanPrefix = "FEST";
  if (prefixName && typeof prefixName === "string" && prefixName.trim()) {
    const raw = prefixName.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (raw.length > 0) {
      cleanPrefix = raw.slice(0, 8);
    }
  }

  const currentYear = new Date().getFullYear();

  // Try generating unique code
  for (let attempt = 0; attempt < 15; attempt++) {
    const randomHex = crypto.randomBytes(3).toString("hex").toUpperCase(); // 6 chars
    const candidateCode = `${cleanPrefix}${currentYear ? `-${currentYear}` : ""}-${randomHex}`;

    const exists = await Coupon.findOne({ code: candidateCode });
    if (!exists) {
      return candidateCode;
    }
  }

  // Fallback with timestamp
  const timestampSuffix = Date.now().toString(36).toUpperCase().slice(-5);
  const randomSuffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${cleanPrefix}-${timestampSuffix}${randomSuffix}`;
};

/**
 * Validate and compute discount for a coupon code
 */
export const validateAndCalculateCoupon = async (
  code: string,
  subtotal: number = 0,
): Promise<CouponValidationResult> => {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);

  if (!code || typeof code !== "string" || !code.trim()) {
    return {
      isValid: false,
      message: "Coupon code is required",
      subtotal: safeSubtotal,
      discountAmount: 0,
      finalAmount: safeSubtotal,
    };
  }

  const normalizedCode = code.trim().toUpperCase();
  const coupon = await Coupon.findOne({ code: normalizedCode });

  if (!coupon) {
    return {
      isValid: false,
      message: `Coupon code '${normalizedCode}' is invalid or does not exist`,
      subtotal: safeSubtotal,
      discountAmount: 0,
      finalAmount: safeSubtotal,
    };
  }

  // Check if coupon is marked active
  if (!coupon.isActive) {
    return {
      isValid: false,
      message: `Coupon '${normalizedCode}' is currently deactivated`,
      subtotal: safeSubtotal,
      discountAmount: 0,
      finalAmount: safeSubtotal,
    };
  }

  // Check if parent offer exists and is active (if linked)
  if (coupon.offerId) {
    const offer = await Offer.findById(coupon.offerId);
    if (!offer) {
      return {
        isValid: false,
        message: `The offer associated with coupon '${normalizedCode}' no longer exists`,
        subtotal: safeSubtotal,
        discountAmount: 0,
        finalAmount: safeSubtotal,
      };
    }
    if (!offer.isActive) {
      return {
        isValid: false,
        message: `The promotional offer for '${normalizedCode}' is currently inactive`,
        subtotal: safeSubtotal,
        discountAmount: 0,
        finalAmount: safeSubtotal,
      };
    }
  }

  const now = new Date();

  // Validate Start Date
  if (coupon.startDate && new Date(coupon.startDate) > now) {
    return {
      isValid: false,
      message: `Coupon '${normalizedCode}' is not active yet. It will become valid on ${new Date(
        coupon.startDate,
      ).toLocaleString()}`,
      subtotal: safeSubtotal,
      discountAmount: 0,
      finalAmount: safeSubtotal,
    };
  }

  // Validate Expiry Date
  if (coupon.expiryDate && new Date(coupon.expiryDate) < now) {
    return {
      isValid: false,
      message: `Coupon '${normalizedCode}' expired on ${new Date(
        coupon.expiryDate,
      ).toLocaleString()}`,
      subtotal: safeSubtotal,
      discountAmount: 0,
      finalAmount: safeSubtotal,
    };
  }

  // Validate Usage Limit
  if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) {
    return {
      isValid: false,
      message: `Coupon '${normalizedCode}' has reached its maximum redemption limit`,
      subtotal: safeSubtotal,
      discountAmount: 0,
      finalAmount: safeSubtotal,
    };
  }

  // Validate Minimum Order Amount
  if (coupon.minOrderAmount > 0 && safeSubtotal < coupon.minOrderAmount) {
    return {
      isValid: false,
      message: `Minimum order amount of ₹${coupon.minOrderAmount.toFixed(
        2,
      )} is required to apply this coupon (current subtotal: ₹${safeSubtotal.toFixed(2)})`,
      subtotal: safeSubtotal,
      discountAmount: 0,
      finalAmount: safeSubtotal,
    };
  }

  // Compute discount
  let rawDiscount: number;
  if (coupon.discountType === "percentage") {
    rawDiscount = (safeSubtotal * coupon.discountValue) / 100;
    if (coupon.maxDiscountAmount && coupon.maxDiscountAmount > 0) {
      rawDiscount = Math.min(rawDiscount, coupon.maxDiscountAmount);
    }
  } else {
    // flat discount
    rawDiscount = coupon.discountValue;
  }

  const discountAmount = Number(Math.min(safeSubtotal, Math.max(0, rawDiscount)).toFixed(2));
  const finalAmount = Number(Math.max(0, safeSubtotal - discountAmount).toFixed(2));

  return {
    isValid: true,
    message: `Coupon '${normalizedCode}' applied successfully! Saved ₹${discountAmount.toFixed(2)}.`,
    coupon: {
      _id: coupon._id.toString(),
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      minOrderAmount: coupon.minOrderAmount,
      maxDiscountAmount: coupon.maxDiscountAmount,
      startDate: coupon.startDate,
      expiryDate: coupon.expiryDate,
      festivalName: coupon.festivalName,
      title: coupon.title,
      description: coupon.description,
    },
    subtotal: safeSubtotal,
    discountAmount,
    finalAmount,
    offerId: coupon.offerId ? coupon.offerId.toString() : undefined,
  };
};

/**
 * Record usage when an order is finalized with this coupon
 */
export const recordCouponRedemption = async (
  code: string,
): Promise<ICoupon | null> => {
  if (!code) return null;
  const normalized = code.trim().toUpperCase();

  const coupon = await Coupon.findOneAndUpdate(
    { code: normalized },
    { $inc: { usageCount: 1 } },
    { returnDocument: "after" },
  );

  if (coupon && coupon.offerId) {
    await Offer.findByIdAndUpdate(coupon.offerId, {
      $inc: { usageCount: 1 },
    });
  }

  return coupon;
};

export default {
  generateUniqueCouponCode,
  validateAndCalculateCoupon,
  recordCouponRedemption,
};
