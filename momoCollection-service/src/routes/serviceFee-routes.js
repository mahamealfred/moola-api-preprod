// routes/serviceFee-routes.js
import express from 'express';

// Factory to create the router with injected controller
export default function createServiceFeeRouter(controller) {
	const router = express.Router();
	router.post('/', controller.createServiceFee);
	router.get('/', controller.getAllServiceFees);
	router.get('/:id', controller.getServiceFeeById);
	router.put('/:id', controller.updateServiceFee);
	router.delete('/:id', controller.deleteServiceFee);
	return router;
}
