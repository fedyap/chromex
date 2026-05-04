import { afterEach, describe, expect, test, vi } from "vitest";

import { RemoteBridgeClient } from "../src/background/remote-bridge-client.js";

type WebSocketListener = (event: { data?: string }) => void;

class FakeWebSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readonly url: string;
  readyState = 0;
  sent: string[] = [];
  readonly listeners = new Map<string, Set<WebSocketListener>>();

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, listener: WebSocketListener): void {
    const listeners = this.listeners.get(type) ?? new Set<WebSocketListener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.emit("close");
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.emit("open");
  }

  message(payload: unknown): void {
    this.emit("message", { data: JSON.stringify(payload) });
  }

  emit(type: string, event: { data?: string } = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

describe("RemoteBridgeClient", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    FakeWebSocket.instances = [];
  });

  test("authenticates with the first websocket message before RPC requests", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal("crypto", { randomUUID: vi.fn(() => `request-${FakeWebSocket.instances[0]?.sent.length ?? 0}`) });

    const client = new RemoteBridgeClient({
      url: "ws://127.0.0.1:8787/rpc",
      token: "gateway-token",
      clientId: "client-1",
    });
    const request = client.request<{ ok: true }>("account.status", {});
    const socket = FakeWebSocket.instances[0];
    expect(socket).toBeTruthy();

    socket.open();
    const authMessage = JSON.parse(socket.sent[0] ?? "{}");
    expect(authMessage).toMatchObject({
      method: "gateway.auth",
      params: {
        token: "gateway-token",
        clientId: "client-1",
        protocolVersion: 1,
      },
    });

    socket.message({ id: authMessage.id, result: { ok: true } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const rpcMessage = JSON.parse(socket.sent[1] ?? "{}");
    expect(rpcMessage).toMatchObject({
      method: "account.status",
      params: {},
    });

    socket.message({ id: rpcMessage.id, result: { ok: true } });
    await expect(request).resolves.toEqual({ ok: true });
    socket.close();
  });

  test("rejects auth failures without sending the queued RPC", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal("crypto", { randomUUID: vi.fn(() => `request-${FakeWebSocket.instances[0]?.sent.length ?? 0}`) });

    const client = new RemoteBridgeClient({
      url: "ws://127.0.0.1:8787/rpc",
      token: "bad-token",
      clientId: "client-1",
    });
    const request = client.request("account.status", {});
    const socket = FakeWebSocket.instances[0];

    socket.open();
    const authMessage = JSON.parse(socket.sent[0] ?? "{}");
    socket.message({ id: authMessage.id, error: { message: "Invalid gateway token." } });

    await expect(request).rejects.toThrow("Invalid gateway token.");
    expect(socket.sent).toHaveLength(1);
    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
  });
});
