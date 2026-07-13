import jwt from "jsonwebtoken";
import logger from "../utils/logger.js";
import { createErrorResponse } from "@moola/shared";

const verifyToken = (req, res, next) => {
  const language = req.language || "en";
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    logger.warn("Access attempt without valid token!");
    return res.status(401).json(createErrorResponse("authentication.token_required", language, 401));
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) {
      logger.warn("Invalid token!");
      return res.status(401).json(createErrorResponse("authentication.invalid_token", language, 401));
    }

    req.user = {
      id: decoded.id,
      name: decoded.name,
      username: decoded.username,
      agentCategory: decoded.agentCategory,
      userAuth: decoded.userAuth,
    };

    next();
  });
};

export { verifyToken };
