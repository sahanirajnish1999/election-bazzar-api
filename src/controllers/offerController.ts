import { Request, Response, NextFunction } from "express";
import {
  createOfferWithCoupon,
  updateOfferAndCoupon,
  deleteOfferAndCoupon,
  getAllOffers as queryOffers,
  getOfferById as queryOfferById,
  getActivePromotionalOffers,
} from "../services/offerService";
import {
  generateUniqueCouponCode,
  validateAndCalculateCoupon,
} from "../services/couponService";
import { saveBase64Image } from "../utils/fileUpload";

/**
 * Helper to extract image URL from either req.file, req.files, or base64/URL body field
 */
const extractUploadedImageUrl = (req: Request, fallbackBodyField = "image"): string | null => {
  // Check req.file from multer
  if (req.file) {
    return `/uploads/images/${req.file.filename}`;
  }

  // Check req.files map from multer
  const filesMap = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
  if (filesMap) {
    for (const field of ["image", "offerImage", "file", "photo", "banner"]) {
      if (filesMap[field] && filesMap[field].length > 0) {
        return `/uploads/images/${filesMap[field][0].filename}`;
      }
    }
    const firstKey = Object.keys(filesMap)[0];
    if (firstKey && filesMap[firstKey].length > 0) {
      return `/uploads/images/${filesMap[firstKey][0].filename}`;
    }
  }

  // Check req.body for base64 or URL
  const rawImage =
    req.body[fallbackBodyField] ||
    req.body.offerImage ||
    req.body.image ||
    req.body.bannerImage ||
    req.body.imageUrl;

  if (rawImage && typeof rawImage === "string") {
    if (rawImage.startsWith("data:image/") || rawImage.startsWith("data:")) {
      try {
        return saveBase64Image(rawImage, "offers");
      } catch (err: any) {
        console.error("Failed to parse base64 offer image:", err.message);
      }
    }
    return rawImage.trim();
  }

  return null;
};

/**
 * POST /api/v1/offers
 * Create a new festival offer with automatic coupon generation and image upload
 */
export const createOffer = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const {
      festivalName,
      title,
      offerTitle,
      description,
      offerDescription,
      date,
      startDate,
      expiryDate,
      expiryDateTime,
      endDate,
      redirectUrl,
      hyperlink,
      discountType,
      discountValue,
      minOrderAmount,
      maxDiscountAmount,
      usageLimit,
      couponCode,
      isActive,
    } = req.body;

    const resolvedFestival = (festivalName || "").trim();
    if (!resolvedFestival) {
      res.status(400).json({
        success: false,
        message: "Festival name is required (e.g., Diwali, Holi, Christmas, New Year)",
      });
      return;
    }

    const resolvedTitle = (title || offerTitle || "").trim();
    if (!resolvedTitle) {
      res.status(400).json({
        success: false,
        message: "Offer title is required",
      });
      return;
    }

    const resolvedStartDate = startDate || date;
    if (!resolvedStartDate) {
      res.status(400).json({
        success: false,
        message: "Festival or offer start date is required",
      });
      return;
    }

    const resolvedExpiryDate = expiryDate || expiryDateTime || endDate;
    if (!resolvedExpiryDate) {
      res.status(400).json({
        success: false,
        message: "Expiry date & time is required",
      });
      return;
    }

    const imageUrl = extractUploadedImageUrl(req);

    const { offer, coupon } = await createOfferWithCoupon(
      {
        festivalName: resolvedFestival,
        title: resolvedTitle,
        description: description || offerDescription || "",
        startDate: resolvedStartDate,
        expiryDate: resolvedExpiryDate,
        image: imageUrl,
        redirectUrl: redirectUrl || hyperlink || "",
        discountType: discountType || "percentage",
        discountValue: discountValue !== undefined ? Number(discountValue) : 10,
        minOrderAmount: minOrderAmount !== undefined ? Number(minOrderAmount) : 0,
        maxDiscountAmount:
          maxDiscountAmount !== undefined && maxDiscountAmount !== ""
            ? Number(maxDiscountAmount)
            : null,
        usageLimit:
          usageLimit !== undefined && usageLimit !== ""
            ? Number(usageLimit)
            : null,
        couponCode: couponCode ? String(couponCode).trim() : undefined,
        isActive: isActive !== undefined ? isActive === true || isActive === "true" : true,
      },
      req.admin?._id || req.user?.id,
    );

    res.status(201).json({
      success: true,
      message: "Festival offer and coupon created successfully",
      data: {
        ...offer.toObject(),
        coupon: coupon.toObject(),
      },
    });
  } catch (error: any) {
    if (error.message?.includes("Expiry date")) {
      res.status(400).json({
        success: false,
        message: error.message,
      });
      return;
    }
    next(error);
  }
};

/**
 * GET /api/v1/offers
 * Retrieve all offers with search, filters, pagination, and status calculation
 */
export const getAllOffers = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const {
      festival,
      status,
      search,
      page,
      limit,
      sortBy,
      sortOrder,
    } = req.query;

    const result = await queryOffers({
      festival: festival ? String(festival) : undefined,
      status: (status as any) || "all",
      search: search ? String(search) : undefined,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
      sortBy: sortBy ? String(sortBy) : "createdAt",
      sortOrder: sortOrder === "asc" ? "asc" : "desc",
    });

    res.status(200).json({
      success: true,
      data: result.offers,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
      stats: result.stats,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/offers/active
 * Retrieve active promotional offers for public customer facing views
 */
export const getActiveOffers = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const festival = (req.query.festival as string) || undefined;
    const activeOffers = await getActivePromotionalOffers(festival);
    res.status(200).json({
      success: true,
      count: activeOffers.length,
      data: activeOffers,
    });
  } catch (error) {
    next(error);
  }
};

const resolveIdParam = (rawId: any): string => {
  return Array.isArray(rawId) ? rawId[0] : String(rawId || "");
};

/**
 * GET /api/v1/offers/:id
 * Retrieve details of a single offer
 */
export const getOfferById = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const id = resolveIdParam(req.params.id);
    const offer = await queryOfferById(id);

    if (!offer) {
      res.status(404).json({
        success: false,
        message: "Offer not found",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: offer,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT/PATCH /api/v1/offers/:id
 * Update an existing offer and its associated coupon
 */
export const updateOffer = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const id = resolveIdParam(req.params.id);
    const {
      festivalName,
      title,
      offerTitle,
      description,
      offerDescription,
      date,
      startDate,
      expiryDate,
      expiryDateTime,
      endDate,
      redirectUrl,
      hyperlink,
      discountType,
      discountValue,
      minOrderAmount,
      maxDiscountAmount,
      usageLimit,
      couponCode,
      isActive,
    } = req.body;

    const uploadedImageUrl = extractUploadedImageUrl(req);

    const updatePayload: any = {};
    if (festivalName !== undefined) updatePayload.festivalName = festivalName;
    if (title !== undefined || offerTitle !== undefined) {
      updatePayload.title = title || offerTitle;
    }
    if (description !== undefined || offerDescription !== undefined) {
      updatePayload.description = description ?? offerDescription;
    }
    if (startDate !== undefined || date !== undefined) {
      updatePayload.startDate = startDate || date;
    }
    if (expiryDate !== undefined || expiryDateTime !== undefined || endDate !== undefined) {
      updatePayload.expiryDate = expiryDate || expiryDateTime || endDate;
    }
    if (uploadedImageUrl !== null) {
      updatePayload.image = uploadedImageUrl;
    } else if (req.body.image !== undefined) {
      updatePayload.image = req.body.image;
    }
    if (redirectUrl !== undefined || hyperlink !== undefined) {
      updatePayload.redirectUrl = redirectUrl ?? hyperlink;
    }
    if (discountType !== undefined) updatePayload.discountType = discountType;
    if (discountValue !== undefined) updatePayload.discountValue = Number(discountValue);
    if (minOrderAmount !== undefined) updatePayload.minOrderAmount = Number(minOrderAmount);
    if (maxDiscountAmount !== undefined) {
      updatePayload.maxDiscountAmount =
        maxDiscountAmount === "" || maxDiscountAmount === null
          ? null
          : Number(maxDiscountAmount);
    }
    if (usageLimit !== undefined) {
      updatePayload.usageLimit =
        usageLimit === "" || usageLimit === null ? null : Number(usageLimit);
    }
    if (couponCode !== undefined && couponCode !== "") {
      updatePayload.couponCode = couponCode;
    }
    if (isActive !== undefined) {
      updatePayload.isActive = isActive === true || isActive === "true";
    }

    const { offer, coupon } = await updateOfferAndCoupon(
      id,
      updatePayload,
      req.admin?._id || req.user?.id,
    );

    res.status(200).json({
      success: true,
      message: "Offer and coupon updated successfully",
      data: {
        ...offer.toObject(),
        coupon: coupon.toObject(),
      },
    });
  } catch (error: any) {
    if (
      error.message?.includes("not found") ||
      error.message?.includes("Invalid") ||
      error.message?.includes("already in use") ||
      error.message?.includes("Expiry date")
    ) {
      res.status(400).json({
        success: false,
        message: error.message,
      });
      return;
    }
    next(error);
  }
};

/**
 * DELETE /api/v1/offers/:id
 * Delete an offer and permanently invalidate its associated coupon
 */
export const deleteOffer = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const id = resolveIdParam(req.params.id);
    const result = await deleteOfferAndCoupon(id);

    res.status(200).json({
      success: true,
      message: "Offer and associated coupon deleted successfully",
      data: result,
    });
  } catch (error: any) {
    if (error.message?.includes("not found") || error.message?.includes("Invalid")) {
      res.status(404).json({
        success: false,
        message: error.message,
      });
      return;
    }
    next(error);
  }
};

/**
 * GET /api/v1/offers/generate-code
 * Preview / auto-generate a unique coupon code for a festival
 */
export const generateCouponCodeEndpoint = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const festival = (req.query.festival as string) || (req.query.prefix as string) || "FEST";
    const custom = (req.query.custom as string) || undefined;
    const code = await generateUniqueCouponCode(festival, custom);

    res.status(200).json({
      success: true,
      couponCode: code,
      festival,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/offers/validate-coupon (and POST /api/v1/coupons/apply)
 * Validate and compute discount for coupon application
 */
export const validateCoupon = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const code =
      req.body.couponCode ||
      req.body.code ||
      (req.query.code as string) ||
      "";
    const subtotal = Number(
      req.body.subtotal ??
      req.body.orderAmount ??
      req.body.amount ??
      req.query.subtotal ??
      req.query.amount ??
      0
    );

    const validation = await validateAndCalculateCoupon(code, subtotal);

    if (!validation.isValid) {
      res.status(400).json({
        success: false,
        ...validation,
      });
      return;
    }

    res.status(200).json({
      success: true,
      ...validation,
    });
  } catch (error) {
    next(error);
  }
};

export default {
  createOffer,
  getAllOffers,
  getActiveOffers,
  getOfferById,
  updateOffer,
  deleteOffer,
  generateCouponCodeEndpoint,
  validateCoupon,
};
