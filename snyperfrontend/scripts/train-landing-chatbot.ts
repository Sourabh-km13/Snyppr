// Trains the landing chat intent classifier from reviewed examples and writes
// src/components/chatbot/landingChatbot.model.ts. Deterministic: full-batch gradient
// descent from zero weights, fixed epochs, no sampling.
//
//   node --experimental-strip-types scripts/train-landing-chatbot.ts [--corpus <fixture.json>]... [--out <path>]
//
// --corpus adds the single-part, context-free cases of an exposed regression fixture.
// Never pass a fixture that is being used as an independent holdout.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { CHATBOT_KNOWLEDGE } from '../src/components/chatbot/landingChatbot.knowledge.ts';
import { FEATURE_BUCKETS, featureCounts, featureVector, normalizeText } from '../src/components/chatbot/landingChatbot.features.ts';

const EPOCHS = 500;
const LEARNING_RATE = 0.5;
const L2 = 1e-3;

const args = process.argv.slice(2);
const corpusPaths: string[] = [];
let out = new URL('../src/components/chatbot/landingChatbot.model.ts', import.meta.url).pathname.replace(/^\/(\w:)/u, '$1');
for (let index = 0; index < args.length; index += 2) {
  if (args[index] === '--corpus') corpusPaths.push(args[index + 1]);
  else if (args[index] === '--out') out = args[index + 1];
  else throw new Error('Unknown argument ' + args[index]);
}

const examplesPath = new URL('../src/components/chatbot/landingChatbot.examples.json', import.meta.url);
const examplesSource = readFileSync(examplesPath, 'utf8');
const examples: Record<string, string[]> = JSON.parse(examplesSource);
const samples: [string, string][] = Object.entries(examples).flatMap(([label, texts]) => texts.map(text => [text, label] as [string, string]));

// Every approved question and alias is a labeled example of its intent.
for (const [intent, entry] of Object.entries(CHATBOT_KNOWLEDGE)) {
  for (const text of [entry.question, ...entry.aliases ?? []]) samples.push([text, intent]);
}

interface FixtureRow {
  input: string;
  context?: unknown;
  expected: { kind: string; intents?: string[]; reasons?: string[]; selfService?: string; omitVisitorMessage?: boolean };
}
const corpusHash = createHash('sha256');
for (const path of corpusPaths) {
  const source = readFileSync(path, 'utf8');
  corpusHash.update(source);
  for (const row of JSON.parse(source) as FixtureRow[]) {
    const { kind, intents = [], reasons = [], selfService, omitVisitorMessage } = row.expected;
    if (row.context || omitVisitorMessage) continue;
    if (kind === 'answer' && intents.length === 1) samples.push([row.input, intents[0]]);
    else if (kind === 'fallback') samples.push([row.input, 'none']);
    else if (kind === 'decline' && reasons.length === 1 && reasons[0] === 'personal_account') samples.push([row.input, 'account:' + (selfService ?? 'none')]);
    else if (kind === 'decline' && reasons.length === 1 && !['off_topic', 'personal_information'].includes(reasons[0])) samples.push([row.input, 'decline:' + reasons[0]]);
  }
}

const labels = [...new Set(samples.map(([, label]) => label))].sort();
const classes = labels.length;
const labelIndex = new Map(labels.map((label, index) => [label, index]));

const counts = samples.map(([text]) => featureCounts(normalizeText(text)));
const documentFrequency = new Float64Array(FEATURE_BUCKETS);
for (const docCounts of counts) for (const id of docCounts.keys()) documentFrequency[id] += 1;
const rawIdf = Array.from(documentFrequency, df => Math.log((1 + samples.length) / (1 + df)) + 1);
// Quantize IDF before training so training and inference use identical values.
const idfScale = Math.max(...rawIdf) / 255;
const idfBytes = Int8Array.from(rawIdf, value => Math.round(value / idfScale) - 128);
const idf = Float64Array.from(idfBytes, byte => (byte + 128) * idfScale);
const vectors = counts.map(docCounts => featureVector(docCounts, idf));
const targets = samples.map(([, label]) => labelIndex.get(label)!);

const weights = new Float64Array(FEATURE_BUCKETS * classes);
const bias = new Float64Array(classes);
const gradient = new Float64Array(FEATURE_BUCKETS * classes);
const biasGradient = new Float64Array(classes);
const probabilities = new Float64Array(classes);
for (let epoch = 0; epoch < EPOCHS; epoch += 1) {
  gradient.fill(0);
  biasGradient.fill(0);
  for (let row = 0; row < vectors.length; row += 1) {
    probabilities.set(bias);
    for (const [id, value] of vectors[row]) {
      for (let label = 0; label < classes; label += 1) probabilities[label] += value * weights[id * classes + label];
    }
    let max = -Infinity;
    for (const logit of probabilities) max = Math.max(max, logit);
    let total = 0;
    for (let label = 0; label < classes; label += 1) total += probabilities[label] = Math.exp(probabilities[label] - max);
    for (let label = 0; label < classes; label += 1) {
      const error = (probabilities[label] / total - Number(label === targets[row])) / vectors.length;
      biasGradient[label] += error;
      for (const [id, value] of vectors[row]) gradient[id * classes + label] += value * error;
    }
  }
  for (let index = 0; index < weights.length; index += 1) weights[index] -= LEARNING_RATE * (gradient[index] + L2 * weights[index]);
  for (let label = 0; label < classes; label += 1) bias[label] -= LEARNING_RATE * biasGradient[label];
}

const weightScale = labels.map((_, label) => {
  let max = 0;
  for (let id = 0; id < FEATURE_BUCKETS; id += 1) max = Math.max(max, Math.abs(weights[id * classes + label]));
  return max / 127 || 1;
});
const quantized = Int8Array.from(weights, (value, index) => Math.round(value / weightScale[index % classes]));
const base64 = (bytes: Int8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
const round = (value: number) => Number(value.toPrecision(9));

writeFileSync(out, [
  '// Generated by scripts/train-landing-chatbot.ts from landingChatbot.examples.json and the knowledge',
  '// inventory. Do not edit by hand; retrain with `npm run train:chatbot`.',
  'export const CHATBOT_MODEL = {',
  '  examplesSha256: ' + JSON.stringify(createHash('sha256').update(examplesSource).digest('hex')) + ',',
  '  regressionFixturesSha256: ' + JSON.stringify(corpusPaths.length ? corpusHash.digest('hex') : '') + ',',
  '  samples: ' + samples.length + ',',
  '  labels: ' + JSON.stringify(labels) + ',',
  '  bias: ' + JSON.stringify(Array.from(bias, round)) + ',',
  '  weightScale: ' + JSON.stringify(weightScale.map(round)) + ',',
  '  idfScale: ' + round(idfScale) + ',',
  '  idf: ' + JSON.stringify(base64(idfBytes)) + ',',
  '  weights: ' + JSON.stringify(base64(quantized)) + ',',
  '} as const;',
  '',
].join('\n'));
console.log(`Trained ${classes} labels on ${samples.length} examples → ${out}`);
