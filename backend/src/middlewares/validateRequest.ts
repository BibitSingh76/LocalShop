import type { NextFunction, Request, Response } from 'express';
import { type ZodType } from 'zod';
import { API_ERROR_CODES, type ValidationErrorDetail } from '../types/api.js';
import { AppError } from '../utils/AppError.js';

export interface RequestValidationSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

type ValidationTarget = keyof RequestValidationSchemas;

function mapZodIssues(
  target: ValidationTarget,
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string; code: string }>,
): ValidationErrorDetail[] {
  return issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.map(String).join('.') : target,
    message: issue.message,
    code: issue.code,
  }));
}

/**
 * Validates request body, route params, and query against Zod schemas,
 * forwarding structured 422 VALIDATION_ERROR details to the centralized error handler.
 */
export function validateRequest(schemas: RequestValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const details: ValidationErrorDetail[] = [];

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        details.push(...mapZodIssues('body', result.error.issues));
      } else {
        req.body = result.data;
      }
    }

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        details.push(...mapZodIssues('params', result.error.issues));
      } else {
        req.params = result.data as Request['params'];
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        details.push(...mapZodIssues('query', result.error.issues));
      } else {
        // Express 5 defines req.query as a prototype getter; redefine safely per request.
        Object.defineProperty(req, 'query', {
          value: result.data,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
    }

    if (details.length > 0) {
      next(new AppError('Validation failed.', 422, API_ERROR_CODES.VALIDATION_ERROR, details));
      return;
    }

    next();
  };
}
