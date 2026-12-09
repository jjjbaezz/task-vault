import { useCallback, useEffect, useRef, useState } from "react";
import type { AppNotification } from "../types";
import { api } from "./api";

const MAX_ITEMS = 200;

type Permission = NotificationPermission | "unsupported";

function currentPermission(): Permission {
  return "Notification" in window ? Notification.permission : "unsupported";
}

interface Options {
  /** Mostrar el aviso dentro de la app (pestaña visible y con foco). */
  onInAppAlert: (notification: AppNotification) => void;
  /** Navegar a lo que señala la notificación (historia, tarea…). */
  onOpen: (notification: AppNotification) => void;
}

/**
 * Lista de la campanita + avisos en vivo por SSE (/api/notifications/stream).
 * Con la pestaña en primer plano avisa dentro de la app; si está en segundo plano,
 * usa la notificación del navegador (si se dio permiso).
 */
export function useNotifications({ onInAppAlert, onOpen }: Options) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [permission, setPermission] = useState<Permission>(currentPermission);
  const callbacks = useRef({ onInAppAlert, onOpen });
  callbacks.current = { onInAppAlert, onOpen };
  const pendingOpenId = useRef<string | null>(null);

  /** Marca como leída (al momento en la lista) y navega a su destino. */
  const open = useCallback((notification: AppNotification) => {
    if (!notification.readAt && !notification.id.startsWith("summary-")) {
      const now = new Date().toISOString();
      setItems((prev) => prev.map((item) => (item.id === notification.id ? { ...item, readAt: now } : item)));
      api.markNotificationRead(notification.id).catch(() => {});
    }
    callbacks.current.onOpen(notification);
  }, []);
  const openRef = useRef(open);
  openRef.current = open;

  const refresh = useCallback(async () => {
    try {
      const res = await api.getNotifications();
      setItems(res.items);
      setUnread(res.unread);
      // Abierta desde una notificación del sistema (?notification=id)
      if (pendingOpenId.current) {
        const target = res.items.find((item) => item.id === pendingOpenId.current);
        pendingOpenId.current = null;
        if (target) openRef.current(target);
      }
    } catch {
      // La campanita no debe romper la app: se reintenta al reconectar.
    }
  }, []);

  const present = useCallback((notification: AppNotification) => {
    const focused = document.visibilityState === "visible" && document.hasFocus();
    if (!focused && currentPermission() === "granted") {
      const native = new Notification(notification.title, {
        body: notification.body,
        tag: notification.id
      });
      native.onclick = () => {
        window.focus();
        openRef.current(notification);
        native.close();
      };
      return;
    }
    callbacks.current.onInAppAlert(notification);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const openId = params.get("notification");
    if (openId) {
      pendingOpenId.current = openId;
      params.delete("notification");
      const query = params.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }

    const source = new EventSource("/api/notifications/stream");
    // Al (re)conectar se recarga la lista por si llegaron avisos mientras no había conexión.
    source.onopen = () => {
      refresh();
    };
    source.addEventListener("notification", (event) => {
      const { notification, alert } = JSON.parse((event as MessageEvent).data) as {
        notification: AppNotification;
        alert: boolean;
      };
      setItems((prev) => [notification, ...prev.filter((item) => item.id !== notification.id)].slice(0, MAX_ITEMS));
      if (alert) present(notification);
    });
    source.addEventListener("summary", (event) => {
      const { count } = JSON.parse((event as MessageEvent).data) as { count: number };
      present({
        id: `summary-${Date.now()}`,
        type: "test",
        title: `Tienes ${count} avisos nuevos`,
        body: "Ábrelos en la campanita.",
        target: null,
        createdAt: new Date().toISOString(),
        readAt: null,
        silent: false
      });
    });
    source.addEventListener("unread", (event) => {
      const { unread: count } = JSON.parse((event as MessageEvent).data) as { unread: number };
      setUnread(count);
    });
    return () => source.close();
  }, [present, refresh]);

  const markRead = useCallback(async (id: string) => {
    const now = new Date().toISOString();
    setItems((prev) => prev.map((item) => (item.id === id && !item.readAt ? { ...item, readAt: now } : item)));
    try {
      await api.markNotificationRead(id);
    } catch {}
  }, []);

  const markAllRead = useCallback(async () => {
    const res = await api.markAllNotificationsRead();
    setItems(res.items);
    setUnread(res.unread);
  }, []);

  const clear = useCallback(async () => {
    const res = await api.clearNotifications();
    setItems(res.items);
    setUnread(res.unread);
  }, []);

  const snooze = useCallback(async (id: string, minutes: number) => {
    const res = await api.snoozeNotification(id, minutes);
    setItems(res.items);
    setUnread(res.unread);
  }, []);

  const requestPermission = useCallback(async () => {
    if (!("Notification" in window)) return "unsupported" as const;
    const result = await Notification.requestPermission();
    setPermission(result);
    return result;
  }, []);

  return { items, unread, permission, open, markRead, markAllRead, clear, snooze, requestPermission };
}
