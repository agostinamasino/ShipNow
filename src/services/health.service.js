import config from '../config/index.js';
import { getDatabaseState } from '../infrastructure/database-state.js';
import { AppError } from '../errors/app-error.js';

export function createHealthService({ nodeEnv = config.nodeEnv, connectionState = getDatabaseState } = {}) {
  let unavailableReported = false;
  return function getHealth() {
    if (nodeEnv === 'production' && connectionState() !== 1) {
      const error = new AppError('DATABASE_UNAVAILABLE');
      // Propiedad interna: el middleware nunca la incorpora al JSON público.
      error.suppressLog = unavailableReported;
      unavailableReported = true;
      throw error;
    }
    unavailableReported = false;
    return { status: 'ok', environment: nodeEnv, uptime: process.uptime(), timestamp: new Date().toISOString() };
  };
}
