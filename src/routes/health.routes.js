import { Router } from 'express';
import { createHealthService } from '../services/health.service.js';
import { createHealthController } from '../controllers/health.controller.js';

export function createHealthRouter(options) {
  const router = Router();
  router.get('/', createHealthController(createHealthService(options)));
  return router;
}
