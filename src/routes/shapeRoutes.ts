import { Router } from "express";
import {
  createShape,
  getAllShapes,
  getShapesByCategorySlug,
  getShapeBySlug,
  updateShape,
  updateShapeStatus,
  updateCategoryShapesStatus,
} from "../controllers/shapeController";
import { authenticateAdmin } from "../middlewares/authMiddleware";

const router = Router();

router.post("/", authenticateAdmin, createShape);
router.get("/", getAllShapes);
router.get("/category/:slug", getShapesByCategorySlug);
router.patch("/category/:slug/status", authenticateAdmin, updateCategoryShapesStatus);
router.put("/:id", authenticateAdmin, updateShape);
router.patch("/:id", authenticateAdmin, updateShape);
router.put("/:id/status", authenticateAdmin, updateShapeStatus);
router.patch("/:id/status", authenticateAdmin, updateShapeStatus);
router.get("/:slug", getShapeBySlug);

export default router;
