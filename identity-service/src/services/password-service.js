import axios from "axios";
import xml2js from "xml2js";
import logger from "../utils/logger.js";
import RefreshToken from "../models/RefreshToken.js";
import { createResponse, createErrorResponse } from "@moola/shared";
import dotenv from "dotenv";
dotenv.config();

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

  try {
    await axios.request(config);

    // Invalidate existing refresh tokens so stale sessions built on the old
    // Cyclos credentials (embedded as userAuth) can't silently keep refreshing.
    await RefreshToken.destroy({ where: { userId } });

    logger.warn("Password changed successfully", { userId, principal });
    return res.status(200).json(createResponse(true, "authentication.password_changed", {}, language));
  } catch (error) {
    const parser = new xml2js.Parser({
      explicitArray: false,
      tagNameProcessors: [xml2js.processors.stripPrefix],
    });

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
