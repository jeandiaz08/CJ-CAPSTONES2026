"use client";

import { useEffect, useRef, useState } from "react";
import { api, wsUrl } from "@/services/api";
import { useAuth } from "@/state/auth";

export type OrderChanged = { type: string; orderId: number; companyId: number; status: string; version: number };
type Listener = (e: OrderChanged) => void;

// UNA sola conexión WSS compartida por toda la aplicación (RF-26).
// Tras reconectar se emite "reconnected" para que cada vista vuelva a
// consultar la API: los avisos perdidos no se recuperan (DAS PA-05).
const listeners = new Set<Listener>();
const statusListeners = new Set<(c: boolean) => void>();
let ws: WebSocket | null = null;
let connected = false;
let retry: ReturnType<typeof setTimeout> | undefined;
let currentUser: number | null = null;
const RETRY_MS = 3000;
// Un handshake sin respuesta (por ejemplo, mientras Órdenes se reinicia) no avisa: el navegador espera
// unos 4 min antes de cerrarlo. Se abandona antes y se reintenta con un ticket nuevo (DEF-PLN-030).
const HANDSHAKE_MS = 10_000;

// Vistas que vuelven a consultar la API con cada aviso: una importación masiva emite miles de
// avisos en segundos y una consulta por aviso agota las conexiones del navegador
// (ERR_INSUFFICIENT_RESOURCES, DEF-PERF-01). Con este intervalo, el primer aviso recarga al
// instante y los siguientes se agrupan en UNA recarga al final del intervalo.
export const LIVE_REFRESH_MS = 1000;

function setConnected(c: boolean) {
  connected = c;
  statusListeners.forEach((l) => l(c));
}

function scheduleReconnect() {
  clearTimeout(retry);
  if (currentUser != null && listeners.size > 0) retry = setTimeout(() => currentUser != null && connect(currentUser), RETRY_MS);
}

// Cada conexión usa un ticket nuevo: sirve una sola vez y vence en 30 s.
async function connect(userId: number) {
  currentUser = userId;
  let ticket: string;
  try {
    ({ ticket } = await api<{ ticket: string }>("orders", "/v1/ws-ticket", { method: "POST" }));
  } catch {
    if (currentUser === userId) scheduleReconnect();
    return;
  }
  if (currentUser !== userId || ws) return; // se desconectó o ya hay otra conexión mientras se pedía
  const socket = new WebSocket(wsUrl("/ws", ticket));
  ws = socket;
  const handshake = setTimeout(() => socket.close(), HANDSHAKE_MS); // onclose programa el reintento
  socket.onopen = () => {
    clearTimeout(handshake);
    setConnected(true);
    listeners.forEach((l) => l({ type: "reconnected", orderId: 0, companyId: 0, status: "", version: 0 }));
  };
  socket.onmessage = (m) => {
    const e = JSON.parse(m.data) as OrderChanged;
    listeners.forEach((l) => l(e));
  };
  socket.onclose = () => {
    clearTimeout(handshake);
    if (ws !== socket) return;
    setConnected(false);
    ws = null;
    scheduleReconnect();
  };
}

function disconnect() {
  currentUser = null;
  clearTimeout(retry);
  ws?.close();
  ws = null;
  setConnected(false);
}

// throttleMs > 0: como máximo una llamada por intervalo (la primera al instante y la última
// siempre llega, con el aviso más reciente). Sin throttleMs, una llamada por aviso.
export function useOrdersSocket(onEvent: Listener, throttleMs = 0) {
  const { session } = useAuth();
  const [isConnected, setIsConnected] = useState(connected);
  const handler = useRef(onEvent);
  handler.current = onEvent;

  const userId = session?.user.id;

  useEffect(() => {
    if (userId == null) return;
    let last = 0;
    let pending: OrderChanged | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deliver = (e: OrderChanged) => {
      last = Date.now();
      handler.current(e);
    };
    const l: Listener = (e) => {
      if (throttleMs <= 0) return handler.current(e);
      const wait = last + throttleMs - Date.now();
      if (wait <= 0 && !timer) return deliver(e);
      pending = e;
      timer ??= setTimeout(() => {
        timer = undefined;
        const next = pending;
        pending = null;
        if (next) deliver(next);
      }, Math.max(wait, 0));
    };
    listeners.add(l);
    statusListeners.add(setIsConnected);
    if (currentUser !== userId) {
      disconnect();
      void connect(userId);
    }
    return () => {
      clearTimeout(timer);
      listeners.delete(l);
      statusListeners.delete(setIsConnected);
      if (listeners.size === 0) disconnect();
    };
  }, [userId, throttleMs]);

  return isConnected;
}
