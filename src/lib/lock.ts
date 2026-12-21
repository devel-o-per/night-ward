import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import {
    createTenantLeaseManager,
    createTenantLeaseSqliteStore,
    type HeldTenantLease,
    type TenantLeaseManager,
    type TenantLeaseStore,
} from "@future-agi/omega-core";

const TENANT_ID = "night-ward";
const RETRY_MS = 250;

export interface LockOptions {
    ttlMs?: number;
    renewIntervalMs?: number;
    waitMs?: number;
    onLost?: (reason: string) => void;
}

export interface LockHandle {
    ownerId: string;
    release(): Promise<void>;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function heldError(store: TenantLeaseStore): Error {
    const current = store.read(TENANT_ID);
    if (!current) return new Error("Lock held by an unknown owner");
    const until = new Date(current.expiresAtMs).toISOString();
    return new Error(`Lock held by ${current.ownerId} until ${until}`);
}

async function waitForLease(manager: TenantLeaseManager, store: TenantLeaseStore, waitMs: number): Promise<HeldTenantLease> {
    const deadline = Date.now() + waitMs;
    for (;;) {
        const held = manager.tryAcquire(TENANT_ID);
        if (held) return held;
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw heldError(store);
        await sleep(Math.min(RETRY_MS, remaining));
    }
}

export async function acquireLock(databasePath: string, options: LockOptions = {}): Promise<LockHandle> {
    const ttlMs = options.ttlMs ?? 5000;
    const renewIntervalMs = options.renewIntervalMs ?? 1000;
    const waitMs = options.waitMs ?? ttlMs + 2000;
    const ownerId = `${hostname()}:${process.pid}:${randomUUID()}`;
    let stopped = false;

    const store = createTenantLeaseSqliteStore({ databasePath });
    const manager = createTenantLeaseManager({
        store,
        ownerId,
        ttlMs,
        renewIntervalMs,
        onFenced: (_tenantId, reason) => {
            if (!stopped) options.onLost?.(reason);
        },
    });

    try {
        await waitForLease(manager, store, waitMs);
    } catch (error) {
        stopped = true;
        manager.close();
        store.close();
        throw error;
    }

    manager.startHeartbeat();
    return {
        ownerId,
        release: async () => {
            if (stopped) return;
            stopped = true;
            manager.close();
            store.close();
        },
    };
}
