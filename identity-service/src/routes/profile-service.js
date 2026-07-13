import express from "express";

import { changePassword } from "../controllers/identity-controller.js";
import { verifyToken } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/change-password", verifyToken, changePassword);

export default router
