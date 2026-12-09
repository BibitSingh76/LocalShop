import type { Request, Response } from 'express';
import { getDatabaseStatus } from '../config/database.js';
import { env } from '../config/env.js';
import type { ApiResponse, HealthStatusData } from '../types/api.js';
import { sendSuccess } from '../utils/api.js';

/**
 * Returns application availability status, database connectivity, and server timestamp.
 */
export function getHealthStatus(
  _req: Request,
  res: Response<ApiResponse<HealthStatusData>>,
): void {
  const database = getDatabaseStatus();

  sendSuccess(res, {
    message: 'LocalShop API is running.',
    data: {
      status: 'ok',
      service: 'localshop-backend',
      environment: env.nodeEnv,
      timestamp: new Date().toISOString(),
      database,
    },
  });
}
