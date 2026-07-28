import express from "express";
import { getCustomerDetails, getEcoBankAccountBalance, validateExpressCashToken, validateIdentity } from "../controllers/account-controller.js";
import { checkComzaEligibility, getComzaLoanStatus, processComzaLoan, processComzaRepayment } from "../controllers/comza-controller.js";
import { executeBillerPayment, executeBillPaymentEcoBank, getAllAgentTransactions, getBillerDetails, getBillerList, getBillers, getBillPaymentFee, getEcobankAirtimeBillers, getTransactionsById, validateBillEcobank, validateBiller } from "../controllers/payment-controller.js";
import { getBillerDetails as getBillerDetailsMiddleware } from "../middleware/getBillerDetails.js";
import { executeEcoCashIn, executeEcoCashOut, executeEcoCashOutExpressCashToken, openAccount } from "../controllers/banking-controller.js";
import { loadTariffs } from "../utils/loadTariffs.js";
import { ddinPindoBulkSmsPaymentForCorporate, ddinPindoSingleSmsPaymentForCorporate } from "../controllers/smsController.js";
import { selectBrokerTransactions, selectBrokerListAgents,selectBrokerFloatTransactions ,selectAQSTransactions} from "../controllers/logsController.js";
import { advancedTransactionLimiter } from "../middleware/advancedTransactionLimiter.js";
import { advancedTransactionLimiterforSMS } from "../middleware/advancedTransactionLimiterforSMS.js";
import logger from "../utils/logger.js";
import jwt from "jsonwebtoken";
import { createResponse, createErrorResponse } from "@moola/shared";


const router = express.Router();

//Account Routes
router.get("/thirdpartyagency/services/eco/getbalance", getEcoBankAccountBalance);
router.post("/thirdpartyagency/services/validateidentity", validateIdentity);
router.post("/thirdpartyagency/services/getcustomerdetails", getCustomerDetails);

router.post("/thirdpartyagency/services/validate/cash-token", validateExpressCashToken);
//Comza
router.post("/thirdpartyagency/services/comza/eligibility", checkComzaEligibility);
router.post("/thirdpartyagency/services/comza/loan", processComzaLoan);
router.get("/thirdpartyagency/services/comza/loan/status/:requestId", getComzaLoanStatus);
router.post("/thirdpartyagency/services/comza/repayment", processComzaRepayment);
//banking
router.post("/thirdpartyagency/services/account-openning", openAccount);
router.post("/thirdpartyagency/services/execute/cash-in", executeEcoCashIn);
router.post("/thirdpartyagency/services/execute/withdraw", executeEcoCashOut);
router.post("/thirdpartyagency/services/execute/redeemtoken", executeEcoCashOutExpressCashToken);

//Bill validation and pyment routes
router.post("/thirdpartyagency/services/validate/biller", getBillerDetailsMiddleware, validateBiller);
router.post("/thirdpartyagency/services/execute/bill-payment", advancedTransactionLimiter(), executeBillerPayment);
//Bulk -sms
router.post("/thirdpartyagency/services/execute/bulk-sms", advancedTransactionLimiterforSMS(), ddinPindoBulkSmsPaymentForCorporate);
router.post("/thirdpartyagency/services/execute/single-sms",  advancedTransactionLimiterforSMS(), ddinPindoSingleSmsPaymentForCorporate);

router.post("/eco/services/validate/biller", validateBillEcobank);
router.post("/eco/services/biller-details", getBillerDetails);
router.get("/eco/services/agent-billers", getBillers);
router.get("/eco/services/airtime-billers", getEcobankAirtimeBillers);
router.post("/eco/services/bill-payment-fee", getBillPaymentFee);
router.post("/eco/services/execute-bill-payment", executeBillPaymentEcoBank);


//Get billers 
router.get("/thirdpartyagency/services/billers/details", getBillerList);


//get transactions details
router.get("/thirdpartyagency/services/transaction/details/:id", getTransactionsById);
router.get("/thirdpartyagency/services/transactions/history", getAllAgentTransactions);


router.get("/thirdpartyagency/services/aqs/transactions/history", async (req, res) => {
  try {
    const data = await selectAQSTransactions();
    console.log("Transactions data:", data);
    if (!data.length) {
      return res.status(404).json({ success: false, message: "No transactions found." });
    }

    res.status(200).json({
      success: true,
      message: "AQS transactions fetched successfully",
      data
    });
  } catch (error) {
    console.error("Error in transactions API:", error.message);
    res.status(500).json({ success: false, error: "Internal server error" });
  }
});

router.get("/thirdpartyagency/services/transactions/history/:brokerId/broker", async (req, res) => {
  try {
    const brokerId = req.params.brokerId;
    console.log("Fetching transactions for brokerId:", brokerId);
    const data = await selectBrokerTransactions(brokerId);
    console.log("Transactions data:", data);
    if (!data.length) {
      return res.status(404).json({ success: false, message: "No transactions found." });
    }

    res.status(200).json({
      success: true,
      message: "Transactions fetched successfully",
      data
    });
  } catch (error) {
    console.error("Error in transactions API:", error.message);
    res.status(500).json({ success: false, error: "Internal server error" });
  }
});

router.get("/thirdpartyagency/services/float/transactions/history/:brokerId/broker", async (req, res) => {
  try {
    const brokerId = req.params.brokerId;
    console.log("Fetching Float transactions for brokerId:", brokerId);
    const data = await selectBrokerFloatTransactions(brokerId);
    console.log("FloatTransactions data:", data);
    if (!data.length) {
      return res.status(404).json({ success: false, message: "No transactions found." });
    }

    res.status(200).json({
      success: true,
      message: "Float Transactions fetched successfully",
      data
    });
  } catch (error) {
    console.error("Error in transactions API:", error.message);
    res.status(500).json({ success: false, error: "Internal server error" });
  }
});


router.get("/thirdpartyagency/services/broker/agents", async (req, res) => {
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
    const brokerId = userTokenDetails.id;

    const data = await selectBrokerListAgents(brokerId);
    console.log("Agents data:", data);
    logger.info("Fetched agents data", { brokerId, agentCount: data.length });
    if (!data.length) {
      return res.status(404).json({ success: false, message: "No agents found." });
    }

    res.status(200).json({
      success: true,
      message: "Agents fetched successfully",
      count: data.length,
      data
    });
  } catch (error) {
    logger
    console.error("Error in agents API:", error.message);
    res.status(500).json({ success: false, error: "Internal server error" });
  }
});
router.get("/thirdpartyagency/services/tariffs", (req, res) => {
  res.json({
    success: true,
    data: tariffs
  });
});

// Specific endpoint
router.get("/thirdpartyagency/services/tariffs/bill", async (req, res) => {
  const { type } = req.query;
  const tariffs = await loadTariffs();

  if (!type) {
    return res.status(400).json({
      success: false,
      message: "Missing required query parameter: type"
    });
  }

  const matchingTariffs = tariffs.billPayment.filter(t => {
    return t.transaction_type && t.transaction_type.toLowerCase() === type.toLowerCase();
  });

  if (matchingTariffs.length > 0) {
    res.json({
      success: true,
      data: matchingTariffs
    });
  } else {
    res.status(404).json({
      success: false,
      message: "Tariff type not found"
    });
  }
});
//Rapid transafer
router.get("/thirdpartyagency/services/tariffs/rapidtransfer", (req, res) => {
  const { type } = req.query;

  if (!type) {
    return res.status(400).json({
      success: false,
      message: "Missing required query parameter: type"
    });
  }

  const matchingTariffs = tariffs.rapidTransferSendTariffs.filter(t => {
    return t.transaction_type && t.transaction_type.toLowerCase() === type.toLowerCase();
  });

  if (matchingTariffs.length > 0) {
    res.json({
      success: true,
      data: matchingTariffs
    });
  } else {
    res.status(404).json({
      success: false,
      message: "Tariff type not found"
    });
  }
});



export default router