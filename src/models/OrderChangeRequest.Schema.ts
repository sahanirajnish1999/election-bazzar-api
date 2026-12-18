import mongoose, { Document, Schema, Types } from "mongoose";

export const ORDER_CHANGE_TYPES = [
  "image_change",
  "text_change",
  "size_change",
  "address_change",
  "design_change",
  "other",
] as const;

export const ORDER_CHANGE_STATUSES = [
  "pending",
  "in_review",
  "approved",
  "rejected",
  "completed",
] as const;

export type OrderChangeType = (typeof ORDER_CHANGE_TYPES)[number];
export type OrderChangeStatus = (typeof ORDER_CHANGE_STATUSES)[number];

export interface IOrderChangeRequest extends Document {
  requestId: string;
  order: Types.ObjectId;
  orderId: string;
  orderItemId?: string | null;
  userId?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  changeType: OrderChangeType;
  message: string;
  newImages: string[];
  requestedChanges: Record<string, any>;
  status: OrderChangeStatus;
  adminNotes: string;
  reviewedBy?: Types.ObjectId | null;
  reviewedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const OrderChangeRequestSchema = new Schema<IOrderChangeRequest>(
  {
    requestId: {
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
    orderId: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    orderItemId: {
      type: String,
      default: null,
      trim: true,
    },
    userId: {
      type: String,
      default: null,
      index: true,
      trim: true,
    },
    customerName: {
      type: String,
      default: null,
      trim: true,
    },
    customerEmail: {
      type: String,
      default: null,
      trim: true,
    },
    customerPhone: {
      type: String,
      default: null,
      trim: true,
    },
    changeType: {
      type: String,
      enum: ORDER_CHANGE_TYPES,
      default: "image_change",
    },
    message: {
      type: String,
      required: [true, "Change instructions/message is required"],
      trim: true,
      maxlength: [2000, "Message cannot exceed 2000 characters"],
    },
    newImages: {
      type: [String],
      default: [],
    },
    requestedChanges: {
      type: Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ORDER_CHANGE_STATUSES,
      default: "pending",
      index: true,
    },
    adminNotes: {
      type: String,
      default: "",
      trim: true,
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
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

OrderChangeRequestSchema.index({ order: 1, createdAt: -1 });

export const OrderChangeRequest = mongoose.model<IOrderChangeRequest>(
  "OrderChangeRequest",
  OrderChangeRequestSchema,
);

export default OrderChangeRequest;
