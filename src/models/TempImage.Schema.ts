import mongoose, { Document, Schema } from "mongoose";

export interface ITempImage extends Document {
  imageId: string;
  sessionId: string;
  userId?: string | null;
  filename: string;
  originalName: string;
  mimetype: string;
  size: number;
  storagePath: string;
  lastActivityAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const TempImageSchema = new Schema<ITempImage>(
  {
    imageId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    userId: {
      type: String,
      default: null,
      index: true,
    },
    filename: {
      type: String,
      required: true,
      index: true,
    },
    originalName: {
      type: String,
      default: "",
    },
    mimetype: {
      type: String,
      default: "image/png",
    },
    size: {
      type: Number,
      default: 0,
    },
    storagePath: {
      type: String,
      required: true,
    },
    lastActivityAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

export const TempImage = mongoose.model<ITempImage>("TempImage", TempImageSchema);
export default TempImage;
