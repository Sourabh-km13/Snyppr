import type { Prediction } from '../types';

export interface GeminiMessage {
    role: 'user' | 'model';
    parts: Array<{ text: string }>;
}

export interface GeminiAnalysisResult {
    overview: string;
    riskReward: string;
    sentiment: string;
    verdict: 'LONG' | 'SHORT' | 'NEUTRAL' | 'CAUTION';
    entry?: string;
    keyPoints: string[];
}

export async function analyzeTraderSetup(prediction: Prediction): Promise<GeminiAnalysisResult> {
  return {
    overview: 'Sample analysis for ' + prediction.instrument + '. This card previews the research layout.',
    riskReward: 'Illustrative setup',
    sentiment: 'Neutral',
    verdict: 'NEUTRAL',
    keyPoints: ['Review the marked entry zone.', 'Compare the stop and target levels on the chart.'],
  };
}

const reply = 'This is a sample copilot reply. Explore the chart, marked zones, and saved setups in the preview.';

export async function sendChatMessage(_messages: GeminiMessage[], _prediction: Prediction | null) { return reply; }
export async function sendCopilotMessage(_messages: GeminiMessage[]) { return reply; }
export async function sendVoiceCopilotMessage(_transcript: string, _history: GeminiMessage[]) { return reply; }
