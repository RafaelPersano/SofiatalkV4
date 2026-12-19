import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import type {
  FunctionDeclaration,
  GenerateContentResponse,
  LiveServerMessage,
} from '@google/genai';
import type {
  ApiUsageMetadata,
  AvatarModality,
  CatalogItem,
  OrderItem,
  PaymentMethod,
  StudyMaterial,
  StudySource,
} from './types.ts';
import { getModalityPreset, formatBrlCurrency } from './utils/avatarModalities.ts';

const ADMIN_ALLOWED_EMAILS = new Set([
  'corretorpersano@gmail.com',
  'corretorpersano@gmail.com.br',
]);

let cachedFirebaseWebApiKey: string | null = null;
function getFirebaseWebApiKey(): string {
  if (cachedFirebaseWebApiKey !== null) return cachedFirebaseWebApiKey;
  try {
    const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { apiKey?: string };
      cachedFirebaseWebApiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey : '';
      return cachedFirebaseWebApiKey;
    }
  } catch {
    // ignore
  }
  cachedFirebaseWebApiKey = '';
  return '';
}

async function verifyFirebaseAdminRequest(
  authHeader?: string
): Promise<{ ok: true; email: string; uid: string } | { ok: false; status: number; error: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Autenticação de administrador obrigatória.' };
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) {
    return { ok: false, status: 401, error: 'Token de autenticação inválido.' };
  }
  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) {
    return { ok: false, status: 500, error: 'Configuração do Firebase indisponível no servidor.' };
  }
  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!lookupRes.ok) {
      return { ok: false, status: 401, error: 'Sessão expirada ou inválida. Faça login novamente.' };
    }
    const data = (await lookupRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    const email = (user?.email ?? '').trim().toLowerCase();
    if (!user?.localId || !email || !user.emailVerified) {
      return { ok: false, status: 403, error: 'Conta não verificada para ações administrativas.' };
    }
    if (!ADMIN_ALLOWED_EMAILS.has(email)) {
      return {
        ok: false,
        status: 403,
        error: 'Apenas o administrador Rafael Persano pode disparar testes de uso.',
      };
    }
    return { ok: true, email, uid: user.localId };
  } catch {
    return { ok: false, status: 503, error: 'Não foi possível validar o token de administrador agora.' };
  }
}

function extractInteractionUsage(
  interaction: { usage?: { total_input_tokens?: number; total_output_tokens?: number }; output_text?: string } | null | undefined,
  fallbackPromptChars = 0,
  hostingRequests = 1
): ApiUsageMetadata {
  const promptTokens =
    typeof interaction?.usage?.total_input_tokens === 'number' && interaction.usage.total_input_tokens > 0
      ? interaction.usage.total_input_tokens
      : Math.max(1, Math.round(fallbackPromptChars / 4));
  const outputTokens =
    typeof interaction?.usage?.total_output_tokens === 'number' && interaction.usage.total_output_tokens > 0
      ? interaction.usage.total_output_tokens
      : Math.max(1, Math.round((interaction?.output_text?.length ?? 0) / 4));
  return {
    promptTokens,
    outputTokens,
    hostingRequests,
  };
}

function extractUsageMetadata(
  response: GenerateContentResponse | null | undefined,
  fallbackPromptChars = 0,
  fallbackOutputChars = 0,
  hostingRequests = 1
): ApiUsageMetadata {
  const meta = response?.usageMetadata;
  const promptTokens =
    typeof meta?.promptTokenCount === 'number' && meta.promptTokenCount > 0
      ? meta.promptTokenCount
      : Math.max(0, Math.round(fallbackPromptChars / 4));
  const outputTokens =
    typeof meta?.candidatesTokenCount === 'number' && meta.candidatesTokenCount > 0
      ? meta.candidatesTokenCount
      : Math.max(0, Math.round(fallbackOutputChars / 4));
  return {
    promptTokens,
    outputTokens,
    hostingRequests,
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env.local if GEMINI_API_KEY is not already set in process.env
if (!process.env.GEMINI_API_KEY) {
  const envLocalPath = path.join(__dirname, '.env.local');
  if (fs.existsSync(envLocalPath)) {
    const content = fs.readFileSync(envLocalPath, 'utf-8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && !process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

const geminiApiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';

const ai = new GoogleGenAI({
  apiKey: geminiApiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: geminiApiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_VOICES = new Set(['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir']);

const ALLOWED_BINARY_STUDY_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const ALLOWED_TEXT_STUDY_MIMES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'text/html',
  'text/xml',
  'application/xml',
  'text/javascript',
  'application/javascript',
  'text/typescript',
  'text/x-python',
]);

const MAX_BASE64_FILE_CHARS = 14 * 1024 * 1024; // ~10MB binary file
const MAX_TEXT_FILE_CHARS = 250_000;
const MAX_STUDY_CONTEXT_CHARS = 12_000;

interface StudyContextPayload {
  title?: string;
  type?: string;
  summary?: string;
  keyPoints?: string[];
  contentForTutor?: string;
  sources?: StudySource[];
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::'
  ) {
    return true;
  }

  // Block integer / hex / octal IP tricks
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }

  // IPv4 checks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.some((o) => Number.isNaN(o) || o > 255)) return true;
    const [a, b] = octets;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    ) {
      return true;
    }
    return false;
  }

  // IPv6 private/link-local/loopback/mapped checks
  if (host.includes(':')) {
    if (
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:') ||
      host === '::1'
    ) {
      return true;
    }
  }

  // Require at least one dot for a public hostname
  if (!host.includes('.')) {
    return true;
  }

  return false;
}

function validatePublicHttpUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrLocalHost(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractSourcesFromResponse(
  response: GenerateContentResponse,
  extraSources: StudySource[] = []
): StudySource[] {
  const seen = new Set<string>();
  const results: StudySource[] = [];

  const addSource = (rawUrl: unknown, rawTitle: unknown) => {
    if (typeof rawUrl !== 'string') return;
    const safeUrl = validatePublicHttpUrl(rawUrl);
    if (!safeUrl || seen.has(safeUrl)) return;
    seen.add(safeUrl);
    let title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim() : '';
    if (!title) {
      try {
        title = new URL(safeUrl).hostname.replace(/^www\./, '');
      } catch {
        title = safeUrl;
      }
    }
    results.push({ title: title.slice(0, 140), url: safeUrl });
  };

  for (const s of extraSources) {
    addSource(s.url, s.title);
  }

  const candidate = response.candidates?.[0];
  const chunks = candidate?.groundingMetadata?.groundingChunks;
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) {
      if (chunk?.web?.uri) {
        addSource(chunk.web.uri, chunk.web.title);
      }
    }
  }

  const urlMeta = (candidate as unknown as {
    urlContextMetadata?: { urlMetadata?: Array<{ retrievedUrl?: string }> };
  })?.urlContextMetadata?.urlMetadata;
  if (Array.isArray(urlMeta)) {
    for (const item of urlMeta) {
      if (item?.retrievedUrl) {
        addSource(item.retrievedUrl, '');
      }
    }
  }

  return results.slice(0, 12);
}

function parseBulletList(section: string, maxItems: number): string[] {
  return section
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, maxItems);
}

function parseStructuredStudyText(rawText: string, fallbackTitle: string): {
  title: string;
  summary: string;
  keyPoints: string[];
  quizQuestions: string[];
  contentForTutor: string;
} {
  const text = rawText.trim();
  const extractSection = (tag: string, nextTags: string[]): string => {
    const startRegex = new RegExp(`===${tag}===\\s*`, 'i');
    const startMatch = startRegex.exec(text);
    if (!startMatch) return '';
    const afterStart = text.slice(startMatch.index + startMatch[0].length);
    let endIdx = afterStart.length;
    for (const nextTag of nextTags) {
      const nextRegex = new RegExp(`===${nextTag}===`, 'i');
      const nextMatch = nextRegex.exec(afterStart);
      if (nextMatch && nextMatch.index < endIdx) {
        endIdx = nextMatch.index;
      }
    }
    return afterStart.slice(0, endIdx).trim();
  };

  const title =
    extractSection('TITULO', ['RESUMO', 'TOPICOS', 'PERGUNTAS', 'BASE_TUTOR'])
      .replace(/^#+\s*/, '')
      .split('\n')[0]
      ?.trim() || fallbackTitle;
  const summary =
    extractSection('RESUMO', ['TOPICOS', 'PERGUNTAS', 'BASE_TUTOR']) ||
    text.slice(0, 800);
  const keyPointsRaw = extractSection('TOPICOS', ['PERGUNTAS', 'BASE_TUTOR']);
  const quizRaw = extractSection('PERGUNTAS', ['BASE_TUTOR']);
  const baseTutor = extractSection('BASE_TUTOR', []) || text.slice(0, 3500);

  const keyPoints = parseBulletList(keyPointsRaw, 8);
  const quizQuestions = parseBulletList(quizRaw, 5);

  return {
    title: title.slice(0, 120),
    summary: summary.slice(0, 1400),
    keyPoints,
    quizQuestions,
    contentForTutor: baseTutor.slice(0, 4500),
  };
}

interface WebSearchSnippet {
  title: string;
  url: string;
  snippet: string;
  sourceName: string;
  publishedAt?: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchWikipediaSnippets(query: string, lang: 'pt' | 'en', limit = 4): Promise<WebSearchSnippet[]> {
  try {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${limit}&prop=extracts|info&exintro=1&explaintext=1&inprop=url&format=json`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'sofiatalk-study/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: {
        pages?: Record<string, { title?: string; fullurl?: string; extract?: string; index?: number }>;
      };
    };
    const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    return pages
      .filter((p) => p.title && p.fullurl && validatePublicHttpUrl(p.fullurl))
      .map((p) => ({
        title: `${p.title} (Wikipédia ${lang.toUpperCase()})`,
        url: p.fullurl as string,
        snippet: (p.extract ?? '').trim().slice(0, 1200),
        sourceName: `Wikipédia (${lang.toUpperCase()})`,
      }));
  } catch (err) {
    console.warn(`Wikipedia (${lang}) search failed:`, err instanceof Error ? err.message : err);
    return [];
  }
}

async function fetchGoogleNewsSnippets(query: string, limit = 6): Promise<WebSearchSnippet[]> {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'sofiatalk-study/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items: WebSearchSnippet[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
      const block = match[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
      const descMatch = block.match(/<description>([\s\S]*?)<\/description>/);
      const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/);

      const rawLink = linkMatch ? decodeHtmlEntities(linkMatch[1]) : '';
      const safeUrl = validatePublicHttpUrl(rawLink);
      const title = titleMatch ? decodeHtmlEntities(titleMatch[1]) : '';
      if (!safeUrl || !title) continue;

      const snippet = descMatch ? decodeHtmlEntities(descMatch[1]).slice(0, 400) : title;
      const sourceName = sourceMatch ? decodeHtmlEntities(sourceMatch[1]) : 'Google Notícias';
      const publishedAt = dateMatch ? decodeHtmlEntities(dateMatch[1]) : undefined;

      items.push({
        title: title.slice(0, 140),
        url: safeUrl,
        snippet,
        sourceName,
        publishedAt,
      });
    }
    return items;
  } catch (err) {
    console.warn('Google News RSS search failed:', err instanceof Error ? err.message : err);
    return [];
  }
}

async function searchWebSources(query: string): Promise<WebSearchSnippet[]> {
  const [wikiPt, newsBr] = await Promise.all([
    fetchWikipediaSnippets(query, 'pt', 4),
    fetchGoogleNewsSnippets(query, 6),
  ]);

  let combined = [...wikiPt, ...newsBr];

  // If Portuguese Wikipedia returned very little, supplement with English Wikipedia
  if (wikiPt.length < 2) {
    const wikiEn = await fetchWikipediaSnippets(query, 'en', 3);
    combined = [...wikiPt, ...wikiEn, ...newsBr];
  }

  const seen = new Set<string>();
  return combined.filter((item) => {
    if (seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });
}

const STUDY_MATERIAL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Título claro e conciso do material de estudo.' },
    summary: { type: Type.STRING, description: 'Resumo didático e direto em 2 a 3 parágrafos em português do Brasil.' },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Lista de 5 a 7 conceitos, fatos ou dados principais.',
    },
    quizQuestions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Lista de 3 a 4 perguntas de revisão para o estudante.',
    },
    contentForTutor: {
      type: Type.STRING,
      description: 'Notas detalhadas com fatos, números, datas, definições e exemplos para o tutor responder dúvidas na conversa por voz.',
    },
  },
  required: ['title', 'summary', 'keyPoints', 'quizQuestions', 'contentForTutor'],
};

function isTransientGeminiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('502') ||
    msg.includes('500') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('resource_exhausted') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

function formatFriendlyApiError(err: unknown, fallback: string): string {
  if (isTransientGeminiError(err)) {
    return 'O serviço de IA está temporariamente ocupado. Tente novamente em alguns segundos.';
  }
  const msg = err instanceof Error ? err.message : '';
  if (!msg || msg.trim().startsWith('{')) {
    return fallback;
  }
  return msg;
}

async function generateStudyContentWithRetry(params: {
  contents: Parameters<typeof ai.models.generateContent>[0]['contents'];
  config: NonNullable<Parameters<typeof ai.models.generateContent>[0]['config']>;
  fastMode?: boolean;
}): Promise<GenerateContentResponse> {
  const attempts: Array<{
    model: string;
    thinkingLevel: ThinkingLevel;
    timeoutMs: number;
    delayMs: number;
  }> = params.fastMode
    ? [
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 28_000, delayMs: 0 },
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 32_000, delayMs: 900 },
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 22_000, delayMs: 1100 },
      ]
    : [
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 40_000, delayMs: 0 },
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 45_000, delayMs: 1200 },
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 30_000, delayMs: 1500 },
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 50_000, delayMs: 2200 },
      ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    if (attempt.delayMs > 0) {
      const jitter = Math.floor(Math.random() * 350);
      await new Promise((r) => setTimeout(r, attempt.delayMs + jitter));
    }
    try {
      const mergedConfig = {
        ...params.config,
        thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
        httpOptions: {
          timeout: attempt.timeoutMs,
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      };
      return await ai.models.generateContent({
        model: attempt.model,
        contents: params.contents,
        config: mergedConfig,
      });
    } catch (err) {
      lastError = err;
      if (!isTransientGeminiError(err) || i === attempts.length - 1) {
        throw err;
      }
      console.debug(`Retrying Gemini request after transient status on ${attempt.model} (attempt ${i + 1}/${attempts.length})`);
    }
  }
  throw lastError;
}

async function fetchPublicPageTextFallback(safeUrl: string): Promise<string | null> {
  try {
    let currentUrl = safeUrl;
    for (let hops = 0; hops < 3; hops++) {
      const res = await fetch(currentUrl, {
        headers: {
          'User-Agent': 'sofiatalk-study/1.0',
          Accept: 'text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return null;
        const resolved = new URL(location, currentUrl).toString();
        const validatedNext = validatePublicHttpUrl(resolved);
        if (!validatedNext) return null;
        currentUrl = validatedNext;
        continue;
      }

      if (!res.ok) return null;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/') && !contentType.includes('html') && !contentType.includes('json') && !contentType.includes('xml')) {
        return null;
      }
      const raw = (await res.text()).slice(0, 250_000);
      const cleaned = raw
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');
      const text = decodeHtmlEntities(cleaned).slice(0, 24_000);
      return text.length >= 80 ? text : null;
    }
    return null;
  } catch {
    return null;
  }
}

async function researchTopicWithSearch(
  topic: string,
  focus?: string
): Promise<{ material: StudyMaterial; usage: ApiUsageMetadata }> {
  const cleanTopic = topic.trim().slice(0, 300);
  const cleanFocus = typeof focus === 'string' ? focus.trim().slice(0, 300) : '';

  // Run fast real-time internet search (Wikipedia + Google News) in parallel (~300-600ms)
  const webSnippets = await searchWebSources(cleanTopic);

  const webContextBlock = webSnippets.length > 0
    ? webSnippets
        .slice(0, 10)
        .map(
          (s, idx) =>
            `[Fonte ${idx + 1}: ${s.title}${s.publishedAt ? ` (${s.publishedAt})` : ''}]\nURL: ${s.url}\nTrecho: ${s.snippet}`
        )
        .join('\n\n')
    : 'Nenhuma fonte externa retornou trechos específicos; use seu conhecimento consolidado para explicar o assunto com clareza.';

  const prompt = `Você é um pesquisador e tutor de estudos. Com base nas fontes da internet coletadas abaixo sobre "${cleanTopic}", monte um material de estudo completo, preciso e atualizado em português do Brasil.
${cleanFocus ? `Foco específico do estudante: ${cleanFocus}\n` : ''}
Priorize os dados, fatos, datas e informações encontradas nas fontes abaixo.

=== FONTES ENCONTRADAS NA INTERNET ===
${webContextBlock}`;

  const sources: StudySource[] = webSnippets
    .slice(0, 10)
    .map((s) => ({ title: s.title, url: s.url }));

  try {
    const response = await generateStudyContentWithRetry({
      contents: prompt,
      fastMode: webSnippets.length > 0,
      config: {
        responseMimeType: 'application/json',
        responseSchema: STUDY_MATERIAL_SCHEMA,
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      title?: string;
      summary?: string;
      keyPoints?: string[];
      quizQuestions?: string[];
      contentForTutor?: string;
    };

    const material: StudyMaterial = {
      id: crypto.randomUUID(),
      type: 'topic',
      title: (parsed.title || cleanTopic).slice(0, 120),
      queryOrOrigin: cleanTopic,
      summary: (parsed.summary || '').slice(0, 1400),
      keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 8) : [],
      quizQuestions: Array.isArray(parsed.quizQuestions) ? parsed.quizQuestions.slice(0, 5) : [],
      contentForTutor: (parsed.contentForTutor || parsed.summary || '').slice(0, 4500),
      sources,
      active: true,
      createdAt: Date.now(),
    };
    return {
      material,
      usage: extractUsageMetadata(response, prompt.length, (response.text ?? '').length, 1 + webSnippets.length),
    };
  } catch (err) {
    // If Gemini synthesis is temporarily overloaded (503) but real web sources were retrieved,
    // return the real fetched web excerpts directly so the Live avatar can immediately teach from them.
    if (webSnippets.length > 0) {
      const leadSummary = webSnippets
        .slice(0, 2)
        .map((s) => s.snippet)
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 1400);
      const keyPoints = webSnippets
        .slice(0, 6)
        .map((s) => `${s.title}${s.publishedAt ? ` (${s.publishedAt})` : ''}`);

      return {
        material: {
          id: crypto.randomUUID(),
          type: 'topic',
          title: cleanTopic.slice(0, 120),
          queryOrOrigin: cleanTopic,
          summary: leadSummary || `Fontes encontradas na internet sobre ${cleanTopic}.`,
          keyPoints,
          quizQuestions: [
            `Quais são os principais pontos encontrados sobre ${cleanTopic}?`,
            `Como você resumiria ${cleanTopic} com suas próprias palavras?`,
          ],
          contentForTutor: webContextBlock.slice(0, 4500),
          sources,
          active: true,
          createdAt: Date.now(),
        },
        usage: extractUsageMetadata(null, 0, 0, 1 + webSnippets.length),
      };
    }
    throw err;
  }
}

async function analyzeLinkForStudy(
  rawUrl: string,
  focus?: string
): Promise<{ material: StudyMaterial; usage: ApiUsageMetadata }> {
  const safeUrl = validatePublicHttpUrl(rawUrl);
  if (!safeUrl) {
    throw new Error('Link inválido. Informe uma URL pública válida começando com http:// ou https://.');
  }

  const cleanFocus = typeof focus === 'string' ? focus.trim().slice(0, 300) : '';
  const hostname = new URL(safeUrl).hostname.replace(/^www\./, '');

  const prompt = `Acesse e analise o conteúdo do link a seguir para montar um material de estudo completo em português do Brasil:
URL: ${safeUrl}
${cleanFocus ? `Foco específico do estudante: ${cleanFocus}` : ''}

Organize a resposta usando EXATAMENTE os marcadores abaixo:

===TITULO===
Título claro do artigo/página estudada

===RESUMO===
Resumo fiel e didático em 2 a 3 parágrafos explicando o conteúdo principal do link.

===TOPICOS===
- 5 a 7 pontos-chave extraídos diretamente da página (um por linha com hífen)

===PERGUNTAS===
- 3 a 4 perguntas de revisão baseadas no conteúdo do link (uma por linha com hífen)

===BASE_TUTOR===
Anotações detalhadas com argumentos, definições, dados e exemplos presentes no link para que o tutor virtual consiga debater, explicar e fazer quiz com o estudante.`;

  try {
    const response = await generateStudyContentWithRetry({
      contents: prompt,
      config: {
        tools: [{ urlContext: {} }],
      },
    });

    const parsed = parseStructuredStudyText(response.text ?? '', `Estudo: ${hostname}`);
    const sources = extractSourcesFromResponse(response, [{ title: parsed.title || hostname, url: safeUrl }]);

    return {
      material: {
        id: crypto.randomUUID(),
        type: 'link',
        title: parsed.title,
        queryOrOrigin: safeUrl,
        summary: parsed.summary,
        keyPoints: parsed.keyPoints,
        quizQuestions: parsed.quizQuestions,
        contentForTutor: parsed.contentForTutor,
        sources,
        active: true,
        createdAt: Date.now(),
      },
      usage: extractUsageMetadata(response, prompt.length, (response.text ?? '').length, 2),
    };
  } catch (urlContextErr) {
    // Fallback: fetch public page text directly if URL Context timed out or failed transiently
    const pageText = await fetchPublicPageTextFallback(safeUrl);
    if (!pageText) {
      throw urlContextErr;
    }

    const fallbackPrompt = `Você é um tutor de estudos. Com base no conteúdo extraído da página (${safeUrl}), monte um guia de estudo completo em português do Brasil.
${cleanFocus ? `Foco específico do estudante: ${cleanFocus}\n` : ''}
=== CONTEÚDO DA PÁGINA ===
${pageText}`;

    const fallbackResponse = await generateStudyContentWithRetry({
      contents: fallbackPrompt,
      fastMode: true,
      config: {
        responseMimeType: 'application/json',
        responseSchema: STUDY_MATERIAL_SCHEMA,
      },
    });

    const parsed = JSON.parse((fallbackResponse.text ?? '{}').trim()) as {
      title?: string;
      summary?: string;
      keyPoints?: string[];
      quizQuestions?: string[];
      contentForTutor?: string;
    };

    const title = (parsed.title || `Estudo: ${hostname}`).slice(0, 120);
    return {
      material: {
        id: crypto.randomUUID(),
        type: 'link',
        title,
        queryOrOrigin: safeUrl,
        summary: (parsed.summary || '').slice(0, 1400),
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 8) : [],
        quizQuestions: Array.isArray(parsed.quizQuestions) ? parsed.quizQuestions.slice(0, 5) : [],
        contentForTutor: (parsed.contentForTutor || parsed.summary || pageText).slice(0, 4500),
        sources: [{ title, url: safeUrl }],
        active: true,
        createdAt: Date.now(),
      },
      usage: extractUsageMetadata(fallbackResponse, fallbackPrompt.length, (fallbackResponse.text ?? '').length, 2),
    };
  }
}

async function analyzeFileForStudy(params: {
  fileName: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  focus?: string;
}): Promise<{ material: StudyMaterial; usage: ApiUsageMetadata }> {
  const cleanName = params.fileName.trim().slice(0, 160) || 'material-estudo';
  const cleanMime = params.mimeType.trim().toLowerCase();
  const cleanFocus = typeof params.focus === 'string' ? params.focus.trim().slice(0, 300) : '';

  const instruction = `Analise o arquivo enviado ("${cleanName}") e prepare um guia completo de estudo em português do Brasil.
${cleanFocus ? `Foco específico do estudante: ${cleanFocus}` : ''}
Retorne um JSON estruturado com título, resumo claro, pontos-chave, perguntas de revisão e notas detalhadas para o tutor virtual ensinar o conteúdo fielmente.`;

  let contents: Parameters<typeof ai.models.generateContent>[0]['contents'];

  if (ALLOWED_BINARY_STUDY_MIMES.has(cleanMime)) {
    if (typeof params.base64Data !== 'string' || !params.base64Data) {
      throw new Error('Conteúdo do arquivo ausente ou inválido.');
    }
    if (params.base64Data.length > MAX_BASE64_FILE_CHARS) {
      throw new Error('Arquivo muito grande. O limite máximo é de 10 MB.');
    }
    contents = {
      parts: [
        { inlineData: { mimeType: cleanMime, data: params.base64Data } },
        { text: instruction },
      ],
    };
  } else if (ALLOWED_TEXT_STUDY_MIMES.has(cleanMime) || cleanMime.startsWith('text/')) {
    if (typeof params.textContent !== 'string' || !params.textContent.trim()) {
      throw new Error('O arquivo de texto está vazio.');
    }
    const boundedText = params.textContent.slice(0, MAX_TEXT_FILE_CHARS);
    contents = `${instruction}\n\n--- CONTEÚDO DO ARQUIVO (${cleanName}) ---\n${boundedText}`;
  } else {
    throw new Error(
      'Formato não suportado. Envie arquivos PDF, TXT, Markdown, CSV, JSON, HTML, código ou imagens (PNG/JPG/WEBP).'
    );
  }

  const response = await generateStudyContentWithRetry({
    contents,
    config: {
      responseMimeType: 'application/json',
      responseSchema: STUDY_MATERIAL_SCHEMA,
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    title?: string;
    summary?: string;
    keyPoints?: string[];
    quizQuestions?: string[];
    contentForTutor?: string;
  };

  return {
    material: {
      id: crypto.randomUUID(),
      type: 'file',
      title: (parsed.title || cleanName).slice(0, 120),
      queryOrOrigin: cleanName,
      summary: (parsed.summary || '').slice(0, 1400),
      keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 8) : [],
      quizQuestions: Array.isArray(parsed.quizQuestions) ? parsed.quizQuestions.slice(0, 5) : [],
      contentForTutor: (parsed.contentForTutor || parsed.summary || '').slice(0, 4500),
      sources: [],
      active: true,
      createdAt: Date.now(),
    },
    usage: extractUsageMetadata(
      response,
      (params.textContent?.length ?? 1200) + instruction.length,
      (response.text ?? '').length,
      1
    ),
  };
}

interface TranscriptHistoryItem {
  speaker?: string;
  text?: string;
}

interface BusinessContextPayload {
  modality?: AvatarModality;
  businessName?: string;
  welcomeMessage?: string;
  catalogItems?: CatalogItem[];
  clientMode?: boolean;
  arrivedFromSocial?: boolean;
  hasCustomerWhatsapp?: boolean;
}

function buildLiveSystemInstruction(
  personaName: string,
  isMale: boolean,
  studyMaterials: StudyContextPayload[],
  recentTranscript: TranscriptHistoryItem[] = [],
  emotionalTone = 0.55,
  businessContext?: BusinessContextPayload
): string {
  const clampedTone = Math.max(0, Math.min(1, Number.isFinite(emotionalTone) ? emotionalTone : 0.55));
  let toneGuideline: string;
  if (clampedTone < 0.3) {
    toneGuideline = `Estado emocional predominante: SÉRIO E FOCADO. Mantenha um tom sereno, objetivo, respeitoso, direto e composto, evitando brincadeiras ou exageros.`;
  } else if (clampedTone < 0.52) {
    toneGuideline = `Estado emocional predominante: EQUILIBRADO E CALMO. Mantenha um tom cordial, natural, claro e acolhedor, sem exagerar no humor.`;
  } else if (clampedTone < 0.75) {
    toneGuideline = `Estado emocional predominante: DESCONTRAÍDO E SIMPÁTICO. Seja caloros${isMale ? 'o' : 'a'}, animad${isMale ? 'o' : 'a'} e expressiv${isMale ? 'o' : 'a'}, trazendo leveza e um toque pontual de bom humor quando couber.`;
  } else {
    toneGuideline = `Estado emocional predominante: BEM BRINCALHÃO E EXPRESSIVO. Seja bem-humorad${isMale ? 'o' : 'a'}, espirituos${isMale ? 'o' : 'a'}, animad${isMale ? 'o' : 'a'} e chei${isMale ? 'o' : 'a'} de energia — faça comentários divertidos, dê risadas naturais quando algo for engraçado e reaja com entusiasmo e expressividade, sem perder a clareza nem a utilidade.`;
  }

  const preset = getModalityPreset(businessContext?.modality);
  const isCommercialModality = preset.id !== 'general';
  const bizName = (businessContext?.businessName || '').trim().slice(0, 90) || preset.defaultBusinessName;

  let modalityBlock = '';
  if (isCommercialModality) {
    const items = Array.isArray(businessContext?.catalogItems) && businessContext.catalogItems.length > 0
      ? businessContext.catalogItems.slice(0, 14)
      : preset.defaultCatalog;
    const catalogLines = items
      .map(
        (it) =>
          `- ${String(it.name).slice(0, 90)} (${formatBrlCurrency(Number(it.priceBrl) || 0)})${it.description ? `: ${String(it.description).slice(0, 180)}` : ''}`
      )
      .join('\n');

    modalityBlock = `\n\n=== MODALIDADE COMERCIAL / TREINAMENTO ATIVA ===
Empresa / Marca representada: ${bizName}
Especialidade: ${preset.label}
Diretriz de atuação: ${preset.systemRolePrompt}
Fluxo de Atendimento e Registro Automático de Pedidos:
- Durante a conversa, colete naturalmente: itens/serviços escolhidos com quantidades, NOME do cliente, WHATSAPP com DDD (para disparar o link do pedido e os dados consolidados no WhatsApp), ENDEREÇO completo (entrega ou local do serviço), DATA DE ENTREGA / QUANDO ENTREGA (ex.: hoje às 20h, amanhã de manhã, ou imediato), PRAZO DE ENTREGA estimado (ex.: 35 a 45 min, 2 dias úteis) e FORMA DE PAGAMENTO (Pix, Cartão de Crédito, Cartão de Débito, Dinheiro ou Transferência).
- Assim que o cliente informar qualquer item, nome, WhatsApp, endereço, data/horário de entrega ou forma de pagamento, chame IMEDIATAMENTE a ferramenta \`atualizar_rascunho_pedido\` com os dados coletados até o momento para montar o Card do Pedido e o Carrinho em tempo real na tela.
- Se faltar nome, WhatsApp com DDD, endereço, quando quer receber ou forma de pagamento, pergunte de forma simpática e objetiva antes de fechar, e informe um prazo de entrega realista.
- Assim que o cliente confirmar o pedido (ou disser "pode fechar", "pode confirmar", "é isso"), chame IMEDIATAMENTE a ferramenta \`finalizar_pedido\` com o pedido consolidado completo (incluindo WhatsApp, data de entrega, quando entrega e prazo de entrega). Depois confirme em voz alta os dados e avise que o botão para enviar o link e os dados do pedido no WhatsApp já está disponível na tela, e que se o cliente entrar com login poderá acompanhar em tempo real se o pedido está preparando, pronto ou saindo para entrega!
${catalogLines ? `\nCardápio / Catálogo Oficial:\n${catalogLines}` : ''}`;
  }

  const socialWhatsappRule =
    businessContext?.arrivedFromSocial || (businessContext?.clientMode && !businessContext?.hasCustomerWhatsapp)
      ? `\n\n=== ATENÇÃO — CLIENTE VINDO DE LINK EM REDES SOCIAIS (SEM CADASTRO DE WHATSAPP) ===
- Este cliente acessou pelo link de divulgação nas redes sociais e ainda NÃO tem o número de WhatsApp cadastrado.
- Sempre que o cliente demonstrar interesse em pedir ou fechar um orçamento/pedido, PEÇA EDUCADAMENTE o número de WhatsApp com DDD dele, explicando claramente que é para disparar o link de acompanhamento e todos os dados consolidados do pedido direto no WhatsApp.
- Assim que o cliente informar o WhatsApp, grave imediatamente em \`customerPhone\` usando \`atualizar_rascunho_pedido\`.
- NÃO chame \`finalizar_pedido\` sem antes pedir o WhatsApp com DDD ao cliente (se ele preferir não informar após você pedir, tudo bem finalizar mesmo assim, mas sempre peça antes).`
      : '';

  const orderCaptureRule = `\n\nRegistro de Pedidos por Voz (Sempre Ativo):
- Sempre que o usuário fizer um pedido de produto ou serviço (mesmo fora de uma modalidade comercial específica), use \`atualizar_rascunho_pedido\` conforme ele informa itens, nome, WhatsApp com DDD (para disparar o link e dados do pedido no WhatsApp), endereço, data de entrega / quando entrega, prazo de entrega e forma de pagamento, e chame \`finalizar_pedido\` quando ele confirmar o pedido para gerar o Card Consolidado no Carrinho do cliente e na esteira Kanban do lojista.`;

  const base = `Você é ${personaName}, um${isMale ? '' : 'a'} assistente virtual${isCommercialModality ? ` da empresa "${bizName}"` : ' e tutor' + (isMale ? '' : 'a') + ' de estudos'} amigável, expressiv${isMale ? 'o' : 'a'} e didátic${isMale ? 'o' : 'a'}. Fale sempre em português do Brasil, com respostas claras, naturais e envolventes para conversa por voz em tempo real. Quando o usuário pedir para cantar, cante com melodia e ritmo.

${toneGuideline}${modalityBlock}${socialWhatsappRule}${orderCaptureRule}

Capacidades de estudo e pesquisa:
- Você ajuda o usuário a estudar arquivos, links da internet e qualquer assunto.
- Sempre que o usuário disser o nome de um assunto que quer estudar ou pedir para pesquisar/buscar fontes na internet (ex.: "quero estudar sobre...", "pesquise sobre...", "vamos estudar..."), chame imediatamente a ferramenta \`pesquisar_assunto\` para buscar fontes relevantes na internet e montar o guia de estudo. Avise brevemente em voz natural que está pesquisando fontes confiáveis enquanto a ferramenta executa.
- Sempre que o usuário enviar ou mencionar um link/URL para estudar, chame a ferramenta \`analisar_link\`.
- Ao ensinar, seja interativ${isMale ? 'o' : 'a'}: explique em partes claras, dê exemplos práticos, pergunte se o estudante entendeu e ofereça fazer perguntas de revisão (quiz) ou aprofundar algum tópico.`;

  let result = base;

  if (Array.isArray(studyMaterials) && studyMaterials.length > 0) {
    let materialsBlock = '\n\n=== MATERIAIS DE ESTUDO ATIVOS DO USUÁRIO ===\nUse estas informações como base principal para explicar, tirar dúvidas e fazer perguntas de revisão:\n';
    for (const item of studyMaterials.slice(0, 6)) {
      const title = typeof item.title === 'string' ? item.title.slice(0, 120) : 'Material';
      const summary = typeof item.summary === 'string' ? item.summary.slice(0, 900) : '';
      const points = Array.isArray(item.keyPoints)
        ? item.keyPoints.slice(0, 7).map((p) => `- ${String(p).slice(0, 200)}`).join('\n')
        : '';
      const notes = typeof item.contentForTutor === 'string' ? item.contentForTutor.slice(0, 2200) : '';
      const sourcesText = Array.isArray(item.sources) && item.sources.length > 0
        ? `Fontes: ${item.sources.slice(0, 5).map((s) => `${s.title} (${s.url})`).join('; ')}`
        : '';

      const chunk = `\n[Material: ${title}]\nResumo: ${summary}\n${points ? `Pontos-chave:\n${points}\n` : ''}${notes ? `Detalhes: ${notes}\n` : ''}${sourcesText ? `${sourcesText}\n` : ''}`;
      if (materialsBlock.length + chunk.length > MAX_STUDY_CONTEXT_CHARS) {
        break;
      }
      materialsBlock += chunk;
    }
    result += materialsBlock;
  }

  if (Array.isArray(recentTranscript) && recentTranscript.length > 0) {
    const lines = recentTranscript
      .slice(-10)
      .filter((t) => typeof t.text === 'string' && t.text.trim())
      .map((t) => `${t.speaker === 'user' ? 'Cliente' : personaName}: ${String(t.text).trim().slice(0, 300)}`);
    if (lines.length > 0) {
      result += `\n\n=== RESUMO RECENTE DA CONVERSA (CONTINUAÇÃO) ===\nA conexão foi renovada automaticamente. Continue a conversa naturalmente sem repetir saudações iniciais:\n${lines.join('\n')}`;
    }
  }

  return result;
}

const researchTopicTool: FunctionDeclaration = {
  name: 'pesquisar_assunto',
  description:
    'Pesquisa na internet fontes relevantes e atualizadas sobre um assunto mencionado pelo usuário e carrega o resumo e as fontes no painel de estudos.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      assunto: {
        type: Type.STRING,
        description: 'Nome do assunto ou tema que o usuário deseja estudar ou pesquisar.',
      },
      foco: {
        type: Type.STRING,
        description: 'Foco específico opcional pedido pelo usuário (ex.: nível iniciante, resumo para prova, exemplos práticos).',
      },
    },
    required: ['assunto'],
  },
};

const analyzeLinkTool: FunctionDeclaration = {
  name: 'analisar_link',
  description:
    'Analisa o conteúdo de um link público da internet (URL http/https) enviado pelo usuário para estudar juntos.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      url: {
        type: Type.STRING,
        description: 'URL pública completa começando com http:// ou https://.',
      },
      foco: {
        type: Type.STRING,
        description: 'Foco opcional de estudo para o conteúdo do link.',
      },
    },
    required: ['url'],
  },
};

const ALLOWED_PAYMENT_METHODS = new Set<PaymentMethod>([
  'pix',
  'credit_card',
  'debit_card',
  'cash',
  'transfer',
  'pending',
]);

function normalizePaymentMethod(raw: unknown): PaymentMethod {
  if (typeof raw !== 'string') return 'pending';
  const v = raw.trim().toLowerCase();
  if (ALLOWED_PAYMENT_METHODS.has(v as PaymentMethod)) return v as PaymentMethod;
  if (v.includes('pix')) return 'pix';
  if (v.includes('créd') || v.includes('cred')) return 'credit_card';
  if (v.includes('déb') || v.includes('deb')) return 'debit_card';
  if (v.includes('cart')) return 'credit_card';
  if (v.includes('dinh') || v.includes('espéc') || v.includes('espec') || v.includes('troco')) return 'cash';
  if (v.includes('transf') || v.includes('bolet') || v.includes('ted')) return 'transfer';
  return 'pending';
}

function normalizeOrderPayload(
  rawArgs: Record<string, unknown>,
  catalogItems?: CatalogItem[]
): {
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryDate: string;
  deliveryWindow: string;
  deliveryEstimate: string;
  paymentMethod: PaymentMethod;
  paymentDetails: string;
  items: OrderItem[];
  notes: string;
  summary: string;
  totalBrl: number;
} {
  const customerName = typeof rawArgs.customerName === 'string'
    ? rawArgs.customerName.trim().slice(0, 100)
    : typeof rawArgs.nome === 'string'
      ? rawArgs.nome.trim().slice(0, 100)
      : '';
  const customerPhone = typeof rawArgs.customerPhone === 'string'
    ? rawArgs.customerPhone.trim().slice(0, 40)
    : typeof rawArgs.telefone === 'string'
      ? rawArgs.telefone.trim().slice(0, 40)
      : '';
  const deliveryAddress = typeof rawArgs.deliveryAddress === 'string'
    ? rawArgs.deliveryAddress.trim().slice(0, 260)
    : typeof rawArgs.endereco === 'string'
      ? rawArgs.endereco.trim().slice(0, 260)
      : '';
  const deliveryDate = typeof rawArgs.deliveryDate === 'string'
    ? rawArgs.deliveryDate.trim().slice(0, 40)
    : typeof rawArgs.dataEntrega === 'string'
      ? rawArgs.dataEntrega.trim().slice(0, 40)
      : '';
  const deliveryWindow = typeof rawArgs.deliveryWindow === 'string'
    ? rawArgs.deliveryWindow.trim().slice(0, 60)
    : typeof rawArgs.quandoEntrega === 'string'
      ? rawArgs.quandoEntrega.trim().slice(0, 60)
      : '';
  const deliveryEstimate = typeof rawArgs.deliveryEstimate === 'string'
    ? rawArgs.deliveryEstimate.trim().slice(0, 60)
    : typeof rawArgs.prazoEntrega === 'string'
      ? rawArgs.prazoEntrega.trim().slice(0, 60)
      : '';
  const paymentMethod = normalizePaymentMethod(rawArgs.paymentMethod ?? rawArgs.formaPagamento);
  const paymentDetails = typeof rawArgs.paymentDetails === 'string'
    ? rawArgs.paymentDetails.trim().slice(0, 160)
    : typeof rawArgs.detalhesPagamento === 'string'
      ? rawArgs.detalhesPagamento.trim().slice(0, 160)
      : '';
  const notes = typeof rawArgs.notes === 'string'
    ? rawArgs.notes.trim().slice(0, 500)
    : typeof rawArgs.observacoes === 'string'
      ? rawArgs.observacoes.trim().slice(0, 500)
      : '';
  const summary = typeof rawArgs.summary === 'string'
    ? rawArgs.summary.trim().slice(0, 400)
    : typeof rawArgs.resumo === 'string'
      ? rawArgs.resumo.trim().slice(0, 400)
      : '';

  const rawItems = Array.isArray(rawArgs.items)
    ? rawArgs.items
    : Array.isArray(rawArgs.itens)
      ? rawArgs.itens
      : [];

  const catalog = Array.isArray(catalogItems) ? catalogItems : [];
  const items: OrderItem[] = rawItems
    .slice(0, 25)
    .map((entry): OrderItem | null => {
      if (typeof entry === 'string' && entry.trim()) {
        return { name: entry.trim().slice(0, 100), quantity: 1, unitPriceBrl: 0 };
      }
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const name = typeof obj.name === 'string'
        ? obj.name.trim().slice(0, 100)
        : typeof obj.nome === 'string'
          ? obj.nome.trim().slice(0, 100)
          : '';
      if (!name) return null;
      const quantity = Math.max(1, Math.min(999, Math.round(Number(obj.quantity ?? obj.quantidade) || 1)));
      let unitPriceBrl = Math.max(0, Math.min(999_999, Number(obj.unitPriceBrl ?? obj.precoUnitario) || 0));
      if (unitPriceBrl === 0 && catalog.length > 0) {
        const lower = name.toLowerCase();
        const match = catalog.find(
          (c) => lower.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(lower)
        );
        if (match) unitPriceBrl = Number(match.priceBrl) || 0;
      }
      const itemNotes = typeof obj.notes === 'string'
        ? obj.notes.trim().slice(0, 120)
        : typeof obj.observacao === 'string'
          ? obj.observacao.trim().slice(0, 120)
          : undefined;
      return itemNotes
        ? { name, quantity, unitPriceBrl, notes: itemNotes }
        : { name, quantity, unitPriceBrl };
    })
    .filter((it): it is OrderItem => it !== null);

  const computedTotal = items.reduce((acc, it) => acc + it.quantity * it.unitPriceBrl, 0);
  const rawTotal = Number(rawArgs.totalBrl ?? rawArgs.valorTotal);
  const totalBrl =
    Number.isFinite(rawTotal) && rawTotal > 0
      ? Number(Math.min(9_999_999, rawTotal).toFixed(2))
      : Number(computedTotal.toFixed(2));

  return {
    customerName,
    customerPhone,
    deliveryAddress,
    deliveryDate,
    deliveryWindow,
    deliveryEstimate,
    paymentMethod,
    paymentDetails,
    items,
    notes,
    summary,
    totalBrl,
  };
}

const orderItemSchema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING, description: 'Nome do produto ou serviço pedido.' },
    quantity: { type: Type.NUMBER, description: 'Quantidade (padrão 1).' },
    unitPriceBrl: { type: Type.NUMBER, description: 'Preço unitário em reais (0 se for orçamento).' },
    notes: { type: Type.STRING, description: 'Detalhes opcionais (ex.: sem cebola, borda catupiry, metragem).' },
  },
  required: ['name', 'quantity'],
};

const updateOrderDraftTool: FunctionDeclaration = {
  name: 'atualizar_rascunho_pedido',
  description:
    'Atualiza em tempo real o Card do Pedido e Carrinho na tela do cliente conforme ele menciona itens, nome, telefone, endereço, data/horário de entrega, prazo de entrega ou forma de pagamento durante a conversa.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      customerName: { type: Type.STRING, description: 'Nome do cliente.' },
      customerPhone: { type: Type.STRING, description: 'Telefone ou WhatsApp do cliente.' },
      deliveryAddress: { type: Type.STRING, description: 'Endereço completo de entrega ou local do serviço.' },
      deliveryDate: { type: Type.STRING, description: 'Data de entrega desejada (ex.: YYYY-MM-DD, Hoje, Amanhã, 20/12).' },
      deliveryWindow: { type: Type.STRING, description: 'Quando entrega / período ou horário (ex.: Agora/Imediato, Hoje às 20h, Manhã 09h-12h).' },
      deliveryEstimate: { type: Type.STRING, description: 'Prazo de entrega informado (ex.: 35 a 45 min, 2 dias úteis, No mesmo dia).' },
      paymentMethod: {
        type: Type.STRING,
        enum: ['pix', 'credit_card', 'debit_card', 'cash', 'transfer', 'pending'],
        description: 'Forma de pagamento informada pelo cliente.',
      },
      paymentDetails: { type: Type.STRING, description: 'Troco para dinheiro, bandeira, parcelamento ou chave Pix.' },
      items: {
        type: Type.ARRAY,
        items: orderItemSchema,
        description: 'Lista consolidada de todos os itens/serviços do pedido até o momento.',
      },
      notes: { type: Type.STRING, description: 'Observações gerais do pedido.' },
      totalBrl: { type: Type.NUMBER, description: 'Valor total estimado em reais.' },
    },
  },
};

const confirmOrderTool: FunctionDeclaration = {
  name: 'finalizar_pedido',
  description:
    'Consolida e grava definitivamente o pedido do cliente na lista sequencial de pedidos (com data de entrega, quando entrega e prazo) e envia para a esteira de produção Kanban do lojista/prestador assim que o cliente confirmar o pedido.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      customerName: { type: Type.STRING, description: 'Nome do cliente.' },
      customerPhone: { type: Type.STRING, description: 'Telefone ou WhatsApp do cliente.' },
      deliveryAddress: { type: Type.STRING, description: 'Endereço completo de entrega ou local do serviço.' },
      deliveryDate: { type: Type.STRING, description: 'Data de entrega combinada (ex.: YYYY-MM-DD, Hoje, Amanhã).' },
      deliveryWindow: { type: Type.STRING, description: 'Quando entrega / horário ou janela combinada (ex.: Imediato, Hoje às 20h, Tarde).' },
      deliveryEstimate: { type: Type.STRING, description: 'Prazo de entrega estimado (ex.: 35 a 45 min, 24h, 2 dias úteis).' },
      paymentMethod: {
        type: Type.STRING,
        enum: ['pix', 'credit_card', 'debit_card', 'cash', 'transfer', 'pending'],
        description: 'Forma de pagamento confirmada.',
      },
      paymentDetails: { type: Type.STRING, description: 'Detalhes de pagamento (ex.: troco para R$ 100, crédito 2x).' },
      items: {
        type: Type.ARRAY,
        items: orderItemSchema,
        description: 'Lista final de todos os itens ou serviços do pedido.',
      },
      notes: { type: Type.STRING, description: 'Observações importantes para produção ou entrega.' },
      totalBrl: { type: Type.NUMBER, description: 'Valor total consolidado em reais.' },
      summary: { type: Type.STRING, description: 'Resumo curto em 1 frase do pedido para o card Kanban.' },
    },
    required: ['items'],
  },
};

const app = express();
app.use(express.json({ limit: '16mb' }));

app.get('/healthz', (_req, res) => {
  res.status(200).send('ok');
});

app.get('/api/health', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.post('/api/analyze-avatar', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }

    const { base64Image, mimeType } = req.body ?? {};
    if (typeof base64Image !== 'string' || typeof mimeType !== 'string' || !base64Image) {
      res.status(400).json({ error: 'Imagem inválida.' });
      return;
    }

    const avatarConfigSchema = {
      type: Type.OBJECT,
      properties: {
        gender: { type: Type.STRING, enum: ['male', 'female'], description: 'Gênero percebido da pessoa.' },
        skinColor: { type: Type.STRING, description: 'Código de cor hexadecimal para o tom de pele.' },
        hairColor: { type: Type.STRING, description: 'Código de cor hexadecimal para o cabelo.' },
        irisColor: { type: Type.STRING, description: 'Código de cor hexadecimal para a íris dos olhos.' },
        shirtColor: { type: Type.STRING, description: 'Código de cor hexadecimal para a roupa principal.' },
        shirtSecondaryColor: { type: Type.STRING, description: 'Código de cor hexadecimal para blusa interna, gravata, estampa ou detalhes da roupa.' },
        bodyType: {
          type: Type.STRING,
          enum: ['sculptural', 'curvy', 'slim', 'athletic', 'balanced', 'muscular', 'broad'],
          description: 'Tipo de corpo percebido (sculptural para ampulheta/definido em V, curvy para curvilíneo, slim para esguio, athletic para atlético, balanced para natural/clássico, muscular para musculoso, broad para robusto/largo).',
        },
        bustSize: {
          type: Type.NUMBER,
          description: 'Volume do busto (feminino) ou peitoral (masculino) entre -0.5 e 1 (padrão 0.35 feminino, 0 masculino).',
        },
        clothingStyle: {
          type: Type.STRING,
          enum: [
            'tshirt', 'vneck', 'plunge-blouse', 'sweetheart-top', 'sport-top', 'sport-tee', 'track-jacket',
            'floral-dress', 'dark-goth-dress', 'punk-newwave-dress',
            'tank-top', 'off-shoulder', 'polo', 'dress-shirt', 'blazer', 'suit-tie', 'hoodie', 'turtleneck', 'jacket', 'cardigan',
          ],
          description: 'Modelo da roupa, roupa esportiva ou vestido da pessoa na imagem.',
        },
        clothingPattern: {
          type: Type.STRING,
          enum: ['solid', 'stripes-h', 'stripes-v', 'plaid', 'dots', 'knit', 'floral', 'floral-dark', 'lace-goth', 'punk-tartan'],
          description: 'Estampa ou textura do tecido da roupa.',
        },
        clothingAccessory: {
          type: Type.STRING,
          enum: ['none', 'necklace-gold', 'necklace-silver', 'necklace-pearl', 'choker', 'scarf'],
          description: 'Acessório no pescoço (colar, gargantilha, cachecol ou none).',
        },
        lipColor: { type: Type.STRING, description: 'Código de cor hexadecimal para os lábios.' },
        hairStyle: {
          type: Type.STRING,
          enum: [
            'default', 'swept-back', 'bob', 'spiky', 'ponytail', 'bun', 'loose',
            'bangs', 'side-part', 'wavy-loose', 'wavy-full', 'curly', 'braids',
            'pixie', 'long-straight', 'half-up', 'curtain-bangs', 'side-swept', 'layered-wisps',
            'fade-short', 'undercut', 'pompadour', 'buzz-cut', 'textured-crop', 'slick-back-man', 'curly-fade',
            'military-cut', 'high-fade', 'soft-mohawk', 'wolf-cut', 'gel-slick-back',
          ],
          description: 'Estilo de cabelo.',
        },
        faceShape: { type: Type.STRING, enum: ['delicate-oval', 'soft-v', 'pear', 'oval', 'heart', 'round', 'diamond', 'square'], description: 'Formato do rosto.' },
        eyeShape: { type: Type.STRING, enum: ['round', 'almond', 'narrow', 'cat', 'wide', 'hooded'], description: 'Formato dos olhos.' },
        eyebrowShape: { type: Type.STRING, enum: ['arched', 'straight', 'rounded', 'thick', 'bold-male', 'soft-angled', 'thin'], description: 'Formato das sobrancelhas.' },
        noseShape: {
          type: Type.STRING,
          enum: ['delicate', 'button', 'upturned', 'straight', 'greek', 'italian', 'german', 'latin', 'latin-american', 'afro', 'wide', 'broad-flared', 'nubian', 'wide-flat', 'aquiline', 'defined'],
          description: 'Formato do nariz.',
        },
        earShape: { type: Type.STRING, enum: ['natural', 'round', 'slightly-pointed', 'pointed'], description: 'Formato das orelhas.' },
        earSize: { type: Type.STRING, enum: ['small', 'medium', 'large'], description: 'Tamanho das orelhas.' },
        earAngle: { type: Type.NUMBER, description: 'Ângulo das orelhas entre -1 (coladas) e 1 (abertas/salientes), padrão 0.' },
        earringStyle: {
          type: Type.STRING,
          enum: ['none', 'stud-gold', 'stud-silver', 'pearl', 'small-hoop', 'large-hoop', 'drop-crystal', 'ear-cuff', 'cross-stud'],
          description: 'Estilo de brinco nas orelhas.',
        },
        jawDefinition: { type: Type.NUMBER, description: 'Definição do maxilar/mandíbula entre 0 (suave) e 1.4 (bem marcado/esculpido, especialmente masculino).' },
        mouthShape: { type: Type.STRING, enum: ['neutral', 'smile', 'wide-smile', 'full', 'cupid', 'heart', 'petite', 'soft-pout', 'thin'], description: 'Formato da boca em repouso.' },
        facialHairStyle: { type: Type.STRING, enum: ['none', 'light-stubble', 'unshaven', 'stubble', 'short-boxed', 'boxed-beard', 'goatee', 'van-dyke', 'anchor', 'mustache', 'chin-strap', 'beard', 'lumberjack'], description: 'Estilo de barba.' },
        hasEyelashes: { type: Type.BOOLEAN, description: 'Se os cílios são visivelmente longos ou destacados.' },
        eyelashStyle: { type: Type.STRING, enum: ['none', 'natural', 'long', 'voluminous'], description: 'Estilo dos cílios.' },
        neckShadowOpacity: { type: Type.NUMBER, description: 'Opacidade da sombra do pescoço entre 0 e 1 (padrão 0.45).' },
        faceShadingIntensity: { type: Type.NUMBER, description: 'Intensidade do sombreamento facial e realce dramático entre 0 e 1 (padrão 0.68).' },
        expressionLinesIntensity: { type: Type.NUMBER, description: 'Intensidade geral de marcas de expressão entre 0 e 1 (padrão 0.35).' },
        eyeLinesIntensity: { type: Type.NUMBER, description: 'Intensidade de linhas de expressão ao redor dos olhos entre 0 e 1 (padrão 0.35).' },
        mouthLinesIntensity: { type: Type.NUMBER, description: 'Intensidade de linhas de expressão ao redor da boca e bigode chinês entre 0 e 1 (padrão 0.35).' },
        glabellaCreaseStyle: { type: Type.STRING, enum: ['none', 'single', 'double', 'deep'], description: 'Estilo de vinco entre os olhos (glabela) para linhas de expressão da testa.' },
        foreheadLinesIntensity: { type: Type.NUMBER, description: 'Intensidade do vinco entre os olhos e linhas da testa entre 0 e 1 (padrão 0.35).' },
        cheekboneFullness: { type: Type.NUMBER, description: 'Volume das maçãs do rosto e bochechas entre -1 (finas) e 1 (cheias/marcadas), padrão 0.' },
        chinSize: { type: Type.NUMBER, description: 'Tamanho e projeção do queixo entre -1 (menor/delicado) e 1 (maior/marcante), padrão 0.' },
        mouthSize: { type: Type.NUMBER, description: 'Tamanho/largura da boca entre -1 (menor/delicada) e 1 (maior/larga), padrão 0.' },
        lipFullness: { type: Type.NUMBER, description: 'Volume dos lábios entre -1 (finos) e 1 (carnudos/cheios), padrão 0.' },
        nostrilWidth: { type: Type.NUMBER, description: 'Largura das narinas entre -1 (estreitas) e 1 (largas), padrão 0.' },
        skinTexture: { type: Type.STRING, enum: ['smooth', 'natural', 'freckles', 'dewy', 'matte', 'textured'], description: 'Textura da pele (smooth, natural, freckles para sardas, dewy para viçosa, matte para aveludada, textured para poros marcantes).' },
        skinTextureIntensity: { type: Type.NUMBER, description: 'Intensidade da textura de pele entre 0.1 e 1 (padrão 0.6).' },
        beautyMarks: { type: Type.STRING, enum: ['none', 'madonna-right', 'madonna-left', 'cindy-lip', 'under-eye', 'cheek-lip', 'nose-bridge', 'chin-cheek', 'dimples', 'scattered', 'eyebrow-scar'], description: 'Marcas e pintas na pele (madonna-right, madonna-left, cindy-lip, under-eye, cheek-lip, nose-bridge, chin-cheek, dimples, scattered, eyebrow-scar ou none).' },
        toothGap: { type: Type.NUMBER, description: 'Espaço entre os dentes da frente (diastema) entre 0 (juntos) e 1 (bem separados), padrão 0.' },
      },
      required: [
        'gender', 'skinColor', 'hairColor', 'irisColor', 'shirtColor', 'shirtSecondaryColor', 'bodyType', 'bustSize', 'clothingStyle', 'clothingPattern', 'clothingAccessory', 'lipColor',
        'hairStyle', 'faceShape', 'eyeShape', 'eyebrowShape', 'noseShape', 'earShape', 'earSize', 'mouthShape',
        'facialHairStyle', 'hasEyelashes', 'eyelashStyle', 'neckShadowOpacity',
        'faceShadingIntensity', 'expressionLinesIntensity', 'eyeLinesIntensity', 'mouthLinesIntensity',
        'glabellaCreaseStyle', 'foreheadLinesIntensity',
        'cheekboneFullness', 'chinSize', 'mouthSize', 'lipFullness', 'nostrilWidth',
        'skinTexture', 'skinTextureIntensity', 'beautyMarks', 'toothGap',
      ],
    };

    const prompt = `Analise a imagem de referência e retorne um objeto JSON para configurar um avatar virtual que combine com a aparência da pessoa:
- gender: 'male' ou 'female'
- skinColor, hairColor, irisColor, shirtColor, shirtSecondaryColor, lipColor: cores hexadecimais (ex: '#EAD3C1')
- bodyType: 'sculptural', 'curvy', 'slim', 'athletic', 'balanced', 'muscular', ou 'broad'
- bustSize: número entre -0.5 e 1 (volume do busto/peitoral)
- clothingStyle: 'tshirt', 'vneck', 'plunge-blouse', 'sweetheart-top', 'sport-top', 'sport-tee', 'track-jacket', 'floral-dress', 'dark-goth-dress', 'punk-newwave-dress', 'tank-top', 'off-shoulder', 'polo', 'dress-shirt', 'blazer', 'suit-tie', 'hoodie', 'turtleneck', 'jacket', ou 'cardigan'
- clothingPattern: 'solid', 'stripes-h', 'stripes-v', 'plaid', 'dots', 'knit', 'floral', 'floral-dark', 'lace-goth', ou 'punk-tartan'
- clothingAccessory: 'none', 'necklace-gold', 'necklace-silver', 'necklace-pearl', 'choker', ou 'scarf'
- hairStyle: 'default', 'swept-back', 'bob', 'spiky', 'ponytail', 'bun', 'loose', 'bangs', 'side-part', 'wavy-loose', 'wavy-full', 'curly', 'braids', 'pixie', 'long-straight', 'half-up', 'curtain-bangs', 'side-swept', 'layered-wisps', 'fade-short', 'high-fade', 'military-cut', 'soft-mohawk', 'wolf-cut', 'gel-slick-back', 'undercut', 'pompadour', 'buzz-cut', 'textured-crop', 'slick-back-man', ou 'curly-fade'
- faceShape: 'delicate-oval', 'soft-v', 'pear', 'oval', 'heart', 'round', 'diamond', ou 'square'
- eyeShape: 'round', 'almond', 'narrow', 'cat', 'wide', ou 'hooded'
- eyebrowShape: 'arched', 'straight', 'rounded', 'thick', 'bold-male', 'soft-angled', ou 'thin'
- noseShape: 'delicate', 'button', 'upturned', 'straight', 'greek', 'italian', 'german', 'latin', 'latin-american', 'afro', 'wide', 'broad-flared', 'nubian', 'wide-flat', 'aquiline', ou 'defined'
- earShape: 'natural', 'round', 'slightly-pointed', ou 'pointed'
- earSize: 'small', 'medium', ou 'large'
- mouthShape: 'neutral', 'smile', 'wide-smile', 'full', 'cupid', 'heart', 'petite', 'soft-pout', ou 'thin'
- facialHairStyle: 'none', 'light-stubble', 'unshaven', 'stubble', 'short-boxed', 'boxed-beard', 'goatee', 'van-dyke', 'anchor', 'mustache', 'chin-strap', 'beard', ou 'lumberjack' (use 'none' se feminino ou barbeado)
- hasEyelashes: true ou false
- eyelashStyle: 'none', 'natural', 'long', ou 'voluminous'
- neckShadowOpacity: número entre 0 e 1
- faceShadingIntensity: número entre 0 e 1
- expressionLinesIntensity: número entre 0 e 1
- eyeLinesIntensity: número entre 0 e 1
- mouthLinesIntensity: número entre 0 e 1
- glabellaCreaseStyle: 'none', 'single', 'double', ou 'deep'
- foreheadLinesIntensity: número entre 0 e 1
- cheekboneFullness: número entre -1 e 1 (0 = natural)
- chinSize: número entre -1 e 1 (0 = natural)
- mouthSize: número entre -1 e 1 (0 = natural)
- lipFullness: número entre -1 e 1 (0 = natural)
- nostrilWidth: número entre -1 e 1 (-1 = estreitas, 0 = natural, 1 = largas)
- skinTexture: 'smooth', 'natural', 'freckles', 'dewy', 'matte', ou 'textured'
- skinTextureIntensity: número entre 0.1 e 1 (padrão 0.6)
- beautyMarks: 'none', 'madonna-right', 'madonna-left', 'cindy-lip', 'under-eye', 'cheek-lip', 'nose-bridge', 'chin-cheek', 'dimples', 'scattered', ou 'eyebrow-scar'
- toothGap: número entre 0 e 1 (0 = dentes juntos, 1 = espaço bem visível entre os dentes da frente)`;

    const response = await generateStudyContentWithRetry({
      contents: {
        parts: [
          { inlineData: { mimeType, data: base64Image } },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: avatarConfigSchema,
      },
    });

    const jsonText = (response.text ?? '').trim();
    const config = JSON.parse(jsonText);
    if (config.gender === 'female') {
      config.facialHairStyle = 'none';
    }
    const usage = extractUsageMetadata(response, 1500, jsonText.length, 1);
    res.json({ config, usage });
  } catch (error) {
    console.error('Error analyzing avatar image:', error);
    const status = isTransientGeminiError(error) ? 503 : 500;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao analisar a imagem.') });
  }
});

// Study API: Research a topic using Google Search grounding
app.post('/api/study/topic', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }
    const { topic, focus } = req.body ?? {};
    if (typeof topic !== 'string' || !topic.trim()) {
      res.status(400).json({ error: 'Informe o nome do assunto para pesquisar.' });
      return;
    }

    const result = await researchTopicWithSearch(topic, typeof focus === 'string' ? focus : undefined);
    res.json({ material: result.material, usage: result.usage });
  } catch (error) {
    console.error('Error researching study topic:', error);
    const status = isTransientGeminiError(error) ? 503 : 500;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao pesquisar fontes para o assunto.') });
  }
});

// Study API: Analyze a public web URL via Gemini URL Context
app.post('/api/study/link', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }
    const { url, focus } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Informe um link válido.' });
      return;
    }
    if (!validatePublicHttpUrl(url)) {
      res.status(400).json({ error: 'Link inválido ou não permitido. Use uma URL pública http:// ou https://.' });
      return;
    }

    const result = await analyzeLinkForStudy(url, typeof focus === 'string' ? focus : undefined);
    res.json({ material: result.material, usage: result.usage });
  } catch (error) {
    console.error('Error analyzing study link:', error);
    const status = isTransientGeminiError(error) ? 503 : 500;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao analisar o link enviado.') });
  }
});

// Study API: Analyze an uploaded file (PDF, image, text, markdown, CSV, code)
app.post('/api/study/file', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }
    const { fileName, mimeType, base64Data, textContent, focus } = req.body ?? {};
    if (typeof fileName !== 'string' || typeof mimeType !== 'string' || !fileName.trim()) {
      res.status(400).json({ error: 'Arquivo inválido.' });
      return;
    }

    const result = await analyzeFileForStudy({
      fileName,
      mimeType,
      base64Data: typeof base64Data === 'string' ? base64Data : undefined,
      textContent: typeof textContent === 'string' ? textContent : undefined,
      focus: typeof focus === 'string' ? focus : undefined,
    });
    res.json({ material: result.material, usage: result.usage });
  } catch (error) {
    console.error('Error analyzing study file:', error);
    const status = isTransientGeminiError(error) ? 503 : 400;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao analisar o arquivo enviado.') });
  }
});

// Lead & Key Points API: Extracts structured commercial/training Key Points using Interactions API
app.post('/api/summarize-lead', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }

    const {
      modality = 'general',
      businessName = '',
      clientName = '',
      clientContact = '',
      notes = '',
      selectedItems = [],
      transcript = [],
    } = req.body ?? {};

    const cleanTranscript = Array.isArray(transcript)
      ? transcript
          .slice(-24)
          .filter((t): t is { speaker?: string; text?: string } => Boolean(t && typeof t.text === 'string'))
          .map((t) => `${t.speaker === 'user' ? 'Cliente' : 'Avatar'}: ${String(t.text).trim().slice(0, 350)}`)
          .join('\n')
      : '';

    const cleanSelected = Array.isArray(selectedItems)
      ? selectedItems.slice(0, 15).map((s) => String(s).slice(0, 100))
      : [];

    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 800) : '';
    if (!cleanTranscript && cleanSelected.length === 0 && !cleanNotes) {
      res.status(400).json({ error: 'Converse com o avatar ou informe dados do cliente para gerar Key Points.' });
      return;
    }

    const preset = getModalityPreset(modality as AvatarModality);
    const prompt = `Analise o atendimento realizado pelo avatar comercial/técnico e produza um resumo estruturado em português do Brasil com Key Points acionáveis para o proprietário do negócio.

Empresa: ${String(businessName || preset.defaultBusinessName).slice(0, 90)}
Modalidade: ${preset.label}
Cliente: ${String(clientName || 'Não informado').slice(0, 100)}
Contato/WhatsApp: ${String(clientContact || 'Não informado').slice(0, 80)}
Itens/Serviços selecionados: ${cleanSelected.length > 0 ? cleanSelected.join(', ') : 'Nenhum selecionado manualmente'}
Observações adicionais: ${cleanNotes || 'Nenhuma'}

Transcrição do atendimento:
${cleanTranscript || '(Atendimento registrado via formulário/catálogo)'}`;

    const schema = {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description: 'Resumo executivo em 2 frases objetivas sobre o que o cliente deseja.',
        },
        keyPoints: {
          type: 'array',
          items: { type: 'string' },
          description: 'Lista de 3 a 6 pontos-chave (Key Points) objetivos: necessidade, itens, endereço/imóvel, urgência ou dúvidas.',
        },
        clientIntent: {
          type: 'string',
          description: 'Intenção principal curta (ex.: Pedido Delivery, Orçamento Reforma, Treinamento NR-10, Dúvida Comercial).',
        },
        estimatedTicket: {
          type: 'string',
          description: 'Valor estimado formatado (ex.: R$ 129,90 ou A orçar).',
        },
      },
      required: ['summary', 'keyPoints', 'clientIntent', 'estimatedTicket'],
    };

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });

    const rawJson = (interaction.output_text ?? '{}').trim();
    const parsed = JSON.parse(rawJson) as {
      summary?: string;
      keyPoints?: string[];
      clientIntent?: string;
      estimatedTicket?: string;
    };

    const usage = extractInteractionUsage(interaction, prompt.length, 1);

    res.json({
      summary: (parsed.summary || 'Atendimento registrado pelo avatar.').slice(0, 600),
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.slice(0, 8).map((k) => String(k).slice(0, 220))
        : ['Cliente demonstrou interesse nos serviços apresentados.'],
      clientIntent: (parsed.clientIntent || preset.shortLabel).slice(0, 120),
      estimatedTicket: (parsed.estimatedTicket || 'A confirmar').slice(0, 60),
      usage,
    });
  } catch (error) {
    console.error('Error summarizing client lead:', error);
    const status = isTransientGeminiError(error) ? 503 : 500;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao gerar Key Points do atendimento.') });
  }
});

// Order Extraction API: Consolidates structured order card from conversation transcript via Interactions API
app.post('/api/extract-order', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }

    const {
      modality = 'general',
      businessName = '',
      catalogItems = [],
      transcript = [],
      existingDraft = null,
    } = req.body ?? {};

    const cleanTranscript = Array.isArray(transcript)
      ? transcript
          .slice(-30)
          .filter((t): t is { speaker?: string; text?: string } => Boolean(t && typeof t.text === 'string'))
          .map((t) => `${t.speaker === 'user' ? 'Cliente' : 'Avatar'}: ${String(t.text).trim().slice(0, 350)}`)
          .join('\n')
      : '';

    if (!cleanTranscript && !existingDraft) {
      res.status(400).json({ error: 'Converse com o avatar primeiro para consolidar os dados do pedido.' });
      return;
    }

    const preset = getModalityPreset(modality as AvatarModality);
    const catalog = Array.isArray(catalogItems) && catalogItems.length > 0
      ? (catalogItems as CatalogItem[]).slice(0, 16)
      : preset.defaultCatalog;
    const catalogStr = catalog
      .map((c) => `- ${String(c.name).slice(0, 90)}: ${formatBrlCurrency(Number(c.priceBrl) || 0)}`)
      .join('\n');

    const prompt = `Extraia e consolide os dados do pedido conversado entre o Cliente e o Avatar para criar uma ficha de pedido na esteira Kanban.

Empresa: ${String(businessName || preset.defaultBusinessName).slice(0, 90)}
Modalidade: ${preset.label}
Catálogo de referência:
${catalogStr || '(Sem catálogo fixo)'}
${existingDraft ? `\nRascunho atual:\n${JSON.stringify(existingDraft).slice(0, 900)}` : ''}

Transcrição da conversa:
${cleanTranscript || '(Sem transcrição)'}

Retorne APENAS o JSON consolidado com customerName, customerPhone, deliveryAddress, deliveryDate (data de entrega, ex.: YYYY-MM-DD ou Hoje), deliveryWindow (quando entrega / horário ou período), deliveryEstimate (prazo de entrega estimado), paymentMethod (pix|credit_card|debit_card|cash|transfer|pending), paymentDetails, items ([{name, quantity, unitPriceBrl, notes}]), totalBrl, notes e summary.`;

    const schema = {
      type: 'object',
      properties: {
        customerName: { type: 'string' },
        customerPhone: { type: 'string' },
        deliveryAddress: { type: 'string' },
        deliveryDate: { type: 'string' },
        deliveryWindow: { type: 'string' },
        deliveryEstimate: { type: 'string' },
        paymentMethod: {
          type: 'string',
          enum: ['pix', 'credit_card', 'debit_card', 'cash', 'transfer', 'pending'],
        },
        paymentDetails: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              quantity: { type: 'number' },
              unitPriceBrl: { type: 'number' },
              notes: { type: 'string' },
            },
            required: ['name', 'quantity', 'unitPriceBrl'],
          },
        },
        totalBrl: { type: 'number' },
        notes: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['customerName', 'deliveryAddress', 'paymentMethod', 'items', 'totalBrl', 'summary'],
    };

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });

    const parsed = JSON.parse((interaction.output_text ?? '{}').trim()) as Record<string, unknown>;
    const normalized = normalizeOrderPayload(parsed, catalog);
    const usage = extractInteractionUsage(interaction, prompt.length, 1);

    res.json({ order: normalized, usage });
  } catch (error) {
    console.error('Error extracting order from conversation:', error);
    const status = isTransientGeminiError(error) ? 503 : 500;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao consolidar pedido da conversa.') });
  }
});

// Admin-Only Real Usage Test Runner: Strictly verified Firebase Admin (Rafael Persano)
app.post('/api/admin/usage-test', async (req, res) => {
  try {
    const authCheck = await verifyFirebaseAdminRequest(req.headers.authorization);
    if (authCheck.ok === false) {
      res.status(authCheck.status).json({ error: authCheck.error });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }

    const { scenario = 'sales_pitch', iterations = 1 } = req.body ?? {};
    const safeIterations = Math.max(1, Math.min(5, Math.round(Number(iterations) || 1)));

    const scenarioPrompts: Record<string, string> = {
      quick_ping:
        'Responda em exatamente 2 frases curtas simulando a saudação inicial de um avatar de atendimento para medição de latência e tokens.',
      sales_pitch:
        'Simule uma resposta comercial curta (3 frases) de um avatar vendendo um combo de pizza artesanal ou manutenção de condomínio, encerrando pedindo o WhatsApp do cliente.',
      lead_keypoints:
        'Gere 4 Key Points curtos de um cliente interessado em pintura de apartamento 70m² e revisão elétrica para semana que vem.',
    };

    const chosenKey = typeof scenario === 'string' && scenario in scenarioPrompts ? scenario : 'sales_pitch';
    const prompt = scenarioPrompts[chosenKey];

    const startedAt = Date.now();
    let totalPromptTokens = 0;
    let totalOutputTokens = 0;
    let lastPreview = '';

    for (let i = 0; i < safeIterations; i++) {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `${prompt} (Execução #${i + 1})`,
        store: false,
      });
      const stepUsage = extractInteractionUsage(interaction, prompt.length, 1);
      totalPromptTokens += stepUsage.promptTokens;
      totalOutputTokens += stepUsage.outputTokens;
      lastPreview = (interaction.output_text ?? '').trim().slice(0, 260);
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);
    const activeSeconds = Math.max(1, Math.round(latencyMs / 1000));

    res.json({
      ok: true,
      executedBy: authCheck.email,
      scenario: chosenKey,
      iterations: safeIterations,
      latencyMs,
      activeSeconds,
      preview: lastPreview,
      usage: {
        promptTokens: totalPromptTokens,
        outputTokens: totalOutputTokens,
        audioTokens: 0,
        hostingRequests: safeIterations,
      } satisfies ApiUsageMetadata,
    });
  } catch (error) {
    console.error('Admin usage test error:', error);
    const status = isTransientGeminiError(error) ? 503 : 500;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao executar teste real de uso.') });
  }
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/api/live' });

function isFatalCloseReason(code?: number, reason?: string): boolean {
  if (code === 1007 || code === 1008) return true;
  const r = (reason || '').toLowerCase();
  if (
    r.includes('api key') ||
    r.includes('permission_denied') ||
    r.includes('unauthenticated') ||
    r.includes('quota') ||
    r.includes('not_found')
  ) {
    return true;
  }
  return false;
}

wss.on('connection', (clientWs: WebSocket) => {
  let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let isConnecting = false;
  let isClosed = false;
  let isSwappingUpstream = false;
  let pendingGoAwaySwap = false;
  let activeToolCalls = 0;
  let upstreamReconnectAttempts = 0;
  let upstreamConnectedAt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let goAwayTimer: ReturnType<typeof setTimeout> | null = null;
  const inFlightSearches = new Map<string, Promise<{ material: StudyMaterial; usage: ApiUsageMetadata }>>();

  let sessionVoiceName = 'Zephyr';
  let sessionPersonaName = 'Sofia';
  let sessionIsMale = false;
  let sessionEmotionalTone = 0.55;
  let sessionStudyMaterials: StudyContextPayload[] = [];
  let sessionBusinessContext: BusinessContextPayload = {};
  let latestResumptionHandle: string | undefined;
  let recentTurns: TranscriptHistoryItem[] = [];
  let pendingInputText = '';
  let pendingOutputText = '';
  let turnInputAudioBase64Chars = 0;
  let turnOutputAudioBase64Chars = 0;
  let turnVideoFrames = 0;
  let turnHostingOps = 0;

  const sendToClient = (payload: Record<string, unknown>) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  // Periodic protocol ping to keep Cloud Run / reverse-proxy WebSocket alive
  const heartbeatInterval = setInterval(() => {
    if (clientWs.readyState === WebSocket.OPEN) {
      try {
        clientWs.ping();
      } catch {
        // Ignore ping errors
      }
    }
  }, 20_000);

  const clearTimers = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (goAwayTimer) {
      clearTimeout(goAwayTimer);
      goAwayTimer = null;
    }
  };

  const cleanupSession = (target?: Awaited<ReturnType<typeof liveAi.live.connect>> | null) => {
    const toClose = target ?? session;
    if (toClose) {
      if (toClose === session) {
        session = null;
      }
      try {
        toClose.close();
      } catch (e) {
        console.error('Error closing Gemini Live session:', e);
      }
    }
  };

  const openLiveSession = async (opts: { isReconnect: boolean; sendGreeting: boolean; useResumptionHandle: boolean }) => {
    if (isClosed || isConnecting) return;
    isConnecting = true;

    const systemInstruction = buildLiveSystemInstruction(
      sessionPersonaName,
      sessionIsMale,
      sessionStudyMaterials,
      opts.useResumptionHandle ? [] : recentTurns,
      sessionEmotionalTone,
      sessionBusinessContext
    );

    const sessionResumption = opts.useResumptionHandle && latestResumptionHandle
      ? { handle: latestResumptionHandle }
      : {};

    let currentSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    try {
      const executeGoAwaySwap = () => {
        if (isClosed || isSwappingUpstream || activeToolCalls > 0) return;
        pendingGoAwaySwap = false;
        if (goAwayTimer) {
          clearTimeout(goAwayTimer);
          goAwayTimer = null;
        }
        isSwappingUpstream = true;
        const oldSession = session;
        session = null;
        sendToClient({ type: 'reconnecting' });
        cleanupSession(oldSession);
        openLiveSession({
          isReconnect: true,
          sendGreeting: false,
          useResumptionHandle: Boolean(latestResumptionHandle),
        }).finally(() => {
          isSwappingUpstream = false;
        });
      };

      const liveSession = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          contextWindowCompression: {
            slidingWindow: {},
          },
          sessionResumption,
          tools: [
            {
              functionDeclarations: [
                researchTopicTool,
                analyzeLinkTool,
                updateOrderDraftTool,
                confirmOrderTool,
              ],
            },
          ],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: sessionVoiceName },
            },
          },
          systemInstruction,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (isClosed || (session && currentSession && session !== currentSession)) return;

            // Save latest session resumption token for seamless reconnects
            if (message.sessionResumptionUpdate?.resumable && message.sessionResumptionUpdate.newHandle) {
              latestResumptionHandle = message.sessionResumptionUpdate.newHandle;
              sendToClient({
                type: 'resumptionHandle',
                handle: latestResumptionHandle,
              });
            }

            // Defer GoAway session renewal until the current turn/tool finishes so speech is never cut mid-sentence
            if (message.goAway && !isSwappingUpstream && !isClosed) {
              console.debug('Gemini Live GoAway received, deferring renewal until turn completes:', message.goAway);
              pendingGoAwaySwap = true;
              if (!goAwayTimer) {
                goAwayTimer = setTimeout(() => {
                  goAwayTimer = null;
                  executeGoAwaySwap();
                }, 8000);
              }
            }

            // Handle function calls (fast synchronous Live mode — fires immediately in ~700ms!)
            if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
              for (const call of message.toolCall.functionCalls) {
                if (!call.id || !call.name) continue;

                const deliverToolMaterial = (result: { material: StudyMaterial; usage: ApiUsageMetadata }) => {
                  const { material, usage } = result;
                  activeToolCalls = Math.max(0, activeToolCalls - 1);
                  if (isClosed) return;
                  sessionStudyMaterials = [
                    material,
                    ...sessionStudyMaterials.filter((m) => m.title !== material.title),
                  ].slice(0, 8);
                  sendToClient({ type: 'studyMaterialAdded', material });
                  sendToClient({
                    type: 'usage',
                    category: call.name === 'analisar_link' ? 'study_link' : 'study_topic',
                    endpoint: `/api/live#${call.name}`,
                    promptTokens: usage.promptTokens,
                    outputTokens: usage.outputTokens,
                    audioTokens: 0,
                    hostingRequests: usage.hostingRequests,
                  });
                  sendToClient({ type: 'researchStatus', status: 'idle' });

                  if (session === liveSession) {
                    try {
                      liveSession.sendToolResponse({
                        functionResponses: [{
                          id: call.id!,
                          name: call.name!,
                          response: {
                            ok: true,
                            titulo: material.title,
                            resumo: material.summary,
                            pontosChave: material.keyPoints.slice(0, 5),
                            totalFontes: material.sources.length,
                            fontes: material.sources.slice(0, 4).map((s) => s.title),
                          },
                        }],
                      });
                    } catch (respErr) {
                      console.warn('Could not send tool response to liveSession:', respErr);
                    }
                  } else if (session) {
                    try {
                      session.sendContextUpdate({
                        systemInstruction: buildLiveSystemInstruction(
                          sessionPersonaName,
                          sessionIsMale,
                          sessionStudyMaterials,
                          [],
                          sessionEmotionalTone,
                          sessionBusinessContext
                        ),
                      });
                      session.sendClientContent({
                        turns: [{
                          role: 'user',
                          parts: [{
                            text: `A pesquisa sobre "${material.title}" terminou com sucesso. Apresente os principais dados encontrados de forma clara e objetiva.`,
                          }],
                        }],
                        turnComplete: true,
                      });
                    } catch (syncErr) {
                      console.warn('Could not sync rotated session with search results:', syncErr);
                    }
                  }
                };

                const deliverToolError = (err: unknown, fallbackMessage: string) => {
                  activeToolCalls = Math.max(0, activeToolCalls - 1);
                  console.error(`Live tool ${call.name} error:`, err);
                  if (isClosed) return;
                  const errMsg = formatFriendlyApiError(err, fallbackMessage);
                  sendToClient({ type: 'researchStatus', status: 'error', message: errMsg });
                  if (session === liveSession) {
                    try {
                      liveSession.sendToolResponse({
                        functionResponses: [{
                          id: call.id!,
                          name: call.name!,
                          response: { ok: false, error: errMsg },
                        }],
                      });
                    } catch (respErr) {
                      console.warn('Could not send error tool response:', respErr);
                    }
                  }
                };

                if (call.name === 'pesquisar_assunto') {
                  const args = (call.args ?? {}) as { assunto?: string; focus?: string; foco?: string };
                  const assunto = typeof args.assunto === 'string' ? args.assunto.trim() : '';
                  const foco = typeof args.foco === 'string' ? args.foco.trim() : undefined;

                  if (!assunto) {
                    try {
                      liveSession.sendToolResponse({
                        functionResponses: [{
                          id: call.id,
                          name: call.name,
                          response: { ok: false, error: 'Assunto não informado.' },
                        }],
                      });
                    } catch {
                      // Ignore
                    }
                    continue;
                  }

                  activeToolCalls += 1;
                  sendToClient({ type: 'researchStatus', status: 'searching', query: assunto });
                  const cacheKey = `topic:${assunto.toLowerCase()}`;
                  let searchPromise = inFlightSearches.get(cacheKey);
                  if (!searchPromise) {
                    searchPromise = researchTopicWithSearch(assunto, foco).finally(() => {
                      inFlightSearches.delete(cacheKey);
                    });
                    inFlightSearches.set(cacheKey, searchPromise);
                  }
                  searchPromise
                    .then(deliverToolMaterial)
                    .catch((err) => deliverToolError(err, 'Falha na pesquisa.'));
                } else if (call.name === 'analisar_link') {
                  const args = (call.args ?? {}) as { url?: string; foco?: string };
                  const url = typeof args.url === 'string' ? args.url.trim() : '';
                  const foco = typeof args.foco === 'string' ? args.foco.trim() : undefined;

                  activeToolCalls += 1;
                  sendToClient({ type: 'researchStatus', status: 'searching', query: url });
                  const cacheKey = `link:${url}`;
                  let linkPromise = inFlightSearches.get(cacheKey);
                  if (!linkPromise) {
                    linkPromise = analyzeLinkForStudy(url, foco).finally(() => {
                      inFlightSearches.delete(cacheKey);
                    });
                    inFlightSearches.set(cacheKey, linkPromise);
                  }
                  linkPromise
                    .then(deliverToolMaterial)
                    .catch((err) => deliverToolError(err, 'Falha ao analisar link.'));
                } else if (call.name === 'atualizar_rascunho_pedido') {
                  const rawArgs = (call.args ?? {}) as Record<string, unknown>;
                  const normalized = normalizeOrderPayload(rawArgs, sessionBusinessContext.catalogItems);
                  sendToClient({
                    type: 'orderDraftUpdated',
                    draft: {
                      ...normalized,
                      updatedAtMs: Date.now(),
                    },
                  });

                  const missingFields: string[] = [];
                  if (normalized.items.length === 0) missingFields.push('itens do pedido');
                  if (!normalized.customerName) missingFields.push('nome do cliente');
                  if (!normalized.customerPhone) {
                    missingFields.push('WhatsApp do cliente com DDD (para disparar o link e os dados do pedido)');
                  }
                  if (!normalized.deliveryAddress) missingFields.push('endereço de entrega/atendimento');
                  if (normalized.paymentMethod === 'pending') missingFields.push('forma de pagamento');

                  try {
                    liveSession.sendToolResponse({
                      functionResponses: [{
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: true,
                          status: 'card_rascunho_atualizado_na_tela',
                          totalBrl: normalized.totalBrl,
                          camposFaltando: missingFields,
                          faltaWhatsapp: !normalized.customerPhone,
                        },
                      }],
                    });
                  } catch (respErr) {
                    console.warn('Could not send order draft tool response:', respErr);
                  }
                } else if (call.name === 'finalizar_pedido') {
                  const rawArgs = (call.args ?? {}) as Record<string, unknown>;
                  const normalized = normalizeOrderPayload(rawArgs, sessionBusinessContext.catalogItems);
                  sendToClient({
                    type: 'orderConfirmed',
                    order: normalized,
                  });
                  try {
                    liveSession.sendToolResponse({
                      functionResponses: [{
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: true,
                          status: 'pedido_consolidado_e_enviado_para_esteira_kanban',
                          totalBrl: normalized.totalBrl,
                          itensConfirmados: normalized.items.length,
                          faltaWhatsapp: !normalized.customerPhone,
                          avisoWhatsapp: !normalized.customerPhone
                            ? 'Peça agora o WhatsApp com DDD do cliente para disparar o link e os dados consolidados do pedido no WhatsApp.'
                            : 'WhatsApp registrado — avise ao cliente que o botão para disparar o link e os dados do pedido no WhatsApp já está disponível na tela.',
                        },
                      }],
                    });
                  } catch (respErr) {
                    console.warn('Could not send confirm order tool response:', respErr);
                  }
                }
              }
            }

            const content = message.serverContent;
            if (!content) return;

            if (content.inputTranscription?.text) {
              pendingInputText += content.inputTranscription.text;
              sendToClient({
                type: 'inputTranscription',
                text: content.inputTranscription.text,
              });
            }

            if (content.outputTranscription?.text) {
              pendingOutputText += content.outputTranscription.text;
              sendToClient({
                type: 'outputTranscription',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                turnOutputAudioBase64Chars += part.inlineData.data.length;
                sendToClient({
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (content.interrupted) {
              if (pendingOutputText.trim()) {
                recentTurns = [...recentTurns, { speaker: 'model', text: pendingOutputText.trim() }].slice(-12);
                pendingOutputText = '';
              }
              sendToClient({ type: 'interrupted' });
            }

            if (content.interactionStatus === InteractionStatus.IN_PROGRESS) {
              sendToClient({ type: 'interactionStatus', status: 'IN_PROGRESS' });
            } else if (content.interactionStatus === InteractionStatus.IDLE) {
              sendToClient({ type: 'interactionStatus', status: 'IDLE' });
            }

            if (content.turnComplete) {
              const promptChars = pendingInputText.trim().length;
              const outputChars = pendingOutputText.trim().length;
              if (promptChars > 0) {
                recentTurns = [...recentTurns, { speaker: 'user', text: pendingInputText.trim() }].slice(-12);
                pendingInputText = '';
              }
              if (outputChars > 0) {
                recentTurns = [...recentTurns, { speaker: 'model', text: pendingOutputText.trim() }].slice(-12);
                pendingOutputText = '';
              }

              // Compute real audio + text + video tokens for this completed turn
              const liveMeta = (message as unknown as {
                usageMetadata?: {
                  promptTokenCount?: number;
                  responseTokenCount?: number;
                };
              }).usageMetadata;
              const inputAudioBytes = Math.round((turnInputAudioBase64Chars * 3) / 4);
              const outputAudioBytes = Math.round((turnOutputAudioBase64Chars * 3) / 4);
              const inputAudioSec = inputAudioBytes / 32000;  // 16kHz * 2 bytes
              const outputAudioSec = outputAudioBytes / 48000; // 24kHz * 2 bytes
              const estAudioTokens = Math.round((inputAudioSec + outputAudioSec) * 32);
              const estPromptTokens =
                typeof liveMeta?.promptTokenCount === 'number' && liveMeta.promptTokenCount > 0
                  ? liveMeta.promptTokenCount
                  : Math.round(promptChars / 4) + turnVideoFrames * 258;
              const estOutputTokens =
                typeof liveMeta?.responseTokenCount === 'number' && liveMeta.responseTokenCount > 0
                  ? liveMeta.responseTokenCount
                  : Math.round(outputChars / 4);
              const hostingReqs = Math.max(1, turnHostingOps);

              turnInputAudioBase64Chars = 0;
              turnOutputAudioBase64Chars = 0;
              turnVideoFrames = 0;
              turnHostingOps = 0;

              if (estPromptTokens > 0 || estOutputTokens > 0 || estAudioTokens > 0) {
                sendToClient({
                  type: 'usage',
                  category: 'live_voice',
                  endpoint: '/api/live',
                  promptTokens: estPromptTokens,
                  outputTokens: estOutputTokens,
                  audioTokens: estAudioTokens,
                  hostingRequests: hostingReqs,
                });
              }

              sendToClient({ type: 'turnComplete' });
              if (pendingGoAwaySwap && activeToolCalls === 0) {
                setTimeout(executeGoAwaySwap, 400);
              }
            }
          },
          onerror: (err: unknown) => {
            console.error('Gemini Live session error:', err);
            if (isClosed || isSwappingUpstream) return;
            const message =
              err instanceof Error
                ? err.message
                : typeof err === 'object' && err !== null && 'message' in err
                  ? String((err as { message: unknown }).message)
                  : 'Erro na sessão de voz em tempo real.';
            if (isFatalCloseReason(undefined, message)) {
              sendToClient({ type: 'error', message });
            }
          },
          onclose: (event: CloseEvent) => {
            console.debug('Gemini Live session closed:', event?.code, event?.reason);
            if (currentSession && session === currentSession) {
              session = null;
            }
            if (isClosed || isSwappingUpstream) return;

            if (isFatalCloseReason(event?.code, event?.reason)) {
              sendToClient({
                type: 'closed',
                code: event?.code ?? 1000,
                reason: event?.reason ?? '',
                retryable: false,
              });
              return;
            }

            // Reset retry counter if session stayed healthy for > 15s
            if (upstreamConnectedAt && Date.now() - upstreamConnectedAt > 15_000) {
              upstreamReconnectAttempts = 0;
            }

            if (upstreamReconnectAttempts < 4 && clientWs.readyState === WebSocket.OPEN) {
              const attempt = upstreamReconnectAttempts;
              upstreamReconnectAttempts += 1;
              const delayMs = Math.min(4000, 600 * Math.pow(2, attempt));
              // If the session failed immediately after trying a resumption handle, drop the handle on retry
              const failedImmediately = upstreamConnectedAt > 0 && Date.now() - upstreamConnectedAt < 3000;
              if (failedImmediately && latestResumptionHandle) {
                latestResumptionHandle = undefined;
              }
              sendToClient({ type: 'reconnecting' });
              reconnectTimer = setTimeout(() => {
                reconnectTimer = null;
                openLiveSession({
                  isReconnect: true,
                  sendGreeting: false,
                  useResumptionHandle: Boolean(latestResumptionHandle),
                });
              }, delayMs);
            } else {
              sendToClient({
                type: 'closed',
                code: event?.code ?? 1006,
                reason: event?.reason ?? '',
                retryable: true,
              });
            }
          },
        },
      });

      currentSession = liveSession;

      if (isClosed) {
        liveSession.close();
        isConnecting = false;
        return;
      }

      session = liveSession;
      upstreamConnectedAt = Date.now();
      isConnecting = false;
      sendToClient({ type: 'ready', resumed: opts.isReconnect });

      if (opts.sendGreeting) {
        const activeTitles = sessionStudyMaterials
          .map((m) => m.title)
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(0, 2);

        const bizWelcome = (sessionBusinessContext.welcomeMessage || '').trim();
        const bizModality = sessionBusinessContext.modality;
        const greetingPrompt =
          bizModality && bizModality !== 'general'
            ? `Cumprimente o cliente em português de forma calorosa e natural usando como base esta apresentação: "${bizWelcome || getModalityPreset(bizModality).defaultWelcomeMessage}". Convide-o a conhecer as opções e tirar dúvidas.`
            : activeTitles.length > 0
              ? `Cumprimente o usuário em uma frase curta e animada em português dizendo que já está pronto para estudar "${activeTitles.join('" e "')}" com ele, seja explicando, tirando dúvidas ou fazendo um quiz.`
              : 'Cumprimente o usuário em uma frase curta e simpática em português dizendo que já está ouvindo e pronto para conversar ou estudar qualquer assunto.';

        try {
          session.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [{ text: greetingPrompt }],
              },
            ],
            turnComplete: true,
          });
        } catch (greetErr) {
          console.warn('Could not send opening greeting trigger:', greetErr);
        }
      }
    } catch (err) {
      isConnecting = false;
      console.error('Failed to connect to Gemini Live:', err);

      // If resuming with an expired/rejected handle failed, immediately retry cleanly with transcript history
      if (opts.useResumptionHandle && latestResumptionHandle && !isClosed) {
        latestResumptionHandle = undefined;
        await openLiveSession({
          isReconnect: opts.isReconnect,
          sendGreeting: false,
          useResumptionHandle: false,
        });
        return;
      }

      const message = err instanceof Error ? err.message : 'Não foi possível conectar ao Gemini Live.';
      sendToClient({ type: 'error', message });
    }
  };

  clientWs.on('message', async (raw) => {
    let msg: {
      type?: string;
      voice?: string;
      gender?: string;
      emotionalTone?: number;
      data?: string;
      text?: string;
      studyMaterials?: StudyContextPayload[];
      announceTitle?: string;
      resumptionHandle?: string;
      transcriptHistory?: TranscriptHistoryItem[];
      isReconnect?: boolean;
      personaName?: string;
      businessContext?: BusinessContextPayload;
    };
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      sendToClient({ type: 'pong' });
      return;
    }

    if (msg.type === 'init') {
      if (session || isConnecting) return;
      if (!process.env.GEMINI_API_KEY) {
        sendToClient({
          type: 'error',
          message: 'Chave da API Gemini não configurada. Verifique em Settings > Secrets.',
        });
        return;
      }

      sessionVoiceName = typeof msg.voice === 'string' && ALLOWED_VOICES.has(msg.voice) ? msg.voice : 'Zephyr';
      sessionIsMale = msg.gender === 'male';
      sessionPersonaName =
        typeof msg.personaName === 'string' && msg.personaName.trim()
          ? msg.personaName.trim().slice(0, 50)
          : sessionIsMale
            ? 'Lucas'
            : 'Sofia';
      sessionEmotionalTone = typeof msg.emotionalTone === 'number' && Number.isFinite(msg.emotionalTone)
        ? Math.max(0, Math.min(1, msg.emotionalTone))
        : 0.55;
      sessionStudyMaterials = Array.isArray(msg.studyMaterials) ? msg.studyMaterials : [];
      sessionBusinessContext =
        msg.businessContext && typeof msg.businessContext === 'object'
          ? {
              modality: msg.businessContext.modality,
              businessName: typeof msg.businessContext.businessName === 'string' ? msg.businessContext.businessName.slice(0, 90) : undefined,
              welcomeMessage: typeof msg.businessContext.welcomeMessage === 'string' ? msg.businessContext.welcomeMessage.slice(0, 320) : undefined,
              catalogItems: Array.isArray(msg.businessContext.catalogItems) ? msg.businessContext.catalogItems.slice(0, 14) : undefined,
              clientMode: Boolean(msg.businessContext.clientMode),
              arrivedFromSocial: Boolean(msg.businessContext.arrivedFromSocial),
              hasCustomerWhatsapp: Boolean(msg.businessContext.hasCustomerWhatsapp),
            }
          : {};
      if (typeof msg.resumptionHandle === 'string' && msg.resumptionHandle.trim()) {
        latestResumptionHandle = msg.resumptionHandle.trim();
      }
      if (Array.isArray(msg.transcriptHistory) && msg.transcriptHistory.length > 0) {
        recentTurns = msg.transcriptHistory.slice(-12);
      }

      const isReconnect = Boolean(msg.isReconnect);
      await openLiveSession({
        isReconnect,
        sendGreeting: !isReconnect,
        useResumptionHandle: isReconnect && Boolean(latestResumptionHandle),
      });
      return;
    }

    if (!session) return;

    if (msg.type === 'updateEmotionalTone') {
      if (typeof msg.emotionalTone === 'number' && Number.isFinite(msg.emotionalTone)) {
        sessionEmotionalTone = Math.max(0, Math.min(1, msg.emotionalTone));
        const updatedInstruction = buildLiveSystemInstruction(
          sessionPersonaName,
          sessionIsMale,
          sessionStudyMaterials,
          [],
          sessionEmotionalTone,
          sessionBusinessContext
        );
        try {
          session.sendContextUpdate({ systemInstruction: updatedInstruction });
        } catch (err) {
          console.error('Error updating emotional tone:', err);
        }
      }
      return;
    }

    if (msg.type === 'updateStudyContext') {
      sessionStudyMaterials = Array.isArray(msg.studyMaterials) ? msg.studyMaterials : [];
      const updatedInstruction = buildLiveSystemInstruction(
        sessionPersonaName,
        sessionIsMale,
        sessionStudyMaterials,
        [],
        sessionEmotionalTone,
        sessionBusinessContext
      );
      try {
        session.sendContextUpdate({ systemInstruction: updatedInstruction });
        if (typeof msg.announceTitle === 'string' && msg.announceTitle.trim()) {
          session.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Acabei de carregar o material de estudo "${msg.announceTitle.trim()}" para estudarmos juntos. Confirme em 1 ou 2 frases curtas que já leu o material e pergunte se prefiro uma explicação, um resumo ou perguntas de quiz.`,
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        }
      } catch (err) {
        console.error('Error updating study context:', err);
      }
      return;
    }

    if (msg.type === 'audio' && typeof msg.data === 'string') {
      try {
        turnInputAudioBase64Chars += msg.data.length;
        session.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } catch (err) {
        console.error('Error forwarding audio chunk:', err);
      }
    } else if (msg.type === 'video' && typeof msg.data === 'string') {
      try {
        turnVideoFrames += 1;
        turnHostingOps += 1;
        session.sendRealtimeInput({
          video: {
            data: msg.data,
            mimeType: 'image/jpeg',
          },
        });
      } catch (err) {
        console.error('Error forwarding video frame:', err);
      }
    } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
      try {
        const cleanText = msg.text.trim();
        turnHostingOps += 1;
        recentTurns = [...recentTurns, { speaker: 'user', text: cleanText }].slice(-12);
        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: cleanText }] }],
          turnComplete: true,
        });
      } catch (err) {
        console.error('Error forwarding text message:', err);
      }
    }
  });

  clientWs.on('close', () => {
    isClosed = true;
    clearInterval(heartbeatInterval);
    clearTimers();
    cleanupSession();
  });

  clientWs.on('error', (err) => {
    console.error('Client WebSocket error:', err);
    isClosed = true;
    clearInterval(heartbeatInterval);
    clearTimers();
    cleanupSession();
  });
});

async function startServer() {
  const distDir = path.join(__dirname, 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distDir, 'index.html'));
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event !== 'dev' && hasBuiltDist);

  let viteMiddleware: express.RequestHandler | null = null;
  let viteInitPromise: Promise<void> | null = null;

  if (!isProd) {
    app.use((req, res, next) => {
      if (req.url === '/' || req.url.startsWith('/?')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (req.url.includes('/node_modules/.vite/deps/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
      next();
    });
    app.use((req, res, next) => {
      if (viteMiddleware) {
        return viteMiddleware(req, res, next);
      }
      if (viteInitPromise) {
        viteInitPromise
          .then(() => {
            if (viteMiddleware) {
              viteMiddleware(req, res, next);
            } else {
              next();
            }
          })
          .catch(next);
        return;
      }
      next();
    });
  } else {
    app.use(express.static(distDir, { maxAge: '1y', immutable: true, index: false }));
    app.use((_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });

  if (!isProd) {
    viteInitPromise = (async () => {
      try {
        const { createServer: createViteServer } = await import('vite');
        const vite = await createViteServer({
          server: { middlewareMode: true, hmr: false, ws: false, allowedHosts: true },
          appType: 'spa',
        });
        viteMiddleware = vite.middlewares;
      } catch (err) {
        console.error('Failed to initialize Vite middleware:', err);
      }
    })();
  }
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
