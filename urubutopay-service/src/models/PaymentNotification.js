import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const PaymentNotification = sequelize.define('PaymentNotification', {
  status: { type: DataTypes.INTEGER },
  transaction_status: { type: DataTypes.STRING },
  merchant_code: { type: DataTypes.STRING },
  payer_code: { type: DataTypes.STRING },
  payment_channel: { type: DataTypes.STRING },
  payment_channel_name: { type: DataTypes.STRING },
  amount: { type: DataTypes.DECIMAL(18,2) },
  currency: { type: DataTypes.STRING, defaultValue: 'RWF' },
  payment_date_time: { type: DataTypes.DATE },
  callback_type: { type: DataTypes.STRING },
  metadata: { type: DataTypes.JSON },
  payment_purpose: { type: DataTypes.STRING },
  payment_purpose_code: { type: DataTypes.STRING },
  bank_name: { type: DataTypes.STRING },
  bank_account: { type: DataTypes.STRING },
  observation: { type: DataTypes.TEXT },
  term: { type: DataTypes.STRING },
  academic_year: { type: DataTypes.STRING },
  initial_slip_number: { type: DataTypes.STRING },
  slip_number: { type: DataTypes.STRING },
  transaction_id: { type: DataTypes.STRING },
  internal_transaction_id: { type: DataTypes.STRING },
  external_transaction_id: { type: DataTypes.STRING },
  commission_amount: { type: DataTypes.DECIMAL(18,2) },
  payer_phone_number: { type: DataTypes.STRING },
  payer_email: { type: DataTypes.STRING },
  raw_payload: { type: DataTypes.JSON }
}, {
  tableName: 'urubutopay_payment_notifications',
  timestamps: true
});

export default PaymentNotification;
