import { authApi } from "@/lib/api";
import { env } from "@/lib/env";
import type { WsConnectionStatus, WsServerEvent } from "@/types";

interface WsClientCallbacks {
  onStatusChange: (status: WsConnectionStatus) => void;
  onEvent: (event: WsServerEvent) => void;
}

export class SignalWebSocketClient {
  private ws: WebSocket | null = null;
  private callbacks: WsClientCallbacks;
  private stopped = false;
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;

  constructor(callbacks: WsClientCallbacks) {
    this.callbacks = callbacks;
  }

  public start(): void {
    this.stopped = false;
    void this.connect();
  }

  public stop(): void {
    this.stopped = true;
    this.clearTimers();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.callbacks.onStatusChange("disconnected");
  }

  public send(type: string, data: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify({ type, data }));
    return true;
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    this.callbacks.onStatusChange(
      this.attempt === 0 ? "connecting" : "reconnecting"
    );

    try {
      const { ticket } = await authApi.createWsTicket();
      if (this.stopped) return;

      const ws = new WebSocket(
        `${env.wsUrl}/ws?ticket=${encodeURIComponent(ticket)}`
      );
      this.ws = ws;

      ws.onopen = () => {
        this.attempt = 0;
        this.callbacks.onStatusChange("connected");
        this.startHeartbeat();
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data as string) as WsServerEvent;
          if (parsed && typeof parsed.type === "string") {
            this.callbacks.onEvent(parsed);
          }
        } catch {
          // Ignore malformed server frame
        }
      };

      ws.onerror = () => {
        // Error triggers onclose which handles backoff reconnect
      };

      ws.onclose = () => {
        this.clearTimers();
        this.ws = null;
        if (!this.stopped) {
          this.scheduleReconnect();
        }
      };
    } catch {
      if (!this.stopped) {
        this.scheduleReconnect();
      }
    }
  }

  private scheduleReconnect(): void {
    this.attempt += 1;
    const delayMs = Math.min(15000, 1000 * 2 ** Math.min(this.attempt - 1, 4));
    this.callbacks.onStatusChange("reconnecting");
    this.reconnectTimer = window.setTimeout(() => {
      void this.connect();
    }, delayMs);
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    this.pingTimer = window.setInterval(() => {
      this.send("ping", {});
    }, 25000);
  }

  private clearHeartbeat(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
