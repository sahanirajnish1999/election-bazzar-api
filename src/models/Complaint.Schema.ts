import mongoose, { Document, Schema, Types } from "mongoose";

export const COMPLAINT_REASONS = [
  "Wrong Product",
  "Damaged",
  "Defective",
  "Missing Item",
  "Size/Color Mismatch",
  "Other",
] as const;

export const COMPLAINT_STATUSES = [
  "Pending",
  "Under Review",
  "Approved",
  "Rejected",
  "Resolved",
] as const;

export type ComplaintReason = (typeof COMPLAINT_REASONS)[number];
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export interface IComplaintImageFile {
  url: string;
  key: string;
  originalName: string;
  mimetype: string;
  size: number;
  storageProvider: "s3" | "local";
}

export interface IComplaint extends Document {
  complaintId: string;
  order: Types.ObjectId;
  orderNumber: string;
  orderItemId: string;
  customer: Types.ObjectId;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  productName: string;
  productImage?: string | null;
  productPrice: number;
  productQuantity: number;
  productSpecs?: Record<string, any>;
  reason: ComplaintReason;
  description: string;
  images: string[];
  imageFiles: IComplaintImageFile[];
  status: ComplaintStatus;
  adminRemarks: string;
  reviewedBy?: Types.ObjectId | null;
  reviewedAt?: Date | null;
  resolvedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ComplaintImageFileSchema = new Schema<IComplaintImageFile>(
  {
    url: { type: String, required: true },
    key: { type: String, required: true },
    originalName: { type: String, default: "" },
    mimetype: { type: String, default: "image/jpeg" },
    size: { type: Number, default: 0 },
    storageProvider: { type: String, enum: ["s3", "local"], default: "s3" },
  },
  { _id: false },
);

const ComplaintSchema = new Schema<IComplaint>(
  {
    complaintId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    order: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      index: true,
    },
    orderNumber: {
      type: String,
      required: true,
      index: true,
    },
    orderItemId: {
      type: String,
      required: true,
      trim: true,
    },
    customer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    customerId: {
      type: String,
      required: true,
      index: true,
    },
    customerName: {
      type: String,
      default: "Customer",
      trim: true,
    },
    customerEmail: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
    },
    customerPhone: {
      type: String,
      default: "",
      trim: true,
    },
    productName: {
      type: String,
      required: true,
      trim: true,
    },
    productImage: {
      type: String,
      default: null,
    },
    productPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    productQuantity: {
      type: Number,
      default: 1,
      min: 1,
    },
    productSpecs: {
      type: Schema.Types.Mixed,
      default: {},
    },
    reason: {
      type: String,
      required: [true, "Complaint reason is required"],
      enum: COMPLAINT_REASONS,
      index: true,
    },
    description: {
      type: String,
      required: [true, "Complaint description is required"],
      trim: true,
      maxlength: [2500, "Description cannot exceed 2500 characters"],
    },
    images: {
      type: [String],
      default: [],
      validate: {
        validator: (arr: string[]) => !arr || arr.length <= 5,
        message: "You can upload a maximum of 5 images per complaint",
      },
    },
    imageFiles: {
      type: [ComplaintImageFileSchema],
      default: [],
    },
    status: {
      type: String,
      enum: COMPLAINT_STATUSES,
      default: "Pending",
      index: true,
    },
    adminRemarks: {
      type: String,
      trim: true,
      default: "",
      maxlength: [2000, "Admin remarks cannot exceed 2000 characters"],
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Prevent duplicate complaints for the same ordered product within an order
ComplaintSchema.index({ order: 1, orderItemId: 1 }, { unique: true });

export const Complaint = mongoose.model<IComplaint>("Complaint", ComplaintSchema);
export default Complaint;
