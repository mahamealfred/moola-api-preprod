

// Factory function to create handlers with injected sequelize
export default function serviceFeeController(sequelize) {
	return {
		// CREATE service fee
		async createServiceFee(req, res) {
			try {
				const { agentId, agentName, serviceName, serviceCode, cyclosTransferTypeId, fee_type, fee_amount } = req.body;
				if (!fee_type || !agentId || !agentName || !serviceName || !serviceCode) {
					return res.status(400).json({
						success: false,
						message: 'fee_type and all agent/service details are required',
						error: 'Missing required fields',
					});
				}
				const [result] = await sequelize.query(
					`INSERT INTO service_fee (agentId, agentName, serviceName, serviceCode, cyclosTransferTypeId, fee_type, fee_amount) VALUES (?, ?, ?, ?, ?, ?, ?)`,
					{
						replacements: [agentId, agentName, serviceName, serviceCode, cyclosTransferTypeId, fee_type, fee_amount],
						type: sequelize.QueryTypes.INSERT
					}
				);
				return res.status(201).json({
					success: true,
					message: 'Service fee created successfully',
					data: {
						id: result,
						agentId,
						agentName,
						serviceName,
						serviceCode,
						cyclosTransferTypeId,
						fee_type,
						fee_amount,
					},
				});
			} catch (error) {
				return res.status(500).json({
					success: false,
					message: 'Internal server error while creating service fee',
					error: error.message,
				});
			}
		},


		// READ all service fees
		async getAllServiceFees(req, res) {
			try {
				const rows = await sequelize.query(`SELECT * FROM service_fee ORDER BY ID DESC`, {
					type: sequelize.QueryTypes.SELECT
				});
				return res.status(200).json({
					success: true,
					count: rows.length,
					data: rows,
				});
			} catch (error) {
				return res.status(500).json({
					success: false,
					message: 'Internal server error while retrieving service fees',
					error: error.message,
				});
			}
		},

		// READ one service fee by ID
		async getServiceFeeById(req, res) {
			try {
				const { id } = req.params;
				const rows = await sequelize.query(`SELECT * FROM service_fee WHERE ID = ?`, {
					replacements: [id],
					type: sequelize.QueryTypes.SELECT
				});
				if (!rows || rows.length === 0) {
					return res.status(404).json({
						success: false,
						message: 'Service fee not found',
					});
				}
				return res.status(200).json({
					success: true,
					data: rows[0],
				});
			} catch (error) {
				return res.status(500).json({
					success: false,
					message: 'Internal server error while retrieving service fee',
					error: error.message,
				});
			}
		},

		// UPDATE service fee
		async updateServiceFee(req, res) {
			try {
				const { id } = req.params;
				const { agentId, agentName, serviceName, serviceCode, cyclosTransferTypeId, fee_type, fee_amount } = req.body;
				const [result] = await sequelize.query(
					`UPDATE service_fee SET agentId=?, agentName=?, serviceName=?, serviceCode=?, cyclosTransferTypeId=?, fee_type=?, fee_amount=? WHERE ID=?`,
					{
						replacements: [agentId, agentName, serviceName, serviceCode, cyclosTransferTypeId, fee_type, fee_amount, id],
						type: sequelize.QueryTypes.UPDATE
					}
				);
				if (result === 0) {
					return res.status(404).json({
						success: false,
						message: 'Service fee not found',
					});
				}
				return res.status(200).json({
					success: true,
					message: 'Service fee updated successfully',
					data: {
						id,
						agentId,
						agentName,
						serviceName,
						serviceCode,
						cyclosTransferTypeId,
						fee_type,
						fee_amount,
					},
				});
			} catch (error) {
				return res.status(500).json({
					success: false,
					message: 'Internal server error while updating service fee',
					error: error.message,
				});
			}
		},

		// DELETE service fee
		async deleteServiceFee(req, res) {
			try {
				const { id } = req.params;
				const result = await sequelize.query(`DELETE FROM service_fee WHERE ID = ?`, {
					replacements: [id],
					type: sequelize.QueryTypes.DELETE
				});
				if (result === 0) {
					return res.status(404).json({
						success: false,
						message: 'Service fee not found',
					});
				}
				return res.status(200).json({
					success: true,
					message: 'Service fee deleted',
				});
			} catch (error) {
				return res.status(500).json({
					success: false,
					message: 'Internal server error while deleting service fee',
					error: error.message,
				});
			}
		}
	};
}
