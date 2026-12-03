// Integraciones por cliente (orders-service, RF-05). Solo Administrador: el servidor responde 403 al resto.
import { api } from "./api";

export type IntegrationKind = "channel" | "courier";
export type Integration = {
  id: number;
  companyId: number;
  provider: string;
  kind: IntegrationKind;
  channel: string;
  defaultCourier: string;
  active: boolean;
  createdBy: string; // «user:{id} {nombre}»
  createdAt: string;
  webhookPath: string; // /webhooks/{provider}/{id}
  // Consulta periódica (Shopify y Mercado Libre con el token del canal del cliente). «poll»: Nexus
  // va a buscar las órdenes; «webhook»: el canal las envía. El token nunca vuelve del backend.
  syncMode: "poll" | "webhook";
  hasAccessToken: boolean;
  lastSyncAt: string | null;
  lastSyncError?: string;
  lastSyncNew: number | null;
  // Actividad de la conexión (webhook_inbox): avisos recibidos u órdenes consultadas.
  lastEventAt: string | null;
  events24h: number;
  errors24h: number;
};

// Proveedores que se pueden consultar con el token del canal del cliente.
export const POLLABLE_PROVIDERS = ["shopify", "mercadolibre"];
export const isPollable = (i: { kind: string; provider: string }) => i.kind === "channel" && POLLABLE_PROVIDERS.includes(i.provider);

export type IntegrationEvent = {
  id: number;
  externalId: string;
  status: "received" | "processed" | "duplicate" | "error";
  error?: string;
  orderId: number | null;
  attempts: number;
  receivedAt: string;
  processedAt: string | null;
};
export type SyncResult = { newOrders: number; seen: number; error?: string };

export const listIntegrationEvents = (id: number) =>
  api<{ data: IntegrationEvent[] }>("orders", `/v1/integrations/${id}/events`);
export const syncIntegration = (id: number) =>
  api<SyncResult>("orders", `/v1/integrations/${id}/sync`, { method: "POST" });
// El token del canal se envía y no se guarda en el navegador. Vacío lo quita.
export const setIntegrationAccessToken = (id: number, accessToken: string) =>
  api<Integration>("orders", `/v1/integrations/${id}/access-token`, { method: "PUT", body: JSON.stringify({ accessToken }) });

// El endpoint no filtra ni pagina: la búsqueda y los filtros se aplican en el navegador.
export const listIntegrations = () => api<{ data: Integration[] }>("orders", "/v1/integrations");
export const setIntegrationActive = (id: number, active: boolean) =>
  api<void>("orders", `/v1/integrations/${id}/${active ? "enable" : "disable"}`, { method: "POST" });

// El secreto llega UNA sola vez, en la respuesta de crear o de rotar. No se guarda en estado
// global, en localStorage ni en logs: vive solo en el diálogo que lo muestra.
export type IntegrationWithSecret = Integration & { secret: string };
export type NewIntegration = { companyId: number; kind: IntegrationKind; provider: string; defaultCourier?: string; accessToken?: string };

export const createIntegration = (body: NewIntegration) =>
  api<IntegrationWithSecret>("orders", "/v1/integrations", { method: "POST", body: JSON.stringify(body) });
export const rotateIntegrationSecret = (id: number) =>
  api<IntegrationWithSecret>("orders", `/v1/integrations/${id}/rotate-secret`, { method: "POST" });
