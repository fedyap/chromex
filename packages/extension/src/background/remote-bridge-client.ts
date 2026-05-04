import type { BridgeRequestOptions, BridgeTransport } from "./bridge-transport.js";

type RemoteBridgeMessage = {
  id?: string;
  result?: unknown;
  error?: { message: string };
  event?: unknown;
};

type PendingRemoteBridgeRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
};

const REMOTE_BRIDGE_PROTOCOL_VERSION = 1;
const DEFAULT_HEARTBEAT_MS = 20_000;

export class RemoteBridgeClient implements BridgeTransport {
  readonly #url: string;
  readonly #token: string;
  readonly #clientId: string;
  readonly #heartbeatMs: number;
  #socket: WebSocket | null = null;
  #connectPromise: Promise<void> | null = null;
  #authenticated = false;
  #heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  #pending = new Map<string, PendingRemoteBridgeRequest>();
  #listeners = new Set<(event: unknown) => void>();

  constructor(options: { url: string; token: string; clientId?: string; heartbeatMs?: number }) {
    this.#url = options.url;
    this.#token = options.token;
    this.#clientId = options.clientId ?? crypto.randomUUID();
    this.#heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  }

  subscribe(listener: (event: unknown) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  async request<TResult = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    options: BridgeRequestOptions = {},
  ): Promise<TResult> {
    await this.#ensureConnected();
    return this.#sendRequest<TResult>(method, params, options);
  }

  async #ensureConnected(): Promise<void> {
    if (this.#socket?.readyState === WebSocket.OPEN && this.#authenticated) {
      return;
    }
    if (this.#connectPromise) {
      return this.#connectPromise;
    }
    if (this.#socket && this.#socket.readyState !== WebSocket.CLOSED) {
      this.#socket.close();
    }

    const connectPromise = new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(this.#url);
      this.#socket = socket;
      this.#authenticated = false;
      socket.addEventListener("message", (event) => this.#handleMessage(event.data));
      socket.addEventListener("close", () => {
        const error = new Error("Remote bridge disconnected.");
        this.#handleDisconnect(error);
        reject(error);
      });
      socket.addEventListener("error", () => {
        const error = new Error("Remote bridge connection failed.");
        this.#handleDisconnect(error);
        reject(error);
      });
      socket.addEventListener("open", () => {
        this.#sendRequest("gateway.auth", {
          token: this.#token,
          clientId: this.#clientId,
          protocolVersion: REMOTE_BRIDGE_PROTOCOL_VERSION,
        }, {
          timeoutMs: 5000,
          timeoutMessage: "Remote bridge authentication timed out.",
        }).then(
          () => {
            this.#authenticated = true;
            this.#startHeartbeat();
            resolve();
          },
          (error) => {
            reject(error);
            socket.close();
          },
        );
      });
    }).finally(() => {
      this.#connectPromise = null;
    });
    this.#connectPromise = connectPromise;

    return connectPromise;
  }

  #sendRequest<TResult = unknown>(
    method: string,
    params: Record<string, unknown>,
    options: BridgeRequestOptions,
  ): Promise<TResult> {
    const socket = this.#socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("Remote bridge is not connected."));
    }
    const id = crypto.randomUUID();
    const response = new Promise<TResult>((resolve, reject) => {
      const pending: PendingRemoteBridgeRequest = {
        resolve: (value) => resolve(value as TResult),
        reject,
      };
      this.#pending.set(id, pending);
      if (options.timeoutMs && options.timeoutMs > 0) {
        pending.timer = setTimeout(() => {
          if (!this.#pending.delete(id)) {
            return;
          }
          reject(new Error(options.timeoutMessage ?? `${method} did not respond in time.`));
        }, options.timeoutMs);
      }
    });
    socket.send(JSON.stringify({ id, method, params }));
    return response;
  }

  #handleMessage(data: unknown): void {
    const raw = typeof data === "string" ? data : "";
    if (!raw) {
      return;
    }
    let message: RemoteBridgeMessage;
    try {
      message = JSON.parse(raw) as RemoteBridgeMessage;
    } catch {
      return;
    }
    if (message.event) {
      for (const listener of this.#listeners) {
        listener(message.event);
      }
      return;
    }
    if (!message.id) {
      return;
    }
    const pending = this.#pending.get(message.id);
    if (!pending) {
      return;
    }
    this.#pending.delete(message.id);
    if (pending.timer) {
      clearTimeout(pending.timer);
    }
    if (message.error) {
      pending.reject(new Error(message.error.message));
      return;
    }
    pending.resolve(message.result);
  }

  #startHeartbeat(): void {
    if (this.#heartbeatTimer) {
      clearInterval(this.#heartbeatTimer);
    }
    this.#heartbeatTimer = setInterval(() => {
      void this.#sendRequest("gateway.ping", {}, { timeoutMs: 5000 }).catch(() => undefined);
    }, this.#heartbeatMs);
  }

  #handleDisconnect(error: Error): void {
    if (this.#heartbeatTimer) {
      clearInterval(this.#heartbeatTimer);
      this.#heartbeatTimer = null;
    }
    this.#authenticated = false;
    this.#socket = null;
    for (const pending of this.#pending.values()) {
      if (pending.timer) {
        clearTimeout(pending.timer);
      }
      pending.reject(error);
    }
    this.#pending.clear();
  }
}
