import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { Address, ADDRESS_TYPES, AddressType } from "../models/Address.Schema";

const getAuthenticatedUserId = (req: Request): string | null => {
  if (req.user?.id) return req.user.id;
  if (req.admin?._id) return req.admin._id.toString();
  return null;
};

const cleanString = (value: unknown): string =>
  typeof value === "string"
    ? value.trim()
    : value !== undefined && value !== null
      ? String(value).trim()
      : "";

const normalizeAddressType = (value: unknown): AddressType | null | undefined => {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  const normalized = cleanString(value).toLowerCase();
  const matched = ADDRESS_TYPES.find((type) => type.toLowerCase() === normalized);
  return matched ?? null;
};

const isValidPincode = (pincode: string): boolean => /^\d{6}$/.test(pincode);

const isValidMobileNumber = (mobile: string): boolean =>
  /^[+]?[\d\s-]{10,15}$/.test(mobile) && mobile.replace(/\D/g, "").length >= 10;

interface ParsedAddressPayload {
  fullName?: string;
  mobileNumber?: string;
  addressLine?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  addressType?: AddressType;
  isDefault?: boolean;
}

const parseAddressPayload = (
  body: Record<string, unknown>,
  isPartial: boolean
): { data?: ParsedAddressPayload; error?: string } => {
  const fullName = cleanString(body.fullName ?? body.name);
  const mobileNumber = cleanString(body.mobileNumber ?? body.mobile ?? body.phone);
  const addressLine = cleanString(body.addressLine ?? body.streetAddress ?? body.address);
  const landmark =
    body.landmark !== undefined
      ? cleanString(body.landmark)
      : body.locality !== undefined
        ? cleanString(body.locality)
        : undefined;
  const city = cleanString(body.city);
  const state = cleanString(body.state);
  const pincode = cleanString(body.pincode ?? body.zipCode ?? body.postalCode);
  const addressType = normalizeAddressType(body.addressType);

  if (addressType === null) {
    return { error: `addressType must be one of: ${ADDRESS_TYPES.join(", ")}` };
  }

  if (!isPartial) {
    const missing: string[] = [];
    if (!fullName) missing.push("fullName");
    if (!mobileNumber) missing.push("mobileNumber");
    if (!addressLine) missing.push("addressLine");
    if (!city) missing.push("city");
    if (!state) missing.push("state");
    if (!pincode) missing.push("pincode");

    if (missing.length > 0) {
      return { error: `Missing required fields: ${missing.join(", ")}` };
    }
  } else {
    const requiredTextFields: Array<[string, unknown, string]> = [
      ["fullName", body.fullName ?? body.name, fullName],
      ["mobileNumber", body.mobileNumber ?? body.mobile ?? body.phone, mobileNumber],
      ["addressLine", body.addressLine ?? body.streetAddress ?? body.address, addressLine],
      ["city", body.city, city],
      ["state", body.state, state],
      ["pincode", body.pincode ?? body.zipCode ?? body.postalCode, pincode],
    ];

    for (const [field, rawVal, cleaned] of requiredTextFields) {
      if (rawVal !== undefined && !cleaned) {
        return { error: `${field} cannot be empty` };
      }
    }
  }

  if (mobileNumber && !isValidMobileNumber(mobileNumber)) {
    return { error: "Please provide a valid mobileNumber (at least 10 digits)" };
  }

  if (pincode && !isValidPincode(pincode)) {
    return { error: "Please provide a valid 6-digit pincode" };
  }

  const data: ParsedAddressPayload = {};
  if (fullName) data.fullName = fullName;
  if (mobileNumber) data.mobileNumber = mobileNumber;
  if (addressLine) data.addressLine = addressLine;
  if (landmark !== undefined) data.landmark = landmark;
  if (city) data.city = city;
  if (state) data.state = state;
  if (pincode) data.pincode = pincode;
  if (addressType) {
    data.addressType = addressType;
  } else if (!isPartial) {
    data.addressType = "Home";
  }

  if (body.isDefault !== undefined) {
    data.isDefault = Boolean(body.isDefault);
  } else if (!isPartial) {
    data.isDefault = false;
  }

  return { data };
};

/**
 * POST /api/v1/addresses
 * Save a new delivery address for the authenticated user
 */
export const createAddress = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing",
      });
      return;
    }

    const { data, error } = parseAddressPayload(req.body || {}, false);
    if (error || !data) {
      res.status(400).json({
        success: false,
        message: error || "Invalid address payload",
      });
      return;
    }

    const existingCount = await Address.countDocuments({ userId });
    const shouldBeDefault = existingCount === 0 ? true : Boolean(data.isDefault);

    if (shouldBeDefault && existingCount > 0) {
      await Address.updateMany({ userId, isDefault: true }, { $set: { isDefault: false } });
    }

    const address = await Address.create({
      userId,
      ...data,
      landmark: data.landmark ?? "",
      isDefault: shouldBeDefault,
    });

    res.status(201).json({
      success: true,
      data: address,
      message: "Address saved successfully",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/addresses
 * Fetch all saved addresses for the authenticated user
 */
export const getAddresses = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing",
      });
      return;
    }

    const addresses = await Address.find({ userId })
      .sort({ isDefault: -1, updatedAt: -1, createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      count: addresses.length,
      data: addresses,
      message: "Addresses fetched successfully",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/addresses/:id
 * Fetch a single saved address belonging to the authenticated user
 */
export const getAddressById = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing",
      });
      return;
    }

    const id = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid address ID",
      });
      return;
    }

    const address = await Address.findOne({ _id: id, userId }).lean();
    if (!address) {
      res.status(404).json({
        success: false,
        message: "Address not found",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: address,
      message: "Address fetched successfully",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/addresses/:id
 * Update an existing saved address belonging to the authenticated user
 */
export const updateAddress = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing",
      });
      return;
    }

    const id = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid address ID",
      });
      return;
    }

    const existing = await Address.findOne({ _id: id, userId });
    if (!existing) {
      res.status(404).json({
        success: false,
        message: "Address not found",
      });
      return;
    }

    const { data, error } = parseAddressPayload(req.body || {}, true);
    if (error || !data) {
      res.status(400).json({
        success: false,
        message: error || "Invalid address payload",
      });
      return;
    }

    if (Object.keys(data).length === 0) {
      res.status(400).json({
        success: false,
        message: "No valid fields provided to update",
      });
      return;
    }

    if (data.isDefault === true) {
      await Address.updateMany(
        { userId, _id: { $ne: existing._id }, isDefault: true },
        { $set: { isDefault: false } }
      );
    }

    Object.assign(existing, data);
    await existing.save();

    res.status(200).json({
      success: true,
      data: existing,
      message: "Address updated successfully",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/addresses/:id
 * Remove a saved address belonging to the authenticated user
 */
export const deleteAddress = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing",
      });
      return;
    }

    const id = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid address ID",
      });
      return;
    }

    const deleted = await Address.findOneAndDelete({ _id: id, userId });
    if (!deleted) {
      res.status(404).json({
        success: false,
        message: "Address not found",
      });
      return;
    }

    // If the deleted address was default, promote the most recent remaining address
    if (deleted.isDefault) {
      const nextDefault = await Address.findOne({ userId }).sort({
        updatedAt: -1,
        createdAt: -1,
      });
      if (nextDefault) {
        nextDefault.isDefault = true;
        await nextDefault.save();
      }
    }

    res.status(200).json({
      success: true,
      data: deleted,
      message: "Address deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/addresses/:id/default
 * Set a specific saved address as the default address for the authenticated user
 */
export const setDefaultAddress = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Valid user token is missing",
      });
      return;
    }

    const id = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid address ID",
      });
      return;
    }

    const target = await Address.findOne({ _id: id, userId });
    if (!target) {
      res.status(404).json({
        success: false,
        message: "Address not found",
      });
      return;
    }

    await Address.updateMany(
      { userId, _id: { $ne: target._id }, isDefault: true },
      { $set: { isDefault: false } }
    );

    if (!target.isDefault) {
      target.isDefault = true;
      await target.save();
    }

    res.status(200).json({
      success: true,
      data: target,
      message: "Default address updated successfully",
    });
  } catch (error) {
    next(error);
  }
};
