import mongoose, { Document, Schema, Types } from "mongoose";

export interface IProductRating extends Document {
  userId: string;
  productKey: string;
  productId?: string | null;
  productSlug?: string | null;
  productName: string;
  productImage?: string | null;
  categoryId?: Types.ObjectId | null;
  shapeId?: Types.ObjectId | null;
  orderId?: Types.ObjectId | null;
  orderNumber?: string | null;
  orderItemId?: string | null;
  rating: number;
  title?: string;
  review?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProductRatingSchema = new Schema<IProductRating>(
  {
    userId: {
      type: String,
      required: [true, "User ID is required"],
      index: true,
      trim: true,
    },
    productKey: {
      type: String,
      required: [true, "Product key is required"],
      trim: true,
      index: true,
    },
    productId: {
      type: String,
      trim: true,
      default: null,
      index: true,
    },
    productSlug: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
      index: true,
    },
    productName: {
      type: String,
      required: [true, "Product name is required"],
      trim: true,
    },
    productImage: {
      type: String,
      default: null,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      default: null,
      index: true,
    },
    shapeId: {
      type: Schema.Types.ObjectId,
      ref: "Shape",
      default: null,
    },
    orderId: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      default: null,
      index: true,
    },
    orderNumber: {
      type: String,
      trim: true,
      default: null,
    },
    orderItemId: {
      type: String,
      trim: true,
      default: null,
    },
    rating: {
      type: Number,
      required: [true, "Rating value is required"],
      min: [1, "Rating must be at least 1"],
      max: [5, "Rating cannot exceed 5"],
    },
    title: {
      type: String,
      trim: true,
      maxlength: [150, "Title cannot exceed 150 characters"],
      default: "",
    },
    review: {
      type: String,
      trim: true,
      maxlength: [2000, "Review cannot exceed 2000 characters"],
      default: "",
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// One rating per user token per product; listing is always token-scoped
ProductRatingSchema.index({ userId: 1, productKey: 1 }, { unique: true });
ProductRatingSchema.index({ userId: 1, updatedAt: -1 });

export const ProductRating = mongoose.model<IProductRating>(
  "ProductRating",
  ProductRatingSchema
);
export default ProductRating;
