import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { ProductRating } from "../models/ProductRating.Schema";
import { Category } from "../models/Category.Schema";
import { Shape } from "../models/Shape.Schema";
import { Order } from "../models/Order.Schema";

const resolveParam = (raw: string | string[] | undefined): string =>
  (Array.isArray(raw) ? raw[0] : String(raw || "")).trim();

const getAuthenticatedUserId = (req: Request): string | null => {
  if (req.user?.id) return String(req.user.id);
  if (req.admin?._id) return req.admin._id.toString();
  return null;
};

const parseRatingValue = (raw: unknown): number | null => {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1 || num > 5) return null;
  return Math.round(num * 10) / 10;
};

const populateRating = (id: mongoose.Types.ObjectId | string) =>
  ProductRating.findById(id)
    .populate("categoryId", "name slug image status")
    .populate("shapeId", "name slug image status");

const resolveCategoryDoc = async (target: string) => {
  const clean = target.trim();
  if (!clean) return null;
  if (mongoose.Types.ObjectId.isValid(clean)) {
    const byId = await Category.findById(clean);
    if (byId) return byId;
  }
  return await Category.findOne({ slug: clean.toLowerCase() });
};

const resolveShapeDoc = async (target: string, categoryId?: mongoose.Types.ObjectId | any) => {
  const clean = target.trim();
  if (!clean) return null;
  if (mongoose.Types.ObjectId.isValid(clean)) {
    const byId = await Shape.findById(clean);
    if (byId) return byId;
  }
  const query: Record<string, any> = { slug: clean.toLowerCase() };
  if (categoryId) query.categoryId = categoryId;
  return await Shape.findOne(query);
};

interface ResolvedProductTarget {
  productKey: string;
  productId: string | null;
  productSlug: string | null;
  productName: string;
  productImage: string | null;
  categoryId: mongoose.Types.ObjectId | null;
  shapeId: mongoose.Types.ObjectId | null;
  orderId: mongoose.Types.ObjectId | null;
  orderNumber: string | null;
  orderItemId: string | null;
}

const resolveProductTarget = async (
  body: Record<string, any>,
  userId: string
): Promise<{ target?: ResolvedProductTarget; status?: number; message?: string }> => {
  const rawCategoryOrProduct =
    body.categoryId ||
    body.productId ||
    body.categorySlug ||
    body.productSlug ||
    body.slug ||
    body.category ||
    "";
  const rawIdentifier = typeof rawCategoryOrProduct === "string" ? rawCategoryOrProduct.trim() : "";

  const rawShape = body.shapeId || body.shapeSlug || body.shape || "";
  const rawOrderId = typeof body.orderId === "string" ? body.orderId.trim() : "";

  let orderDoc: any = null;
  let matchedOrderItem: any = null;
  let resolvedOrderItemId: string | null = null;

  if (rawOrderId) {
    if (mongoose.Types.ObjectId.isValid(rawOrderId)) {
      orderDoc = await Order.findById(rawOrderId);
    }
    if (!orderDoc) {
      orderDoc = await Order.findOne({ orderId: rawOrderId });
    }
    if (!orderDoc) {
      return { status: 404, message: "Order not found." };
    }
    if (String(orderDoc.userId || "") !== userId) {
      return {
        status: 403,
        message: "You can only rate products from your own account orders.",
      };
    }

    const items = Array.isArray(orderDoc.items) ? orderDoc.items : [];
    const reqItemId = typeof body.orderItemId === "string" ? body.orderItemId.trim() : "";
    const reqItemIdx =
      body.itemIndex !== undefined && body.itemIndex !== "" ? Number(body.itemIndex) : NaN;

    if (reqItemId) {
      const idx = items.findIndex((it: any) => it._id && String(it._id) === reqItemId);
      if (idx >= 0) {
        matchedOrderItem = items[idx];
        resolvedOrderItemId = String(items[idx]._id);
      }
    }
    if (!matchedOrderItem && Number.isInteger(reqItemIdx) && reqItemIdx >= 0 && reqItemIdx < items.length) {
      matchedOrderItem = items[reqItemIdx];
      resolvedOrderItemId = matchedOrderItem._id
        ? String(matchedOrderItem._id)
        : `item-${reqItemIdx}`;
    }
    if (!matchedOrderItem && !rawIdentifier && items.length === 1) {
      matchedOrderItem = items[0];
      resolvedOrderItemId = matchedOrderItem._id ? String(matchedOrderItem._id) : "item-0";
    }
    if ((reqItemId || Number.isInteger(reqItemIdx)) && !matchedOrderItem) {
      return { status: 404, message: "Ordered product item not found in this order." };
    }
  }

  const categoryDoc = rawIdentifier ? await resolveCategoryDoc(rawIdentifier) : null;
  const shapeDoc =
    rawShape && typeof rawShape === "string"
      ? await resolveShapeDoc(rawShape, categoryDoc?._id)
      : null;

  if (!categoryDoc && !matchedOrderItem && !rawIdentifier) {
    return {
      status: 400,
      message: "productId, categoryId, slug, or orderId with orderItemId is required.",
    };
  }

  let productKey: string;
  if (categoryDoc) {
    productKey = shapeDoc
      ? `category:${categoryDoc._id.toString()}:shape:${shapeDoc._id.toString()}`
      : `category:${categoryDoc._id.toString()}`;
  } else if (orderDoc && resolvedOrderItemId) {
    productKey = `order:${orderDoc._id.toString()}:item:${resolvedOrderItemId}`;
  } else {
    productKey = `product:${rawIdentifier.toLowerCase()}`;
  }

  const productName =
    (typeof body.productName === "string" && body.productName.trim()) ||
    matchedOrderItem?.itemName ||
    categoryDoc?.name ||
    rawIdentifier;

  const productImage =
    (typeof body.productImage === "string" && body.productImage.trim()) ||
    matchedOrderItem?.image ||
    matchedOrderItem?.previewImage ||
    categoryDoc?.image ||
    null;

  return {
    target: {
      productKey,
      productId: categoryDoc ? categoryDoc._id.toString() : rawIdentifier || resolvedOrderItemId,
      productSlug:
        categoryDoc?.slug ||
        (typeof body.productSlug === "string" && body.productSlug.trim().toLowerCase()) ||
        (typeof body.slug === "string" && body.slug.trim().toLowerCase()) ||
        null,
      productName,
      productImage,
      categoryId: (categoryDoc?._id as mongoose.Types.ObjectId) || null,
      shapeId: (shapeDoc?._id as mongoose.Types.ObjectId) || null,
      orderId: (orderDoc?._id as mongoose.Types.ObjectId) || null,
      orderNumber: orderDoc?.orderId || null,
      orderItemId: resolvedOrderItemId,
    },
  };
};

const findOwnedRatingByIdentifier = async (userId: string, rawParam: string) => {
  const clean = rawParam.trim();
  if (!clean) return null;

  if (mongoose.Types.ObjectId.isValid(clean)) {
    const byRatingId = await ProductRating.findOne({ _id: clean, userId });
    if (byRatingId) return byRatingId;

    const byProductObjId = await ProductRating.findOne({
      userId,
      $or: [{ categoryId: clean }, { productId: clean }, { orderId: clean }],
    }).sort({ updatedAt: -1 });
    if (byProductObjId) return byProductObjId;
  }

  return await ProductRating.findOne({
    userId,
    $or: [
      { productKey: clean },
      { productKey: `product:${clean.toLowerCase()}` },
      { productSlug: clean.toLowerCase() },
      { productId: clean },
    ],
  }).sort({ updatedAt: -1 });
};

/**
 * POST /api/v1/ratings  |  POST /api/v1/auth/ratings
 * Create a rating for a product or update the authenticated user's existing rating for that product.
 */
export const upsertRating = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing.",
      });
      return;
    }

    const parsedRating = parseRatingValue(req.body.rating);
    if (parsedRating === null) {
      res.status(400).json({
        success: false,
        message: "rating must be a valid number between 1 and 5.",
      });
      return;
    }

    const resolved = await resolveProductTarget(req.body, userId);
    if (!resolved.target) {
      res.status(resolved.status || 400).json({
        success: false,
        message: resolved.message || "Invalid product details.",
      });
      return;
    }

    const title = typeof req.body.title === "string" ? req.body.title.trim() : undefined;
    const rawReview = req.body.review ?? req.body.comment;
    const review = typeof rawReview === "string" ? rawReview.trim() : undefined;

    const existing = await ProductRating.findOne({
      userId,
      productKey: resolved.target.productKey,
    });

    if (existing) {
      existing.rating = parsedRating;
      if (title !== undefined) existing.title = title;
      if (review !== undefined) existing.review = review;
      if (resolved.target.orderId && !existing.orderId) {
        existing.orderId = resolved.target.orderId;
        existing.orderNumber = resolved.target.orderNumber;
        existing.orderItemId = resolved.target.orderItemId;
      }
      await existing.save();

      const populated = await populateRating(existing._id as mongoose.Types.ObjectId);
      res.status(200).json({
        success: true,
        isUpdated: true,
        message: "Product rating updated successfully",
        data: populated,
      });
      return;
    }

    const created = await ProductRating.create({
      userId,
      ...resolved.target,
      rating: parsedRating,
      title: title ?? "",
      review: review ?? "",
    });

    const populated = await populateRating(created._id as mongoose.Types.ObjectId);
    res.status(201).json({
      success: true,
      isUpdated: false,
      message: "Product rating submitted successfully",
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/ratings  |  GET /api/v1/ratings/my  |  GET /api/v1/auth/ratings
 * Strictly returns only ratings created by the authenticated token's user.
 */
export const getMyRatings = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing.",
      });
      return;
    }

    const query: Record<string, any> = { userId };

    const productFilter =
      (req.query.productId as string) ||
      (req.query.categoryId as string) ||
      (req.query.slug as string);
    if (productFilter && productFilter.trim()) {
      const clean = productFilter.trim();
      const orClauses: Record<string, any>[] = [
        { productId: clean },
        { productSlug: clean.toLowerCase() },
        { productKey: clean },
      ];
      if (mongoose.Types.ObjectId.isValid(clean)) {
        orClauses.push({ categoryId: clean });
      } else {
        const cat = await resolveCategoryDoc(clean);
        if (cat) orClauses.push({ categoryId: cat._id });
      }
      query.$or = orClauses;
    }

    if (req.query.orderId && typeof req.query.orderId === "string" && req.query.orderId.trim()) {
      const ordId = req.query.orderId.trim();
      if (mongoose.Types.ObjectId.isValid(ordId)) {
        query.orderId = ordId;
      } else {
        query.orderNumber = ordId;
      }
    }

    const ratings = await ProductRating.find(query)
      .populate("categoryId", "name slug image status")
      .populate("shapeId", "name slug image status")
      .sort({ updatedAt: -1 });

    res.status(200).json({
      success: true,
      count: ratings.length,
      data: ratings,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/ratings/product/:productId  |  GET /api/v1/auth/ratings/product/:productId
 * Returns only the authenticated user's own rating for the specified product.
 */
export const getMyProductRating = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing.",
      });
      return;
    }

    const rawProduct = resolveParam(req.params.productId);
    if (!rawProduct) {
      res.status(400).json({
        success: false,
        message: "productId parameter is required.",
      });
      return;
    }

    const catDoc = await resolveCategoryDoc(rawProduct);
    const orClauses: Record<string, any>[] = [
      { productId: rawProduct },
      { productSlug: rawProduct.toLowerCase() },
      { productKey: rawProduct },
      { productKey: `product:${rawProduct.toLowerCase()}` },
    ];
    if (catDoc) {
      orClauses.push({ categoryId: catDoc._id });
      orClauses.push({ productKey: `category:${catDoc._id.toString()}` });
    }

    const ratingDoc = await ProductRating.findOne({ userId, $or: orClauses })
      .populate("categoryId", "name slug image status")
      .populate("shapeId", "name slug image status")
      .sort({ updatedAt: -1 });

    res.status(200).json({
      success: true,
      hasRated: Boolean(ratingDoc),
      data: ratingDoc || null,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/ratings/:id  |  GET /api/v1/auth/ratings/:id
 * Returns a single rating only if it belongs to the authenticated user's token.
 */
export const getMyRatingById = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing.",
      });
      return;
    }

    const idParam = resolveParam(req.params.id);
    const doc = await findOwnedRatingByIdentifier(userId, idParam);

    if (!doc) {
      res.status(404).json({
        success: false,
        message: "Rating not found for your account.",
      });
      return;
    }

    const populated = await populateRating(doc._id as mongoose.Types.ObjectId);
    res.status(200).json({
      success: true,
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};

const applyRatingUpdates = async (
  req: Request,
  res: Response,
  lookupIdentifier: string
): Promise<void> => {
  const userId = getAuthenticatedUserId(req);
  if (!userId) {
    res.status(401).json({
      success: false,
      message: "Authentication required. Valid user token is missing.",
    });
    return;
  }

  const existing = await findOwnedRatingByIdentifier(userId, lookupIdentifier);
  if (!existing) {
    res.status(404).json({
      success: false,
      message: "Rating not found for your account.",
    });
    return;
  }

  if (req.body.rating !== undefined) {
    const parsedRating = parseRatingValue(req.body.rating);
    if (parsedRating === null) {
      res.status(400).json({
        success: false,
        message: "rating must be a valid number between 1 and 5.",
      });
      return;
    }
    existing.rating = parsedRating;
  }

  if (typeof req.body.title === "string") {
    existing.title = req.body.title.trim();
  }

  const rawReview = req.body.review ?? req.body.comment;
  if (typeof rawReview === "string") {
    existing.review = rawReview.trim();
  }

  await existing.save();

  const populated = await populateRating(existing._id as mongoose.Types.ObjectId);
  res.status(200).json({
    success: true,
    message: "Product rating updated successfully",
    data: populated,
  });
};

/**
 * PUT / PATCH /api/v1/ratings/:id
 * Updates an existing rating owned by the authenticated user.
 */
export const updateRating = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await applyRatingUpdates(req, res, resolveParam(req.params.id));
  } catch (error) {
    next(error);
  }
};

/**
 * PUT / PATCH /api/v1/ratings/product/:productId
 * Updates an existing product rating owned by the authenticated user.
 */
export const updateRatingByProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await applyRatingUpdates(req, res, resolveParam(req.params.productId));
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/ratings/:id
 * Deletes a rating only if owned by the authenticated user.
 */
export const deleteRating = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing.",
      });
      return;
    }

    const doc = await findOwnedRatingByIdentifier(userId, resolveParam(req.params.id));
    if (!doc) {
      res.status(404).json({
        success: false,
        message: "Rating not found for your account.",
      });
      return;
    }

    await ProductRating.deleteOne({ _id: doc._id, userId });

    res.status(200).json({
      success: true,
      message: "Product rating deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};
