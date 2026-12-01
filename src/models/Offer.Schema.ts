import mongoose, { Document, Schema, Types } from "mongoose";

export interface IOffer extends Document {
  _id: Types.ObjectId;
  festivalName: string;
  title: string;
  description?: string;
  startDate: Date;
  expiryDate: Date;
  coupon?: Types.ObjectId;
  couponCode: string;
  image?: string | null;
  redirectUrl?: string;
  discountType: "percentage" | "flat";
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
  usageCount: number;
  isActive: boolean;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  status?: "upcoming" | "active" | "expired" | "disabled";
}

const OfferSchema = new Schema<IOffer>(
  {
    festivalName: {
      type: String,
      required: [true, "Festival name is required"],
      trim: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, "Offer title is required"],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    startDate: {
      type: Date,
      required: [true, "Offer start date is required"],
    },
    expiryDate: {
      type: Date,
      required: [true, "Offer expiry date & time is required"],
      index: true,
    },
    coupon: {
      type: Schema.Types.ObjectId,
      ref: "Coupon",
      index: true,
    },
    couponCode: {
      type: String,
      required: [true, "Coupon code is required"],
      uppercase: true,
      trim: true,
      index: true,
    },
    image: {
      type: String,
      default: null,
    },
    redirectUrl: {
      type: String,
      trim: true,
      default: "",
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
      default: 10,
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

// Virtual status computed from current time vs start/expiry
OfferSchema.virtual("status").get(function (this: IOffer) {
  if (!this.isActive) return "disabled";
  const now = new Date();
  if (this.startDate && new Date(this.startDate) > now) return "upcoming";
  if (this.expiryDate && new Date(this.expiryDate) < now) return "expired";
  if (this.usageLimit && this.usageCount >= this.usageLimit) return "expired";
  return "active";
});

export const Offer = mongoose.model<IOffer>("Offer", OfferSchema);
export default Offer;
