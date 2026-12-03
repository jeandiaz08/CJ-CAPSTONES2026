"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { Badge } from "@/components/StatusBadge";
import { apiErrorMessage } from "@/services/api";
import { isPollable, listIntegrationEvents, setIntegrationAccessToken, syncIntegration, type Integration, type IntegrationEvent } from "@/services/integrations";
import { dateLabel } from "@/features/orders/components/OrderDetail";
import { KIND_LABELS, providerName } from "../providers";

// «user:12 Ana Pérez» → «Ana Pérez».
export const actorName = (actor: string) => actor.replace(/^user:\d+\s*/, "") || actor;

// Traefik publica /webhooks en el mismo host que la aplicación (docker-compose.yml, router
// orders-webhooks), así que la URL completa es el origen de esta página más la ruta del backend.
export const webhookUrl = (path: string) => (typeof window === "undefined" ? path : window.location.origin + path);

// Panel de una conexión. El secreto nunca llega del backend en la lista: siempre va enmascarado.
// Activar o Desactivar: solo el que corresponde al estado.
const EVENT_STATUS: Record<IntegrationEvent["status"], { label: string; tone: "ok" | "neutral" | "danger" | "info" }> = {
  processed: { label: "Orden creada", tone: "ok" },
  duplicate: { label: "Repetida", tone: "neutral" },
  error: { label: "Error", tone: "danger" },
  received: { label: "En cola", tone: "info" },
};

export function ConnectionDetail({ connection, companyName, inModal = false, onToggle, onRotate, onChanged }: {
  connection: Integration;
  companyName: string;
  inModal?: boolean;
  onToggle: () => void;
  onRotate: () => void;
  onChanged?: () => void; // recargar la lista tras sincronizar o cambiar el token
}) {
  const [copied, setCopied] = useState(false);
  const [events, setEvents] = useState<IntegrationEvent[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [savingToken, setSavingToken] = useState(false);
  const pollable = isPollable(connection);
  const loadEvents = useCallback(() => {
    listIntegrationEvents(connection.id)
      .then((r) => { setEvents(r.data); setEventsError(null); })
      .catch((e) => setEventsError(apiErrorMessage(e)));
  }, [connection.id]);
  useEffect(() => { setEvents(null); setSyncMsg(null); setToken(""); loadEvents(); }, [loadEvents]);
  const syncNow = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const r = await syncIntegration(connection.id);
      setSyncMsg(r.error ? `No se pudo consultar: ${r.error}` : `${r.newOrders} ${r.newOrders === 1 ? "orden nueva" : "órdenes nuevas"} de ${r.seen} pagadas.`);
      loadEvents();
      onChanged?.();
    } catch (e) {
      setSyncMsg(apiErrorMessage(e));
    } finally {
      setSyncing(false);
    }
  };
  const saveToken = async (value: string) => {
    setSavingToken(true);
    setSyncMsg(null);
    try {
      await setIntegrationAccessToken(connection.id, value);
      setToken("");
      setSyncMsg(value ? "Token guardado. La próxima consulta lo usa." : "Token quitado. La conexión ya no se consulta.");
      onChanged?.();
    } catch (e) {
      setSyncMsg(apiErrorMessage(e));
    } finally {
      setSavingToken(false);
    }
  };
  const url = webhookUrl(connection.webhookPath);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const facts: [string, string][] = [
    ["Empresa", companyName],
    ["Tipo", KIND_LABELS[connection.kind] ?? connection.kind],
    ["Proveedor", providerName(connection.provider, connection.kind)],
    ...(connection.kind === "channel" ? [["Canal", connection.channel], ["Courier por defecto", connection.defaultCourier || "—"]] as [string, string][] : []),
    ["Creada", `${dateLabel(connection.createdAt)} · ${actorName(connection.createdBy)}`],
  ];
  return (
    <div className="order-detail company-detail connection-detail">
      {!inModal && <h2>{companyName} · {providerName(connection.provider, connection.kind)}</h2>}
      <div className="order-detail-content">
        <div className="detail-status-row"><Badge tone={connection.active ? "ok" : "neutral"} label={connection.active ? "Activa" : "Inactiva"} /></div>
        <section>
          <dl className="registry-facts">
            {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </section>
        <section>
          <h3>URL del webhook</h3>
          <p className="secret-row"><code>{url}</code>
            <button type="button" className="text-button" onClick={copy}><Copy size={16} aria-hidden="true" />{copied ? "Copiada" : "Copiar"}</button>
          </p>
        </section>
        <section>
          <h3>Secreto</h3>
          <p className="secret-row"><code aria-label="Secreto oculto">••••••••••••</code>
            <button type="button" className="text-button" onClick={onRotate}><RefreshCw size={16} aria-hidden="true" />Rotar</button>
          </p>
          <small className="muted">Al rotar, el secreto nuevo se muestra una sola vez.</small>
        </section>
        {pollable && (
          <section>
            <h3>Consulta de órdenes</h3>
            <dl className="registry-facts">
              <div><dt>Modo</dt><dd>{connection.syncMode === "poll" ? "Nexus consulta el canal cada pocos minutos" : "Sin token: solo recibe webhooks"}</dd></div>
              <div><dt>Última consulta</dt><dd>{connection.lastSyncAt ? `${dateLabel(connection.lastSyncAt)}${connection.lastSyncNew != null ? ` · ${connection.lastSyncNew} nuevas` : ""}` : "—"}</dd></div>
              {connection.lastSyncError && <div><dt>Último error</dt><dd className="error">{connection.lastSyncError}</dd></div>}
            </dl>
            <div className="modal-field">
              <label htmlFor={`token-${connection.id}`}>{connection.hasAccessToken ? "Cambiar token de acceso" : "Token de acceso del canal"}</label>
              <p className="secret-row">
                <input id={`token-${connection.id}`} type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} />
                <button type="button" className="text-button" disabled={!token.trim() || savingToken} onClick={() => saveToken(token.trim())}>Guardar</button>
                {connection.hasAccessToken && <button type="button" className="text-button" disabled={savingToken} onClick={() => saveToken("")}>Quitar</button>}
              </p>
              <small className="muted">Se guarda cifrado y no se vuelve a mostrar.</small>
            </div>
            {connection.hasAccessToken && connection.active && (
              <button type="button" className="btn ghost" disabled={syncing} onClick={syncNow}><RefreshCw size={16} aria-hidden="true" />{syncing ? "Consultando…" : "Sincronizar ahora"}</button>
            )}
            {syncMsg && <p role="status" className="muted">{syncMsg}</p>}
          </section>
        )}
        <section>
          <h3>Últimos eventos</h3>
          <p className="muted">Últimas 24 h: {connection.events24h} {connection.events24h === 1 ? "evento" : "eventos"} · {connection.errors24h} con error</p>
          {eventsError ? <p role="alert" className="error">{eventsError}</p>
            : events === null ? <p className="muted">Cargando…</p>
            : events.length === 0 ? <p className="muted">Sin eventos todavía.</p>
            : (
              <ul className="connection-events">
                {events.map((e) => (
                  <li key={e.id}>
                    <Badge tone={EVENT_STATUS[e.status]?.tone ?? "neutral"} label={EVENT_STATUS[e.status]?.label ?? e.status} />
                    {" "}<span>{dateLabel(e.receivedAt)}</span>
                    {e.externalId && <> · <code>{e.externalId}</code></>}
                    {e.orderId != null && <> · <a className="link" href={`/ordenes/${e.orderId}`}>Orden #{e.orderId}</a></>}
                    {e.error && <div className="error">{e.error}</div>}
                  </li>
                ))}
              </ul>
            )}
        </section>
      </div>
      <div className="detail-actions">
        {connection.active
          ? <button type="button" className="btn danger" onClick={onToggle}>Desactivar</button>
          : <button type="button" className="btn success" onClick={onToggle}>Activar</button>}
      </div>
    </div>
  );
}
