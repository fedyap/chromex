import type { ExtensionSettings } from "../types.js";
import { NativeBridgeClient } from "./native-bridge-client.js";
import { RemoteBridgeClient } from "./remote-bridge-client.js";

export type BridgeRequestOptions = {
  timeoutMs?: number;
  timeoutMessage?: string;
};

export interface BridgeTransport {
  request<TResult = unknown>(
    method: string,
    params?: Record<string, unknown>,
    options?: BridgeRequestOptions,
  ): Promise<TResult>;
  subscribe(listener: (event: unknown) => void): () => void;
}

export class MutableBridgeTransport implements BridgeTransport {
  #inner: BridgeTransport;
  #innerUnsubscribes: Array<() => void> = [];
  #listeners = new Set<(event: unknown) => void>();

  constructor(inner: BridgeTransport) {
    this.#inner = inner;
  }

  setTransport(inner: BridgeTransport): void {
    for (const unsubscribe of this.#innerUnsubscribes.splice(0)) {
      unsubscribe();
    }
    this.#inner = inner;
    for (const listener of this.#listeners) {
      this.#innerUnsubscribes.push(this.#inner.subscribe(listener));
    }
  }

  request<TResult = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    options: BridgeRequestOptions = {},
  ): Promise<TResult> {
    return this.#inner.request<TResult>(method, params, options);
  }

  subscribe(listener: (event: unknown) => void): () => void {
    this.#listeners.add(listener);
    this.#innerUnsubscribes.push(this.#inner.subscribe(listener));
    return () => {
      this.#listeners.delete(listener);
      this.setTransport(this.#inner);
    };
  }
}

export function createMutableBridgeTransport(settings?: Partial<ExtensionSettings>, options: { remoteToken?: string } = {}): MutableBridgeTransport {
  return new MutableBridgeTransport(createBridgeTransport(settings, options));
}

export function createBridgeTransport(settings?: Partial<ExtensionSettings>, options: { remoteToken?: string } = {}): BridgeTransport {
  if (settings?.bridgeTransport === "remote" && settings.remoteBridgeUrl && options.remoteToken) {
    return new RemoteBridgeClient({
      url: settings.remoteBridgeUrl,
      token: options.remoteToken,
    });
  }
  return new NativeBridgeClient();
}
