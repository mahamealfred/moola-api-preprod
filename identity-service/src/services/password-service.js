import axios from "axios";
import xml2js from "xml2js";
import logger from "../utils/logger.js";
import RefreshToken from "../models/RefreshToken.js";
import { createResponse, createErrorResponse } from "@moola/shared";
import dotenv from "dotenv";
dotenv.config();

// Cyclos changeCredentials always returns HTTP 200 with a PasswordStatusEnum
// code in the SOAP body rather than a SOAP Fault. "SUCCESS" means the password
// was actually changed; any other value is a rejection reason.
const CYCLOS_CHANGE_CREDENTIALS_SUCCESS = "SUCCESS";
const CYCLOS_CHANGE_CREDENTIALS_ERRORS = {
  INVALID_CREDENTIALS: "Current password is incorrect.",
  MAX_ATTEMPTS_REACHED: "Too many failed attempts. Please try again later.",
  PASSWORD_ALREADY_USED: "New password was used recently. Please choose a different password.",
  INVALID_PATTERN: "New password does not meet the required format.",
};

const changePasswordService = async (req, res, userId, principal, currentPassword, newPassword) => {
  const language = req.language || "en";

  const data = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:acc="http://access.webservices.cyclos.strohalm.nl/">\r\n   <soapenv:Header/>\r\n   <soapenv:Body>\r\n      <acc:changeCredentials>\r\n         <params>\r\n            <principalType>USER</principalType>\r\n            <principal>${principal}</principal>\r\n            <oldCredentials>${currentPassword}</oldCredentials>\r\n            <newCredentials>${newPassword}</newCredentials>\r\n         </params>\r\n      </acc:changeCredentials>\r\n   </soapenv:Body>\r\n</soapenv:Envelope>`;

  const config = {
    method: "post",
    maxBodyLength: Infinity,
    url: process.env.CYCLOS_URL + "/services/access",
    headers: {
      "Content-Type": "application/xml",
    },
    data,
  };

  const parser = new xml2js.Parser({
    explicitArray: false,
    tagNameProcessors: [xml2js.processors.stripPrefix],
  });

  try {
    const response = await axios.request(config);

    const result = await parser.parseStringPromise(response.data || "");
    const returnCode = result?.Envelope?.Body?.changeCredentialsResponse?.return;

    if (returnCode !== CYCLOS_CHANGE_CREDENTIALS_SUCCESS) {
      logger.error("Cyclos rejected password change", { userId, principal, returnCode });
      return res.status(400).json({
        success: false,
        message: CYCLOS_CHANGE_CREDENTIALS_ERRORS[returnCode] || "Unable to change password. Please check your current password and try again.",
      });
    }

    // Invalidate existing refresh tokens so stale sessions built on the old
    // Cyclos credentials (embedded as userAuth) can't silently keep refreshing.
    await RefreshToken.destroy({ where: { userId } });

    logger.warn("Password changed successfully", { userId, principal });
    return res.status(200).json(createResponse(true, "authentication.password_changed", {}, language));
  } catch (error) {
    try {
      const result = await parser.parseStringPromise(error.response?.data || "");
      const fault = result.Envelope?.Body?.Fault;
      const faultString = fault?.faultstring;

      logger.error("Error changing password in Cyclos", { userId, principal, faultString });
      return res.status(400).json({
        success: false,
        message: faultString || "Unable to change password. Please check your current password and try again.",
      });
    } catch (parseError) {
      logger.error("Failed to parse SOAP error response for change-password", parseError);
      return res.status(500).json(createErrorResponse("common.server_error", language, 500));
    }
  }
};

export { changePasswordService };
