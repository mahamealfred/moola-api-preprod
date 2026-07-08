import sequelize from "../db/config.js";
import logger from "../utils/logger.js";

export const selectBrokerTransactions = async (brokerId) => {
  try {
    // More specific query to reduce data transfer
    const query = `
      SELECT
    t.id,
    t.date,
    a.owner_name AS agent_login_name,
    m.name AS agent_name,
    mm.name AS receiver_account,
    t.amount,
    cfv.string_value AS net_amount,
    t.description
FROM transfers t
INNER JOIN accounts a ON a.id = t.from_account_id
INNER JOIN accounts aa ON aa.id = t.to_account_id
INNER JOIN users u ON u.username = a.owner_name
INNER JOIN users uu ON uu.username = aa.owner_name
INNER JOIN members m ON t.by_id = m.id
INNER JOIN members mm ON mm.id = uu.id
INNER JOIN custom_field_values cfv ON cfv.transfer_id = t.id
INNER JOIN brokerings br ON br.brokered_id = m.id
INNER JOIN members b ON br.broker_id = b.id
WHERE b.id = :brokerId
  AND cfv.field_id = 87
  AND mm.name NOT IN ('DDIN Business Commission Account')
ORDER BY t.date DESC;

    `;

    const results = await sequelize.query(query, {
      replacements: { brokerId },
      type: sequelize.QueryTypes.SELECT,
    });

    // Simplified result handling
    const rows = Array.isArray(results) ? 
      (results.length === 2 && Array.isArray(results[0]) ? results[0] : results) : 
      (results ? [results] : []);

    if (rows.length === 0) {
      console.log('No transactions found for brokerId:', brokerId);
      logger.error('No transactions found for brokerId:', { brokerId });
      return [];
    }
logger.info('Fetched transactions list', { brokerId, transactionCount: rows.length });  
    // Single-pass processing
    return rows.map((row) => {
      const amount = Number(row.amount);
      // Remove "EFASHE" from description (case insensitive)
      const cleanedDescription = row.description ? 
        row.description.replace(/efashe/gi, '').trim() : 
        row.description;
      return {
        id: row.id,
        date: row.date,
        formattedDate: new Date(row.date).toLocaleDateString("en-GB"),
        agentName: row.agent_name,
        receiverAccount: row.receiver_account=='EFASHE'?'DDIN':row.receiver_account, // Since we filtered out EFASHE in query
        amount: amount,
        formattedAmount: `${amount.toFixed(2)} Rwf`,
        netAmount: Number(row.net_amount),
        description: cleanedDescription,
      };
    });

  } catch (error) {
    console.error("Error fetching transactions:", error.message);
    logger.error("Error fetching transactions", { brokerId, error: error.message });
    throw error;
  }
};


export const selectBrokerFloatTransactions = async (brokerId) => {
  try {
    // More specific query to reduce data transfer
    const query = `
    SELECT t.id,t.date,fa.owner_name AS "From Account",u.username AS "To Account",t.amount,t.description FROM transfers t 
INNER JOIN accounts fa ON fa.id = t.from_account_id 
INNER JOIN accounts ta ON ta.id = t.to_account_id 
INNER JOIN users u ON u.username = ta.owner_name 
INNER JOIN members m ON m.id = ta.member_id 
INNER JOIN brokerings br ON br.brokered_id = m.id 
INNER JOIN members b ON br.broker_id = b.id 
WHERE b.id = :brokerId AND t.type_id = 17;
    `;

    const results = await sequelize.query(query, {
      replacements: { brokerId },
      type: sequelize.QueryTypes.SELECT,
    });

    // Simplified result handling
    const rows = Array.isArray(results) ? 
      (results.length === 2 && Array.isArray(results[0]) ? results[0] : results) : 
      (results ? [results] : []);

    if (rows.length === 0) {
      console.log('No Float transactions found for brokerId:', brokerId);
      logger.error('No Float transactions found for brokerId:', { brokerId });
      return [];
    }
logger.info('Fetched Float transactions list', { brokerId, transactionCount: rows.length });  
    // Single-pass processing
    return rows.map((row) => {
      const amount = Number(row.amount);
      return {
        id: row.id,
        date: row.date,
        formattedDate: new Date(row.date).toLocaleDateString("en-GB"),
        ownerName: row["From Account"],
        username: row["To Account"],
        amount: amount,
        formattedAmount: `${amount.toFixed(2)} Rwf`,
        description: row.description
      };
    });

  } catch (error) {
    console.error("Error fetching Float transactions:", error.message);
    logger.error("Error fetching Float transactions", { brokerId, error: error.message });
    throw error;
  }
};

export const selectBrokerListAgents = async (brokerId) => {
  try {
    // More specific query to reduce data transfer
    const query = `
SELECT m.id, m.name, m.email, m.creation_date, u.username
FROM members m
INNER JOIN users u ON u.id = m.id
INNER JOIN brokerings br ON br.brokered_id = m.id
WHERE br.broker_id = :brokerId and m.id != :brokerId;

    `;

    const results = await sequelize.query(query, {
      replacements: { brokerId },
      type: sequelize.QueryTypes.SELECT,
    });

    // Simplified result handling
    const rows = Array.isArray(results) ? 
      (results.length === 2 && Array.isArray(results[0]) ? results[0] : results) : 
      (results ? [results] : []);

    if (rows.length === 0) {
      console.log('No Agents found for brokerId:', brokerId);
      logger.info('No Agents found for brokerId:', { brokerId });
      return [];
    }
logger.info('Fetched agents list', { brokerId, agentCount: rows.length });
    // Return array of agent objects
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      creationDate: row.creation_date,
      username: row.username,
    }));

  } catch (error) {
    console.error("Error while fecthing agents list:", error.message);
    logger.error("Error while fetching agents list", { brokerId, error: error.message });
    throw error;
  }
};



export const selectAQSTransactions = async () => {
  try {
    // More specific query to reduce data transfer
    const query = `
      select t.date,aa.owner_name,mm.name,t.amount,t.description 
from transfers t
INNER JOIN accounts a on a.id = t.from_account_id 
INNER JOIN accounts aa on aa.id = t.to_account_id 
INNER JOIN users u ON u.username = a.owner_name
INNER JOIN users uu ON uu.username = aa.owner_name
INNER JOIN members m ON m.id = u.id
INNER JOIN members mm ON mm.id = uu.id
where t.type_id IN(119,122);

    `;

    const results = await sequelize.query(query, {
      replacements: { brokerId },
      type: sequelize.QueryTypes.SELECT,
    });

    // Simplified result handling
    const rows = Array.isArray(results) ? 
      (results.length === 2 && Array.isArray(results[0]) ? results[0] : results) : 
      (results ? [results] : []);

    if (rows.length === 0) {
      console.log('No AQS transactions found');
      logger.error('No AQS transactions found');
      return [];
    }
logger.info('Fetched AQS transactions list', { aqsTransactionCount: rows.length });  
    // Single-pass processing
    return rows.map((row) => {
      const amount = Number(row.amount);
      return {
        date: row.date,
        formattedDate: new Date(row.date).toLocaleDateString("en-GB"),
        ownerName: row.owner_name,  
        agentName: row.name,
        amount: amount,
        formattedAmount: `${amount.toFixed(2)} Rwf`,
        description: row.description,
       
      };
    });

  } catch (error) {
    console.error("Error fetching AQS transactions:", error.message);
    logger.error("Error fetching AQS transactions", { error: error.message });
    
    throw error;
  }
};
