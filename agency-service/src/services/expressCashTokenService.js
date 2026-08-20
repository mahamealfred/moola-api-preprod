import axios from "axios";
import logger from "../utils/logger.js";
import { generateRequestId, generateRequestToken, Chargeback } from "../utils/helper.js";
import { insertLogs, updateTransfersTable } from "../utils/logsData.js";
import dotenv from "dotenv";
import CryptoJS from "crypto-js";
import { decrypt, encrypt } from "../utils/encryptAndDecryptGenerator.js";

dotenv.config();

const AGENT_CODE = process.env.AGENT_CODE;
const PIN = process.env.AGENT_PIN;
const AFFCODE = "ERW";
const SOURCE_CODE = "DDIN";
const SOURCE_IP = process.env.SOURCE_IP;
const CHANNEL = "API";
const AGENT_ACCOUNT = process.env.AGENT_ACCOUNT_CASH_OUT;
const key = process.env.AGENT_PIN

// EcoCash Express Cash Token Redemption Service
export const expressCashTokenService = async (
  req,
  res,
  responseCyclos,
  description,
  agent_id,
  agent_name
) => {
  // Early return if response already sent
  if (res.headersSent) {
    logger.warn("Response already sent, skipping EcoCash withdrawal");
    return;
  }

  const { receivername, thirdpartyphonenumber, cashToken, ccy, amount } =
    req.body;

  // Validate required fields
  const requiredFields = [
    "receivername",
    "thirdpartyphonenumber",
    "cashToken",
    "ccy",
    "amount",
  ];
  const missingFields = requiredFields.filter((field) => !req.body[field]);

  if (missingFields.length > 0) {
    logger.warn("Missing required fields", { missingFields });
    return res.status(400).json({
      success: false,
      message: `Missing required fields: ${missingFields.join(", ")}`,
    });
  }

  const amountFormatted = parseFloat(amount).toFixed(2);
  const reqId = generateRequestId();

  // Declared outside try so the catch block can still write a log entry if the
  // request fails before/without reaching the success/failure branches below
  // (e.g. decrypt or network errors) - previously such failures left the
  // attempt completely unrecorded in transactions_status.
  let transactionId = responseCyclos?.data?.id ?? null;
  let thirdpart_status = null;
  let logged = false;

  try {
    const requestToken = generateRequestToken(
      AFFCODE,
      reqId,
      AGENT_CODE,
      SOURCE_CODE,
      SOURCE_IP
    );

    // FIX 1: Include amount in transaction token string
    // The token string should be: sourceIp + requestId + agentCode + ccy + amount + PIN
    const transactionTokenString =
      SOURCE_IP + reqId + AGENT_CODE + ccy + amountFormatted + PIN;
    const transactionToken = CryptoJS.SHA512(transactionTokenString).toString();

    // FIX 2: Use the correct sender account - this should be the agent's account or the receiver's account
    // For token redemption, we don't have senderaccount from request, use agent account or a default
    const senderaccount = AGENT_ACCOUNT || AGENT_CODE; // Use agent account as fallback

    const header = {
      affcode: AFFCODE,
      requestId: reqId,
      agentcode: AGENT_CODE,
      requesttype: "TOKEN_CASH_OUT",
      sourceIp: SOURCE_IP,
      sourceCode: SOURCE_CODE,
      channel: CHANNEL,
      requestToken,
    };

    // FIX 3: Correct payload structure for token redemption
    const payload = {
      header: header, // Wrap header in a header object
      receivername: receivername,
      thirdpartyphonenumber: thirdpartyphonenumber,
      token: cashToken,
      currency: ccy,
      subagentcode: agent_id || AGENT_CODE, // Changed from 'subagent' to 'subagentcode'
      amount: amountFormatted,
      transactiontoken: transactionToken,
      // Add sender account if needed by the API
      senderaccount: senderaccount,
    };

    const encrypted = await encrypt(JSON.stringify(payload), key)
    console.log("Encrepted data:", encrypted)
    console.log("Request Token:", requestToken)
    console.log("Transaction Token :", transactionTokenString)

    const config = {
      method: "post",
      url: `${process.env.ECOBANK_BASE_URL}/agencybanking/services/thirdpartyagencybanking/secure/redeemtoken`,
      headers: { 
        "Content-Type": "application/json" 
      },
      data: {
        agentcode: `${process.env.AGENT_CODE}`,
        payload: encrypted
      },
      timeout: 30000, // Add timeout to prevent hanging
    };

    logger.info("EcoCash withdrawal request:", { reqId, payload });

    const axiosResponse = await axios.request(config);
    const responseData = axiosResponse.data;

      const decrypted = await decrypt(responseData, key)
    logger.info("Received response", decrypted);
    const ecoResponse = JSON.parse(decrypted)

    thirdpart_status = ecoResponse?.header?.responsecode;

    // FIX 4: Don't send response here if it's already sent
    if (res.headersSent) {
      logger.warn("Response already sent, cannot send withdrawal response");
      return;
    }

    if (ecoResponse?.header?.responsecode === "000") {
      await insertLogs(
        transactionId,
        thirdpart_status,
        description,
        amountFormatted,
        0,
        agent_id,
        agent_name,
        "successful",
        "Ecobank Express Cash Token",
        reqId,
        thirdpartyphonenumber,
        cashToken
      );
      logged = true;
      await updateTransfersTable(description, transactionId);

      return res.status(200).json({
        success: true,
        message: "Cash token redeemed successfully",
        data: {
          transactionId,
          amount: amountFormatted,
          description,
          ecoResponse: ecoResponse,
        },
      });
    } else {
      await insertLogs(
        transactionId,
        thirdpart_status,
        description,
        amountFormatted,
        0,
        agent_id,
        agent_name,
        "failed",
        "Ecobank Express Cash Token",
        reqId,
        thirdpartyphonenumber,
        cashToken
      );
      logged = true;

      // Only call Chargeback if transactionId exists
      if (transactionId) {
        await Chargeback(transactionId);
      }

      return res.status(400).json({
        success: false,
        message: ecoResponse?.header?.responsemessage || "Cash token redemption failed",
        code: ecoResponse?.header?.responsecode,
      });
    }
  } catch (error) {
    console.log("Response:",error.message)
    logger.error("EcoCash token redemption failed", {
      error: error?.response?.data || error.message,
      code: error?.code,
    });

    // Make sure the attempt is still recorded even when the failure happened
    // before the success/failure branches above ran (e.g. decrypt or network
    // errors) - otherwise the attempt leaves no trace in transactions_status.
    if (!logged) {
      await insertLogs(
        transactionId,
        thirdpart_status,
        description,
        amountFormatted,
        0,
        agent_id,
        agent_name,
        "failed",
        "Ecobank Express Cash Token",
        reqId,
        thirdpartyphonenumber,
        cashToken
      );
      logged = true;
    }

    // FIX 5: Check if headers are already sent before sending response
    if (!res.headersSent) {
      // Handle specific error types
      if (error.code === 'ECONNRESET' || error.code === 'ETIMEDOUT') {
        return res.status(503).json({
          success: false,
          message: "External service is currently unavailable. Please try again later.",
          error: error.message,
        });
      }

      return res.status(500).json({
        success: false,
        message: "Internal server error during cash token redemption",
        error: error?.response?.data || error.message,
      });
    } else {
      logger.warn("Response already sent, cannot send error response");
    }
  }
};