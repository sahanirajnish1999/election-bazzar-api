import { Router } from "express";
import {
  upsertRating,
  getMyRatings,
  getMyProductRating,
  getMyRatingById,
  updateRating,
  updateRatingByProduct,
  deleteRating,
} from "../controllers/ratingController";
import { authenticateUser } from "../middlewares/authMiddleware";

const router = Router();

// Every rating route strictly requires a valid user token and scopes results to req.user.id
router.use(authenticateUser);

router.get("/", getMyRatings);
router.get("/my", getMyRatings);
router.get("/product/:productId", getMyProductRating);
router.get("/:id", getMyRatingById);

router.post("/", upsertRating);

router.put("/product/:productId", updateRatingByProduct);
router.patch("/product/:productId", updateRatingByProduct);

router.put("/:id", updateRating);
router.patch("/:id", updateRating);

router.delete("/:id", deleteRating);

export default router;
