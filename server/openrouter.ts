/**
 * The assistant on OpenRouter (DeepSeek by default), with the Worker secret OPENROUTER_API_KEY.
 *
 * The app speaks one format, Gemini's (contents, functionDeclarations); this file translates it to OpenRouter's
 * chat completions and back, so the app does not care which provider answers. Every request asks for providers
 * with zero data retention that do not train on it: if none is available, the request fails rather than going
 * to one that keeps the conversation.
 */
import type { RelayResponse } from './assistant.ts';

export const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';
export const DEFAULT_CHAT_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
export const DEFAULT_STT_MODEL = 'openai/whisper-large-v3-turbo';
export const DEFAULT_TTS_MODEL = 'hexgrad/kokoro-82m';
export const DEFAULT_TTS_VOICE = 'af_heart';
const MAX_OUTPUT_TOKENS = 8192;
const MAX_SPOKEN_CHARS = 1500;
const AUDIO_FORMATS = new Set(['webm', 'm4a', 'mp3', 'wav', 'ogg']);

/** Zero data retention, and nobody trains on it. */
const PRIVATE = { zdr: true, data_collection: 'deny' } as const;

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface OpenRouterConfig {
  apiKey: string;
  model?: string | undefined;
  sttModel?: string | undefined;
  ttsModel?: string | undefined;
  ttsVoice?: string | undefined;
  fetchFn?: FetchFn | undefined;
  timeoutMs?: number | undefined;
}

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  /** OpenRouter's reasoning blocks, kept as they came: DeepSeek needs them back with a tool's answer. */
  reasoningDetails?: unknown[];
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name: string; args?: unknown };
  functionResponse?: { name: string; response?: unknown };
}
export interface GeminiContent {
  role?: string;
  parts?: GeminiPart[];
}
interface GeminiInput {
  contents: GeminiContent[];
  systemInstruction?: { parts?: GeminiPart[] };
  tools?: { functionDeclarations?: { name: string; description?: string; parameters?: unknown }[] }[];
  toolConfig?: { functionCallingConfig?: { mode?: string; allowedFunctionNames?: string[] } };
}

/** Gemini writes schema types in capitals ("OBJECT"); JSON Schema, in small letters. */
export function jsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(jsonSchema);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'type' && typeof v === 'string' ? v.toLowerCase() : jsonSchema(v)]));
}

const wordsOf = (parts: GeminiPart[] | undefined): string => (parts ?? []).filter((p) => p.text && !p.thought).map((p) => p.text).join('\n');

/** The conversation as OpenAI-style messages. A tool's answer is tied to its call by place, as Gemini does. */
export function toMessages(input: GeminiInput): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const system = wordsOf(input.systemInstruction?.parts);
  if (system) out.push({ role: 'system', content: system });
  let waiting: { id: string; name: string }[] = [];
  input.contents.forEach((content, turn) => {
    const parts = content.parts ?? [];
    if (content.role === 'model') {
      const calls = parts.filter((p) => p.functionCall);
      waiting = calls.map((p, i) => ({ id: `call_${turn}_${i}`, name: p.functionCall!.name }));
      const reasoning = parts.find((p) => Array.isArray(p.reasoningDetails))?.reasoningDetails;
      out.push({
        role: 'assistant',
        content: wordsOf(parts) || null,
        ...(calls.length ? { tool_calls: calls.map((p, i) => ({ id: waiting[i]!.id, type: 'function', function: { name: p.functionCall!.name, arguments: JSON.stringify(p.functionCall!.args ?? {}) } })) } : {}),
        ...(reasoning ? { reasoning_details: reasoning } : {}),
      });
      return;
    }
    for (const part of parts.filter((p) => p.functionResponse)) {
      const at = waiting.findIndex((w) => w.name === part.functionResponse!.name);
      const call = at >= 0 ? waiting.splice(at, 1)[0] : undefined;
      if (call) out.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(part.functionResponse!.response ?? {}) });
    }
    const images = parts.filter((p) => p.inlineData?.mimeType.startsWith('image/'));
    const words = wordsOf(parts);
    if (images.length) {
      out.push({
        role: 'user',
        content: [...(words ? [{ type: 'text', text: words }] : []), ...images.map((p) => ({ type: 'image_url', image_url: { url: `data:${p.inlineData!.mimeType};base64,${p.inlineData!.data}` } }))],
      });
    } else if (words) out.push({ role: 'user', content: words });
  });
  return out;
}

export function toChatRequest(input: GeminiInput, model: string): Record<string, unknown> {
  const tools = (input.tools ?? []).flatMap((t) => t.functionDeclarations ?? []).map((f) => ({
    type: 'function',
    function: { name: f.name, description: f.description ?? '', parameters: jsonSchema(f.parameters ?? { type: 'object', properties: {} }) },
  }));
  const calling = input.toolConfig?.functionCallingConfig;
  const only = calling?.mode === 'ANY' && calling.allowedFunctionNames?.length === 1 ? calling.allowedFunctionNames[0] : undefined;
  const choice = only ? { type: 'function', function: { name: only } } : calling?.mode === 'ANY' ? 'required' : calling?.mode === 'NONE' ? 'none' : 'auto';
  return {
    model,
    messages: toMessages(input),
    ...(tools.length ? { tools, tool_choice: choice } : {}),
    max_tokens: MAX_OUTPUT_TOKENS,
    temperature: 0.4,
    // A forced call and thinking do not go together on DeepSeek, and the forced ones (quizzes) do not need it.
    reasoning: only ? { enabled: false } : { effort: 'low' },
    provider: PRIVATE,
  };
}

interface ChatAnswer {
  choices?: { finish_reason?: string; message?: { content?: string | null; reasoning_details?: unknown[]; tool_calls?: { function?: { name?: string; arguments?: string } }[] } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  error?: { message?: string; code?: number };
  provider?: string;
}

/** The answer in Gemini's shape. Arguments that are not JSON become an empty object: the tool then says what is missing. */
export function toCandidates(answer: ChatAnswer): { content: { role: 'model'; parts: GeminiPart[] }; finishReason: string }[] {
  const choice = answer.choices?.[0];
  if (!choice?.message) return [];
  const parts: GeminiPart[] = [];
  if (choice.message.reasoning_details?.length) parts.push({ thought: true, reasoningDetails: choice.message.reasoning_details });
  if (choice.message.content) parts.push({ text: choice.message.content });
  for (const call of choice.message.tool_calls ?? []) {
    if (!call.function?.name) continue;
    let args: unknown = {};
    try {
      args = JSON.parse(call.function.arguments || '{}');
    } catch {
      args = {};
    }
    parts.push({ functionCall: { name: call.function.name, args: args && typeof args === 'object' ? args : {} } });
  }
  const reason = choice.finish_reason;
  return [{ content: { role: 'model', parts }, finishReason: reason === 'length' ? 'MAX_TOKENS' : reason === 'content_filter' ? 'SAFETY' : 'STOP' }];
}

const refuse = (status: number, message: string): RelayResponse => ({ status, body: { error: message } });

/** What went wrong, in words the owner can act on. */
function explain(status: number, detail: string | undefined, what: string): RelayResponse {
  const why = detail ? ' (' + detail.slice(0, 300) + ')' : '';
  if (status === 401) return refuse(502, 'OpenRouter did not accept the key. Check the OPENROUTER_API_KEY secret in Cloudflare.');
  if (status === 402) return refuse(502, 'Your OpenRouter credit has run out, or the key reached its limit. Add credit at openrouter.ai.');
  if (status === 429) return refuse(503, `${what} is busy right now. Try again in a minute.`);
  if (status === 404) return refuse(502, `No private (zero data retention) provider can do this right now${why}.`);
  return refuse(502, `${what} could not answer${why}. Try again.`);
}

async function post(path: string, body: unknown, config: OpenRouterConfig): Promise<Response | null> {
  const fetchFn = config.fetchFn ?? ((url: string, init: RequestInit) => fetch(url, init));
  try {
    return await fetchFn(OPENROUTER_BASE + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + config.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs ?? 90_000),
    });
  } catch {
    return null;
  }
}

const detailOf = async (r: Response): Promise<string | undefined> => ((await r.json().catch(() => null)) as ChatAnswer | null)?.error?.message;

export async function openRouterChat(input: GeminiInput, config: OpenRouterConfig): Promise<RelayResponse> {
  const model = config.model || DEFAULT_CHAT_MODEL;
  const started = Date.now();
  const response = await post('/chat/completions', toChatRequest(input, model), config);
  if (!response) return refuse(502, 'Could not reach the assistant. Try again in a moment.');
  if (!response.ok) return explain(response.status, await detailOf(response), 'The assistant');
  const answer = (await response.json().catch(() => null)) as ChatAnswer | null;
  // A provider can fail after OpenRouter has already answered 200.
  if (!answer || answer.error) return explain(answer?.error?.code ?? 502, answer?.error?.message, 'The assistant');
  const u = answer.usage;
  return {
    status: 200,
    body: { candidates: toCandidates(answer) },
    trace: `${model} 200 ${Date.now() - started}ms in ${u?.prompt_tokens ?? 0} out ${u?.completion_tokens ?? 0}${u?.cost === undefined ? '' : ' $' + u.cost}`,
  };
}

/** Speech to text: base64 audio in, words out. Nothing is stored. */
export async function transcribe(input: { audio?: unknown; format?: unknown }, config: OpenRouterConfig): Promise<RelayResponse> {
  if (typeof input.audio !== 'string' || !input.audio || typeof input.format !== 'string' || !AUDIO_FORMATS.has(input.format)) return refuse(400, 'That recording could not be read.');
  const response = await post('/audio/transcriptions', { model: config.sttModel || DEFAULT_STT_MODEL, input_audio: { data: input.audio, format: input.format }, provider: PRIVATE }, config);
  if (!response) return refuse(502, 'Could not reach the speech service. Try again in a moment.');
  if (!response.ok) return explain(response.status, await detailOf(response), 'Speech recognition');
  const json = (await response.json().catch(() => null)) as { text?: string } | null;
  return { status: 200, body: { text: (json?.text ?? '').trim() } };
}

/** Text to speech: the sound itself (MP3). */
export async function speak(input: { text?: unknown }, config: OpenRouterConfig): Promise<{ ok: true; audio: ArrayBuffer } | { ok: false; error: RelayResponse }> {
  const text = typeof input.text === 'string' ? input.text.trim().slice(0, MAX_SPOKEN_CHARS) : '';
  if (!text) return { ok: false, error: refuse(400, 'There is nothing to say.') };
  const response = await post('/audio/speech', { model: config.ttsModel || DEFAULT_TTS_MODEL, voice: config.ttsVoice || DEFAULT_TTS_VOICE, input: text, response_format: 'mp3', provider: PRIVATE }, config);
  if (!response) return { ok: false, error: refuse(502, 'Could not reach the speech service. Try again in a moment.') };
  if (!response.ok) return { ok: false, error: explain(response.status, await detailOf(response), 'The voice') };
  return { ok: true, audio: await response.arrayBuffer() };
}
