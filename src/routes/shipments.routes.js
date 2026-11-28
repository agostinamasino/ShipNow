import { Router } from 'express';
import * as controller from '../controllers/shipment.controller.js';

const router = Router();
router.get('/', controller.list);
router.post('/', controller.create);
router.get('/:id/tracking', controller.tracking);
router.get('/:id', controller.get);
router.patch('/:id', controller.update);
router.delete('/:id', controller.remove);
export default router;
