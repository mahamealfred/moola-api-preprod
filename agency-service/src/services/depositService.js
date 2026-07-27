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
const AGENT_ACCOUNT = process.env.AGENT_ACCOUNT;
const SOURCE_IP = process.env.SOURCE_IP; // Consistent source IP for EcoCash
const CHANNEL = "API"; // Consistent channel for EcoCash
const key = process.env.AGENT_PIN
// EcoCash Deposit Service
export const ecoCashDepositService = async (
  req,
  res,
  responseCyclos,
  description,
  agent_id,
  agent_name
) => {
  // Early return if response already sent
  if (res.headersSent) {
    logger.warn("Response already sent, skipping EcoCash deposit");
    return;
  }

  const { sendername, senderphone, senderaccount, ccy, narration, amount } =
    req.body;

  // Validate required fields
  const requiredFields = [
    "sendername",
    "senderphone",
    "senderaccount",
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

  try {
    const requestToken = generateRequestToken(
      AFFCODE,
      reqId,
      AGENT_CODE,
      SOURCE_CODE,
      SOURCE_IP
    );

    // Generate transaction token
    const transactionTokenString =
      SOURCE_IP + reqId + AGENT_CODE + ccy + senderaccount + amountFormatted + PIN;
    const transactionToken = CryptoJS.SHA512(transactionTokenString).toString();

    const header = {
      affcode: AFFCODE,
      requestId: reqId,
      agentcode: AGENT_CODE,
      requesttype: "CASH_IN",
      sourceIp: SOURCE_IP,
      sourceCode: SOURCE_CODE,
      channel: CHANNEL,
      requestToken,
    };

    const payload = {
      sendername,
      senderphone,
      senderaccount,
      thirdpartyphonenumber: senderphone,
      ccy,
      narration: narration || "Cash deposit",
      subagent: agent_id || AGENT_CODE,
      amount: amountFormatted,
      transactiontoken: transactionToken,
      header,
    };
    const encrypted = await encrypt(JSON.stringify(payload), key)
    console.log("Encrepted data:", encrypted)
    console.log("Request Token:", requestToken)
    console.log("Transaction Token :", transactionTokenString)
  

    const config = {
      method: "post",
      url: `${process.env.ECOBANK_BASE_URL}/agencybanking/services/thirdpartyagencybanking/secure/cashin`,
      headers: { "Content-Type": "application/json" },
      data: {
        agentcode: `${process.env.AGENT_CODE}`,
        payload: encrypted
      },
    };

    logger.info("EcoCash deposit request:", config);
    console.log("EcoCash deposit pAYLOAD:", payload);
     console.log("EcoCash deposit request:", config);

    const axiosResponse = await axios.request(config);
    const responseData = axiosResponse.data;
    const decrypted = await decrypt(responseData, key)
    logger.info("Received response", decrypted);
    const ecoResponse = JSON.parse(decrypted)

    logger.info("EcoCash deposit response:", ecoResponse);

    const transactionId = responseCyclos?.data?.id;
    const thirdpart_status = ecoResponse?.header?.responsecode;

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
        "Ecobank Deposit",
        reqId,
        senderaccount,
        null
      );
      await updateTransfersTable(description, transactionId);

      return res.status(200).json({
        success: true,
        message: "Cash deposit successful",
        data: {
          transactionId,
          amount: amountFormatted,
          description,
          ecoResponse: responseData,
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
        "Ecobank Deposit",
        reqId,
        senderaccount,
        null
      );
      await Chargeback(transactionId);

      return res.status(400).json({
        success: false,
        message: ecoResponse?.header?.responsemessage || "Cash deposit failed",
        code: ecoResponse?.header?.responsecode,
      });
    }
  } catch (error) {
    logger.error("EcoCash deposit failed", {
      error: error?.response?.data || error.message,
    });

    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        message: "Internal server error during cash deposit",
        error: error?.response?.data || error.message,
      });
    }
  }
};
