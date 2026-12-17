import { entity, decimal, int, text, role } from '@microsoft/rayfin-core';
import { Source } from '@microsoft/rayfin-connectors';

@role('authenticated', ['read'])
@entity()
export class ContosoMonthlySales extends Source({
  schema: 'dbo', table: 'contoso_monthly_sales', primaryKey: [],
}) {
  @text({ optional: true }) id?: string;
  @int({ optional: true }) year?: number;
  @text({ optional: true }) month?: string;
  @text({ optional: true }) channel?: string;
  @int({ optional: true, column: 'order_count' }) orderCount?: number;
  @decimal({ optional: true, column: 'total_sales', precision: 18, scale: 2 })
  totalSales?: number;
}
