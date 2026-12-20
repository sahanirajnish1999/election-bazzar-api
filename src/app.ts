import express from "express";
import dotenv from "dotenv";
dotenv.config();
import cors from "cors";
import path from "path";
import { requestLogger } from "./requestLogger";
import { isOriginAllowed } from "./utils/corsHelper";

import categoryRoutes from "./routes/categoryRoutes";
import productRoutes from "./routes/productRoutes";
import shapeRoutes from "./routes/shapeRoutes";
import adminRoutes from "./routes/adminRoutes";
import authRoutes from "./routes/authRoutes";
import featureRoutes from "./routes/featureRoutes";
import priceRoutes from "./routes/priceRoutes";
import detailRoutes from "./routes/detailRoutes";
import cartRoutes from "./routes/cartRoutes";
import orderRoutes from "./routes/orderRoutes";
import wishlistRoutes from "./routes/wishlistRoutes";
import compareRoutes from "./routes/compareRoutes";
import imageRoutes from "./routes/imageRoutes";
import newsletterRoutes from "./routes/newsletterRoutes";
import offerRoutes from "./routes/offerRoutes";
import complaintRoutes from "./routes/complaintRoutes";
import ratingRoutes from "./routes/ratingRoutes";
import addressRoutes from "./routes/addressRoutes";

const app = express();

app.use(requestLogger);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "Accept",
      "x-session-id",
      "X-Session-Id",
      "session-id",
      "x-auth-token",
      "X-Auth-Token",
      "token",
    ],
    exposedHeaders: ["X-Canvas-Session"],
    credentials: true,
  }),
);

app.use(express.json({ limit: "100mb" }));
app.use(express.urlencoded({ extended: true, limit: "100mb" }));
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

// API Routes
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/categories", categoryRoutes);
app.use("/api/v1/products", productRoutes);
app.use("/api/v1/shapes", shapeRoutes);
app.use("/api/v1/features", featureRoutes);
app.use("/api/v1/prices", priceRoutes);
app.use("/api/v1/pricing", priceRoutes);
app.use("/api/v1/details", detailRoutes);
app.use("/api/v1/cart", cartRoutes);
app.use("/api/v1/orders", orderRoutes);
app.use("/api/v1/wishlist", wishlistRoutes);
app.use("/api/v1/compare", compareRoutes);
app.use("/api/v1/images", imageRoutes);
app.use("/api/v1/newsletter", newsletterRoutes);
app.use("/api/v1/offers", offerRoutes);
app.use("/api/v1/coupons", offerRoutes);
app.use("/api/v1/complaints", complaintRoutes);
app.use("/api/v1/ratings", ratingRoutes);
app.use("/api/v1/addresses", addressRoutes);
app.use("/api/offers", offerRoutes);
app.use("/api/coupons", offerRoutes);

app.use((err: any, req: any, res: any, _next: any) => {
  const statusCode = err.status || 500;
  console.log("\n");
  console.log("❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌");
  console.log("🔥 API ERROR");
  console.log("────────────────────────────────────────────");
  console.log(`📍 Route   : ${req.method} ${req.originalUrl}`);
  console.log(`📦 Status  : ${statusCode}`);
  console.log(`💥 Message : ${err.message}`);
  console.log(`📄 Stack`);
  console.error(err.stack);
  console.log("❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌❌\n");

  res.status(statusCode).json({
    success: false,
    message: err.message,
  });
});

export default app;
