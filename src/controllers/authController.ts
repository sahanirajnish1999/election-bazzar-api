import { Request, Response, NextFunction } from "express";
import { User, IUser } from "../models/User.Schema";
import { Otp } from "../models/Otp.Schema";
import { generateUserToken } from "../utils/jwtHelper";
import { saveBase64Image, isBase64DataUrl } from "../utils/fileUpload";
import { sendOtpEmail } from "../services/emailOtpService";
import {
  normalizeUserAddress,
  resolveUserAddresses,
  upsertUserAddress,
} from "../utils/addressHelper";

const buildUserProfilePayload = async (user: IUser) => {
  const { addresses, primaryAddress } = await resolveUserAddresses(user);
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    profileImage: user.profileImage || "",
    isVerified: user.isVerified,
    role: user.role,
    address: primaryAddress,
    addresses,
    createdAt: user.createdAt,
  };
};

// In-memory cache for fast OTP validation
const memoryOtpStore = new Map<string, { otp: string; expiresAt: number }>();

const getBaseUrl = (req: Request): string => {
  const forwardedProto = req.headers["x-forwarded-proto"] as string;
  const protocol = forwardedProto || req.protocol || "http";
  const host = req.get("host") || "localhost:5001";
  return `${protocol}://${host}`;
};

/**
 * POST /api/v1/auth/send-otp
 * Generates and sends a 6-digit OTP to user mobile
 */
export const sendOtp = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { mobile, firstName, lastName, email } = req.body;

    // Strict validation: Email is mandatory
    if (!email || typeof email !== "string" || !email.trim()) {
      res.status(400).json({
        success: false,
        message: "Email address is required to receive verification OTP.",
      });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      res.status(400).json({
        success: false,
        message: "Please enter a valid email address (e.g. name@example.com).",
      });
      return;
    }

    if (!mobile || typeof mobile !== "string" || !mobile.trim()) {
      res.status(400).json({
        success: false,
        message: "Mobile number is required.",
      });
      return;
    }

    const cleanMobile = mobile.trim().replace(/[^0-9+]/g, "");
    const displayName = `${firstName || ""} ${lastName || ""}`.trim();

    // Generate secure 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // 1. Store in memory for instant lookup (keyed by mobile and email)
    memoryOtpStore.set(cleanMobile, {
      otp,
      expiresAt: expiresAt.getTime(),
    });
    if (cleanEmail) {
      memoryOtpStore.set(cleanEmail, {
        otp,
        expiresAt: expiresAt.getTime(),
      });
    }

    // 2. Persist in MongoDB with TTL index
    try {
      await Otp.findOneAndUpdate(
        { mobile: cleanMobile },
        {
          mobile: cleanMobile,
          email: cleanEmail,
          otp,
          expiresAt,
          createdAt: new Date(),
        },
        { upsert: true, new: true }
      );
    } catch (dbErr) {
      console.warn("[AUTH] Failed to persist OTP to DB, relying on memory store:", dbErr);
    }

    // 3. Dispatch Email OTP via separate email service
    let emailSent = false;
    if (cleanEmail) {
      try {
        const emailRes = await sendOtpEmail({
          to: cleanEmail,
          name: displayName || "Customer",
          otp,
          expiryMinutes: 10,
        });
        emailSent = emailRes.success;
      } catch (mailErr) {
        console.error("[AUTH] Error invoking sendOtpEmail:", mailErr);
      }
    }

    // Development & test logging
    console.log(`\n========================================`);
    console.log(`📲 [AUTH OTP] Mobile   : ${cleanMobile}`);
    console.log(`📧 [AUTH OTP] Email    : ${cleanEmail || "N/A"} (Sent: ${emailSent})`);
    console.log(`🔑 [AUTH OTP] Code     : ${otp}`);
    console.log(`⏳ [AUTH OTP] Expires  : 10 minutes`);
    console.log(`========================================\n`);

    res.status(200).json({
      success: true,
      message: cleanEmail
        ? `OTP has been sent to your email (${cleanEmail}).`
        : "OTP sent successfully to your mobile number.",
      emailSent,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/auth/verify-otp
 * Verifies OTP code and returns signed JWT token + user profile
 */
export const verifyOtp = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { mobile, otp, firstName, lastName, name, email } = req.body;

    if ((!mobile && !email) || !otp) {
      res.status(400).json({
        success: false,
        message: "Mobile number or Email and OTP code are required",
      });
      return;
    }

    const cleanMobile = mobile ? String(mobile).trim().replace(/[^0-9+]/g, "") : "";
    const cleanEmail = email && typeof email === "string" ? email.toLowerCase().trim() : "";
    const cleanOtp = String(otp).trim();

    let isValid = false;

    // Temporary static OTP for verification regardless of environment
    if (cleanOtp === "111111") {
      isValid = true;
    }

    // 1. Check in-memory store by mobile or email
    if (!isValid && cleanMobile) {
      const memoryRecord = memoryOtpStore.get(cleanMobile);
      if (memoryRecord && memoryRecord.otp === cleanOtp && Date.now() <= memoryRecord.expiresAt) {
        isValid = true;
        memoryOtpStore.delete(cleanMobile);
      }
    }
    if (!isValid && cleanEmail) {
      const memoryRecord = memoryOtpStore.get(cleanEmail);
      if (memoryRecord && memoryRecord.otp === cleanOtp && Date.now() <= memoryRecord.expiresAt) {
        isValid = true;
        memoryOtpStore.delete(cleanEmail);
      }
    }

    // 2. Check MongoDB collection if memory missed
    if (!isValid) {
      const orConditions: any[] = [];
      if (cleanMobile) orConditions.push({ mobile: cleanMobile, otp: cleanOtp });
      if (cleanEmail) orConditions.push({ email: cleanEmail, otp: cleanOtp });

      if (orConditions.length > 0) {
        const dbRecord = await Otp.findOne({ $or: orConditions });
        if (dbRecord && new Date(dbRecord.expiresAt).getTime() > Date.now()) {
          isValid = true;
          await Otp.deleteOne({ _id: dbRecord._id });
        }
      }
    }

    if (!isValid) {
      res.status(400).json({
        success: false,
        message: "Invalid OTP code or OTP expired. Please try again.",
      });
      return;
    }

    // Determine full name
    const computedName =
      (name && String(name).trim()) ||
      `${firstName || ""} ${lastName || ""}`.trim() ||
      "Studio Member";

    // Find existing user by mobile or email
    let user: IUser | null = await User.findOne({ mobile: cleanMobile });
    if (!user && cleanEmail) {
      user = await User.findOne({ email: cleanEmail });
    }

    if (!user) {
      user = await User.create({
        name: computedName,
        firstName: firstName || computedName.split(" ")[0] || "",
        lastName: lastName || computedName.split(" ").slice(1).join(" ") || "",
        email: cleanEmail,
        mobile: cleanMobile,
        profileImage: "",
        isVerified: true,
        role: "user",
      });
    } else {
      let shouldSave = false;
      if (!user.isVerified) {
        user.isVerified = true;
        shouldSave = true;
      }
      if (cleanEmail && !user.email) {
        user.email = cleanEmail;
        shouldSave = true;
      }
      if (
        computedName &&
        computedName !== "Studio Member" &&
        (!user.name || user.name === "Studio Member")
      ) {
        user.name = computedName;
        shouldSave = true;
      }
      if (shouldSave) {
        await user.save();
      }
    }

    // Sign JWT token
    const token = generateUserToken({
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      name: user.name,
    });

    const profileData = await buildUserProfilePayload(user);

    res.status(200).json({
      success: true,
      token,
      data: profileData,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/auth/profile
 * Retrieves profile of authenticated user
 */
export const getProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Please login with a valid authorization token",
      });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({
        success: false,
        message: "User profile not found",
      });
      return;
    }

    const profileData = await buildUserProfilePayload(user);

    res.status(200).json({
      success: true,
      data: profileData,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/auth/profile
 * Updates profile details (name, email, mobile, address/addresses)
 */
export const updateProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Please login with a valid authorization token",
      });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({
        success: false,
        message: "User profile not found",
      });
      return;
    }

    const {
      name,
      email,
      mobile,
      phone,
      firstName,
      lastName,
      address,
      addresses,
      streetAddress,
      street,
      addressLine,
      locality,
      city,
      state,
      stateName,
      pincode,
      zipCode,
      postalCode,
      country,
    } = req.body;

    if (name && typeof name === "string") user.name = name.trim();
    if (firstName && typeof firstName === "string") user.firstName = firstName.trim();
    if (lastName && typeof lastName === "string") user.lastName = lastName.trim();
    if (email && typeof email === "string") user.email = email.toLowerCase().trim();

    const targetMobile = mobile || phone;
    if (targetMobile && typeof targetMobile === "string") {
      user.mobile = targetMobile.trim();
    }

    if (Array.isArray(addresses)) {
      const normalizedList = addresses
        .map((addr: any) =>
          normalizeUserAddress(addr, { name: user.name, mobile: user.mobile })
        )
        .filter((addr): addr is NonNullable<typeof addr> => addr !== null);

      if (normalizedList.length > 0 && !normalizedList.some((a) => a.isDefault)) {
        normalizedList[0].isDefault = true;
      }
      user.addresses = normalizedList;
    } else if (address && typeof address === "object") {
      upsertUserAddress(user, address, { setDefault: true, replaceDefault: true });
    } else if (
      [
        streetAddress,
        address,
        street,
        addressLine,
        locality,
        city,
        state,
        stateName,
        pincode,
        zipCode,
        postalCode,
      ].some((v) => typeof v === "string" && v.trim().length > 0)
    ) {
      upsertUserAddress(
        user,
        {
          fullName: user.name,
          phone: user.mobile,
          streetAddress,
          address: typeof address === "string" ? address : undefined,
          street,
          addressLine,
          locality,
          city,
          state,
          stateName,
          pincode,
          zipCode,
          postalCode,
          country,
        },
        { setDefault: true, replaceDefault: true }
      );
    }

    await user.save();

    const profileData = await buildUserProfilePayload(user);

    res.status(200).json({
      success: true,
      data: profileData,
      message: "Profile updated successfully",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/auth/profile/image
 * Uploads user avatar photo (multipart or base64) and saves to profile
 */
export const uploadProfileImage = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Please login with a valid authorization token",
      });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({
        success: false,
        message: "User profile not found",
      });
      return;
    }

    const baseUrl = getBaseUrl(req);
    let imageUrl = "";

    // 1. Multipart file upload (supports .single, .any array, and .fields object map)
    let file: Express.Multer.File | null = req.file || null;
    if (!file && req.files) {
      if (Array.isArray(req.files)) {
        file = req.files[0] || null;
      } else {
        const filesMap = req.files as { [fieldname: string]: Express.Multer.File[] };
        for (const key of Object.keys(filesMap)) {
          if (Array.isArray(filesMap[key]) && filesMap[key].length > 0) {
            file = filesMap[key][0];
            break;
          }
        }
      }
    }
    if (file) {
      imageUrl = `${baseUrl}/uploads/images/${file.filename}`;
    }

    // 2. Base64 encoded image
    if (!imageUrl && req.body && typeof req.body === "object") {
      const acceptedKeys = new Set([
        "image",
        "file",
        "profileimage",
        "profile_image",
        "imageurl",
        "image_url",
        "avatar",
        "photo",
      ]);
      const matchedKey = Object.keys(req.body).find(
        (key) =>
          acceptedKeys.has(key.toLowerCase()) &&
          typeof req.body[key] === "string" &&
          req.body[key].trim()
      );
      const rawBase64 = matchedKey ? req.body[matchedKey].trim() : "";
      if (rawBase64) {
        if (isBase64DataUrl(rawBase64) || rawBase64.startsWith("data:image/")) {
          const relativeUrl = saveBase64Image(rawBase64, "profiles");
          imageUrl = `${baseUrl}${relativeUrl}`;
        } else if (rawBase64.startsWith("http://") || rawBase64.startsWith("https://")) {
          imageUrl = rawBase64;
        }
      }
    }

    if (!imageUrl) {
      res.status(400).json({
        success: false,
        message: "No image file or valid base64 image data provided",
      });
      return;
    }

    user.profileImage = imageUrl;
    await user.save();

    res.status(200).json({
      success: true,
      message: "Profile image uploaded",
      url: imageUrl,
      data: {
        _id: user._id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        profileImage: user.profileImage,
        isVerified: user.isVerified,
      },
    });
  } catch (error) {
    next(error);
  }
};
