import type { Context, Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
export declare const name = "emotion-soul";
export declare const inject: string[];
export interface Config {
    enabled: Volatile<boolean>;
    initialEnergy: number;
    baselineMood: number;
    moodChangeRange: number;
    energyCostPerMessage: number;
    recoveryDelayMs: number;
    recoveryIntervalMs: number;
    energyRecoveryPerInterval: number;
    moodRecoveryRatio: number;
    tiredEnergyThreshold: number;
    highMoodThreshold: number;
    lowMoodThreshold: number;
}
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    enabled: z<boolean, boolean, "volatile-defined">;
    initialEnergy: z<number, number, "defined">;
    baselineMood: z<number, number, "defined">;
    moodChangeRange: z<number, number, "defined">;
    energyCostPerMessage: z<number, number, "defined">;
    recoveryDelayMs: z<number, number, "defined">;
    recoveryIntervalMs: z<number, number, "defined">;
    energyRecoveryPerInterval: z<number, number, "defined">;
    moodRecoveryRatio: z<number, number, "defined">;
    tiredEnergyThreshold: z<number, number, "defined">;
    highMoodThreshold: z<number, number, "defined">;
    lowMoodThreshold: z<number, number, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    enabled: z<boolean, boolean, "volatile-defined">;
    initialEnergy: z<number, number, "defined">;
    baselineMood: z<number, number, "defined">;
    moodChangeRange: z<number, number, "defined">;
    energyCostPerMessage: z<number, number, "defined">;
    recoveryDelayMs: z<number, number, "defined">;
    recoveryIntervalMs: z<number, number, "defined">;
    energyRecoveryPerInterval: z<number, number, "defined">;
    moodRecoveryRatio: z<number, number, "defined">;
    tiredEnergyThreshold: z<number, number, "defined">;
    highMoodThreshold: z<number, number, "defined">;
    lowMoodThreshold: z<number, number, "defined">;
}>>, "plain">;
export declare function apply(ctx: Context, config: Config): () => void;
