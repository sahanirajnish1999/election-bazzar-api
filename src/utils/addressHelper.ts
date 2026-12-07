import { IUser, IUserAddress } from "../models/User.Schema";
import { Order } from "../models/Order.Schema";

const cleanStr = (val: unknown): string =>
  typeof val === "string" ? val.trim() : val !== undefined && val !== null ? String(val).trim() : "";

/**
 * Normalizes an incoming or stored address object into the canonical IUserAddress shape.
 * Returns null when no meaningful address fields are present.
 */
export const normalizeUserAddress = (
  raw: any,
  fallbackUser?: { name?: string; mobile?: string }
): IUserAddress | null => {
  if (!raw || typeof raw !== "object") return null;

  const street =
    cleanStr(raw.streetAddress) ||
    cleanStr(raw.address) ||
    cleanStr(raw.street) ||
    cleanStr(raw.addressLine);
  const locality = cleanStr(raw.locality);
  const city = cleanStr(raw.city);
  const state = cleanStr(raw.state) || cleanStr(raw.stateName);
  const pincode = cleanStr(raw.pincode) || cleanStr(raw.zipCode) || cleanStr(raw.postalCode);
  const country = cleanStr(raw.country) || "India";

  if (!street && !locality && !city && !state && !pincode) {
    return null;
  }

  const normalized: IUserAddress = {
    fullName: cleanStr(raw.fullName) || cleanStr(raw.name) || cleanStr(fallbackUser?.name) || undefined,
    phone: cleanStr(raw.phone) || cleanStr(raw.mobile) || cleanStr(fallbackUser?.mobile) || undefined,
    streetAddress: street || undefined,
    address: street || undefined,
    locality: locality || undefined,
    city: city || undefined,
    state: state || undefined,
    pincode: pincode || undefined,
    country,
    isDefault: Boolean(raw.isDefault),
  };

  if (raw._id) {
    normalized._id = raw._id;
  }

  return normalized;
};

/**
 * Resolves a user's saved addresses, falling back to their most recent order shippingAddress
 * if no addresses are stored on the User document yet.
 */
export const resolveUserAddresses = async (
  user: IUser
): Promise<{ addresses: IUserAddress[]; primaryAddress: IUserAddress | null }> => {
  const saved = Array.isArray(user.addresses)
    ? user.addresses
        .map((addr) => {
          const plain = typeof (addr as any)?.toObject === "function" ? (addr as any).toObject() : addr;
          return normalizeUserAddress(plain, { name: user.name, mobile: user.mobile });
        })
        .filter((addr): addr is IUserAddress => addr !== null)
    : [];

  if (saved.length > 0) {
    const primaryAddress = saved.find((a) => a.isDefault) || saved[0] || null;
    return { addresses: saved, primaryAddress };
  }

  // Fallback: check the user's most recent order for a shippingAddress
  const latestOrder = await Order.findOne({ userId: user._id.toString() })
    .sort({ createdAt: -1 })
    .select("shippingAddress")
    .lean();

  const orderAddress = normalizeUserAddress(latestOrder?.shippingAddress, {
    name: user.name,
    mobile: user.mobile,
  });

  if (orderAddress) {
    orderAddress.isDefault = true;
    return { addresses: [orderAddress], primaryAddress: orderAddress };
  }

  return { addresses: [], primaryAddress: null };
};

/**
 * Inserts or updates an address on a Mongoose User document (without saving).
 * Returns true if the document was modified.
 */
export const upsertUserAddress = (
  user: IUser,
  rawAddress: any,
  options: { setDefault?: boolean; replaceDefault?: boolean } = {}
): boolean => {
  const { setDefault = true, replaceDefault = false } = options;
  const normalized = normalizeUserAddress(rawAddress, {
    name: user.name,
    mobile: user.mobile,
  });

  if (!normalized) return false;

  if (!Array.isArray(user.addresses)) {
    user.addresses = [];
  }

  const normalizedStreet = (normalized.streetAddress || "").toLowerCase();
  const normalizedCity = (normalized.city || "").toLowerCase();
  const normalizedPin = (normalized.pincode || "").toLowerCase();

  const matchIndex = user.addresses.findIndex((existing) => {
    const exStreet = cleanStr(existing.streetAddress || existing.address).toLowerCase();
    const exCity = cleanStr(existing.city).toLowerCase();
    const exPin = cleanStr(existing.pincode).toLowerCase();
    return exStreet === normalizedStreet && exCity === normalizedCity && exPin === normalizedPin;
  });

  if (setDefault) {
    user.addresses.forEach((addr) => {
      addr.isDefault = false;
    });
  }

  if (matchIndex >= 0) {
    const existing = user.addresses[matchIndex];
    user.addresses[matchIndex] = {
      ...(typeof (existing as any)?.toObject === "function" ? (existing as any).toObject() : existing),
      ...normalized,
      isDefault: setDefault ? true : Boolean(existing.isDefault),
    };
    return true;
  }

  if (replaceDefault && user.addresses.length > 0) {
    const defaultIdx = user.addresses.findIndex((a) => a.isDefault);
    const targetIdx = defaultIdx >= 0 ? defaultIdx : 0;
    const existing = user.addresses[targetIdx];
    user.addresses[targetIdx] = {
      ...(typeof (existing as any)?.toObject === "function" ? (existing as any).toObject() : existing),
      ...normalized,
      isDefault: true,
    };
    return true;
  }

  normalized.isDefault = setDefault || user.addresses.length === 0;
  user.addresses.push(normalized);
  return true;
};
