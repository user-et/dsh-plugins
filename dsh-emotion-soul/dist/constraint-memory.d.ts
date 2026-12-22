export type ConstraintScope = 'global' | 'workspace';
export type ConstraintStatus = 'candidate' | 'active' | 'archived';
export interface ConstraintRecord {
    id: string;
    text: string;
    status: ConstraintStatus;
    occurrences: number;
    evidence: string[];
    createdAt: string;
    updatedAt: string;
}
export interface ConstraintList {
    persistent: boolean;
    candidates: ConstraintRecord[];
    active: ConstraintRecord[];
    archived: ConstraintRecord[];
    error?: 'invalid-state';
}
export declare class ConstraintMemoryError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
export declare class ConstraintMemory {
    private readonly rootDir?;
    private readonly memory;
    constructor(rootDir?: string | undefined);
    get persistent(): boolean;
    private key;
    private filePath;
    private read;
    private write;
    list(scope: ConstraintScope, workspaceId?: string): ConstraintList;
    propose(input: {
        scope: ConstraintScope;
        workspaceId?: string;
        text: string;
        evidence: string;
    }): ConstraintRecord;
    setStatus(scope: ConstraintScope, workspaceId: string | undefined, id: string, status: 'active' | 'archived'): ConstraintRecord;
    deleteArchived(scope: ConstraintScope, workspaceId: string | undefined, id: string): void;
    activeForPrompt(scope: ConstraintScope, workspaceId?: string, limit?: number): ConstraintRecord[];
}
