export interface EmotionOptions {
    initialEnergy: number;
    baselineMood: number;
    moodChangeRange: number;
    energyCostPerMessage: number;
    recoveryDelayMs: number;
    recoveryIntervalMs: number;
    energyRecoveryPerInterval: number;
    moodRecoveryRatio: number;
}
export interface EmotionSnapshot {
    energy: number;
    mood: number;
}
export interface ToneThresholds {
    tiredEnergyThreshold: number;
    highMoodThreshold: number;
    lowMoodThreshold: number;
}
export declare function getToneModifier(state: EmotionSnapshot, thresholds: ToneThresholds): string;
export declare function formatEmotionStatus(state: EmotionSnapshot, thresholds: ToneThresholds): string;
export declare const defaultEmotionOptions: EmotionOptions;
export declare class EmotionState {
    private readonly random;
    private options;
    private energy;
    private mood;
    private lastInteraction;
    private lastRecovery;
    constructor(options?: EmotionOptions, random?: () => number, now?: number);
    configure(options: EmotionOptions): void;
    interact(now?: number): void;
    recover(now?: number): void;
    snapshot(): EmotionSnapshot;
}
