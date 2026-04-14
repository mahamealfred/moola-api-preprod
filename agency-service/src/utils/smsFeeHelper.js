import ServiceFee from '../models/ServiceFee.js';

/**
 * Get SMS fee for an agent from service_fee table.
 * @param {string|number} agentId
 * @returns {Promise<number>} The fee amount (default 15 if not found)
 */
export async function getSmsFeeForAgent(agentId) {
  // Service name/code for SMS (adjust if you use a different value)
  const serviceName = 'SMS';
  const serviceCode = 'SMS';

  // Try to find a fee for this agent and SMS service
  const fee = await ServiceFee.findOne({
    where: {
      agentId: agentId?.toString(),
      serviceName,
      serviceCode,
      fee_type: 'AMOUNT',
    },
    order: [['date', 'DESC']],
  });

  if (fee && fee.fee_amount > 0) {
    return Number(fee.fee_amount);
  }
  // Default fee if not found
  return 15;
}
