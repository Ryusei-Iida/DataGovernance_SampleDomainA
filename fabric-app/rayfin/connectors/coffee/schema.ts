import type { GraphQLBackedConnector } from '@microsoft/rayfin-connector-fabric-graphql';
import type { ConnectorConfig } from '@microsoft/rayfin-connectors';
import { ContosoMonthlySales } from './ContosoMonthlySales.js';

export { ContosoMonthlySales } from './ContosoMonthlySales.js';
export const connectorConfig = {
  connector: 'fabric-sqlanalytics',
  operations: ['read'],
  entities: { ContosoMonthlySales },
} as const satisfies ConnectorConfig;

export type CoffeeSchema = GraphQLBackedConnector<
  { ContosoMonthlySales: typeof ContosoMonthlySales },
  typeof connectorConfig
>;
