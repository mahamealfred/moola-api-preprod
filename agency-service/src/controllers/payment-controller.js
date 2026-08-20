import axios from 'axios';
import crypto from 'crypto';
import logger from '../utils/logger.js';
import dotenv from 'dotenv';
import CryptoJS from 'crypto-js';
import { billercategories, decodeToken, findNetAmount, generateRequestId, generateRequestToken } from '../utils/helper.js';
import { generateFDIAccessToken } from '../utils/helper.js';
import { insertLogs, selectAllLogs, selectTransactionById } from '../utils/logsData.js';
import { getBillerCharge } from '../utils/helper.js';
import jwt from "jsonwebtoken";
import { createResponse, createErrorResponse } from '@moola/shared';
import { buildAirtimePayload, buildEcobankCanalPlusPayload, buildEcobankElecticityPayload, buildEcobankIremboPayPayload, buildEcobankRNITPayPayload, buildEcobankStartimePayload, buildEcobankWasacPayload, buildElecticityPayload, buildGenericBillerPayload, buildRRABillerPayload, buildRRAEcobankBillerPayload, buildStartimePayload } from '../utils/payloadBuilder.js';
import { ecobankBillPayamentService, fdiBillPayamentService } from '../services/billPayamentService.js';
import https from "https";
import { decrypt, encrypt } from '../utils/encryptAndDecryptGenerator.js';
import { builderForCanalPlus, builderForElectricity, builderForIremboPay, builderForRNIT, builderForRRA, builderForWasac } from '../utils/formDataBuilder.js';
dotenv.config();


const AGENT_CODE = process.env.AGENT_CODE; //TERMINAL ID
const PIN = process.env.AGENT_PIN;
const AFFCODE = 'ERW';
const SOURCE_CODE = 'DDIN';
const SOURCE_IP = process.env.SOURCE_IP; // Consistent source IP for EcoCash
const CHANNEL = "API"; // Changed from "MOBILE" to "API" for consistency
const AGENT_ACCOUNT = process.env.AGENT_ACCOUNT_CASH_OUT;
const key = process.env.AGENT_PIN

const agent = new https.Agent({
    rejectUnauthorized: false,  // WARNING: disables SSL verification
});
// Router function: decides which validator to use
export const validateBiller = async (req, res) => {
    const { billerCode, productCode, customerId, amount } = req.body;

    if (!billerCode || !productCode || !customerId) {
        return res.status(400).json(createErrorResponse('validation.missing_biller_fields', req.language, 400));
    }

    // Billers that go through FDI
    const fdiBillers = ['tax', 'airtime', 'paytv', 'electricity'];
    // Billers that go through FDI
    const ecoBillers = ['RRA', 'RWANDA_WASAC', 'IREMBO_PAY', 'EUCL_ERW', 'ELEC', 'STTV', 'RNIT', 'GTP-LOAD', 'CANALPLUS'];
    try {
        if (fdiBillers.includes(billerCode)) {

            return await ValidateBillerFdi(req, res);
        }

        else if (ecoBillers.includes(billerCode)) {

            return await validateBillEcobank(req, res);

        }
        else {
            logger.error('Validation routing failed: Bill cord not found', billerCode);
            return res.status(404).json(createErrorResponse('billing.biller_not_found', req.language, 404));
        }
    } catch (error) {
        logger.error('Validation routing failed f', { error: error.message });
        return res.status(500).json(createErrorResponse('common.server_error', req.language, 500, {
            error: error.message,
        }));
    }
};

// Falidate biller from FDI 
export const ValidateBillerFdi = async (req, res) => {
    const { billerCode, productCode, customerId, amount } = req.body;

    // if (!billerCode || !productCode || !customerId) {
    //     logger.warn('Missing required fields', { billerCode, productCode, customerId });
    //     return res.status(400).json({
    //         success: false,
    //         message: 'Missing required fields: billerCode, productCode, or customerId',
    //     });
    // }

    //       if (billerCode.toLowerCase() === "electricity") {
    //     return res.status(400).json({
    //         success: false,
    //         message: "Electricity service is under maintenance. Please try again later",
    //     });
    // }

    let accessToken;
    try {
        accessToken = await generateFDIAccessToken();
    } catch (err) {
        logger.error('Failed to generate access token', { error: err.message });
        return res.status(500).json(createErrorResponse('authentication.token_generation_failed', req.language, 500, {
            error: err.message,
        }));
    }

    if (!accessToken) {
        logger.warn('Missing access token');
        return res.status(401).json(createErrorResponse('authentication.token_required', req.language, 401));
    }

    const payload = {
        verticalId: billerCode,
        customerAccountNumber: customerId,
    };

    const config = {
        method: 'post',
        maxBodyLength: Infinity,
        url: `${process.env.EFASHE_URL}/rw/v2/vend/validate`,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${accessToken.replace(/['"]+/g, '')}`,
        },
        data: JSON.stringify(payload),
    };

    try {
        const response = await axios.request(config);
        const responseData = response.data;
        logger.info(' validation response', { responseData });
        if (response.status === 200 && responseData?.data) {
            return res.status(200).json(createResponse(true, 'billing.details_validated_successfully', {
                productId: billerCode,
                productName: responseData.data.pdtName,
                customerId: customerId,
                customerName: responseData.data.customerAccountName,
                maxAmount: responseData.data.vendMax,
                requestId: responseData.data.trxId,
            }, req.language));
        }

        return res.status(500).json(createErrorResponse('billing.transaction_unavailable', req.language, 500));
    } catch (error) {
        console.log("error:", error)
        const status = error?.response?.status;
        const errorMessage = error?.response?.data?.msg || error.message;

        logger.error('Phone number validation failed', {
            status,
            error: error?.response?.data || errorMessage,
        });

        if (status === 404) {
            return res.status(404).json(createErrorResponse('billing.customer_not_found', req.language, 404));
        }

        if (status === 400 || status === 422) {
            return res.status(status).json(createErrorResponse('validation.invalid_customer_details', req.language, status, {
                apiMessage: errorMessage
            }));
        }

        return res.status(500).json(createErrorResponse('common.server_error', req.language, 500, {
            error: errorMessage,
        }));
    }
}



// Validate Bill Payment ecobank
export const validateBillEcobank = async (req, res) => {
    const { billerCode, productCode, customerId, amount } = req.body;

    if (!billerCode || !productCode || !customerId) {
        logger.warn('Missing required fields', { billerCode, productCode, customerId });
        return res.status(400).json(createErrorResponse('validation.missing_biller_fields', req.language, 400));
    }

    if (req.billerDetails) {
        logger.info('Using biller details from getBillerDetails middleware', req.billerDetails);
    }

    const requestId = generateRequestId();
    //const sourceIp = req.ip || req.connection.remoteAddress; // Make sure to get sourceIp
    const requestToken = generateRequestToken(AFFCODE, requestId, AGENT_CODE, SOURCE_CODE, SOURCE_IP);
    console.log("Generated request token:", requestToken);
    // Then create the header object
    const header = {
        sourceCode: SOURCE_CODE,
        affcode: AFFCODE,
        requestId: requestId, // Use the already declared variable
        agentcode: AGENT_CODE,
        requestToken: requestToken, // Use the already declared variable
        requesttype: 'VALIDATE',
        sourceIp: SOURCE_IP, // Make sure sourceIp is defined
        channel: CHANNEL,
    };
   // const billerDetailsFormData = req.billerDetails.billFormData
    let formData=[]
    if(billerCode=="EUCL_ERW"){
      formData=builderForElectricity(customerId)
    }
    else if(billerCode=="RRA"){
       formData=builderForRRA(customerId)
    }
     else if(billerCode=="RWANDA_WASAC"){
       formData=builderForWasac(customerId)
    }
      else if(billerCode=="CANALPLUS"){
       formData=builderForCanalPlus(customerId)
    }
      else if(billerCode=="IREMBO_PAY"){
       formData=builderForIremboPay(customerId)
    }
    //   else if(billerCode=="RNIT"){
    //    formData=builderForRNIT(customerId, billerDetailsFormData, telEmail,names, nationalId,identityType,accountNumber,gender)
    // }
    // 
    // 
    else{
        return res.status(400).json({
                success: false,
                message: "Failed to validate biller: Please contact DDIN for support.",  
            });
    }
    
    const payload = {
        //     formData: billerDetailsFormData.map(item => ({
        //     fieldName: item.fieldName,
        //     fieldValue: "" // Initialize with empty string or you can set default values if needed
        //   })),
        formData: formData,
        billerCode,
        productCode,
        amount: amount, // Make dynamic if needed
        header,
    };
    const encrypted = await encrypt(JSON.stringify(payload), key)
    console.log("Response:", encrypted)
    const config = {
        method: 'post',
        url: `${process.env.ECOBANK_BASE_URL}/agencybanking/services/thirdpartyagencybanking/secure/validatebillpayment`,
        headers: {
            'Content-Type': 'application/json',
        },
        data:
        {
            agentcode: `${process.env.AGENT_CODE}`,
            payload: encrypted

        },
        // httpsAgent: agent
    };

    console.log("Validation request payload:", payload);

    console.log("Validation request:", config);

    try {
        const response = await axios.request(config);
        const responseData = response.data;
        const decrypted = await decrypt(responseData, key)
        const ecoResponse = JSON.parse(decrypted)
        logger.info('Bill payment validation response', ecoResponse);

        if (ecoResponse?.header?.responsecode === '000') {
            console.log("Validation successful response:", ecoResponse);
            return res.status(200).json(createResponse(true, 'billing.details_validated_successfully', {
                productId: billerCode,
                productName: productCode,
                customerId: customerId,
                customerName: ecoResponse.beneficiaryname,
                maxAmount: ecoResponse.amount,
                fee: ecoResponse.fee,
                requestId: ecoResponse.header.requestId,
            }, req.language));
            // return res.status(200).json(createResponse(true, 'billing.payment_validated_successfully', responseData, req.language));
        } else {
            console.log("Validation failed response:", ecoResponse);
            return res.status(400).json({
                success: false,
                message: ecoResponse?.header?.responsemessage,
                code: ecoResponse?.header?.responsecode,
            });
        }
    } catch (error) {

        logger.error('Bill payment validation failed', {
            error: error?.response?.data || error.message,
        });
        console.log("Validation error response:", error?.response?.data);

        if (error.response?.header?.responsecode) {
            console.log("Error details:", error?.response?.data);
            return res.status(400).json(createErrorResponse('billing.payment_validation_failed', req.language, 400, {
                code: error.response?.header?.responsecode,
                apiMessage: error.response?.header?.responsemessage
            }));
        }
        if (error.response) {

            return res.status(400).json(createErrorResponse('billing.payment_validation_failed', req.language, 400, {
                code: error.response,
                apiMessage: error.response.data
            }));
        }
        return res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error?.response?.data || error.message,
        });
    }
};
//biller payment 
// Router function: decides which validator to use
export const executeBillerPayment = async (req, res) => {
    const {
        email,
        customerId,
        billerCode,
        productCode,
        amount,
        ccy,
        requestId,
        clientPhone
    } = req.body;

    if (!email || !customerId || !billerCode || !productCode || !amount) {
        logger.warn('Missing required fields for bill payment', req.body);
        return res.status(400).json({
            success: false,
            message: 'Missing required fields: email, customerNumber, billerCode, productCode, amount ',
        });
    }
    // Billers that go through FDI
    const fdiBillers = ['tax', 'airtime', 'paytv', 'electricity'];
    // Billers that go through FDI
    const ecoBillers = ['RRA', 'RWANDA_WASAC', 'EUCL_ERW', 'IREMBO_PAY', 'STTV', 'RNIT', 'GTP-LOAD', 'CANALPLUS'];
    try {
        if (fdiBillers.includes(billerCode)) {

            return await executeBillerPaymentFDI(req, res);
        }

        else if (ecoBillers.includes(billerCode)) {

            return await executeBillPaymentEcoBank(req, res);

        }
        else {
            logger.error('Payment routing failed: Bill cord not found', billerCode);
            return res.status(404).json({
                success: false,
                message: 'Execute biller routing failed: Bill cord not found',

            });
        }
    } catch (error) {
        logger.error('Execute routing failed', { error: error.message });
        return res.status(500).json({
            success: false,
            message: 'Internal server error during executing biller ',
            error: error.message,
        });
    }
};

export const executeBillPaymentEcoBank = async (req, res) => {
    // Early return check
    if (res.headersSent) {
        logger.warn('Response already sent, skipping bill payment');
        return;
    }

    const {
        email,
        customerId,
        billerCode,
        clientPhone,
        productCode,
        amount,
        ccy,
        requestId
    } = req.body;

    if (!email || !customerId || !billerCode || !productCode || !amount) {
        logger.warn('Missing required fields for bill payment', req.body);
        return res.status(400).json({
            success: false,
            message: 'Missing required fields: email, customerId, billerCode, productCode, amount ',
        });
    }

    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
        logger.warn("Missing authorization token");
        return res.status(401).json({
            success: false,
            message: "Missing authorization token. Please log in again.",
        });
    }

    let decodedToken = decodeToken(token);

    if (!decodedToken) {
        logger.warn("Invalid or malformed token");
        return res.status(401).json({
            success: false,
            message: "Invalid or malformed token. Please log in again.",
        });
    }

    const agentCategory = decodedToken.agentCategory;
    let agent_name = decodedToken.name || "UnknownAgent";
    let userAuth = decodedToken.userAuth || null;
    let agent_id = decodedToken.id || 0;
    let customer_charge = 0;
    let netAmount = findNetAmount(amount)
    if (billerCode.toLowerCase() === "RRA") {
        customer_charge = await getBillerCharge(amount, billerCode);
    }

    if (!process.env.CYCLOS_URL) {
        logger.error("CORE_URL is not defined in environment variables");
        return res.status(500).json({
            success: false,
            message: "A configuration error occurred. Please contact support or try again later.",
        });
    }

    const payload = billerCode === "ELEC"
        ? buildEcobankElecticityPayload({ amount, requestId, ccy, customerId, clientPhone, agentCategory })
        : billerCode === "EUCL_ERW"
            ? buildEcobankElecticityPayload({ amount, requestId, ccy, customerId, clientPhone, agentCategory })
            : billerCode === "STTV"
                ? buildEcobankStartimePayload({ amount, requestId, ccy, customerId, clientPhone })
                : billerCode === "RWANDA_WASAC"
                    ? buildEcobankWasacPayload({ amount, requestId, ccy, customerId, clientPhone, agentCategory })
                    : billerCode === "IREMBO_PAY"
                        ? buildEcobankIremboPayPayload({ amount, requestId, ccy, customerId, clientPhone, agentCategory })
                        :
                        billerCode === "CANALPLUS"
                            ? buildEcobankCanalPlusPayload({ amount, requestId, ccy, customerId, clientPhone, agentCategory })
                            :
                            billerCode === "RNIT"
                                ? buildEcobankRNITPayPayload({ amount, requestId, ccy, customerId, clientPhone, agentCategory })
                                : billerCode === "RRA"
                                    ? buildRRAEcobankBillerPayload({ amount, requestId, ccy, customerId, clientPhone, netAmount, agentCategory })
                                    : buildGenericBillerPayload({
                                        amount,
                                        requestId,
                                        ccy,
                                        customerId,
                                        clientPhone,
                                        billerCode,
                                        agentCategory
                                    });

    const config = {
        method: "post",
        maxBodyLength: Infinity,
        url: `${process.env.CYCLOS_URL}/rest/payments/confirmMemberPayment`,
        headers: {
            "Content-Type": "application/json",
            Authorization: `Basic ${userAuth}`,
        },
        data: JSON.stringify(payload),
    };

    try {
        const cyclosResp = await axios.request(config);

        logger.info("Biller payment response from core system", {
            status: cyclosResp.status,
            data: cyclosResp.data,
        });

        if (cyclosResp.status === 200) {
            let electricityToken = null

            await insertLogs(
                cyclosResp.data.id,            // transactionId
                null,                   // thirdpart_status
                "Payment processed",         // description
                amount,
                customer_charge,
                agent_id,                  // amount
                agent_name,                  // agent_name
                "pending",                  // status
                billerCode,                   // service_name
                requestId,                   // trxId
                customerId,                  // customerId
                electricityToken             // token
            );

            // Call ecobank service and return its result
            return await ecobankBillPayamentService(
                req,
                res,
                cyclosResp,
                amount,
                billerCode,
                requestId,
                customerId,
                agent_name,
                agent_id,
                email,
                productCode
            );
        } else {
            // Handle non-200 responses from cyclos
            return res.status(502).json({
                success: false,
                message: "Unexpected response from the payment server. Please try again later.",
            });
        }

    } catch (error) {
        const status = error?.response?.status;
        const errorDetails = error?.response?.data?.errorDetails;
        const coreError = error?.response?.data;

        logger.error("Biller payment failed", {
            status,
            errorDetails,
            coreError,
        });

        if (status === 400) {
            if (errorDetails === "INVALID_TRANSACTION_PASSWORD") {
                return res.status(400).json(createErrorResponse('banking.invalid_transaction_password', req.language, 400));
            } else if (errorDetails === "BLOCKED_TRANSACTION_PASSWORD") {
                return res.status(400).json(createErrorResponse('banking.blocked_transaction_password', req.language, 400));
            }

            return res.status(400).json(createErrorResponse('validation.invalid_payment_data', req.language, 400, {
                details: errorDetails
            }));
        }

        if (status === 401) {
            return res.status(401).json({ success: false, message: "Authentication failed." });
        }

        if (status === 404) {
            console.log("Error details:", errorDetails);
            return res.status(404).json({ success: false, message: "Account not found." });
        }

        return res.status(500).json({
            success: false,
            message: "We're unable to process your transaction right now. Please try again later.",
            error: coreError || error.message,
        });
    }
};


//FDI Execute Biller
//execute bill 
export const executeBillerPaymentFDI = async (req, res) => {
    const {
        amount,
        requestId,
        email,
        clientPhone,
        billerCode,
        productCode,
        ccy,
        customerId,
    } = req.body;

    if (!amount || !requestId || !ccy || !billerCode || !productCode) {
        logger.warn("Missing required fields in biller payment request", req.body);
        return res.status(400).json({
            success: false,
            message:
                "Missing required fields: amount, requestId, ccy, billerCode, and productCode are all required.",
        });
    }

    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
        logger.warn("Missing authorization token");
        return res.status(401).json({
            success: false,
            message: "Missing authorization token. Please log in again.",
        });
    }

    let decodedToken = decodeToken(token);

    if (!decodedToken) {
        logger.warn("Invalid or malformed token");
        return res.status(401).json({
            success: false,
            message: "Invalid or malformed token. Please log in again.",
        });
    }
    const normalizedBiller = billerCode.toLowerCase();
    const agentCategory = decodedToken.agentCategory;
    let agent_name = decodedToken.name || "UnknownAgent";
    let userAuth = decodedToken.userAuth || null;
    let agent_id = decodedToken.id || 0;
    let customer_charge = 0;
    let netAmount = findNetAmount(amount)
    if (normalizedBiller === "tax") {
        customer_charge = await getBillerCharge(amount, normalizedBiller);
    }

    if (!process.env.CYCLOS_URL) {
        logger.error("CORE_URL is not defined in environment variables");
        return res.status(500).json({
            success: false,
            message:
                "A configuration error occurred. Please contact support or try again later.",
        });
    }

    const payload =
        normalizedBiller === "airtime"
            ? buildAirtimePayload({ amount, requestId, ccy, customerId, clientPhone, agentCategory })
            : normalizedBiller === "electricity"
                ? buildElecticityPayload({ amount, requestId, ccy, customerId, clientPhone, agentCategory })
                : normalizedBiller === "paytv"
                    ? buildStartimePayload({ amount, requestId, ccy, customerId, clientPhone, agentCategory })
                    : normalizedBiller === "tax"
                        ? buildRRABillerPayload({ amount, requestId, ccy, customerId, clientPhone, netAmount, agentCategory })
                        : buildGenericBillerPayload({
                            amount,
                            requestId,
                            ccy,
                            customerId,
                            clientPhone,
                            billerCode,
                            agentCategory
                        });

    const config = {
        method: "post",
        maxBodyLength: Infinity,
        url: `${process.env.CYCLOS_URL}/rest/payments/confirmMemberPayment`,
        headers: {
            "Content-Type": "application/json",
            Authorization: `Basic ${userAuth}`,
        },
        data: JSON.stringify(payload),
    };


    try {
        const response = await axios.request(config);

        logger.info("Biller payment response from core system", {
            status: response.status,
            data: response.data,
        });


        if (response.status === 200) {
            let electricityToken = null;

            try {
                logger.info("Saving transaction log", {
                    billerCode: normalizedBiller,
                    requestId,
                    amount
                });

                await insertLogs(
                    response.data.id,
                    null,
                    "Payment processed",
                    amount,
                    customer_charge,
                    agent_id,
                    agent_name,
                    "pending",
                    normalizedBiller,
                    requestId,
                    customerId,
                    electricityToken
                );
            } catch (err) {
                logger.error("Error while inserting logs:", err);
            }

            return await fdiBillPayamentService(
                req,
                res,
                response,
                amount,
                normalizedBiller,
                requestId,
                customerId,
                agent_name,
                agent_id
            );
        }

        return res.status(502).json({
            success: false,
            message:
                "Unexpected response from the payment server. Please try again later.",
        });
    } catch (error) {
        const status = error?.response?.status;
        const errorDetails = error?.response?.data?.errorDetails;
        const coreError = error?.response?.data;

        logger.error("Biller payment failed", {
            status,
            errorDetails,
            coreError,
        });



        if (status === 400) {
            if (errorDetails === "INVALID_TRANSACTION_PASSWORD") {
                return res.status(400).json(createErrorResponse('banking.invalid_transaction_password', req.language, 400));
            } else if (errorDetails === "BLOCKED_TRANSACTION_PASSWORD") {
                return res.status(400).json(createErrorResponse('banking.blocked_transaction_password', req.language, 400));
            }

            return res.status(400).json(createErrorResponse('validation.invalid_payment_data', req.language, 400, {
                details: errorDetails
            }));
        }

        if (status === 401) {
            return res
                .status(401)
                .json({ success: false, message: "Authentication failed." });
        }

        if (status === 404) {
            return res
                .status(404)
                .json({ success: false, message: "Account not found." });
        }

        return res.status(500).json({
            success: false,
            message:
                "We're unable to process your transaction right now. Please try again later.",
            error: coreError || error.message,
        });
    }
};

//Get billers
export const getBillerList = async (req, res) => {
    try {
        const { category } = req.query;

        let billers = [];

        if (category) {
            if (billercategories[category]) {
                billers = billercategories[category];
            } else {
                return res.status(404).json({
                    success: false,
                    message: `Category "${category}" not found`,
                });
            }
        } else {
            // Flatten all billers into one array
            for (const key in billercategories) {
                billers = billers.concat(billercategories[key]);
            }
        }

        return res.status(200).json({
            success: true,
            message: 'Biller list retrieved successfully',
            data: billers,
        });
    } catch (error) {
        logger.error('Failed to fetch biller list', {
            error: error?.message,
        });

        return res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error?.message,
        });
    }
};


//transaction by Id
export const getTransactionsById = async (req, res) => {
    const { id } = req.params
    try {
        const result = await selectTransactionById(id);
        if (!result) {
            return res.status(404).json({
                success: false,
                message: 'Transaction not found. Please verify transaction ID details.',
            });
        }
        return res.status(200).json({
            success: true,
            message: 'Transaction Details',
            data: result
        });


    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "We're unable to complete the transaction right now. Please try again later.",
            error: coreError || error.message,
        });
    }
}
//GET TRNASACTIONS
//transaction by Id
export const getAllAgentTransactions = async (req, res) => {

    try {
        const authHeader = req.headers["authorization"];
        const token = authHeader && authHeader.split(" ")[1];
        let id = 0

        try {
            const userTokenDetails = await new Promise((resolve, reject) =>
                jwt.verify(token, process.env.JWT_SECRET, (err, user) =>
                    err ? reject(err) : resolve(user)
                )
            );
            id = userTokenDetails.id;

        } catch (err) {
            logger.warn("Invalid token", { error: err.message });
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token. Please log in again.",
            });
        }






        const result = await selectAllLogs(id);
        if (result.length < 1) {
            return res.status(404).json({
                success: false,
                message: 'Transactions not found',
            });
        }
        return res.status(200).json({
            success: true,
            message: 'Transactions Details',
            data: result
        });


    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "We're unable to complete the transaction right now. Please try again later.",
            error: error.message,
        });
    }
}



// Get Biller Details
export const getBillerDetails = async (req, res) => {
    const { billerCode } = req.body;

    if (!billerCode) {
        logger.warn('Missing billerCode in request body');
        return res.status(400).json({
            success: false,
            message: 'Missing required field: billerCode',
        });
    }

    const header = {
        sourceCode: 'DDIN',
        affcode: 'ERW',
        requestId: 'D' + Date.now(),
        agentcode: AGENT_CODE,
        requesttype: 'VALIDATE',
        sourceIp: SOURCE_IP,
        channel: 'API',
    };

    const tokenString =
        header.affcode +
        header.requestId +
        header.agentcode +
        header.sourceCode +
        header.sourceIp;

    const requestToken = crypto.createHash('sha512').update(tokenString).digest('hex');
    header.requestToken = requestToken;

    const payload = {
        billercode: billerCode,
        header,
    };
    const encrypted = await encrypt(JSON.stringify(payload), key)
    console.log("Encrepted data:", encrypted)
    const config = {
        method: 'post',
        maxBodyLength: Infinity,
        url: `${process.env.ECOBANK_BASE_URL}/agencybanking/services/thirdpartyagencybanking/secure/getbillerdetails`,
        headers: {
            'Content-Type': 'application/json',
        },
        data: {
            agentcode: `${process.env.AGENT_CODE}`,
            payload: encrypted
        },
    };

    try {
        const response = await axios.request(config);
        const responseData = response.data;
        const decrypted = await decrypt(responseData, key)
        logger.info("Received response", decrypted);
        const ecoResponse = JSON.parse(decrypted)

        logger.info('Biller details fetched successfully', ecoResponse);

        if (ecoResponse?.header?.responsecode === '000') {
            return res.status(200).json({
                success: true,
                message: 'Biller details retrieved successfully',
                data: ecoResponse,
            });
        } else {
            return res.status(400).json({
                success: false,
                message: ecoResponse?.header?.responsemessage,
                code: ecoResponse?.header?.responsecode,
            });
        }
    } catch (error) {
        logger.error('Failed to fetch biller details', {
            error: error?.response?.data || error.message,
        });

        return res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error?.response?.data || error.message,
        });
    }
};

// Get List of Agent Billers
export const getBillers = async (req, res) => {
    const header = {
        sourceCode: 'DDIN',
        affcode: 'ERW',
        requestId: 'A' + Date.now(),
        agentcode: AGENT_CODE,
        requesttype: 'VALIDATE',
        sourceIp: SOURCE_IP,
        channel: 'API',
    };

    const tokenString =
        header.affcode +
        header.requestId +
        header.agentcode +
        header.sourceCode +
        header.sourceIp;

    const requestToken = crypto.createHash('sha512').update(tokenString).digest('hex');
    header.requestToken = requestToken;

    const payload = { header };

    const encrypted = await encrypt(JSON.stringify(payload), key)
    console.log("Encrepted data:", encrypted)

    const config = {
        method: 'post',
        maxBodyLength: Infinity,
        url: `${process.env.ECOBANK_BASE_URL}/agencybanking/services/thirdpartyagencybanking/secure/agentbillers`,
        headers: {
            'Content-Type': 'application/json',
        },
        data: {
            agentcode: `${process.env.AGENT_CODE}`,
            payload: encrypted
        }
    };

    try {
        const response = await axios.request(config);
        const responseData = response.data;
        const decrypted = await decrypt(responseData, key)
        logger.info("Received response", decrypted);
        const ecoResponse = JSON.parse(decrypted)

        logger.info('Fetched agent billers', ecoResponse);

        if (ecoResponse?.header?.responsecode === '000') {
            return res.status(200).json({
                success: true,
                message: 'Billers fetched successfully',
                data: ecoResponse,
            });
        } else {
            return res.status(400).json({
                success: false,
                message: ecoResponse?.header?.responsemessage,
                code: ecoResponse?.header?.responsecode,
            });
        }
    } catch (error) {
        logger.error('Failed to fetch agent billers', {
            error: error?.response?.data || error.message,
        });

        return res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error?.response?.data || error.message,
        });
    }
};


export const getEcobankAirtimeBillers = async (req, res) => {
    const header = {
        sourceCode: 'DDIN',
        affcode: 'ERW',
        requestId: 'A' + Date.now(),
        agentcode: AGENT_CODE,
        requesttype: 'VALIDATE',
        sourceIp: SOURCE_IP,
        channel: 'API',
    };

    const tokenString =
        header.affcode +
        header.requestId +
        header.agentcode +
        header.sourceCode +
        header.sourceIp;

    const requestToken = crypto.createHash('sha512').update(tokenString).digest('hex');
    header.requestToken = requestToken;

    const payload = { header };

    const config = {
        method: 'post',
        maxBodyLength: Infinity,
        url: `${process.env.ECOBANK_BASE_URL}/agencybanking/services/thirdpartyagencybanking/getairtimebillers`,
        headers: {
            'Content-Type': 'application/json',
        },
        data: payload,
    };

    try {
        const response = await axios.request(config);
        const responseData = response.data;

        logger.info('Fetched Ecobank airtime billers', { responseData });

        if (responseData?.header?.responsecode === '000') {
            return res.status(200).json({
                success: true,
                message: 'Ecobank airtime billers fetched successfully',
                data: responseData,
            });
        } else {
            return res.status(400).json({
                success: false,
                message: responseData?.header?.responsemessage,
                code: responseData?.header?.responsecode,
            });
        }
    } catch (error) {
        logger.error('Failed to fetch Ecobank airtime billers', {
            error: error?.response?.data || error.message,
        });

        return res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error?.response?.data || error.message,
        });
    }
};



// Get Bill Payment Fee
export const getBillPaymentFee = async (req, res) => {
    const { billerCode, amount } = req.body;

    if (!billerCode || !amount) {
        logger.warn('Missing billerCode or amount in request body', { billerCode, amount });
        return res.status(400).json({
            success: false,
            message: 'Missing required fields: billerCode or amount',
        });
    }

    const header = {
        sourceCode: 'DDIN',
        affcode: 'ERW',
        requestId: 'A' + Date.now(),
        agentcode: AGENT_CODE,
        requesttype: 'VALIDATE',
        sourceIp: SOURCE_IP,
        channel: 'API',
    };

    const tokenString =
        header.affcode +
        header.requestId +
        header.agentcode +
        header.sourceCode +
        header.sourceIp;

    const requestToken = crypto.createHash('sha512').update(tokenString).digest('hex');
    header.requestToken = requestToken;

    const payload = {
        billercode: billerCode,
        amount,
        header,
    };

    const config = {
        method: 'post',
        maxBodyLength: Infinity,
        url: `${process.env.ECOBANK_BASE_URL}/agencybanking/services/thirdpartyagencybanking/getbillpaymentfee`,
        headers: {
            'Content-Type': 'application/json',
        },
        data: payload,
    };

    try {
        const response = await axios.request(config);
        const responseData = response.data;

        logger.info('Fetched bill payment fee', { responseData });

        if (responseData?.header?.responsecode === '000') {
            return res.status(200).json({
                success: true,
                message: 'Payment fee retrieved successfully',
                data: responseData,
            });
        } else {
            return res.status(400).json({
                success: false,
                message: responseData?.header?.responsemessage,
                code: responseData?.header?.responsecode,
            });
        }
    } catch (error) {
        logger.error('Failed to fetch bill payment fee', {
            error: error?.response?.data || error.message,
        });

        return res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error?.response?.data || error.message,
        });
    }
};

