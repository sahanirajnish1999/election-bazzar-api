import { Router } from "express";
import {
  createAddress,
  getAddresses,
  getAddressById,
  updateAddress,
  deleteAddress,
  setDefaultAddress,
} from "../controllers/addressController";
import { authenticateUser } from "../middlewares/authMiddleware";

const router = Router();

// All address routes require an authenticated user
router.use(authenticateUser);

// POST /api/v1/addresses - Save a new address
router.post("/", createAddress);

// GET /api/v1/addresses - Fetch all saved addresses of the logged-in user
router.get("/", getAddresses);

// GET /api/v1/addresses/:id - Fetch a single saved address
router.get("/:id", getAddressById);

// PUT /api/v1/addresses/:id - Update an existing address
router.put("/:id", updateAddress);

// DELETE /api/v1/addresses/:id - Remove an address
router.delete("/:id", deleteAddress);

// PATCH /api/v1/addresses/:id/default - Set a default address
router.patch("/:id/default", setDefaultAddress);

export default router;
