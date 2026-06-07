
import jwt from "jsonwebtoken";
import axios from "axios";
import logger from "../utils/logger.js";
import { createResponse, createErrorResponse } from "@moola/shared";

// Give float to agent via REST API
export const giveAgentFloat = async (req, res) => {
    logger.info("Give Agent Float endpoint hit...");
    try {
        const authHeader = req.headers["authorization"];
        const token = authHeader && authHeader.split(" ")[1];
        if (!token) {
            logger.warn("No token provided!");
            return res.status(401).json(createErrorResponse('authentication.required', req.language, 401));
        }
        const userTokenDetails = await new Promise((resolve, reject) => {
            jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
                if (err) {
                    logger.warn("Invalid token!");
                    return reject("Invalid token");
                }
                resolve(user);
            });
        });

        const { agentId, amount, currencySymbol, description } = req.body;
        if (!agentId || !amount) {
            logger.warn("Missing required fields: agentId or amount");
            return res.status(400).json(createErrorResponse('validation.missing_required_fields', req.language, 400));
        }

        // Use default values if not provided
        const payload = {
            toMemberId: agentId,
            amount: amount,
            transferTypeId: "133",
            currencySymbol: currencySymbol || "Rwf",
            description: description || "Agent Float"
        };

        logger.info("Sending float payment request", { payload });

        const userAuth = userTokenDetails.userAuth;
        const response = await axios.post(
            `${process.env.CYCLOS_URL}/rest/payments/confirmMemberPayment`,
            payload,
            {
                headers: {
                    Authorization: `Basic ${userAuth}`,
                    "Content-Type": "application/json",
                },
                timeout: 15000
            }
        );

        if (response.status === 200 && response.data) {
            logger.info("Float payment successful", { data: response.data });
            return res.status(200).json(createResponse(true, 'common.success', response.data, req.language));
        } else if (response.data && response.data.errorCode) {
            logger.warn("Float payment failed with backend error", { errorCode: response.data.errorCode });
            return res.status(400).json({
                success: false,
                message: response.data.errorCode,
                statusCode: 400,
                data: null
            });
        } else {
            logger.warn("Float payment failed", { status: response.status, data: response.data });
            return res.status(500).json(createErrorResponse('common.server_error', req.language, 500));
        }
    } catch (error) {
        logger.error("Give Agent Float error occurred", error);
        // If backend returned a known error code, forward it
        if (error?.response?.data?.errorCode) {
            logger.warn("Backend returned errorCode", { errorCode: error.response.data.errorCode });
            return res.status(400).json({
                success: false,
                message: error.response.data.errorCode,
                statusCode: 400,
                data: null
            });
        }
        if (error?.response?.status === 400) {
            return res.status(400).json(createErrorResponse('validation.invalid_request', req.language, 400));
        }
        return res.status(500).json(createErrorResponse('common.server_error', req.language, 500));
    }
};
