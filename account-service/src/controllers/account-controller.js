import axios from "axios";
import logger from "../utils/logger.js";
import jwt from "jsonwebtoken"
import { clientMomoTopUpService } from "../service/clientMomoTopUpService.js";
import { createResponse, createErrorResponse } from "@moola/shared";


//user topup
export const clientMomoTopUp = async (req, res) => {
    logger.info("Client Momo TopUp endpoint hit...");
    try {
        const authHeader = req.headers["authorization"];
        const token = authHeader && authHeader.split(" ")[1];
        const userTokenDeatails = await jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
            if (err) {
                logger.warn("Invalid token!");
                return res.status(401).json(createErrorResponse('authentication.invalid_credentials', req.language, 401));
            }

            return user;

        });

        const { amount, currencySymbol } = req.body;
        const tokenId = userTokenDeatails.tokenId
        await clientMomoTopUpService(req, res, amount, currencySymbol, tokenId)

    } catch (e) {
        logger.error("Client Momo TopUp error occured", e);
        res.status(500).json(createErrorResponse('common.server_error', req.language, 500));
    }
};




export const getAccountBalance = async (req, res) => {
    logger.info("Get Account Balance endpoint hit...");
    try {
        const authHeader = req.headers["authorization"];
        const token = authHeader && authHeader.split(" ")[1];
        const userTokenDeatails = await jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
            if (err) {
                logger.warn("Invalid token!");
                return res.status(429).json({
                    message: "Invalid token!",
                    success: false,
                });
            }

            return user;

        });
        const userAuth = userTokenDeatails.userAuth
        const response = await axios.get(process.env.CYCLOS_URL+'/rest/accounts/default/status', {
            headers: {
                'Authorization': `Basic ${userAuth}`,
                'Content-Type': 'application/json',
            },
        });

        if (response.status === 200) {
            logger.warn("Successfully get Account Balance");
            return res.status(200).json(createResponse(true, 'common.success', {
                mainBalance: response.data,
                creditBalance: 0
            }, req.language));
        }

    } catch (error) {
        logger.error("get Account Balnce Error error occured", error);

        if (error.response.status === 400) {
            return res.status(400).json(createErrorResponse('authentication.invalid_credentials', req.language, 400));
        }
        res.status(500).json(createErrorResponse('common.server_error', req.language, 500));
    }
};

export const getAccountsBalance = async (req, res) => {
    logger.info("Get Account Balance endpoint hit...");
    try {
        const authHeader = req.headers["authorization"];
        const token = authHeader && authHeader.split(" ")[1];

        const userTokenDetails = jwt.verify(token, process.env.JWT_SECRET);
        const userAuth = userTokenDetails.userAuth;

        const response = await axios.get(
            process.env.CYCLOS_URL+'/rest/accounts/info',
            {
                headers: {
                    'Authorization': `Basic ${userAuth}`,
                    'Content-Type': 'application/json',
                },
            }
        );

        if (response.status === 200) {
            logger.info("Successfully retrieved Account Balance");

            // Transform the API response to a user-friendly format
            const formattedAccounts = response.data.map(accountObj => {
                return {
                    accountId: accountObj.account.id,
                    accountName: accountObj.account.type.name,
                    currency: accountObj.account.type.currency.name,
                    currencySymbol: accountObj.account.type.currency.symbol,
                    balance: accountObj.status.balance,
                    formattedBalance: accountObj.status.formattedBalance,
                    availableBalance: accountObj.status.availableBalance,
                    formattedAvailableBalance: accountObj.status.formattedAvailableBalance,
                    reservedAmount: accountObj.status.reservedAmount,
                    formattedReservedAmount: accountObj.status.formattedReservedAmount
                };
            });

            const delayedCommissionAccountName = "Agent Delayed Commission A/C";
            const instantCommissionAccountName = "Agent Instant Commission A/C";
            const floatAccountName = "Agent Float A/C";

            const orderedAccounts = [...formattedAccounts];

            const delayedCommissionIndex = orderedAccounts.findIndex(
                account => account.accountName === delayedCommissionAccountName
            );

            if (delayedCommissionIndex !== -1) {
                const [delayedCommissionAccount] = orderedAccounts.splice(delayedCommissionIndex, 1);
                orderedAccounts.unshift(delayedCommissionAccount);
            }

            const floatAccountIndex = orderedAccounts.findIndex(
                account => account.accountName === floatAccountName
            );

            if (floatAccountIndex !== -1) {
                const [floatAccount] = orderedAccounts.splice(floatAccountIndex, 1);
                const floatAccountTargetIndex = Math.min(1, orderedAccounts.length);
                orderedAccounts.splice(floatAccountTargetIndex, 0, floatAccount);
            }

            const instantCommissionIndex = orderedAccounts.findIndex(
                account => account.accountName === instantCommissionAccountName
            );

            if (instantCommissionIndex !== -1) {
                const [instantCommissionAccount] = orderedAccounts.splice(instantCommissionIndex, 1);
                const instantCommissionTargetIndex = Math.min(2, orderedAccounts.length);
                orderedAccounts.splice(instantCommissionTargetIndex, 0, instantCommissionAccount);
            }

              return res.status(200).json({success:true, message:'Success', 
                accounts: orderedAccounts,
                data:{
                 accounts: orderedAccounts   
                },
                creditBalance: 0,
             });
            // return res.status(200).json(createResponse(true, 'common.success', {
            //     accounts: formattedAccounts,
            //     creditBalance: 0
            // }, req.language));
        }

    } catch (error) {
        logger.error("get Account Balance Error occurred", error);

        if (error.response?.status === 400) {
            return res.status(400).json(createErrorResponse('authentication.invalid_credentials', req.language, 400));
        }
        res.status(500).json(createErrorResponse('common.server_error', req.language, 500));
    }
};




export const getAccountHistory = async (req, res) => {
    logger.info("Get Account History endpoint hit...");

    try {
        const authHeader = req.headers["authorization"];
        const token = authHeader && authHeader.split(" ")[1];

        const userTokenDetails = await new Promise((resolve, reject) => {
            jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
                if (err) {
                    logger.warn("Invalid token!");
                    return reject("Invalid token");
                }
                resolve(user);
            });
        });

        const userAuth = userTokenDetails.userAuth;

        const response = await axios.get(
            process.env.CYCLOS_URL+"/rest/accounts/default/history",
            {
                headers: {
                    Authorization: `Basic ${userAuth}`,
                    "Content-Type": "application/json",
                },
            }
        );

        if (response.status === 200) {
            logger.info("Successfully fetched account history");

            const elements = Array.isArray(response.data.elements) ? response.data.elements : [];
            if (elements.length === 0) {
                logger.warn("No account history data found or elements is not an array");
            }
            const filteredData = elements.map((item) => {
                const customValues = item.customValues || [];

                const netAmount = customValues.find(
                    (cv) => cv.internalName === "net_amount"
                )?.value;

                const transactionId = customValues.find(
                    (cv) => cv.internalName === "trans_id"
                )?.value;

                return {
                    id: item.id,
                    date: item.date,
                    formattedDate: item.formattedDate,
                    processDate: item.processDate,
                    formattedProcessDate: item.formattedProcessDate,
                    amount: item.amount,
                    formattedAmount: item.formattedAmount,
                    netAmount,
                    status: "successful",
                    transactionId,
                    description: item.description,
                    member: item.member ? item.member : null,
                    transferTypeId: item.transferType.id,
                    transferTypeName:
                        (item.transferType.name === "EFASHE Airtime Payment(Client)"
                            ? "Airtime"
                            : item.transferType.name) ||
                        (item.transferType.name === "EFASHE Electricity Payment(Client)"
                            ? "Electricity"
                            : item.transferType.name) ||
                        item.transferType.name,
                };
            });

            return res.status(200).json(createResponse(true, 'common.success', filteredData, req.language));
        }
    } catch (error) {
        logger.error("Get Account History error occurred", error);

        if (error?.response?.status === 400) {
            return res.status(400).json(createErrorResponse('authentication.invalid_credentials', req.language, 400));
        }

        return res.status(500).json(createErrorResponse('common.server_error', req.language, 500));
    }
};
