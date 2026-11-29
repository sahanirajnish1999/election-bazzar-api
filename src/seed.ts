import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import { connectDB } from "./config/db";
import { Offer } from "./models/Offer.Schema";
import { Coupon } from "./models/Coupon.Schema";
import { createOfferWithCoupon } from "./services/offerService";

export const seedOffers = async () => {
  console.log("\n==================================================");
  console.log("🌱 SEEDING FESTIVAL OFFERS & PROMOTIONAL COUPONS");
  console.log("==================================================\n");

  try {
    await connectDB();
    console.log("✅ Connected to MongoDB successfully.\n");

    await Offer.deleteMany({});
    await Coupon.deleteMany({});
    console.log("🧹 Cleared old offers and coupons for fresh seed.\n");

    const now = new Date();

    // 1. DIWALI MEGA SALE (ACTIVE)
    const diwaliStartDate = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    const diwaliExpiryDate = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000);

    const diwali = await createOfferWithCoupon({
      festivalName: "Diwali",
      title: "Diwali Mega Festive Dhamaka - 25% Off",
      description: "Celebrate the Festival of Lights with 25% discount on all custom acrylic prints, wall photo displays, and designer frames!",
      startDate: diwaliStartDate,
      expiryDate: diwaliExpiryDate,
      couponCode: "DIWALI2026-FEST25",
      discountType: "percentage",
      discountValue: 25,
      minOrderAmount: 499,
      maxDiscountAmount: 1000,
      redirectUrl: "/categories/acrylic-prints",
      image: "https://images.unsplash.com/photo-1514565131-fce0801e5785?w=1200&auto=format&fit=crop&q=80",
      usageLimit: 500,
      isActive: true,
    });
    await Offer.findByIdAndUpdate(diwali.offer._id, { usageCount: 24 });
    await Coupon.findByIdAndUpdate(diwali.coupon._id, { usageCount: 24 });
    console.log(`✅ [1/5] Active Offer Created: "${diwali.offer.title}" (Code: ${diwali.offer.couponCode})`);

    // 2. HOLI COLORS SPECIAL (ACTIVE - FLAT DISCOUNT)
    const holiStartDate = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000);
    const holiExpiryDate = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);

    const holi = await createOfferWithCoupon({
      festivalName: "Holi",
      title: "Holi Colors of Joy - Flat ₹200 Off",
      description: "Splash vibrant colors into your home! Get flat ₹200 off on all canvas prints, hexagon frames, and collage boards.",
      startDate: holiStartDate,
      expiryDate: holiExpiryDate,
      couponCode: "HOLI200-COLOR",
      discountType: "flat",
      discountValue: 200,
      minOrderAmount: 799,
      redirectUrl: "/categories/canvas-prints",
      image: "https://images.unsplash.com/photo-1576487248805-cf45f6bcc67f?w=1200&auto=format&fit=crop&q=80",
      usageLimit: 300,
      isActive: true,
    });
    await Offer.findByIdAndUpdate(holi.offer._id, { usageCount: 15 });
    await Coupon.findByIdAndUpdate(holi.coupon._id, { usageCount: 15 });
    console.log(`✅ [2/5] Active Offer Created: "${holi.offer.title}" (Code: ${holi.offer.couponCode})`);

    // 3. NEW YEAR BUMPER SALE (ACTIVE)
    const newYearStartDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    const newYearExpiryDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const newYear = await createOfferWithCoupon({
      festivalName: "New Year",
      title: "New Year 2027 Mega Bash - 30% Off",
      description: "Welcome 2027 with customized calendars, photo tiles, and memorable photo books for friends and family.",
      startDate: newYearStartDate,
      expiryDate: newYearExpiryDate,
      couponCode: "NEWYEAR27-30OFF",
      discountType: "percentage",
      discountValue: 30,
      minOrderAmount: 999,
      maxDiscountAmount: 1500,
      redirectUrl: "/categories/photo-tiles",
      image: "https://images.unsplash.com/photo-1467810563316-b5476525c0f9?w=1200&auto=format&fit=crop&q=80",
      usageLimit: 1000,
      isActive: true,
    });
    await Offer.findByIdAndUpdate(newYear.offer._id, { usageCount: 42 });
    await Coupon.findByIdAndUpdate(newYear.coupon._id, { usageCount: 42 });
    console.log(`✅ [3/5] Active Offer Created: "${newYear.offer.title}" (Code: ${newYear.offer.couponCode})`);

    // 4. CHRISTMAS WINTER SALE (UPCOMING)
    const christmasStartDate = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
    const christmasExpiryDate = new Date(now.getTime() + 25 * 24 * 60 * 60 * 1000);

    const christmas = await createOfferWithCoupon({
      festivalName: "Christmas",
      title: "Christmas Warm Wishes & Winter Sale - 20% Off",
      description: "Upcoming holiday special! Share warm memories with wooden photo blocks, holiday ornaments, and keepsake albums.",
      startDate: christmasStartDate,
      expiryDate: christmasExpiryDate,
      couponCode: "XMAS2026-JOY20",
      discountType: "percentage",
      discountValue: 20,
      minOrderAmount: 400,
      maxDiscountAmount: 800,
      redirectUrl: "/categories/photo-blocks",
      image: "https://images.unsplash.com/photo-1543258103-a62bdc069871?w=1200&auto=format&fit=crop&q=80",
      usageLimit: 400,
      isActive: true,
    });
    console.log(`✅ [4/5] Upcoming Offer Created: "${christmas.offer.title}" (Code: ${christmas.offer.couponCode})`);

    // 5. INDEPENDENCE DAY AZADI SALE (EXPIRED)
    const azadiStartDate = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000);
    const azadiExpiryDate = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);

    const azadi = await createOfferWithCoupon({
      festivalName: "Independence Day",
      title: "Independence Day Azadi Super Sale - Flat ₹150 Off",
      description: "Patriotic celebrations discount on election posters, campaign boards, and banners.",
      startDate: azadiStartDate,
      expiryDate: azadiExpiryDate,
      couponCode: "AZADI79-SUPER",
      discountType: "flat",
      discountValue: 150,
      minOrderAmount: 500,
      redirectUrl: "/categories/wall-display",
      image: "https://images.unsplash.com/photo-1532375810709-75b1da00537c?w=1200&auto=format&fit=crop&q=80",
      usageLimit: 200,
      isActive: true,
    });
    await Offer.findByIdAndUpdate(azadi.offer._id, { usageCount: 200 });
    await Coupon.findByIdAndUpdate(azadi.coupon._id, { usageCount: 200 });
    console.log(`✅ [5/5] Expired Offer Created: "${azadi.offer.title}" (Code: ${azadi.offer.couponCode})`);

    console.log("\n==================================================");
    console.log("🎉 SEEDING COMPLETED SUCCESSFULLY!");
    console.log("==================================================");

    process.exit(0);
  } catch (err: any) {
    console.error("❌ Seeding failed:", err);
    process.exit(1);
  }
};

if (require.main === module) {
  seedOffers();
}
