import { promises as fs } from "node:fs";
import { dirname } from "node:path";
import { FileOmegaDurableTaskJournalStore } from "@future-agi/omega-core";
import type {
    OmegaDurableTaskJournalRecord,
    OmegaDurableTaskJournalRecordInput,
    OmegaDurableTaskJournalStore,
    OmegaDurableTaskJournalFilter,
    OmegaDurableTaskJournalPruneFilter,
} from "@future-agi/omega-core";

export class FsyncJournalStore implements OmegaDurableTaskJournalStore {
    private readonly delegate: FileOmegaDurableTaskJournalStore;
    private readonly filePath: string;
    private dirFsyncDone = false;

    constructor(filePath: string) {
        this.filePath = filePath;
        this.delegate = new FileOmegaDurableTaskJournalStore(filePath);
    }

    private async fsyncFileAndDir(): Promise<void> {
        const fileHandle = await fs.open(this.filePath, "r");
        try {
            await fileHandle.sync();
        } finally {
            await fileHandle.close();
        }

        if (!this.dirFsyncDone) {
            // fsync the directory too on first creation
            const dirHandle = await fs.open(dirname(this.filePath), "r");
            try {
                await dirHandle.sync();
            } finally {
                await dirHandle.close();
            }
            this.dirFsyncDone = true;
        }
    }

    async save(
        input: OmegaDurableTaskJournalRecordInput | OmegaDurableTaskJournalRecord
    ): Promise<OmegaDurableTaskJournalRecord> {
        const record = await this.delegate.save(input);
        // After every save, fsync the journal file
        await this.fsyncFileAndDir();
        return record;
    }

    async get(idempotencyKey: string): Promise<OmegaDurableTaskJournalRecord | undefined> {
        return this.delegate.get(idempotencyKey);
    }

    async list(filter?: OmegaDurableTaskJournalFilter): Promise<OmegaDurableTaskJournalRecord[]> {
        return this.delegate.list(filter);
    }

    async prune(filter?: OmegaDurableTaskJournalPruneFilter): Promise<number> {
        return this.delegate.prune(filter);
    }
}

export function stepKey(issueKey: string, stage: string): string {
    return `${issueKey}:${stage}`;
}