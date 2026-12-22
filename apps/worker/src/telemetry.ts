export type Attributes = Record<string, string | number | boolean | undefined>;

/**
 * Attribute names follow the OpenTelemetry semantic conventions, so an exporter
 * can replace the console later. Never pass message text or IPs.
 */
export interface Telemetry {
  record(name: string, attributes: Attributes): void;
}

export const noopTelemetry: Telemetry = { record: () => undefined };

export const consoleTelemetry: Telemetry = {
  record: (name, attributes) => console.log(JSON.stringify({ name, ...attributes })),
};
