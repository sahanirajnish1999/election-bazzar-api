import { Router } from "express";
import {
  createCategory,
  getAllCategories,
  searchCategories,
  getCategoryById,
  getCategoryBySlug,
  updateCategory,
  deleteCategory,
} from "../controllers/categoryController";
import { compareCategories } from "../controllers/compareController";
import {
  getShapesByCategorySlug,
  updateCategoryShapesStatus,
} from "../controllers/shapeController";
import { getFeaturesByCategorySlug } from "../controllers/featureController";
import { authenticateAdmin } from "../middlewares/authMiddleware";

const router = Router();

router.post("/", authenticateAdmin, createCategory);
router.get("/", getAllCategories);
router.get("/search", searchCategories);
router.get("/compare", compareCategories);
router.post("/compare", compareCategories);
router.get("/id/:id", getCategoryById);
router.get("/shapes/:slug", getShapesByCategorySlug);
router.patch("/:id/shapes/status", authenticateAdmin, updateCategoryShapesStatus);
router.put("/:id/shapes/status", authenticateAdmin, updateCategoryShapesStatus);
router.get("/features/:slug", getFeaturesByCategorySlug);
router.get("/:slug", getCategoryBySlug);
router.put("/:id", authenticateAdmin, updateCategory);
router.delete("/:id", authenticateAdmin, deleteCategory);

export default router;





