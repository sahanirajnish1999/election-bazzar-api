import mongoose, { Document, Schema, Types } from "mongoose";

export interface ICoupon extends Document {
  _id: Types.ObjectId;
  code: string;
  offerId?: Types.ObjectId;
  discountType: "percentage" | "flat";
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount?: number | null;
  startDate: Date;
  expiryDate: Date;
  usageLimit?: number | null;
  usageCount: number;
  isActive: boolean;
  festivalName?: string;
  title?: string;
  description?: string;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  status?: "upcoming" | "active" | "expired" | "disabled";
}

const CouponSchema = new Schema<ICoupon>(
  {
    code: {
      type: String,
      required: [true, "Coupon code is required"],
      unique: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    offerId: {
      type: Schema.Types.ObjectId,
      ref: "Offer",
      index: true,
      default: null,
    },
    discountType: {
      type: String,
      enum: ["percentage", "flat"],
      default: "percentage",
    },
    discountValue: {
      type: Number,
      required: [true, "Discount value is required"],
      min: [0, "Discount value cannot be negative"],
    },
    minOrderAmount: {
      type: Number,
      default: 0,
      min: [0, "Minimum order amount cannot be negative"],
    },
    maxDiscountAmount: {
      type: Number,
      default: null,
      min: [0, "Maximum discount cannot be negative"],
    },
    startDate: {
      type: Date,
      required: [true, "Start date is required"],
    },
    expiryDate: {
      type: Date,
      required: [true, "Expiry date is required"],
      index: true,
    },
    usageLimit: {
      type: Number,
      default: null,
      min: [1, "Usage limit must be at least 1"],
    },
    usageCount: {
      type: Number,
      default: 0,
      min: [0, "Usage count cannot be negative"],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    festivalName: {
      type: String,
      trim: true,
      default: "",
    },
    title: {
      type: String,
      trim: true,
      default: "",
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Virtual status computed from time and active flag
CouponSchema.virtual("status").get(function (this: ICoupon) {
  if (!this.isActive) return "disabled";
  const now = new Date();
  if (this.startDate && new Date(this.startDate) > now) return "upcoming";
  if (this.expiryDate && new Date(this.expiryDate) < now) return "expired";
  if (this.usageLimit && this.usageCount >= this.usageLimit) return "expired";
  return "active";
});

export const Coupon = mongoose.model<ICoupon>("Coupon", CouponSchema);
export default Coupon;
