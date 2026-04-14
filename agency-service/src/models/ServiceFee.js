import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const ServiceFee = sequelize.define('service_fee', {
  ID: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  agentId: {
    type: DataTypes.STRING(10),
    allowNull: true
  },
  agentName: {
    type: DataTypes.STRING(50),
    allowNull: true
  },
  serviceName: {
    type: DataTypes.STRING(20),
    allowNull: true
  },
  serviceCode: {
    type: DataTypes.STRING(20),
    allowNull: true
  },
  cyclosTransferTypeId: {
    type: DataTypes.STRING(20),
    allowNull: true
  },
  fee_type: {
    type: DataTypes.ENUM('AMOUNT', 'PERCENTAGE'),
    allowNull: false
  },
  fee_amount: {
    type: DataTypes.DECIMAL(10,2),
    allowNull: false
  },
  date: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW
  }
}, {
  tableName: 'service_fee',
  timestamps: false
});

export default ServiceFee;
