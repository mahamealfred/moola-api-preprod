import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const Payer = sequelize.define('Payer', {
  merchant_code: { type: DataTypes.STRING, allowNull: false },
  merchant_name: { type: DataTypes.STRING },
  merchant_short_name: { type: DataTypes.STRING },
  merchant_short_code: { type: DataTypes.STRING },
  payer_code: { type: DataTypes.STRING, allowNull: false },
  payer_names: { type: DataTypes.STRING },
  amount: { type: DataTypes.DECIMAL(18,2), allowNull: true },
  currency: { type: DataTypes.STRING, defaultValue: 'RWF' },
  payer_must_pay_total_amount: { type: DataTypes.STRING },
  comment: { type: DataTypes.TEXT },
  payer_to_be_charged: { type: DataTypes.STRING },
  accept_card_payment: { type: DataTypes.STRING },
  need_term_and_year: { type: DataTypes.STRING },
  number_of_term: { type: DataTypes.INTEGER, defaultValue: 0 },
  term_label_name: { type: DataTypes.STRING },
  commission_rate: { type: DataTypes.DECIMAL(10,4), defaultValue: 0 },
  card_commission_rate: { type: DataTypes.DECIMAL(10,4), defaultValue: 0 },
  services: { type: DataTypes.JSON, defaultValue: [] },
  card_currency: { type: DataTypes.STRING },
  wallet_bank_settlement: { type: DataTypes.STRING }
}, {
  tableName: 'urubutopay_payers',
  timestamps: true
});

export default Payer;
