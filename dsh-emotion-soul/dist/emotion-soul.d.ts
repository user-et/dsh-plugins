import type { Context, Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
export declare const name = "emotion-soul";
export declare const inject: string[];
export interface Config {
    enabled: Volatile<boolean>;
}
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    enabled: z<boolean, boolean, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    enabled: z<boolean, boolean, "volatile-defined">;
}>>, "plain">;
export declare function apply(ctx: Context, config: Config): () => void;
