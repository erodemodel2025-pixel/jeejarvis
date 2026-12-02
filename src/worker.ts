import { classifyQuestionDomain } from './intelligence/questionClassifier';
import { buildMasterSystemPrompt } from './intelligence/masterSystemPrompt';
import { validateAnswerQuality } from './intelligence/answerQualityControl';
import { retrieveCareerKnowledge } from './knowledge/careerKnowledgeEngine';
import { ToolExecutionEngine } from './services/toolExecutionEngine';
import { queryJeeQuestions } from './jee/jeeQuestionBank';
import type { ApiProviderId, ResponseLengthPreference, VoiceMode } from './types';

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsFetcher;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  CEREBRAS_API_KEY?: string;
  CEREBRAS_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  FISH_API_KEY?: string;
  FISH_VOICE_ID?: string;
  FISH_MODEL?: string;
}

const DEFAULT_FISH_VOICE_ID = '58b7fe5bbc584bd29d16f0a909114620';

function cleanKey(val?: string): string {
  return (val || '').trim().replace(/^["']|["']$/g, '').trim();
}

function isKeySet(val?: string, minLen = 16): boolean {
  const k = cleanKey(val);
  if (!k || k.length < minLen) return false;
  const lower = k.toLowerCase();
  return !lower.includes('my_') && !lower.includes('placeholder') && !lower.includes('your_');
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function detectLanguage(text: string): 'en' | 'ta' | 'tanglish' {
  if (!text) return 'en';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/\b(vanakkam|sollunga|eppadi|irukenga|nalla|theriyum|puriyala|venum|aama|illa|panna|pannunga|senja|romba|konjam|ippo|enga|epdi|theriyuma|paathukalam)\b/i.test(text)) {
    return 'tanglish';
  }
  return 'en';
}

async function callGeminiEdge(
  env: WorkerEnv,
  systemInstruction: string,
  userText: string,
  history: Array<{ role: string; content: string }>,
  maxTokens: number
): Promise<{ ok: boolean; reply?: string; error?: string }> {
  const apiKey = cleanKey(env.GEMINI_API_KEY);
  if (!isKeySet(apiKey, 20)) return { ok: false, error: 'GEMINI_API_KEY not configured' };

  const primaryModel = cleanKey(env.GEMINI_MODEL) || 'gemini-2.5-flash';
  const models = [primaryModel, 'gemini-2.5-flash-lite'].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  const contents = [
    ...history.slice(-6).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content.slice(0, 800) }],
    })),
    { role: 'user', parts: [{ text: userText }] },
  ];

  let lastErr = 'Gemini request failed';
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(14000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig: { maxOutputTokens: maxTokens, temperature: 0.35 },
          }),
        }
      );
      if (!res.ok) {
        lastErr = `Gemini HTTP ${res.status}`;
        continue;
      }
      const data: any = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts;
      const text = Array.isArray(parts)
        ? parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('').trim()
        : '';
      if (text) return { ok: true, reply: text };
      lastErr = 'Empty Gemini response';
    } catch (err: any) {
      lastErr = err?.message || 'Gemini fetch error';
    }
  }
  return { ok: false, error: lastErr };
}

async function callOpenAiCompatEdge(
  providerId: 'groq' | 'cerebras' | 'openai',
  apiKeyRaw: string | undefined,
  model: string,
  systemInstruction: string,
  userText: string,
  history: Array<{ role: string; content: string }>,
  maxTokens: number
): Promise<{ ok: boolean; reply?: string; error?: string }> {
  const apiKey = cleanKey(apiKeyRaw);
  if (!isKeySet(apiKey)) return { ok: false, error: `${providerId.toUpperCase()}_API_KEY not configured` };

  const url =
    providerId === 'groq'
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : providerId === 'cerebras'
      ? 'https://api.cerebras.ai/v1/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(14000),
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemInstruction },
          ...history.slice(-6).map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.content.slice(0, 800),
          })),
          { role: 'user', content: userText },
        ],
        max_tokens: maxTokens,
        temperature: 0.35,
      }),
    });
    if (!res.ok) return { ok: false, error: `${providerId} HTTP ${res.status}` };
    const data: any = await res.json();
    const reply = String(data?.choices?.[0]?.message?.content || '').trim();
    if (!reply) return { ok: false, error: `Empty ${providerId} response` };
    return { ok: true, reply };
  } catch (err: any) {
    return { ok: false, error: err?.message || `${providerId} request failed` };
  }
}

async function handleChatEdge(env: WorkerEnv, body: any) {
  const userText = String(body?.message || '').trim();
  const languageMode = String(body?.languageMode || 'auto');
  const effectiveLang = languageMode !== 'auto' ? languageMode : detectLanguage(userText);
  const voiceMode = (body?.voiceMode || 'jee') as VoiceMode;
  const responseLength = (body?.responseLength || 'normal') as ResponseLengthPreference;
  const isVoiceQuery = body?.isVoiceQuery ?? true;
  const activeTopic = body?.activeTopic ? String(body.activeTopic) : null;
  const rawHistory: Array<{ role: string; content: string }> = Array.isArray(body?.conversationHistory)
    ? body.conversationHistory
    : [];

  const toolIntent = ToolExecutionEngine.parseIntent(userText);
  if (toolIntent.intent === 'calculate_math') {
    const expr = toolIntent.parameters?.expression || ToolExecutionEngine.extractMathExpression(userText);
    if (expr) {
      const m = ToolExecutionEngine.calculateMath(expr);
      if (m.success) {
        return {
          reply: `${m.data.expression} equals ${m.data.result}.`,
          detectedLanguage: effectiveLang,
          sources: [],
          answerCard: null,
          needsLocationPermission: false,
          routing: {
            activeProvider: 'calculator' as ApiProviderId,
            activeProviderName: 'Math & Cutoff Engine',
            routingMode: 'auto',
            intent: 'math',
            answerDepth: 'simple',
            fallbackUsed: false,
          },
        };
      }
    }
  }

  const domainRes = classifyQuestionDomain(userText, rawHistory, activeTopic);
  const sessionHistory = domainRes.shouldIncludePriorContext ? rawHistory : [];
  const careerKb = domainRes.shouldUseCareerKb
    ? retrieveCareerKnowledge({
        query: userText,
        conversationHistory: sessionHistory,
        activeTopic: domainRes.shouldIncludePriorContext ? activeTopic : null,
      })
    : { matched: false, intent: domainRes.domain, matchedRecords: [], answerCard: null, structuredContextBlock: '' };

  const systemInstruction = buildMasterSystemPrompt({
    effectiveLang,
    voiceMode,
    questionDomain: domainRes.domain,
    responseLength,
    isVoiceQuery: Boolean(isVoiceQuery),
    activeTopic: domainRes.shouldIncludePriorContext ? activeTopic : null,
    structuredCareerContext: domainRes.shouldUseCareerKb ? careerKb.structuredContextBlock : '',
    answerDepth: responseLength === 'short' ? 'simple' : responseLength === 'detailed' ? 'detailed' : 'basic',
  });

  const maxTokens = responseLength === 'short' || voiceMode === 'rapid_fire' ? 160 : 480;
  const order: Array<'gemini' | 'groq' | 'cerebras' | 'openai'> = ['gemini', 'groq', 'cerebras', 'openai'];
  const attempted: ApiProviderId[] = [];
  const errors: string[] = [];

  for (let i = 0; i < order.length; i++) {
    const pid = order[i];
    attempted.push(pid);

    const invoke = async (extraNote?: string) => {
      const sys = extraNote ? `${systemInstruction}\n\n${extraNote}` : systemInstruction;
      if (pid === 'gemini') return callGeminiEdge(env, sys, userText, sessionHistory, maxTokens);
      if (pid === 'groq') {
        return callOpenAiCompatEdge(
          'groq',
          env.GROQ_API_KEY,
          cleanKey(env.GROQ_MODEL) || 'llama-3.3-70b-versatile',
          sys,
          userText,
          sessionHistory,
          maxTokens
        );
      }
      if (pid === 'cerebras') {
        return callOpenAiCompatEdge(
          'cerebras',
          env.CEREBRAS_API_KEY,
          cleanKey(env.CEREBRAS_MODEL) || 'llama-3.3-70b',
          sys,
          userText,
          sessionHistory,
          maxTokens
        );
      }
      return callOpenAiCompatEdge(
        'openai',
        env.OPENAI_API_KEY,
        cleanKey(env.OPENAI_MODEL) || 'gpt-4o-mini',
        sys,
        userText,
        sessionHistory,
        maxTokens
      );
    };

    const first = await invoke();
    if (!first.ok || !first.reply) {
      errors.push(first.error || `${pid} failed`);
      continue;
    }

    let finalReply = first.reply;
    const qc = validateAnswerQuality({ userText, reply: finalReply, domain: domainRes.domain });
    if (!qc.passed && qc.correctiveInstruction) {
      const retry = await invoke(qc.correctiveInstruction);
      if (retry.ok && retry.reply) finalReply = retry.reply;
    }

    const nameMap = {
      gemini: 'Google Gemini',
      groq: 'Groq LPU Inference',
      cerebras: 'Cerebras Cloud Inference',
      openai: 'OpenAI GPT',
    };

    return {
      reply: finalReply,
      detectedLanguage: effectiveLang,
      sources: [],
      answerCard: domainRes.shouldUseCareerKb ? careerKb.answerCard : null,
      needsLocationPermission: false,
      routing: {
        activeProvider: pid,
        activeProviderName: nameMap[pid],
        routingMode: 'auto',
        intent: domainRes.domain,
        answerDepth: responseLength === 'short' ? 'simple' : 'basic',
        fallbackUsed: i > 0,
        fallbackReason: i > 0 ? errors.join('; ') : null,
        attemptedProviders: attempted,
        verificationStatus: 'not_applicable',
      },
    };
  }

  return {
    reply: 'AI providers (Gemini, Groq, Cerebras, OpenAI) are currently unavailable or not configured in Cloudflare Secrets.',
    detectedLanguage: effectiveLang,
    sources: [],
    answerCard: null,
    needsLocationPermission: false,
    routing: {
      activeProvider: 'gemini' as ApiProviderId,
      activeProviderName: 'AI Unavailable',
      routingMode: 'auto',
      intent: domainRes.domain,
      answerDepth: 'basic',
      fallbackUsed: true,
      fallbackReason: errors.join('; '),
      attemptedProviders: attempted,
      verificationStatus: 'unverified',
    },
  };
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      const geminiOk = isKeySet(env.GEMINI_API_KEY, 20);
      const groqOk = isKeySet(env.GROQ_API_KEY);
      const cerebrasOk = isKeySet(env.CEREBRAS_API_KEY);
      const openAiOk = isKeySet(env.OPENAI_API_KEY);
      const fishOk = isKeySet(env.FISH_API_KEY, 8);
      return jsonResponse({
        status: 'online',
        ai: geminiOk || groqOk || cerebrasOk || openAiOk,
        voice: fishOk,
        system: 'JARVIS ORB Core (Cloudflare Worker)',
        mode: 'production',
        hasGeminiKey: geminiOk,
        hasGroqKey: groqOk,
        hasCerebrasKey: cerebrasOk,
        hasOpenAIKey: openAiOk,
        hasFishAudioKey: fishOk,
        providers: {
          gemini: geminiOk ? 'online' : 'unavailable',
          groq: groqOk ? 'online' : 'unavailable',
          cerebras: cerebrasOk ? 'online' : 'unavailable',
          openai: openAiOk ? 'online' : 'unavailable',
          fishAudio: fishOk ? 'online' : 'unavailable',
        },
        timestamp: new Date().toISOString(),
      });
    }

    if (url.pathname === '/api/providers') {
      const geminiOk = isKeySet(env.GEMINI_API_KEY, 20);
      const groqOk = isKeySet(env.GROQ_API_KEY);
      const cerebrasOk = isKeySet(env.CEREBRAS_API_KEY);
      const openAiOk = isKeySet(env.OPENAI_API_KEY);
      return jsonResponse({
        defaultMode: 'auto',
        providers: [
          {
            id: 'gemini',
            name: 'Google Gemini',
            available: geminiOk,
            keyConfigured: geminiOk,
            status: geminiOk ? 'online' : 'unavailable',
            activeModel: cleanKey(env.GEMINI_MODEL) || 'gemini-2.5-flash',
            tier: 'free_tier_key',
          },
          {
            id: 'groq',
            name: 'Groq LPU Inference',
            available: groqOk,
            keyConfigured: groqOk,
            status: groqOk ? 'online' : 'unavailable',
            activeModel: cleanKey(env.GROQ_MODEL) || 'llama-3.3-70b-versatile',
            tier: 'free_tier_key',
          },
          {
            id: 'cerebras',
            name: 'Cerebras Cloud Inference',
            available: cerebrasOk,
            keyConfigured: cerebrasOk,
            status: cerebrasOk ? 'online' : 'unavailable',
            activeModel: cleanKey(env.CEREBRAS_MODEL) || 'llama-3.3-70b',
            tier: 'free_tier_key',
          },
          {
            id: 'openai',
            name: 'OpenAI GPT',
            available: openAiOk,
            keyConfigured: openAiOk,
            status: openAiOk ? 'online' : 'unavailable',
            activeModel: cleanKey(env.OPENAI_MODEL) || 'gpt-4o-mini',
            tier: 'paid_key',
          },
        ],
        timestamp: new Date().toISOString(),
      });
    }

    if ((url.pathname === '/api/chat' || url.pathname === '/api/assistant') && request.method === 'POST') {
      const t0 = Date.now();
      const body = await request.json().catch(() => ({}));
      if (!body?.message || !String(body.message).trim()) {
        return jsonResponse({ error: 'Message content is required.' }, 400);
      }
      const res = await handleChatEdge(env, body);
      return jsonResponse({ ...res, latencyMs: Date.now() - t0 });
    }

    if (url.pathname === '/api/chat/stream' && request.method === 'POST') {
      const t0 = Date.now();
      const body = await request.json().catch(() => ({}));
      const res = await handleChatEdge(env, body);
      const ssePayload =
        `data: ${JSON.stringify({ chunk: res.reply })}\n\n` +
        `data: ${JSON.stringify({
          done: true,
          fullText: res.reply,
          sources: res.sources,
          answerCard: res.answerCard,
          detectedLanguage: res.detectedLanguage,
          needsLocationPermission: res.needsLocationPermission,
          routing: res.routing,
          latencyMs: Date.now() - t0,
        })}\n\n`;
      return new Response(ssePayload, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
        },
      });
    }

    if (url.pathname === '/api/tts/status') {
      return jsonResponse({
        available: isKeySet(env.FISH_API_KEY, 8),
        model: cleanKey(env.FISH_MODEL) || 's2-pro',
        defaultVoiceId: cleanKey(env.FISH_VOICE_ID) || DEFAULT_FISH_VOICE_ID,
        voices: [],
      });
    }

    if (url.pathname === '/api/tts' && request.method === 'POST') {
      const fishKey = cleanKey(env.FISH_API_KEY);
      if (!isKeySet(fishKey, 8)) {
        return jsonResponse({ fallback: true, message: 'Fish Audio key not configured.' });
      }
      const body: any = await request.json().catch(() => ({}));
      const text = String(body?.text || '').trim().slice(0, 2500);
      if (!text) return jsonResponse({ error: 'Text parameter is required', fallback: true }, 400);
      const fishRes = await fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fishKey}`,
          'Content-Type': 'application/json',
          model: cleanKey(env.FISH_MODEL) || 's2-pro',
        },
        body: JSON.stringify({
          text,
          reference_id: cleanKey(body?.voiceId) || cleanKey(env.FISH_VOICE_ID) || DEFAULT_FISH_VOICE_ID,
          format: 'mp3',
          latency: 'normal',
          normalize: true,
        }),
      });
      if (!fishRes.ok) {
        return jsonResponse({ error: 'FISH_AUDIO_API_ERROR', statusCode: fishRes.status, fallback: true }, fishRes.status);
      }
      return new Response(fishRes.body, {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      });
    }

    if (url.pathname === '/api/jee/questions') {
      const subject = url.searchParams.get('subject') as any;
      const limit = Number(url.searchParams.get('limit') || 50);
      return jsonResponse({
        ok: true,
        ...queryJeeQuestions({
          subject: subject || undefined,
          limit: Number.isFinite(limit) ? limit : 50,
        }),
      });
    }

    return env.ASSETS.fetch(request);
  },
};
