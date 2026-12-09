import { describe, expect, it } from 'vitest';
import path from 'node:path';
import SwaggerParser from '@apidevtools/swagger-parser';

describe('OpenAPI contract', () => {
  it('is a valid OpenAPI document with the implemented route inventory', async () => {
    const api = await SwaggerParser.validate(
      path.join(process.cwd(), 'docs', 'openapi.yaml'),
    );

    expect(api.openapi).toMatch(/^3\.0\./);
    for (const route of [
      '/health',
      '/me',
      '/dashboard',
      '/products',
      '/ingredients',
      '/products/{id}/recipes',
      '/recipes/{id}/calculate',
      '/recipes/{id}/approve',
      '/sales/checkout',
      '/sales',
      '/sales/{id}/void',
      '/purchases',
      '/purchases/{id}/receive',
      '/purchases/{id}/payments',
      '/inventory',
      '/inventory/movements',
      '/inventory/adjustments',
      '/production',
      '/production/{id}/post',
      '/expenses',
      '/expenses/{id}/reverse',
      '/expense-categories',
      '/members',
      '/capital',
      '/cash/accounts',
      '/cash/movements',
      '/reports/sales',
      '/reports/profit-loss',
      '/reports/cash-flow',
      '/reports/capital',
      '/reports/export',
      '/settings',
      '/attachments',
      '/attachments/{id}/url',
    ]) {
      expect(api.paths[route], `missing path ${route}`).toBeTruthy();
    }
  });
});
