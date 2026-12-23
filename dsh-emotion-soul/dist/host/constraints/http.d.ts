import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { ConstraintMemory } from '../../infrastructure/constraints/memory.js';
export interface RegisteredWorkspace {
    id: string;
    path: string;
}
export interface ConstraintRouteWebServer {
    register(route: {
        kind: 'prefix';
        path: string;
        auth: 'required';
        handler: (req: IncomingMessage, res: ServerResponse, peer?: unknown) => void | Promise<void>;
    }): (() => void) | undefined;
}
export interface ConstraintRouteConnection {
    admit(input: {
        headers: IncomingHttpHeaders;
    }): {
        rejection?: number;
    } | undefined;
}
export declare function registerConstraintRoute(webServer: ConstraintRouteWebServer, connection: ConstraintRouteConnection, memory: ConstraintMemory, registeredWorkspaces: () => RegisteredWorkspace[]): (() => void) | undefined;
