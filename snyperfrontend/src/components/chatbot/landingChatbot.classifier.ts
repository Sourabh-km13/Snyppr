import { FEATURE_BUCKETS, featureCounts, featureVector } from './landingChatbot.features.ts';
import { CHATBOT_MODEL } from './landingChatbot.model.ts';

export type ClassifierLabel = (typeof CHATBOT_MODEL.labels)[number];

export interface LabelScore {
  readonly label: ClassifierLabel;
  readonly p: number;
}

function decode(base64: string): Int8Array {
  const binary = atob(base64);
  const bytes = new Int8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = (binary.charCodeAt(index) << 24) >> 24;
  return bytes;
}

const LABELS = CHATBOT_MODEL.labels;
const CLASSES = LABELS.length;
let decoded: { weights: Int8Array; idf: Float64Array } | undefined;

function model() {
  if (!decoded) {
    const idfBytes = decode(CHATBOT_MODEL.idf);
    const idf = new Float64Array(FEATURE_BUCKETS);
    for (let id = 0; id < FEATURE_BUCKETS; id += 1) idf[id] = (idfBytes[id] + 128) * CHATBOT_MODEL.idfScale;
    decoded = { weights: decode(CHATBOT_MODEL.weights), idf };
    if (decoded.weights.length !== FEATURE_BUCKETS * CLASSES) throw new Error('Chatbot model does not match its feature space');
  }
  return decoded;
}

/** Probability for every label, highest first. */
export function classify(normalized: string): LabelScore[] {
  const { weights, idf } = model();
  const logits = Float64Array.from(CHATBOT_MODEL.bias);
  for (const [id, value] of featureVector(featureCounts(normalized), idf)) {
    const row = id * CLASSES;
    for (let label = 0; label < CLASSES; label += 1) {
      logits[label] += value * weights[row + label] * CHATBOT_MODEL.weightScale[label];
    }
  }
  const max = Math.max(...logits);
  let total = 0;
  for (let label = 0; label < CLASSES; label += 1) {
    logits[label] = Math.exp(logits[label] - max);
    total += logits[label];
  }
  return LABELS.map((label, index) => ({ label, p: logits[index] / total })).sort((a, b) => b.p - a.p);
}
