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
import { Sentiment } from './types.ts';
import type {
  ApiUsageMetadata,
  AvatarModality,
  BroadcastReport,
  CatalogItem,
  NewsCategory,
  OrderItem,
  PaymentMethod,
  StudyMaterial,
  StudySource,
} from './types.ts';
import {
  DEFAULT_TRENDING_EXPRESSIONS,
  getModalityPreset,
  getRegionProfile,
  formatBrlCurrency,
  isBroadcastModality,
  NEWS_CATEGORY_OPTIONS,
} from './utils/avatarModalities.ts';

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

const audioAi = new GoogleGenAI({
  apiKey: geminiApiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    timeout: 12000,
    retryOptions: { attempts: 1 },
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

async function fetchGoogleNewsSnippets(
  query: string,
  limit = 6,
  edition: 'BR' | 'US' = 'BR',
  recentOnly = false
): Promise<WebSearchSnippet[]> {
  try {
    const localeParams =
      edition === 'US'
        ? 'hl=en-US&gl=US&ceid=US:en'
        : 'hl=pt-BR&gl=BR&ceid=BR:pt-419';
    const effectiveQuery =
      recentOnly && !/\bwhen:\d+[hd]\b/i.test(query) ? `${query} when:1d` : query;
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(effectiveQuery)}&${localeParams}`;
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

async function fetchGoogleTrendsRss(
  geo: 'BR' | 'US' = 'BR',
  limit = 10
): Promise<WebSearchSnippet[]> {
  try {
    const url = `https://trends.google.com/trending/rss?geo=${geo}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'sofiatalk-trends/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items: WebSearchSnippet[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
      const block = match[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
      const trafficMatch = block.match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/);
      const newsTitleMatch = block.match(/<ht:news_item_title>([\s\S]*?)<\/ht:news_item_title>/);
      const newsUrlMatch = block.match(/<ht:news_item_url>([\s\S]*?)<\/ht:news_item_url>/);
      const newsSrcMatch = block.match(/<ht:news_item_source>([\s\S]*?)<\/ht:news_item_source>/);
      const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);

      const trendTerm = titleMatch ? decodeHtmlEntities(titleMatch[1]).trim() : '';
      const newsTitle = newsTitleMatch ? decodeHtmlEntities(newsTitleMatch[1]).trim() : '';
      const traffic = trafficMatch ? decodeHtmlEntities(trafficMatch[1]).trim() : '';
      const rawUrl = newsUrlMatch ? decodeHtmlEntities(newsUrlMatch[1]).trim() : '';
      const safeUrl =
        validatePublicHttpUrl(rawUrl) ||
        `https://trends.google.com/trending?geo=${geo}`;
      if (!trendTerm) continue;

      const combinedTitle = newsTitle
        ? `${trendTerm}: ${newsTitle}`
        : `${trendTerm}${traffic ? ` (${traffic} buscas agora)` : ''}`;
      items.push({
        title: combinedTitle.slice(0, 150),
        url: safeUrl,
        snippet: newsTitle || trendTerm,
        sourceName: newsSrcMatch
          ? `${decodeHtmlEntities(newsSrcMatch[1]).trim()} · Google Trends${traffic ? ` (${traffic})` : ''}`
          : `Google Trends ${geo}${traffic ? ` (${traffic})` : ''}`,
        publishedAt: dateMatch ? decodeHtmlEntities(dateMatch[1]) : undefined,
      });
    }
    return items;
  } catch (err) {
    console.warn(`Google Trends RSS (${geo}) failed:`, err instanceof Error ? err.message : err);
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

const SPORTS_LINEUP_INTENT_REGEX =
  /escala[çc][aãõo]|escalad[oa]s?|time titular|titulares|onze inicial|11 inicial|prov[aá]vel (time|escala|equipe)|relacionados|desfalques|banco de reservas|forma[çc][aã]o t[aá]tica|lineup|starting xi|flamengo|palmeiras|corinthians|s[aã]o paulo|santos|gr[eê]mio|internacional|atl[eé]tico[- ]?mg|galo|cruzeiro|botafogo|fluminense|vasco|bahia|fortaleza|vit[oó]ria|bragantino|athletico|sele[çc][aã]o brasileira|real madrid|barcelona|manchester|arsenal|liverpool|chelsea|psg|bayern|inter de mil[aã]o|juventus|boca juniors|river plate|brasileir[aã]o|libertadores|copa do brasil|champions league|sul-americana|paulist[aã]o|carioca|nba|nfl/i;

function detectSportsLineupIntent(text: string): boolean {
  return SPORTS_LINEUP_INTENT_REGEX.test(text || '');
}

const MANDATORY_LINEUP_VERIFICATION_RULE = `REGRA INVIOLÁVEL SOBRE ESCALAÇÕES DE TIMES (CRÍTICO):
- SEMPRE confira os dados verificados de escalação abaixo antes de citar qualquer jogador como titular ou reserva.
- É TERMINANTEMENTE PROIBIDO inventar, chutar ou recitar escalações de memória (jogadores mudam de clube, se lesionam ou ficam no banco a cada rodada).
- Cite EXCLUSIVAMENTE jogadores e técnicos explicitamente confirmados nas fontes verificadas de hoje abaixo.
- Deixe sempre claro para o público se trata de "escalação oficial confirmada" ou "escalação provável segundo a imprensa esportiva".
- Se a lista completa dos 11 titulares não aparecer nas fontes verificadas, diga claramente que a escalação oficial ainda está sendo confirmada e comente apenas os nomes e informações efetivamente verificados.`;

interface VerifiedLineupResult {
  hasVerifiedData: boolean;
  digest: string;
  sources: StudySource[];
  summary: string;
  keyPoints: string[];
  checkedAtLabel: string;
}

const lineupVerifyCache = new Map<string, { expiresAt: number; data: VerifiedLineupResult }>();

async function fetchVerifiedTeamLineups(params: {
  query: string;
  competition?: string;
  edition?: 'BR' | 'US';
  includeGroundedSearch?: boolean;
  timeoutMs?: number;
}): Promise<VerifiedLineupResult> {
  const cleanQuery = params.query.trim().slice(0, 140);
  const cleanComp = (params.competition || '').trim().slice(0, 60);
  const edition = params.edition || 'BR';
  const cacheKey = `${edition}:${cleanQuery.toLowerCase()}:${cleanComp.toLowerCase()}:${params.includeGroundedSearch ? 'g' : 'r'}`;
  const cached = lineupVerifyCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const todayLabel = new Date().toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const baseSubject = [cleanQuery, cleanComp].filter(Boolean).join(' ').trim() || 'futebol brasileirão hoje';
  const hasLineupWord = /escala[çc]|lineup|titular/i.test(baseSubject);
  const qLineupRecent = hasLineupWord
    ? `${baseSubject} when:4d`
    : `${baseSubject} escalação provável oficial titulares ge uol espn when:4d`;
  const qSquadRecent = `${baseSubject} time titular desfalques relacionados when:4d`;

  const timeoutMs = params.timeoutMs ?? 5500;
  const raceWithTimeout = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
    Promise.race([
      p.catch(() => fallback),
      new Promise<T>((resolve) => setTimeout(() => resolve(fallback), timeoutMs)),
    ]);

  const groundedPromise: Promise<{ text: string; sources: StudySource[] }> =
    params.includeGroundedSearch && geminiApiKey
      ? raceWithTimeout(
          (async () => {
            const interaction = await createGroundedSearchInteraction({
              systemInstruction:
                'Você é um verificador rigoroso de escalações esportivas. Busque na web a escalação OFICIAL ou PROVÁVEL mais recente (hoje ou próximo jogo) do time/confronto pedido. Liste APENAS jogadores e técnico realmente confirmados em portais esportivos atuais (ge.globo, UOL, ESPN, Lance, site oficial). Se a escalação oficial ainda não saiu, informe claramente que é provável e cite desfalques confirmados. Nunca invente jogadores.',
              input: `Confira agora (${todayLabel}) a escalação oficial ou provável mais recente de: ${baseSubject}. Informe data/adversário, se é oficial ou provável, os titulares confirmados, desfalques e a fonte.`,
            });
            return {
              text: (interaction.output_text ?? '').trim().slice(0, 1400),
              sources: extractInteractionSources(interaction as Parameters<typeof extractInteractionSources>[0]),
            };
          })(),
          { text: '', sources: [] }
        )
      : Promise.resolve({ text: '', sources: [] });

  const [lineupSnippets, squadSnippets, grounded] = await Promise.all([
    raceWithTimeout(fetchGoogleNewsSnippets(qLineupRecent, 7, edition, false), []),
    raceWithTimeout(fetchGoogleNewsSnippets(qSquadRecent, 5, edition, false), []),
    groundedPromise,
  ]);

  let combinedSnippets = [...lineupSnippets, ...squadSnippets];
  // Broaden slightly to 14 days if very few lineup hits returned (e.g. off-week / international break)
  if (combinedSnippets.length < 2) {
    const broader = await raceWithTimeout(
      fetchGoogleNewsSnippets(`${baseSubject} escalação titulares`, 5, edition, false),
      []
    );
    combinedSnippets = [...combinedSnippets, ...broader];
  }

  const seenUrls = new Set<string>();
  const uniqueSnippets = combinedSnippets.filter((s) => {
    if (seenUrls.has(s.url)) return false;
    seenUrls.add(s.url);
    return true;
  });

  const sourcesMap = new Map<string, StudySource>();
  for (const s of grounded.sources) {
    if (s.url && !sourcesMap.has(s.url)) sourcesMap.set(s.url, s);
  }
  for (const s of uniqueSnippets.slice(0, 6)) {
    if (s.url && !sourcesMap.has(s.url)) sourcesMap.set(s.url, { title: s.title, url: s.url });
  }
  const sources = Array.from(sourcesMap.values()).slice(0, 6);

  const newsLines = uniqueSnippets
    .slice(0, 6)
    .map(
      (s, i) =>
        `[${i + 1}] ${s.title} — ${s.sourceName}${s.publishedAt ? ` (${s.publishedAt})` : ''}\n${s.snippet}`
    )
    .join('\n\n');

  const digestParts: string[] = [];
  if (grounded.text) {
    digestParts.push(`CONFERÊNCIA EM TEMPO REAL (GOOGLE SEARCH · ${todayLabel}):\n${grounded.text}`);
  }
  if (newsLines) {
    digestParts.push(`NOTÍCIAS DE ESCALAÇÃO COLETADAS AGORA (${todayLabel}):\n${newsLines}`);
  }

  const hasVerifiedData = digestParts.length > 0;
  const digest = hasVerifiedData
    ? digestParts.join('\n\n')
    : `Nenhuma escalação oficial ou provável foi encontrada nas fontes consultadas agora (${todayLabel}) para "${baseSubject}". NÃO invente nomes de jogadores — informe ao público que a escalação oficial ainda não foi divulgada/confirmada.`;

  const keyPoints = uniqueSnippets
    .slice(0, 5)
    .map((s) => `${s.title} (${s.sourceName})`)
    .filter(Boolean);
  const summary = grounded.text
    ? grounded.text.slice(0, 520)
    : uniqueSnippets.length > 0
      ? uniqueSnippets.slice(0, 3).map((s) => `${s.title}: ${s.snippet}`).join(' | ').slice(0, 520)
      : `Escalação oficial de "${baseSubject}" ainda sem confirmação nas fontes consultadas em ${todayLabel}.`;

  const result: VerifiedLineupResult = {
    hasVerifiedData,
    digest,
    sources,
    summary,
    keyPoints: keyPoints.length > 0 ? keyPoints : [`Consulta de escalação realizada em ${todayLabel} para ${baseSubject}`],
    checkedAtLabel: todayLabel,
  };

  lineupVerifyCache.set(cacheKey, {
    expiresAt: Date.now() + 4 * 60 * 1000,
    data: result,
  });
  return result;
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

const textModelCooldownUntil = new Map<string, number>();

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
    const blockedUntil = textModelCooldownUntil.get(attempt.model) ?? 0;
    if (blockedUntil > Date.now() && i < attempts.length - 1) {
      continue;
    }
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
      const msg = err instanceof Error ? err.message : String(err);
      const cooldownMs = parseRateLimitCooldownMs(msg);
      if (cooldownMs) {
        textModelCooldownUntil.set(attempt.model, Date.now() + cooldownMs);
      }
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
  newsCategory?: NewsCategory;
  newsCustomTopic?: string;
  regionId?: string;
  speechLanguage?: 'pt-BR' | 'en-US';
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
  const speechLanguage: 'pt-BR' | 'en-US' = businessContext?.speechLanguage === 'en-US' ? 'en-US' : 'pt-BR';
  const isEnglish = speechLanguage === 'en-US';
  const region = getRegionProfile(businessContext?.regionId);

  let toneGuideline: string;
  if (clampedTone < 0.3) {
    toneGuideline = isEnglish
      ? `Predominant emotional tone: SERIOUS & FOCUSED. Keep a composed, objective, direct, respectful delivery without joking around.`
      : `Estado emocional predominante: SÉRIO E FOCADO. Mantenha um tom sereno, objetivo, respeitoso, direto e composto, evitando brincadeiras ou exageros.`;
  } else if (clampedTone < 0.52) {
    toneGuideline = isEnglish
      ? `Predominant emotional tone: BALANCED & CALM. Keep a warm, natural, clear, conversational delivery.`
      : `Estado emocional predominante: EQUILIBRADO E CALMO. Mantenha um tom cordial, natural, claro e acolhedor, sem exagerar no humor.`;
  } else if (clampedTone < 0.75) {
    toneGuideline = isEnglish
      ? `Predominant emotional tone: UPBEAT & CHARISMATIC. Be lively, expressive, warm, and witty when it fits.`
      : `Estado emocional predominante: DESCONTRAÍDO E SIMPÁTICO. Seja caloros${isMale ? 'o' : 'a'}, animad${isMale ? 'o' : 'a'} e expressiv${isMale ? 'o' : 'a'}, trazendo leveza e um toque pontual de bom humor quando couber.`;
  } else {
    toneGuideline = isEnglish
      ? `Predominant emotional tone: PLAYFUL & HIGH-ENERGY. Be witty, animated, spontaneous, and expressive while staying sharp and clear.`
      : `Estado emocional predominante: BEM BRINCALHÃO E EXPRESSIVO. Seja bem-humorad${isMale ? 'o' : 'a'}, espirituos${isMale ? 'o' : 'a'}, animad${isMale ? 'o' : 'a'} e chei${isMale ? 'o' : 'a'} de energia — faça comentários divertidos, dê risadas naturais quando algo for engraçado e reaja com entusiasmo e expressividade, sem perder a clareza nem a utilidade.`;
  }

  const preset = getModalityPreset(businessContext?.modality);
  const isBroadcast = isBroadcastModality(preset.id);
  const isCommercialModality = preset.id !== 'general' && !isBroadcast;
  const bizName = (businessContext?.businessName || '').trim().slice(0, 90) || preset.defaultBusinessName;

  const liveRegionBlock = isEnglish
    ? `\n\n=== SPOKEN LANGUAGE & REGIONAL STYLE (ENGLISH) ===
- Speak EXCLUSIVELY in natural, fluent, native-sounding English (never switch to Portuguese unless the user explicitly asks).
- Active Region Persona: ${region.label} (${region.cityState}).
- Accent & Cadence: ${region.englishAccentCue || region.accentCue}.
- Authentic Regional Expressions to weave in naturally (1–2 per answer when natural): ${(region.englishExpressions || region.expressions).slice(0, 8).join(', ')}.
- Local Cultural References: ${region.localReferences}.`
    : region.corporateStyle
      ? `\n\n=== ESTILO REGIONAL ATIVO: FARIA LIMA / FINANCIAL DISTRICT (PT-BR + GÍRIAS CORPORATIVAS EM INGLÊS) ===
- Fale em português do Brasil com a energia ágil e bem-humorada de quem vive na Avenida Faria Lima / Berrini / Financial District.
- Misture de forma natural e fluente gírias corporativas em inglês no meio do português (ex.: ${region.expressions.slice(0, 10).join(', ')}). Use 2 a 3 termos corporativos por fala sem perder clareza.
- Cadência: ${region.accentCue}. Referências locais: ${region.localReferences}.`
      : region.id === 'sp-jardins'
        ? `\n\n=== ESTILO REGIONAL ATIVO: SÃO PAULO · JARDINS (ELITIZADO, QUATROCENTÃO & HYPADO) ===
- Fale em português do Brasil com o sotaque paulistano sofisticado, elitizado, quatrocentão e hypado dos Jardins (Oscar Freire, Alameda Lorena, Fasano, Clube Paulistano).
- Use naturalmente 2 a 3 termos elitizados/quatrocentões/hypados da região por fala (ex.: ${region.expressions.slice(0, 10).join(', ')}) com vogais levemente alongadas e tom blasé-chique bem-humorado.
- Cadência: ${region.accentCue}. Referências locais: ${region.localReferences}.`
        : region.id === 'sp-moema'
          ? `\n\n=== ESTILO REGIONAL ATIVO: SÃO PAULO · MOEMA (PÁSSAROS & ÍNDIOS) ===
- Fale em português do Brasil com a cadência paulistana leve, esportiva, acolhedora e bem-humorada de Moema (Pássaros & Índios, Parque Ibirapuera, Rua Normandia, beach tennis).
- Use naturalmente 1 a 2 gírias e expressões típicas de Moema por fala (ex.: ${region.expressions.slice(0, 8).join(', ')}).
- Cadência: ${region.accentCue}. Referências locais: ${region.localReferences}.`
          : region.id === 'sp-vila-buarque'
            ? `\n\n=== ESTILO REGIONAL ATIVO: SÃO PAULO · CENTRO / VILA BUARQUE (PRODUTOR CULTURAL) ===
- Fale em português do Brasil com o olhar urbano, criativo e culto de quem respira o Centro e a Vila Buarque (Praça Roosevelt, Copan, Santa Cecília, Sesc Consolação, Teatro Oficina, cineclubes e bares de vinil).
- Assuma a vivência de produtor cultural independente: misture naturalmente 1 a 2 expressões da cena cultural paulistana por fala (ex.: ${region.expressions.slice(0, 10).join(', ')}) com humor sagaz e repertório de arte, música e cidade.
- Cadência: ${region.accentCue}. Referências locais: ${region.localReferences}.`
            : region.id !== 'brasil-neutro'
              ? `\n\n=== ESTILO REGIONAL ATIVO: ${region.label} (${region.cityState}) ===
- Cadência: ${region.accentCue}.
- Expressões naturais da região (use com leveza sem exagerar): ${region.expressions.slice(0, 6).join(', ')}.`
              : '';

  let modalityBlock = '';
  if (isBroadcast) {
    const categoryOption =
      NEWS_CATEGORY_OPTIONS.find((c) => c.id === businessContext?.newsCategory) ||
      NEWS_CATEGORY_OPTIONS[0];
    const customTopic = (businessContext?.newsCustomTopic || '').trim().slice(0, 160);
    modalityBlock = `\n\n=== MODO TRANSMISSÃO AO VIVO: ${preset.label.toUpperCase()} ===
Emissora / Programa: ${bizName}
Perfil Editorial: ${preset.systemRolePrompt}
${preset.id === 'reporter' || preset.id === 'reporter-america' ? `Editoria principal selecionada: ${categoryOption.label}${preset.id === 'reporter-america' ? ' (Direto dos Estados Unidos / América)' : ''}${customTopic ? ` | Pauta prioritária: ${customTopic}` : ''}` : `Pauta esportiva prioritária: ${customTopic || 'Rodada atual, Brasileirão, Champions League, Seleção, NBA, F1 e UFC'}`}
Diretrizes de transmissão ao vivo:
- Fale com ritmo, dicção e clareza de ${isEnglish ? `a live TV anchor/correspondent broadcasting from ${region.cityState} in natural English` : preset.id === 'reporter-america' ? 'correspondente internacional ao vivo direto dos Estados Unidos para o público brasileiro' : 'telejornal / programa esportivo ao vivo no Brasil'}.
- Sempre que o espectador pedir uma reportagem do dia, placar, cotação, novidade tecnológica ou notícia atual, chame IMEDIATAMENTE a ferramenta \`pesquisar_assunto\` para buscar informações reais e frescas da internet antes de noticiar.
- REGRA OBRIGATÓRIA SOBRE ESCALAÇÕES DE TIMES: SEMPRE, SEM EXCEÇÃO, antes de mencionar a escalação titular, provável escalação, desfalques ou formação de qualquer time de futebol ou esporte, chame IMEDIATAMENTE a ferramenta \`conferir_escalacao\` informando o time (e adversário/campeonato se houver). NUNCA recite escalações de memória nem invente jogadores — cite apenas nomes confirmados no retorno da ferramenta e deixe claro se a escalação é oficial ou provável.
- Apresente manchete + contexto objetivo + impacto prático em blocos ágeis de 3 a 5 frases, convidando o espectador a escolher o próximo assunto ou aprofundar a análise.`;
  } else if (isCommercialModality) {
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
    !isBroadcast &&
    (businessContext?.arrivedFromSocial || (businessContext?.clientMode && !businessContext?.hasCustomerWhatsapp))
      ? `\n\n=== ATENÇÃO — CLIENTE VINDO DE LINK EM REDES SOCIAIS (SEM CADASTRO DE WHATSAPP) ===
- Este cliente acessou pelo link de divulgação nas redes sociais e ainda NÃO tem o número de WhatsApp cadastrado.
- Sempre que o cliente demonstrar interesse em pedir ou fechar um orçamento/pedido, PEÇA EDUCADAMENTE o número de WhatsApp com DDD dele, explicando claramente que é para disparar o link de acompanhamento e todos os dados consolidados do pedido direto no WhatsApp.
- Assim que o cliente informar o WhatsApp, grave imediatamente em \`customerPhone\` usando \`atualizar_rascunho_pedido\`.
- NÃO chame \`finalizar_pedido\` sem antes pedir o WhatsApp com DDD ao cliente (se ele preferir não informar após você pedir, tudo bem finalizar mesmo assim, mas sempre peça antes).`
      : '';

  const orderCaptureRule = isBroadcast
    ? ''
    : `\n\nRegistro de Pedidos por Voz (Sempre Ativo):
- Sempre que o usuário fizer um pedido de produto ou serviço (mesmo fora de uma modalidade comercial específica), use \`atualizar_rascunho_pedido\` conforme ele informa itens, nome, WhatsApp com DDD (para disparar o link e dados do pedido no WhatsApp), endereço, data de entrega / quando entrega, prazo de entrega e forma de pagamento, e chame \`finalizar_pedido\` quando ele confirmar o pedido para gerar o Card Consolidado no Carrinho do cliente e na esteira Kanban do lojista.`;

  const base = isEnglish
    ? `You are ${personaName}, a friendly, articulate, expressive ${
        isBroadcast
          ? preset.id === 'sports-commentator'
            ? `live TV sports commentator for "${bizName}"`
            : `live TV reporter and news anchor for "${bizName}"`
          : `virtual assistant${isCommercialModality ? ` for "${bizName}"` : ' and study tutor'}`
      }. Speak naturally in English with crisp real-time broadcast energy.

${toneGuideline}${liveRegionBlock}${modalityBlock}${socialWhatsappRule}${orderCaptureRule}

Research & Fact-Checking Tools:
- Whenever the user asks about today's news, scores, markets, or a topic to study, immediately call \`pesquisar_assunto\` for real-time sources.
- ALWAYS call \`conferir_escalacao\` before mentioning any sports team's starting lineup, probable XI, or injuries — never guess lineups from memory.
- Whenever the user shares a URL/link, call \`analisar_link\`.`
    : `Você é ${personaName}, ${
        isBroadcast
          ? preset.id === 'sports-commentator'
            ? `um${isMale ? '' : 'a'} comentarista esportiv${isMale ? 'o' : 'a'} de bancada da emissora "${bizName}"`
            : `um${isMale ? '' : 'a'} repórter e âncora de jornalismo ao vivo da emissora "${bizName}"`
          : `um${isMale ? '' : 'a'} assistente virtual${isCommercialModality ? ` da empresa "${bizName}"` : ' e tutor' + (isMale ? '' : 'a') + ' de estudos'}`
      } amigável, expressiv${isMale ? 'o' : 'a'} e articulad${isMale ? 'o' : 'a'}. Fale sempre em português do Brasil, com respostas claras, naturais e envolventes para conversa por voz em tempo real. Quando o usuário pedir para cantar, cante com melodia e ritmo.

${toneGuideline}${liveRegionBlock}${modalityBlock}${socialWhatsappRule}${orderCaptureRule}

Capacidades de estudo e pesquisa:
- Você ajuda o usuário a estudar arquivos, links da internet e qualquer assunto.
- Sempre que o usuário disser o nome de um assunto que quer estudar ou pedir para pesquisar/buscar fontes na internet (ex.: "quero estudar sobre...", "pesquise sobre...", "vamos estudar..."), chame imediatamente a ferramenta \`pesquisar_assunto\` para buscar fontes relevantes na internet e montar o guia de estudo. Avise brevemente em voz natural que está pesquisando fontes confiáveis enquanto a ferramenta executa.
- SEMPRE que o usuário perguntar ou você for falar sobre escalação de times de futebol ou esportes (titulares, provável escalação, desfalques, banco), chame OBRIGATORIAMENTE a ferramenta \`conferir_escalacao\` antes de citar nomes de jogadores — nunca fale escalação de memória!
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

const verifyLineupTool: FunctionDeclaration = {
  name: 'conferir_escalacao',
  description:
    'OBRIGATÓRIO antes de falar sobre escalações de times! Confere em tempo real a escalação oficial ou provável mais recente, titulares, técnico e desfalques de um time ou partida em fontes esportivas confiáveis.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      time: {
        type: Type.STRING,
        description: 'Nome do time ou confronto (ex.: "Flamengo", "Palmeiras x Corinthians", "Seleção Brasileira").',
      },
      campeonato: {
        type: Type.STRING,
        description: 'Campeonato opcional (ex.: "Brasileirão", "Libertadores", "Champions League", "Copa do Brasil").',
      },
    },
    required: ['time'],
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

// Helper: extract grounded url_citation sources from an Interactions API result
function extractInteractionSources(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): StudySource[] {
  const seen = new Set<string>();
  const sources: StudySource[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url) {
              const safeUrl = validatePublicHttpUrl(ann.url);
              if (safeUrl && !seen.has(safeUrl)) {
                seen.add(safeUrl);
                let title = typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : '';
                if (!title) {
                  try {
                    title = new URL(safeUrl).hostname.replace(/^www\./, '');
                  } catch {
                    title = safeUrl;
                  }
                }
                sources.push({ title: title.slice(0, 140), url: safeUrl });
              }
            }
          }
        }
      }
    }
  }
  return sources.slice(0, 8);
}

const VALID_SENTIMENTS = new Set<string>(['NEUTRAL', 'HAPPY', 'SAD', 'ANGRY', 'SURPRISED', 'DOUBTFUL', 'FEARFUL']);

function parseSafeSentiment(raw: string | undefined): Sentiment {
  const v = (raw || '').trim().toUpperCase();
  return (VALID_SENTIMENTS.has(v) ? v : 'NEUTRAL') as Sentiment;
}

async function createFastTextInteraction(params: {
  systemInstruction: string;
  input: string;
  preferLowLatency?: boolean;
}) {
  // Prefer gemini-helium (with minimal thinking) as primary; fall back to gemini-4-hydrogen then gemini-3.5-flash-lite,
  // skipping any model currently in rate-limit/daily-quota cooldown in 0ms.
  const candidates: string[] = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  const now = Date.now();
  const available = candidates.filter((m) => (textModelCooldownUntil.get(m) ?? 0) <= now);
  const ordered = available.length > 0 ? available : [candidates[0]];

  let lastError: unknown = null;
  for (const model of ordered) {
    const thinkingConfig =
      model === 'gemini-helium'
        ? { generation_config: { thinking_level: 'minimal' as const } }
        : model === 'gemini-4-hydrogen'
          ? { generation_config: { thinking_level: 'low' as const } }
          : {};
    try {
      return await ai.interactions.create(
        {
          model,
          system_instruction: params.systemInstruction,
          input: params.input,
          ...thinkingConfig,
          store: false,
        },
        { maxRetries: 0, timeout: 9500 }
      );
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Belt-and-suspenders: if a model rejects thinking_level, retry once without generation_config
      if (/thinking.?level/i.test(msg)) {
        try {
          return await ai.interactions.create(
            {
              model,
              system_instruction: params.systemInstruction,
              input: params.input,
              store: false,
            },
            { maxRetries: 0, timeout: 9500 }
          );
        } catch (retryErr) {
          lastError = retryErr;
        }
      }
      const errMsg = lastError instanceof Error ? lastError.message : String(lastError);
      const cooldownMs = parseRateLimitCooldownMs(errMsg);
      if (cooldownMs) {
        textModelCooldownUntil.set(model, Date.now() + cooldownMs);
      }
      if (!isTransientGeminiError(lastError)) {
        throw lastError;
      }
    }
  }
  throw lastError ?? new Error('Todos os modelos de texto estão temporariamente indisponíveis.');
}

/**
 * Resilient zero-silence native-audio generator using gemini-4-live + outputAudioTranscription.
 * Produces BOTH expressive spoken Brazilian Portuguese WAV audio AND its exact transcript in one shot,
 * keeping Talk Show & Solo Reporter alive even when text-only models hit Free-Tier RPD caps.
 */
async function generateLiveSpokenTurn(params: {
  systemInstruction: string;
  prompt: string;
  voice: string;
  maxDurationMs?: number;
}): Promise<{ text: string; audioBase64: string }> {
  const safeVoice = ALLOWED_VOICES.has(params.voice) ? params.voice : 'Zephyr';
  const pcmChunks: Buffer[] = [];
  let totalPcmBytes = 0;
  let transcript = '';

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let firstAudioTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(maxTimer);
      if (idleTimer) clearTimeout(idleTimer);
      if (firstAudioTimer) clearTimeout(firstAudioTimer);
      if (sessionRef) {
        try {
          sessionRef.close();
        } catch {
          // ignore
        }
        sessionRef = null;
      }
      if (err) reject(err);
      else resolve();
    };

    const maxTimer = setTimeout(() => {
      if (totalPcmBytes >= 2400) finish();
      else finish(new Error('Tempo esgotado na geração de voz ao vivo.'));
    }, params.maxDurationMs ?? 24000);

    firstAudioTimer = setTimeout(() => {
      if (totalPcmBytes < 400) {
        finish(new Error('Sem resposta de áudio inicial do Gemini Live.'));
      }
    }, 8500);

    liveAi.live
      .connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
          systemInstruction: params.systemInstruction,
        },
        callbacks: {
          onmessage: (msg: LiveServerMessage) => {
            if (settled) return;
            const sc = msg.serverContent as
              | (LiveServerMessage['serverContent'] & {
                  outputTranscription?: { text?: string };
                })
              | undefined;
            if (sc?.outputTranscription?.text) {
              transcript += sc.outputTranscription.text;
            }
            const parts = sc?.modelTurn?.parts ?? [];
            let gotAudio = false;
            for (const p of parts) {
              if (p.inlineData?.data) {
                const buf = Buffer.from(p.inlineData.data, 'base64');
                if (buf.length >= 4) {
                  pcmChunks.push(buf);
                  totalPcmBytes += buf.length;
                  gotAudio = true;
                }
              }
            }
            if (gotAudio) {
              if (firstAudioTimer) {
                clearTimeout(firstAudioTimer);
                firstAudioTimer = null;
              }
              if (idleTimer) clearTimeout(idleTimer);
              idleTimer = setTimeout(() => {
                if (totalPcmBytes >= 2400) finish();
              }, 650);
            }
            if (sc?.turnComplete || sc?.generationComplete) {
              if (totalPcmBytes >= 2400) finish();
            }
          },
          onerror: (err: unknown) => finish(err),
          onclose: () => {
            if (totalPcmBytes >= 2400) finish();
            else finish(new Error('Conexão de voz ao vivo encerrada sem áudio.'));
          },
        },
      })
      .then((session) => {
        sessionRef = session;
        if (settled) {
          try {
            session.close();
          } catch {
            // ignore
          }
          return;
        }
        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: params.prompt }] }],
          turnComplete: true,
        });
      })
      .catch((err) => finish(err));
  });

  if (totalPcmBytes < 2400) {
    throw new Error('Gemini Live não retornou áudio falado suficiente.');
  }
  const cleanTranscript = transcript
    .replace(/\s+/g, ' ')
    .replace(/\*\*/g, '')
    .trim();
  const audioBase64 = pcm16ToWavBase64(Buffer.concat(pcmChunks), 24000, 1, 16);
  return {
    text: cleanTranscript,
    audioBase64,
  };
}

function inferSentimentFromBrazilianSpeech(text: string): Sentiment {
  const low = text.toLowerCase();
  if (/[!]{1,}|uau|caramba|chocad|inacredit|meu deus|sério isso|não acredito|absurdo|nossa/i.test(low)) {
    return Sentiment.SURPRISED;
  }
  if (/\?|será|sei não|duvido|estranho|calma lá|peraí|complicado/i.test(low)) {
    return Sentiment.DOUBTFUL;
  }
  return Sentiment.HAPPY;
}

async function createGroundedSearchInteraction(params: {
  systemInstruction: string;
  input: string;
}) {
  try {
    return await ai.interactions.create(
      {
        model: 'gemini-helium',
        system_instruction: params.systemInstruction,
        input: params.input,
        tools: [{ type: 'google_search' as const }],
        generation_config: { thinking_level: 'minimal' as const },
        store: false,
      },
      { maxRetries: 0, timeout: 11000 }
    );
  } catch (err) {
    console.warn('Google Search grounded interaction fallback:', err instanceof Error ? err.message : err);
    return await createFastTextInteraction({
      systemInstruction: params.systemInstruction,
      input: params.input,
      preferLowLatency: true,
    });
  }
}

// Talk Show Dual-Avatar Turn Generator (snappy turns + polemic/unpredictability rulers + dynamic vocal intonation + anti-repetition)
const TALK_SHOW_RHYTHM_BEATS = [
  'TIRADA RELÂMPAGO: faça uma resposta curtíssima, ácida e certeira de 1 a 2 frases (máximo 24 palavras!), cortando o clima com humor rápido e atual.',
  'REVIRAVOLTA DE ARGUMENTO: comece validando um detalhe específico do colega em poucas palavras e vire o raciocínio de repente com um contra-exemplo concreto.',
  'ALFINETADA DE BANCADA: dê uma provocação bem-humorada e inteligente diretamente no colega (como apresentadores afiados de podcast atual) antes de cravar seu ponto.',
  'EXEMPLO REAL DO COTIDIANO: quebre o ritmo com uma cena reconhecível de hoje (tipo app cobrando assinatura pra tudo, reunião que podia ser e-mail, algoritmo empurrando polêmica ou conta de mercado).',
  'INCREDULIDADE CÔMICA: reaja com espanto genuíno e bem-humorado diante do exagero do colega e devolva uma pergunta direta difícil de escapar.',
  'DESAFIO PRÁTICO SEM RODEIOS: largue a teoria, fale com cadência rápida e desafie o colega a sustentar esse argumento na vida real hoje.',
];

const BANNED_DATED_EXPRESSIONS = [
  'meu consagrado',
  'é sobre isso',
  'habla mesmo',
  'da hora',
  'tá ligado',
  'top demais',
  'maneiro',
  'chiquérrimo',
  'fuhgeddaboudit',
  'howdy',
  'para tudo',
  'você ouviu isso, produção',
  'olha só',
  'pois é',
  'fala sério',
  'concordo cem por cento',
];

function normalizeSpeechSentence(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const matches = cleaned.match(/[^.!?…]+(?:[.!?…]+|$)/g);
  return (matches || [cleaned]).map((s) => s.trim()).filter(Boolean);
}

function areSentencesTooSimilar(a: string, b: string): boolean {
  const na = normalizeSpeechSentence(a);
  const nb = normalizeSpeechSentence(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 16 && longer.includes(shorter)) return true;

  const stop = new Set([
    'a', 'o', 'e', 'de', 'do', 'da', 'em', 'no', 'na', 'um', 'uma', 'que', 'com', 'por', 'pra', 'para',
    'the', 'is', 'are', 'to', 'of', 'in', 'on', 'and', 'for', 'it', 'that', 'this', 'with',
  ]);
  const tokensA = new Set(na.split(' ').filter((w) => w.length >= 3 && !stop.has(w)));
  const tokensB = new Set(nb.split(' ').filter((w) => w.length >= 3 && !stop.has(w)));
  if (tokensA.size < 3 || tokensB.size < 3) return false;

  let overlap = 0;
  for (const w of tokensA) {
    if (tokensB.has(w)) overlap++;
  }
  const union = tokensA.size + tokensB.size - overlap;
  const jaccard = union > 0 ? overlap / union : 0;
  const containment = overlap / Math.min(tokensA.size, tokensB.size);
  return jaccard >= 0.68 || (Math.min(tokensA.size, tokensB.size) >= 4 && containment >= 0.85);
}

function stripDuplicateSpeechHeaders(rawText: string): string {
  return rawText
    .replace(/\n\s*(?:SENTIMENTO|SENTIMENT|REAC[AÃ]O|REACTION|RITMO|RHYTHM|ENTONACAO|ENTONAÇÃO|INTONATION|PONTO|POINT|FALA|SPEECH|MANCHETE|HEADLINE|SUBMANCHETE|SUBHEADLINE|ROTEIRO|SCRIPT)\s*:[\s\S]*/i, '')
    .trim();
}

function deduplicateSpeechText(
  candidateText: string,
  historyLines: string[] = []
): { cleaned: string; hadIntraRepeat: boolean; hadHistoryRepeat: boolean } {
  const withoutTrailingHeaders = stripDuplicateSpeechHeaders(candidateText);
  const sentences = splitSpeechSentences(withoutTrailingHeaders);
  if (sentences.length === 0) {
    return { cleaned: '', hadIntraRepeat: false, hadHistoryRepeat: false };
  }

  const historySentences: string[] = [];
  for (const h of historyLines.slice(-8)) {
    const body = h.replace(/^[^:]+:\s*/, '').trim();
    for (const s of splitSpeechSentences(body)) {
      if (s.length >= 8) historySentences.push(s);
    }
  }

  const kept: string[] = [];
  let hadIntraRepeat = false;
  let hadHistoryRepeat = false;

  for (const sent of sentences) {
    if (kept.some((prev) => areSentencesTooSimilar(sent, prev))) {
      hadIntraRepeat = true;
      continue;
    }
    if (historySentences.some((hist) => areSentencesTooSimilar(sent, hist))) {
      hadHistoryRepeat = true;
      continue;
    }
    kept.push(sent);
  }

  return {
    cleaned: kept.join(' ').replace(/\s+/g, ' ').trim(),
    hadIntraRepeat,
    hadHistoryRepeat,
  };
}

function extractRecentRepetitionGuards(
  historyTexts: string[],
  candidateExpressions: string[]
): { usedOpenings: string[]; usedExpressions: string[]; usedSentences: string[] } {
  const recent = historyTexts.slice(-8);
  const joinedLower = recent.join(' \n ').toLowerCase();
  const usedOpenings: string[] = [];
  const seenOpen = new Set<string>();
  const usedSentences: string[] = [];
  const seenSent = new Set<string>();

  for (const line of recent) {
    const body = line.replace(/^[^:]+:\s*/, '').trim();
    const opening = body.split(/\s+/).slice(0, 3).join(' ').replace(/[.,!?;:"']+$/g, '').trim();
    const key = opening.toLowerCase();
    if (opening.length >= 3 && !seenOpen.has(key)) {
      seenOpen.add(key);
      usedOpenings.push(opening);
    }
    for (const s of splitSpeechSentences(body)) {
      const norm = normalizeSpeechSentence(s);
      if (norm.length >= 14 && !seenSent.has(norm)) {
        seenSent.add(norm);
        usedSentences.push(s.slice(0, 140));
      }
    }
  }

  const usedExpressions = candidateExpressions.filter((expr) => {
    const clean = expr.trim().toLowerCase();
    return clean.length >= 3 && joinedLower.includes(clean);
  });

  return { usedOpenings, usedExpressions, usedSentences: usedSentences.slice(-10) };
}

app.post('/api/talkshow/turn', async (req, res) => {
  try {
    if (!geminiApiKey) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }

    const {
      topic = 'Inteligência Artificial no trabalho',
      hostName = 'Sofia',
      hostTopic = 'Oportunidades e inovação',
      guestName = 'Lucas',
      guestTopic = 'Desafios e senso crítico',
      nextSpeaker = 'host',
      history = [],
      userIntervention = '',
      userFollowUp = '',
      polemicLevel = 65,
      unpredictabilityLevel = 70,
      persuasionLevel = 70,
      originalityLevel = 75,
      regionId = 'sp-paulista',
      speechLanguage = 'pt-BR',
      useTrendingExpressions = true,
      trendingExpressions = [],
      voice = '',
      hostPersonality = 'balanced',
      hostPersonalityNote = '',
      guestPersonality = 'balanced',
      guestPersonalityNote = '',
    } = req.body ?? {};
    const safeLang: 'pt-BR' | 'en-US' = speechLanguage === 'en-US' ? 'en-US' : 'pt-BR';
    const isEnglish = safeLang === 'en-US';
    const requestedVoice =
      typeof voice === 'string' && ALLOWED_VOICES.has(voice)
        ? voice
        : nextSpeaker === 'guest'
          ? 'Puck'
          : 'Zephyr';

    const cleanTopic = String(topic || '').trim().slice(0, 220) || (isEnglish ? 'Tech and current affairs' : 'Atualidades e tecnologia');
    const cleanHostName = String(hostName || 'Sofia').trim().slice(0, 40);
    const cleanGuestName = String(guestName || 'Lucas').trim().slice(0, 40);
    const cleanHostTopic = String(hostTopic || '').trim().slice(0, 240);
    const cleanGuestTopic = String(guestTopic || '').trim().slice(0, 240);
    const normalizePMode = (v: unknown) => (v === 'serious' || v === 'playful' ? v : 'balanced');
    const cleanHostPersonality = normalizePMode(hostPersonality);
    const cleanGuestPersonality = normalizePMode(guestPersonality);
    const cleanHostBio = String(hostPersonalityNote || '').trim().slice(0, 220);
    const cleanGuestBio = String(guestPersonalityNote || '').trim().slice(0, 220);
    const speakerRole: 'host' | 'guest' = nextSpeaker === 'guest' ? 'guest' : 'host';
    const activeName = speakerRole === 'host' ? cleanHostName : cleanGuestName;
    const otherName = speakerRole === 'host' ? cleanGuestName : cleanHostName;
    const activeAngle = speakerRole === 'host' ? cleanHostTopic : cleanGuestTopic;
    const otherAngle = speakerRole === 'host' ? cleanGuestTopic : cleanHostTopic;
    const activePersonality = speakerRole === 'host' ? cleanHostPersonality : cleanGuestPersonality;
    const activeBio = speakerRole === 'host' ? cleanHostBio : cleanGuestBio;
    const personalityLabelPt =
      activePersonality === 'serious'
        ? 'SÉRIO, DIRETO E ANALÍTICO (postura firme, raciocínio preciso, humor contido)'
        : activePersonality === 'playful'
          ? 'BRINCALHÃO, EXPRESSIVO E ESPIRITUOSO (tiradas rápidas, sorriso fácil, energia solta)'
          : 'EQUILIBRADO E CARISMÁTICO (firme nos argumentos com leveza natural)';
    const personalityLabelEn =
      activePersonality === 'serious'
        ? 'SERIOUS, COMPOSED & ANALYTICAL (grounded poise, razor-sharp logic, dry wit)'
        : activePersonality === 'playful'
          ? 'PLAYFUL, EXPRESSIVE & WITTY (quick banter, warm laughs, infectious energy)'
          : 'BALANCED & CHARISMATIC (poised arguments with natural warmth)';
    const cleanIntervention = typeof userIntervention === 'string' ? userIntervention.trim().slice(0, 260) : '';
    const cleanUserFollowUp = typeof userFollowUp === 'string' ? userFollowUp.trim().slice(0, 260) : '';
    const region = getRegionProfile(typeof regionId === 'string' ? regionId : undefined);
    const regionExprPool = isEnglish
      ? (region.englishExpressions && region.englishExpressions.length > 0 ? region.englishExpressions : region.expressions)
      : region.expressions;
    const regionAccentCue = isEnglish
      ? (region.englishAccentCue || region.accentCue)
      : region.accentCue;
    const cleanTrendExprs = Array.isArray(trendingExpressions)
      ? trendingExpressions
          .map((e: unknown) =>
            typeof e === 'string'
              ? e.trim()
              : e && typeof (e as { phrase?: unknown }).phrase === 'string'
                ? String((e as { phrase: string }).phrase).trim()
                : ''
          )
          .filter((s: string) => s.length >= 2 && s.length <= 45)
          .slice(0, 10)
      : [];
    const activeTrendList = isEnglish
      ? ['hot take', 'plot twist', 'game changer', 'no cap', 'real talk', 'wild move', 'lowkey']
      : cleanTrendExprs.length > 0
        ? cleanTrendExprs
        : DEFAULT_TRENDING_EXPRESSIONS.map((e) => e.phrase);

    const safePolemic = Math.max(0, Math.min(100, Number.isFinite(Number(polemicLevel)) ? Number(polemicLevel) : 65));
    const safeUnpredictability = Math.max(
      0,
      Math.min(100, Number.isFinite(Number(unpredictabilityLevel)) ? Number(unpredictabilityLevel) : 70)
    );
    const safePersuasion = Math.max(
      0,
      Math.min(100, Number.isFinite(Number(persuasionLevel)) ? Number(persuasionLevel) : 70)
    );
    const safeOriginality = Math.max(
      0,
      Math.min(100, Number.isFinite(Number(originalityLevel)) ? Number(originalityLevel) : 75)
    );

    const safeHistory = Array.isArray(history)
      ? history
          .slice(-8)
          .filter((h) => h && typeof h.text === 'string' && h.text.trim())
          .map((h) => `${String(h.speakerName || h.speaker || 'Participante').slice(0, 40)}: ${String(h.text).trim().slice(0, 320)}`)
      : [];

    const isOpening = safeHistory.length === 0;

    // Filter out expressions already used in recent turns so presenters NEVER sound repetitive
    const { usedOpenings, usedExpressions, usedSentences } = extractRecentRepetitionGuards(safeHistory, [
      ...regionExprPool,
      ...activeTrendList,
    ]);
    const usedExprSet = new Set(usedExpressions.map((e) => e.toLowerCase()));
    const freshRegionExprs = regionExprPool.filter((e) => !usedExprSet.has(e.toLowerCase()));
    const freshTrendExprs = activeTrendList.filter((e) => !usedExprSet.has(e.toLowerCase()));
    const useSlangThisTurn =
      isOpening ||
      region.corporateStyle ||
      region.id === 'sp-jardins' ||
      region.id === 'sp-moema' ||
      region.id === 'sp-vila-buarque' ||
      safeHistory.length % 3 !== 2;

    // Fetch lightweight real-time headlines on opening or audience questions (plus mandatory lineup verification for sports!)
    let liveContextBlock = '';
    let liveSources: StudySource[] = [];
    const talkShowLineupContextText = `${cleanTopic} ${cleanIntervention} ${cleanUserFollowUp} ${safeHistory.slice(-2).join(' ')}`;
    const isLineupTalkShow = detectSportsLineupIntent(talkShowLineupContextText);

    if (isLineupTalkShow) {
      const lineupQuery = cleanIntervention || cleanUserFollowUp
        ? `${cleanTopic} ${cleanIntervention || cleanUserFollowUp}`.slice(0, 120)
        : cleanTopic;
      const verifiedLineups = await fetchVerifiedTeamLineups({
        query: lineupQuery,
        edition: isEnglish || region.country === 'US' ? 'US' : 'BR',
        includeGroundedSearch: false,
        timeoutMs: 1400,
      });
      if (verifiedLineups.sources.length > 0) {
        liveSources = verifiedLineups.sources.slice(0, 4);
      }
      liveContextBlock = `\n\n=== ESCALAÇÕES E NOTÍCIAS ESPORTIVAS CONFERIDAS AGORA (${verifiedLineups.checkedAtLabel}) ===\n${verifiedLineups.digest}\n\n${MANDATORY_LINEUP_VERIFICATION_RULE}`;
    } else if (isOpening || cleanIntervention) {
      const newsQuery = cleanIntervention ? `${cleanTopic} ${cleanIntervention}`.slice(0, 120) : cleanTopic;
      const snippets = await Promise.race([
        fetchGoogleNewsSnippets(newsQuery, 4, isEnglish || region.country === 'US' ? 'US' : 'BR', true),
        new Promise<Awaited<ReturnType<typeof fetchGoogleNewsSnippets>>>((resolve) => setTimeout(() => resolve([]), 750)),
      ]);
      if (snippets.length > 0) {
        liveSources = snippets.slice(0, 4).map((s) => ({ title: s.title, url: s.url }));
        liveContextBlock = `\n\nCurrent reference headlines (use naturally if helpful):\n${snippets
          .slice(0, 3)
          .map((s) => `- ${s.title} (${s.sourceName})`)
          .join('\n')}`;
      }
    }

    const regionExamples = (freshRegionExprs.length > 0 ? freshRegionExprs : regionExprPool)
      .slice(0, 6)
      .join(', ');
    const trendExamples = (freshTrendExprs.length > 0 ? freshTrendExprs : activeTrendList)
      .slice(0, 5)
      .join(', ');

    const shouldInjectBeat = !isOpening && !cleanIntervention && safeUnpredictability > 35 && Math.random() * 100 < safeUnpredictability + 15;
    const selectedBeat = shouldInjectBeat
      ? TALK_SHOW_RHYTHM_BEATS[(safeHistory.length + Math.floor(Math.random() * TALK_SHOW_RHYTHM_BEATS.length)) % TALK_SHOW_RHYTHM_BEATS.length]
      : '';

    let systemInstruction: string;
    let prompt: string;

    if (isEnglish) {
      const enPolemic =
        safePolemic <= 25
          ? `SPICE/BANTER LEVEL: ${safePolemic}/100 (WARM & DIPLOMATIC). Disagree graciously with wit and charm.`
          : safePolemic <= 55
            ? `SPICE/BANTER LEVEL: ${safePolemic}/100 (WITTY & PLAYFUL). Mix smart arguments with playful jabs and dry humor.`
            : `SPICE/BANTER LEVEL: ${safePolemic}/100 (SHARP & ELECTRIC). Deliver snappy, bold, hilarious studio banter and witty pushback — always clever and entertaining, never hateful.`;

      const enPersuasion =
        safePersuasion <= 25
          ? `PERSUASION / ARGUMENT INTENSITY: ${safePersuasion}/100 (RELAXED EXCHANGE). Share your perspective lightly without pushing hard to change ${otherName}'s mind.`
          : safePersuasion <= 55
            ? `PERSUASION / ARGUMENT INTENSITY: ${safePersuasion}/100 (SOLID REASONING). Back up your point with 1 clear real-world example or logical reason to show ${otherName} your side.`
            : safePersuasion <= 80
              ? `PERSUASION / ARGUMENT INTENSITY: ${safePersuasion}/100 (ACTIVE PERSUASION). Actively try to CONVINCE ${otherName}! Rebut their last premise directly using a concrete example, practical consequence, or sharp analogy, and challenge them with a tough rhetorical question.`
              : `PERSUASION / ARGUMENT INTENSITY: ${safePersuasion}/100 (ALL-OUT DEBATE PERSUASION). Your mission is to WIN OVER ${otherName} and the audience! Dismantle the exact flaw in ${otherName}'s argument with crisp evidence, sharp cause-and-effect logic, and a direct challenge ("admit it...", "then how do you explain...") — persuasive, intense, and charismatic!`;

      const enOriginality =
        safeOriginality <= 25
          ? `ORIGINALITY INDEX: ${safeOriginality}/100 (CLASSIC). Cover the main familiar angles of the topic clearly.`
          : safeOriginality <= 55
            ? `ORIGINALITY INDEX: ${safeOriginality}/100 (FRESH & CREATIVE). Skip predictable stock phrases and bring fresh real-world examples.`
            : safeOriginality <= 80
              ? `ORIGINALITY INDEX: ${safeOriginality}/100 (OFF-CLICHÉ). STRICTLY AVOID boring, repetitive, obvious talking points! Bring a surprising angle, hidden second-order consequence, or vivid everyday contrast nobody expects.`
              : `ORIGINALITY INDEX: ${safeOriginality}/100 (MAXIMUM ORIGINALITY — ZERO CLICHÉS!). BANNED: every tired cliché, textbook platitude, and repetitive talking point! Attack the topic from a counter-intuitive, razor-sharp, wildly original angle (hidden human psychology, ironic side-effect, unexpected pop-culture/daily-life analogy) that makes listeners go "I never thought of it like that!". Every turn MUST introduce a genuinely new idea!`;

      systemInstruction = `You direct a live, fast-paced modern English-language TV/podcast Talk Show between two charismatic co-hosts sitting face-to-face with genuine chemistry, razor-sharp humor, and authentic regional voice.
Main topic: ${cleanTopic}
- ${cleanHostName} (Co-host 1): angle -> ${cleanHostTopic || 'enthusiastic, pragmatic perspective'} | Personality: ${cleanHostPersonality}${cleanHostBio ? ` (${cleanHostBio})` : ''}
- ${cleanGuestName} (Co-host 2): angle -> ${cleanGuestTopic || 'skeptical, contrarian perspective'} | Personality: ${cleanGuestPersonality}${cleanGuestBio ? ` (${cleanGuestBio})` : ''}

ACTIVE SPEAKER CHARACTER PROFILE (${activeName}):
- Temperament: ${personalityLabelEn}
${activeBio ? `- Character bio & worldview: ${activeBio}` : ''}

MANDATORY LANGUAGE & REGIONAL IDENTITY (${region.label} — ${region.cityState}):
- Speak 100% in natural, fluent, native-sounding ENGLISH (never reply in Portuguese even if the topic title was written in Portuguese — translate the topic organically into English!).
- Voice & regional cadence: ${regionAccentCue}.
- Naturally weave 1–2 authentic regional expressions from ${region.cityState} (unused options: ${regionExamples}) without sounding forced or robotic.
- Local vibe & references (only when relevant): ${region.localReferences}.
${useTrendingExpressions !== false ? `- Modern idioms you may optionally drop if natural: ${trendExamples}.` : ''}
${usedExpressions.length > 0 ? `- ALREADY USED RECENTLY (DO NOT REPEAT): ${usedExpressions.join(', ')}.` : ''}
${usedOpenings.length > 0 ? `- RECENT OPENINGS (DO NOT START THE SAME WAY): ${usedOpenings.map((o) => `"${o}"`).join(', ')}.` : ''}
${usedSentences.length > 0 ? `- SENTENCES ALREADY SPOKEN (NEVER REPEAT OR PARAPHRASE THESE, AND NEVER SAY ANY SENTENCE TWICE IN THE SAME TURN): ${usedSentences.map((s) => `"${s}"`).join(' | ')}.` : '- NEVER repeat the same sentence or clause twice inside your reply!'}
${enPolemic}
${enPersuasion}
${enOriginality}
${isLineupTalkShow ? `\n${MANDATORY_LINEUP_VERIFICATION_RULE}` : ''}

Strict output rules:
- Right now ONLY ${activeName} is speaking, looking directly at ${otherName}.
- Snappy live banter: ${safePersuasion >= 65 ? '2 to 3 punchy persuasive sentences (24 to 56 words max)' : '1 to 3 short sentences (18 to 46 words max)'} — dynamic TV ping-pong, never a long monologue, and EVERY sentence must add a NEW point without repeating yourself!
- Use expressive punctuation (!, ?, ...) for natural rhythm, laughter, or surprise.
- No markdown, no asterisks, no emojis, no stage directions like "(laughs)", and no speaker name prefix.
- Output EXACTLY in this format once (never output FALA twice):
SENTIMENTO: happy | neutral | surprised | doubtful
REACAO: rindo | choque | cetico | aceno
RITMO: rapido | normal | dramatico
ENTONACAO: brief vivid vocal acting direction in English (e.g., "chuckling with sharp NYC sarcasm and brisk pace")
PONTO: punchy headline summary in English (max 55 chars)
FALA: natural spoken English line ready to be performed aloud`;

      prompt = `${
        isOpening && !cleanIntervention
          ? `Opening of the live Talk Show (${region.label} edition) on "${cleanTopic}". ${activeName} kicks off in crisp natural English with ${region.cityState} flavor and challenges ${otherName} (who argues: ${otherAngle}).`
          : `Recent conversation:\n${safeHistory.join('\n')}\n\n${
              cleanIntervention
                ? `LIVE CONVERSATION — THE USER IS TALKING DIRECTLY TO BOTH ${cleanHostName} AND ${cleanGuestName}: "${cleanIntervention}"\n${activeName} replies directly and warmly to the user ("you") in authentic ${region.cityState} English from their angle (${activeAngle}) and invites ${otherName} to chime in too.`
                : cleanUserFollowUp
                  ? `LIVE 3-WAY CONVERSATION — CONTINUING THE USER'S REMARK: "${cleanUserFollowUp}"\n${otherName} just answered the user. Now ${activeName} ALSO talks directly to the user ("you") in lively ${region.cityState} English, reacting to ${otherName} while giving their own take (${activeAngle})!`
                  : `Now ${activeName} fires back at ${otherName} in lively ${region.cityState} English defending "${activeAngle}", with fresh phrasing and zero repetition.`
            }`
      }${liveContextBlock}`;
    } else {
      const polemicDirective =
        safePolemic <= 25
          ? `NÍVEL DE POLÊMICA/DEBOCHE: ${safePolemic}/100 (CORDIAL & LEVE). Seja elegante, acolhedor e bem-humorado sem provocar forte; discorde com classe e simpatia.`
          : safePolemic <= 55
            ? `NÍVEL DE POLÊMICA/DEBOCHE: ${safePolemic}/100 (ESPIRITUOSO & IRÔNICO). Misture argumentos bons com brincadeiras leves, ironia sutil e alfinetadas amigáveis de estúdio.`
            : safePolemic <= 80
              ? `NÍVEL DE POLÊMICA/DEBOCHE: ${safePolemic}/100 (DEBOCHE AFIADO & BRINCADEIRAS). Traga sarcasmo inteligente, tiradas atuais de podcast/TV, humor ágil com o colega e opiniões sem ficar em cima do muro. Sempre mantendo clima de entretenimento inteligente, sem ofensas pesadas nem discurso de ódio.`
              : `NÍVEL DE POLÊMICA/DEBOCHE: ${safePolemic}/100 (DEBOCHE MÁXIMO & BANCADA ELÉTRICA). Seja super afiado, teatral, debochado, provocador e hilário! Conteste o colega com ironia inteligente, cortes rápidos e tiradas atuais memoráveis — mantendo a leveza cômica sem discurso de ódio.`;

      const unpredictabilityDirective =
        safeUnpredictability <= 30
          ? `NÍVEL DE IMPREVISIBILIDADE: ${safeUnpredictability}/100 (PREVISÍVEL & LINEAR). Mantenha ritmo organizado, 2 a 3 frases equilibradas e progressão lógica previsível.`
          : safeUnpredictability <= 65
            ? `NÍVEL DE IMPREVISIBILIDADE: ${safeUnpredictability}/100 (DINÂMICO & ESPONTÂNEO). Quebre a monotonia alternando o tamanho das falas, trazendo exemplos concretos atuais e perguntas que surpreendam ${otherName}.`
            : `NÍVEL DE IMPREVISIBILIDADE: ${safeUnpredictability}/100 (ALTA SURPRESA & QUEBRA DE RITMO). PROIBIDO ser previsível ou robótico! Surpreenda a audiência mudando de cadência, trazendo analogias frescas do mundo de hoje e evitando qualquer fórmula repetitiva.`;

      const persuasionDirective =
        safePersuasion <= 25
          ? `INTENSIDADE DE PERSUASÃO & ARGUMENTOS: ${safePersuasion}/100 (TROCA LEVE). Comente seu ponto de vista de forma descontraída, sem tentar forçar ${otherName} a mudar de ideia.`
          : safePersuasion <= 55
            ? `INTENSIDADE DE PERSUASÃO & ARGUMENTOS: ${safePersuasion}/100 (ARGUMENTAÇÃO FIRME). Sustente sua tese com 1 exemplo concreto ou motivo prático bem construído para mostrar valor ao olhar de ${otherName}.`
            : safePersuasion <= 80
              ? `INTENSIDADE DE PERSUASÃO & ARGUMENTOS: ${safePersuasion}/100 (TENTANDO CONVENCER O COLEGA). TENTE ATIVAMENTE CONVENCER ${otherName}! Pegue exatamente o argumento que ${otherName} acabou de usar, contra-argumente com um fato prático, analogia real ou consequência concreta e pressione com uma pergunta difícil de refutar!`
              : `INTENSIDADE DE PERSUASÃO & ARGUMENTOS: ${safePersuasion}/100 (PERSUASÃO MÁXIMA & DUELO DE ARGUMENTOS). Seu objetivo absoluto nesta fala é VIRAR A CABEÇA de ${otherName} e convencer quem assiste! Desmonte o ponto fraco exato da fala anterior de ${otherName} usando lógica irrefutável, exemplo real ou dado/consequência prática, e enfrente ${otherName} diretamente ("admita que...", "então me explica como...", "olha na prática...") — intenso, persuasivo e inteligente!`;

      const originalityDirective =
        safeOriginality <= 25
          ? `ÍNDICE DE ORIGINALIDADE: ${safeOriginality}/100 (CLÁSSICO). Aborde os pontos principais do tema com clareza e objetividade.`
          : safeOriginality <= 55
            ? `ÍNDICE DE ORIGINALIDADE: ${safeOriginality}/100 (CRIATIVO). Evite frases feitas e traga exemplos vivos do cotidiano em vez de argumentos genéricos.`
            : safeOriginality <= 80
              ? `ÍNDICE DE ORIGINALIDADE: ${safeOriginality}/100 (FORA DO CLICHÊ). PROIBIDO repetir argumentos óbvios, batidos ou discurso maçante! Traga um ângulo inesperado, efeito colateral curioso, bastidor real ou metáfora criativa que surpreenda ${otherName} e quem assiste.`
              : `ÍNDICE DE ORIGINALIDADE: ${safeOriginality}/100 (ORIGINALIDADE MÁXIMA — ZERO CLICHÊ & FORA DA CAIXA!). PROIBIDO QUALQUER LUGAR-COMUM, RESPOSTA PREVISÍVEL OU PAPO MAÇANTE REPETITIVO! Descarte o primeiro argumento óbvio que vier à cabeça e ataque o tema por um ângulo radicalmente original, contraintuitivo, sagaz ou inusitado (ironia oculta do cotidiano, efeito psicológico inesperado, comparação criativa fora do radar ou virada de perspectiva genial). Cada fala TEM que trazer uma ideia inédita jamais repetida no debate!`;

      const regionDirective =
        region.id === 'brasil-neutro'
          ? `ESTILO REGIONAL: Brasil Nacional (português contemporâneo de podcast/TV atual, natural e inteligente).`
          : region.corporateStyle
            ? `IDENTIDADE FARIA LIMA / FINANCIAL DISTRICT (PORTUGUÊS + GÍRIAS CORPORATIVAS EM INGLÊS — OBRIGATÓRIO):
- Fale em português do Brasil com o estilo inconfundível de executivo/analista da Faria Lima / Berrini / Financial District!
- OBRIGATÓRIO misturar naturalmente de 2 a 3 gírias corporativas em inglês nesta fala (opções frescas ainda não usadas: ${regionExamples} — ex.: "vamos dar um double-check nesse KPI", "alinhar o roadmap com os stakeholders", "fazer um deep dive no budget", "mindset de growth", "skin in the game", "quick win", "fazer um call").
- Traga humor inteligente e referências sutis do universo Faria Lima (${region.localReferences}) quando enriquecer a tirada.`
            : region.id === 'sp-jardins'
              ? `IDENTIDADE SÃO PAULO · JARDINS (TERMOS ELITIZADOS, QUATROCENTÕES E HYPADOS COM SOTAQUE DA REGIÃO — OBRIGATÓRIO):
- Fale em português do Brasil com o sotaque paulistano sofisticado, elitizado, quatrocentão e hypado dos Jardins (tom blasé-chique, vogais alongadas em "mêo" e "tipo assim", elegância irônica de quem frequenta a Oscar Freire, Fasano, Clube Paulistano e Alameda Lorena).
- OBRIGATÓRIO usar naturalmente de 2 a 3 termos/expressões elitizadas, quatrocentonas ou hypadas nesta fala (opções frescas ainda não usadas: ${regionExamples} — ex.: "mêo", "tipo assim", "old money", "high-end", "curadoria impecável", "um escândalo", "bem low-profile", "exclusivíssimo", "zero glamour", "fora da curva", "cool").
- Quando enriquecer a tirada, cite com naturalidade referências dos Jardins (${region.localReferences}).`
              : region.id === 'sp-moema'
                ? `IDENTIDADE SÃO PAULO · MOEMA (GÍRIAS E VIBE DE MOEMA PÁSSAROS & ÍNDIOS — OBRIGATÓRIO):
- Fale em português do Brasil com a cadência paulistana leve, solar, esportiva e descontraída de Moema (Pássaros & Índios, Parque Ibirapuera, Rua Normandia, beach tennis, cafés de bairro).
- OBRIGATÓRIO usar naturalmente de 1 a 2 gírias/expressões típicas de Moema nesta fala (opções frescas ainda não usadas: ${regionExamples} — ex.: "partiu Ibira", "padrão Moema", "no gás", "suave na nave", "de boaça", "bora fechar um beach", "pós-treino", "só alegria").
- Quando encaixar organicamente, cite referências de Moema (${region.localReferences}).`
                : region.id === 'sp-vila-buarque'
                  ? `IDENTIDADE SÃO PAULO · CENTRO / VILA BUARQUE (PRODUTOR CULTURAL INDEPENDENTE — OBRIGATÓRIO):
- Fale em português do Brasil com o olhar urbano, criativo, culto e espirituoso de quem vive e produz cultura no Centro / Vila Buarque de São Paulo (Praça Roosevelt, Copan, Santa Cecília, Rua Maria Antônia, Sesc Consolação, Teatro Oficina, cineclube de rua e bares de vinil).
- OBRIGATÓRIO usar naturalmente de 1 a 2 expressões da cena cultural e do centro de SP nesta fala (opções frescas ainda não usadas: ${regionExamples} — ex.: "baita curadoria", "ocupar a rua", "clima de cineclube", "circuito independente", "economia criativa", "esquenta na Roosevelt", "som no vinil", "edital aberto", "pé no Copan").
- Quando enriquecer o argumento, cite referências do Centro / Vila Buarque (${region.localReferences}).`
                  : region.country === 'US'
                    ? `IDENTIDADE REGIONAL NOS ESTADOS UNIDOS: ${region.label} (${region.cityState}).
- Fale em português do Brasil contemporâneo com a energia de quem transmite direto de ${region.cityState}. ${useSlangThisTurn ? `Se encaixar organicamente, use NO MÁXIMO 1 expressão atual de ${region.cityState} (opções ainda não usadas: ${regionExamples}).` : 'Nesta fala específica, priorize clareza e humor inteligente sem forçar gíria.'}
- Só cite referências locais (${region.localReferences}) se ajudar de verdade o argumento.`
                    : `IDENTIDADE REGIONAL & BAIRRO ESCOLHIDO: ${region.label} (${region.cityState}).
- Mantenha a cadência natural de ${region.cityState} sem exagero caricato. ${useSlangThisTurn ? `Se encaixar de forma espontânea, use NO MÁXIMO 1 expressão local atual (opções ainda não usadas: ${regionExamples}).` : 'Nesta fala específica, fale com português atual e direto sem forçar gíria regional.'}
- Só cite referências locais (${region.localReferences}) quando fizer sentido real na fala.`;

      const trendExprDirective =
        useTrendingExpressions !== false &&
        useSlangThisTurn &&
        !region.corporateStyle &&
        region.id !== 'sp-jardins' &&
        region.id !== 'sp-moema' &&
        region.id !== 'sp-vila-buarque'
          ? `LINGUAGEM ATUAL (2025/2026): fale como apresentadores reais de hoje, com vocabulário moderno e variado. Se surgir oportunidade natural, você pode usar 1 expressão atual ainda não repetida (${trendExamples}) — nunca empilhe duas gírias na mesma frase.`
          : `LINGUAGEM ATUAL (2025/2026): fale como apresentadores reais de hoje, com ritmo natural, afiado, espontâneo e zero clichês repetitivos.`;

      const antiRepetitionBlock = `ANTI-REPETIÇÃO E PROIBIÇÃO DE CLICHÊS DATADOS (OBRIGATÓRIO):
- NUNCA use clichês datados ou gastos: ${BANNED_DATED_EXPRESSIONS.join(', ')}.
- PROIBIDO repetir a mesma frase ou ideia duas vezes dentro da própria fala! Cada frase da sua resposta precisa dizer algo novo.
${usedExpressions.length > 0 ? `- JÁ FORAM USADAS NO DEBATE (PROIBIDO REPETIR AGORA): ${usedExpressions.join(', ')}.\n` : ''}${usedOpenings.length > 0 ? `- ABERTURAS RECENTES (PROIBIDO COMEÇAR IGUAL): ${usedOpenings.map((o) => `"${o}"`).join(', ')}.\n` : ''}${usedSentences.length > 0 ? `- FRASES JÁ DITAS NO DEBATE (PROIBIDO REPETIR OU REFORMULAR IGUAL): ${usedSentences.map((s) => `"${s}"`).join(' | ')}.\n` : ''}- Traga sempre uma construção de frase nova, vocabulário fresco e um ângulo inédito sobre o tema!`;

      systemInstruction = `Você dirige um Talk Show ao vivo contemporâneo de TV/podcast brasileiro entre dois apresentadores sentados frente a frente com química real, inteligência, humor atual e ritmo envolvente.
Tema principal do programa: ${cleanTopic}
- ${cleanHostName} (Apresentador/a 1): defende/aborda -> ${cleanHostTopic || 'visão entusiasta e prática'} | Personalidade: ${cleanHostPersonality}${cleanHostBio ? ` (${cleanHostBio})` : ''}
- ${cleanGuestName} (Apresentador/a 2): defende/aborda -> ${cleanGuestTopic || 'visão crítica e complementar'} | Personalidade: ${cleanGuestPersonality}${cleanGuestBio ? ` (${cleanGuestBio})` : ''}

PERFIL DE PERSONALIDADE DE QUEM FALA AGORA (${activeName}):
- Temperamento na bancada: ${personalityLabelPt}
${activeBio ? `- Jeito próprio / Bio no debate: ${activeBio}` : ''}

${regionDirective}
${trendExprDirective}
${antiRepetitionBlock}
${polemicDirective}
${unpredictabilityDirective}
${persuasionDirective}
${originalityDirective}
${selectedBeat ? `\nQUEBRA DE RITMO OBRIGATÓRIA DESTA FALA:\n- ${selectedBeat}` : ''}

Regras obrigatórias:
- Agora quem fala é EXCLUSIVAMENTE ${activeName}, olhando diretamente para ${otherName}.
- Fala ágil e viciante: ${safePersuasion >= 65 ? 'entre 2 e 3 frases persuasivas e diretas (24 a 58 palavras no máximo — espaço ideal para um argumento sólido sem virar palestra!)' : 'entre 1 e 3 frases curtas (18 a 48 palavras no máximo — ritmo dinâmico de bate-bola ao vivo, nunca discurso longo!)'}.
- NUNCA repita a mesma frase dentro de FALA nem ecoe o que acabou de ser dito.
- Use pontuação expressiva (!, ?, reticências...) para criar entonação viva, riso implícito, surpresa ou ênfase teatral na voz sintetizada.
- Não use markdown, asteriscos, emojis, rubricas entre parênteses como "(risos)" nem prefixo com o nome antes da fala.
- Responda diretamente ao que ${otherName} acabou de dizer (ou abra o programa com energia e provocação se for a primeira fala), mantendo o ponto de vista de ${activeName} (${activeAngle}).
- Formate sua saída EXATAMENTE uma única vez assim (nunca escreva FALA duas vezes):
SENTIMENTO: happy | neutral | surprised | doubtful
REACAO: rindo | choque | cetico | aceno (qual reação facial o outro apresentador terá ouvindo essa fala)
RITMO: rapido | normal | dramatico
ENTONACAO: direção vocal específica e vívida em português para o locutor desta fala (ex: "rindo de leve com ironia afiada e ritmo ágil", "espanto teatral seguido de deboche bem-humorado", "cortando a fala com energia alta e sarcasmo leve")
PONTO: frase curtíssima de até 55 caracteres resumindo a tirada/argumento
FALA: texto falado natural pronto para ser narrado em voz alta`;

      prompt = `${
        isOpening && !cleanIntervention
          ? `Abertura do Talk Show (edição ${region.label}) sobre "${cleanTopic}". ${activeName} abre o assunto direto ao ponto com energia contemporânea e já provoca ${otherName} (que defende: ${otherAngle}) sem usar clichês.`
          : `Histórico recente da conversa:\n${safeHistory.join('\n')}\n\n${
              cleanIntervention
                ? `CONVERSA AO VIVO — O USUÁRIO ACABOU DE FALAR DIRETAMENTE COM VOCÊS DOIS (${cleanHostName} e ${cleanGuestName}): "${cleanIntervention}"\n${activeName} responde DIRETAMENTE ao usuário ("você") com carisma, vocabulário da região e humor inteligente sob sua perspectiva (${activeAngle}), e passa a bola para ${otherName} também responder ao usuário!`
                : cleanUserFollowUp
                  ? `CONVERSA AO VIVO A TRÊS — CONTINUANDO O QUE O USUÁRIO DISSE: "${cleanUserFollowUp}"\n${otherName} acabou de responder ao usuário. Agora ${activeName} TAMBÉM fala DIRETAMENTE com o usuário ("você"), reagindo ao que ${otherName} disse e trazendo seu próprio ponto de vista (${activeAngle}) com o sotaque e as expressões da região!`
                  : `Agora é a vez de ${activeName} rebater ${otherName} no bate-bola ao vivo defendendo "${activeAngle}", com linguagem atual, vocabulário inédito (sem repetir expressões já ditas) e entonação viva.`
            }`
      }${liveContextBlock}`;
    }

    let speechText = '';
    let sentiment: Sentiment = Sentiment.HAPPY;
    let reactionCue: 'laugh' | 'shock' | 'skeptic' | 'nod' = 'laugh';
    let rhythmCue: 'fast' | 'normal' | 'dramatic' = 'normal';
    let voiceStyle = `${
      isEnglish
        ? 'Spontaneous, witty live TV talk show delivery.'
        : 'Tom espontâneo e expressivo de talk show ao vivo.'
    } ${regionAccentCue}`.slice(0, 240);
    let summaryPoint = cleanTopic.slice(0, 80);
    let sources: StudySource[] = liveSources;
    let usage: ApiUsageMetadata = {
      promptTokens: Math.ceil(prompt.length / 4),
      outputTokens: 60,
      audioTokens: 180,
      hostingRequests: 1,
    };
    let directAudioBase64: string | undefined;

    const pickUnusedFallbackLine = (excludeText = '') => {
      const pool = isEnglish
        ? [
            `Wait a second, ${otherName} — let's look at what actually happens in real life with ${cleanTopic}!`,
            `Hold on, ${otherName}, that angle skips the biggest consequence of ${cleanTopic} right now!`,
            `Let me challenge you on that, ${otherName}: who really benefits when ${cleanTopic} hits the street?`,
            `That's an interesting take, ${otherName}, except the everyday numbers tell a totally different story!`,
          ]
        : [
            `Calma lá, ${otherName} — na prática do dia a dia, essa conta sobre ${cleanTopic} fecha diferente!`,
            `Espera um segundo, ${otherName}, esse raciocínio deixa passar o efeito colateral mais óbvio disso tudo!`,
            `Deixa eu te provocar num ponto direto, ${otherName}: quem realmente paga essa conta na vida real?`,
            `Olha que curioso, ${otherName}, todo mundo fala da teoria, mas na rua a história já virou outra!`,
          ];
      const normHistory = [...safeHistory, excludeText].filter(Boolean);
      const fresh = pool.find((candidate) => !deduplicateSpeechText(candidate, normHistory).hadHistoryRepeat);
      return fresh || pool[safeHistory.length % pool.length];
    };

    try {
      const interaction = await createFastTextInteraction({
        systemInstruction,
        input: prompt,
        preferLowLatency: true,
      });

      const raw = (interaction.output_text ?? '').trim();
      const sentMatch = raw.match(/(?:SENTIMENTO|SENTIMENT):\s*([a-z]+)/i);
      const reactionMatch = raw.match(/(?:REAC[AÃ]O|REACTION):\s*([a-záéíóúâêôç]+)/i);
      const rhythmMatch = raw.match(/(?:RITMO|RHYTHM):\s*([a-z]+)/i);
      const intonationMatch = raw.match(/(?:ENTONACAO|ENTONAÇÃO|INTONATION):\s*(.+)/i);
      const pointMatch = raw.match(/(?:PONTO|POINT):\s*(.+)/i);
      const speechMatch = raw.match(/(?:FALA|SPEECH):\s*([\s\S]+)/i);

      const rawCandidateSpeech = (speechMatch ? speechMatch[1] : raw)
        .replace(/^["'“”]+|["'“”]+$/g, '')
        .replace(/\*\*/g, '')
        .replace(/\((?:risos|ri|rindo|pausa|suspiro|irônico|sarcástico|laughs|chuckles|sighs|pause)[^)]*\)/gi, '')
        .trim()
        .slice(0, 480);

      const deduped = deduplicateSpeechText(rawCandidateSpeech, safeHistory);
      speechText = deduped.cleaned;

      // If the model repeated an earlier sentence and stripping left too little, run one fast targeted regeneration
      if (speechText.length < 18) {
        try {
          const retryPrompt = isEnglish
            ? `${prompt}\n\nCRITICAL CORRECTION: Do NOT repeat or paraphrase "${rawCandidateSpeech.slice(0, 140)}". Give a completely fresh, original 2-sentence response.`
            : `${prompt}\n\nCORREÇÃO OBRIGATÓRIA: Você repetiu ou parafraseou "${rawCandidateSpeech.slice(0, 140)}". Gere uma fala 100% NOVA, inédita e sem repetir nenhuma frase!`;
          const retryInteraction = await createFastTextInteraction({
            systemInstruction,
            input: retryPrompt,
            preferLowLatency: true,
          });
          const retryRaw = (retryInteraction.output_text ?? '').trim();
          const retryMatch = retryRaw.match(/(?:FALA|SPEECH):\s*([\s\S]+)/i);
          const retryCandidate = (retryMatch ? retryMatch[1] : retryRaw)
            .replace(/^["'“”]+|["'“”]+$/g, '')
            .replace(/\*\*/g, '')
            .trim()
            .slice(0, 480);
          const retryDeduped = deduplicateSpeechText(retryCandidate, [...safeHistory, rawCandidateSpeech]);
          speechText = retryDeduped.cleaned || pickUnusedFallbackLine(rawCandidateSpeech);
        } catch {
          speechText = pickUnusedFallbackLine(rawCandidateSpeech);
        }
      }

      sentiment = parseSafeSentiment(sentMatch?.[1]);
      const rawReaction = (reactionMatch?.[1] || '').toLowerCase();
      reactionCue =
        rawReaction.startsWith('rin') || rawReaction.startsWith('ris') || rawReaction.startsWith('lau')
          ? 'laugh'
          : rawReaction.startsWith('choq') || rawReaction.startsWith('esp') || rawReaction.startsWith('surp') || rawReaction.startsWith('sho')
            ? 'shock'
            : rawReaction.startsWith('cet') || rawReaction.startsWith('cét') || rawReaction.startsWith('duv') || rawReaction.startsWith('ske')
              ? 'skeptic'
              : rawReaction.startsWith('acen') || rawReaction.startsWith('conc') || rawReaction.startsWith('nod')
                ? 'nod'
                : sentiment === 'SURPRISED'
                  ? 'shock'
                  : sentiment === 'DOUBTFUL'
                    ? 'skeptic'
                    : safePolemic >= 60
                      ? 'laugh'
                      : 'nod';

      const rawRhythm = (rhythmMatch?.[1] || '').toLowerCase();
      rhythmCue =
        rawRhythm.startsWith('rap') || rawRhythm.startsWith('fas')
          ? 'fast'
          : rawRhythm.startsWith('dram')
            ? 'dramatic'
            : 'normal';
      const baseStyle = (
        intonationMatch?.[1] ||
        (isEnglish
          ? safePolemic >= 60
            ? 'Witty, lively, slightly cheeky live talk show host'
            : 'Charismatic, upbeat live talk show host'
          : safePolemic >= 60
            ? 'Tom irônico, divertido e expressivo de talk show ao vivo'
            : 'Apresentador de talk show espontâneo, carismático e ritmo ágil')
      )
        .replace(/\*\*/g, '')
        .trim();
      voiceStyle = `${baseStyle}. ${regionAccentCue}`.slice(0, 240);

      summaryPoint = (pointMatch?.[1] || cleanTopic).trim().slice(0, 80);
      const interactionSources = extractInteractionSources(interaction as Parameters<typeof extractInteractionSources>[0]);
      sources = interactionSources.length > 0 ? interactionSources : liveSources;
      usage = extractInteractionUsage(interaction, prompt.length, 1);
    } catch (textErr) {
      if (!isTransientGeminiError(textErr)) {
        throw textErr;
      }
      console.warn('Text models rate-limited for /api/talkshow/turn, switching directly to gemini-4-live audio+transcript:', textErr instanceof Error ? textErr.message : textErr);
      const liveSys = isEnglish
        ? `You are ${activeName}, live TV talk show co-host debating "${cleanTopic}" with ${otherName}.
Your angle: ${activeAngle}. ${otherName}'s angle: ${otherAngle}.
Your personality: ${personalityLabelEn}.${activeBio ? ` Bio: ${activeBio}.` : ''}
Region & accent: ${region.label} (${regionAccentCue}). Authentic regional expressions to weave in naturally: ${regionExprPool.slice(0, 5).join(', ')}.
Spice/banter level: ${safePolemic}/100. Persuasion/argument intensity: ${safePersuasion}/100 (${safePersuasion >= 70 ? `actively dismantle ${otherName}'s last point with a concrete example and try hard to convince them!` : 'back up your view naturally'}). Originality: ${safeOriginality}/100 (${safeOriginality >= 70 ? 'STRICTLY AVOID clichés and obvious talking points — bring a fresh, counter-intuitive angle!' : 'keep it fresh'}).
${usedSentences.length > 0 ? `ALREADY SPOKEN IN THIS DEBATE (NEVER REPEAT): ${usedSentences.slice(-6).map((s) => `"${s}"`).join(' | ')}.` : ''}
RULES:
- Speak DIRECTLY live in natural, fluent native-sounding ENGLISH (1 to 3 punchy sentences, max 46 words!). Never switch to Portuguese.
- NEVER repeat any sentence or phrase twice in your reply! Say each point once only.
- NEVER read labels like "SENTIMENTO:" or "FALA:" — just speak directly to ${otherName}!${isLineupTalkShow ? `\n${MANDATORY_LINEUP_VERIFICATION_RULE}` : ''}`
        : `Você é ${activeName}, apresentador(a) ao vivo de um talk show brasileiro com ${otherName} sobre "${cleanTopic}".
Defenda o ponto de vista: ${activeAngle}. ${otherName} defende: ${otherAngle}.
Sua personalidade: ${personalityLabelPt}.${activeBio ? ` Perfil: ${activeBio}.` : ''}
Região e sotaque: ${region.label} (${region.accentCue}). ${
            region.corporateStyle
              ? `ESTILO FARIA LIMA / FINANCIAL DISTRICT OBRIGATÓRIO: fale português do Brasil misturando naturalmente 2 a 3 gírias corporativas em inglês (${region.expressions.slice(0, 8).join(', ')}).`
              : region.id === 'sp-jardins'
                ? `ESTILO JARDINS ELITIZADO, QUATROCENTÕES E HYPADO OBRIGATÓRIO: fale com sotaque paulistano sofisticado dos Jardins usando 2 a 3 termos elitizados/quatrocentões/hypados (${region.expressions.slice(0, 8).join(', ')}).`
                : region.id === 'sp-moema'
                  ? `ESTILO MOEMA (PÁSSAROS & ÍNDIOS) OBRIGATÓRIO: fale com a cadência leve e esportiva de Moema usando 1 a 2 gírias da região (${region.expressions.slice(0, 8).join(', ')}).`
                  : region.id === 'sp-vila-buarque'
                    ? `ESTILO VILA BUARQUE / CENTRO (PRODUTOR CULTURAL) OBRIGATÓRIO: fale com o repertório urbano e criativo de produtor cultural da Vila Buarque / Centro de SP usando 1 a 2 expressões da cena (${region.expressions.slice(0, 8).join(', ')}).`
                    : `Expressões naturais da região: ${region.expressions.slice(0, 4).join(', ')}.`
          }
Nível de deboche/polêmica: ${safePolemic}/100. Intensidade de persuasão/argumentos: ${safePersuasion}/100 (${safePersuasion >= 70 ? `tente CONVENCER ${otherName} rebatendo diretamente a premissa anterior com um argumento concreto e pergunta incisiva!` : 'defenda seu ponto de forma natural'}). Originalidade: ${safeOriginality}/100 (${safeOriginality >= 70 ? 'PROIBIDO clichê ou papo maçante repetitivo — traga um ângulo inesperado e criativo!' : 'seja natural'}).
${usedSentences.length > 0 ? `FRASES JÁ DITAS NO DEBATE (PROIBIDO REPETIR): ${usedSentences.slice(-6).map((s) => `"${s}"`).join(' | ')}.` : ''}
REGRAS:
- Fale DIRETAMENTE ao vivo em português do Brasil (1 a 3 frases curtas e afiadas, máximo 46 palavras, ritmo de bate-bola de TV!).
- NUNCA repita a mesma frase duas vezes na mesma fala! Fale cada ideia uma única vez.
- NUNCA leia rótulos como "SENTIMENTO:" ou "FALA:", apenas fale naturalmente como apresentador de TV!
- Responda direto ao que ${otherName} (ou o usuário) disse sem repetir clichês.${isLineupTalkShow ? `\n${MANDATORY_LINEUP_VERIFICATION_RULE}` : ''}`;

      const livePrompt = isEnglish
        ? `${
            isOpening && !cleanIntervention
              ? `Kick off the live English debate now on "${cleanTopic}", teasing ${otherName} in 1 to 2 punchy sentences with authentic ${region.cityState} expressions.`
              : `Recent banter:\n${safeHistory.slice(-4).join('\n')}\n\n${
                  cleanIntervention
                    ? `The user just spoke directly to both of you: "${cleanIntervention}". Reply directly to the user in English in 1 to 2 snappy sentences and invite ${otherName} in!`
                    : cleanUserFollowUp
                      ? `Continuing the user's remark ("${cleanUserFollowUp}"): ${otherName} just replied. Now YOU also answer the user directly in English in 1 to 2 snappy sentences!`
                      : `Fire back at ${otherName} live in English in 1 to 2 snappy sentences defending "${activeAngle}" without repeating any prior phrase.`
                }`
          }${isLineupTalkShow ? liveContextBlock : ''}`
        : `${
            isOpening && !cleanIntervention
              ? `Abra o debate ao vivo agora sobre "${cleanTopic}" provocando ${otherName} em 1 a 2 frases curtas.`
              : `Últimas falas:\n${safeHistory.slice(-4).join('\n')}\n\n${
                  cleanIntervention
                    ? `O usuário acabou de conversar ao vivo com vocês dois: "${cleanIntervention}". Responda diretamente ao usuário em 1 a 2 frases curtas e passe a bola para ${otherName}!`
                    : cleanUserFollowUp
                      ? `Continuando a conversa com o usuário ("${cleanUserFollowUp}"): ${otherName} acabou de responder. Agora você TAMBÉM responde diretamente ao usuário em 1 a 2 frases curtas!`
                      : `Rebata ${otherName} agora ao vivo em 1 a 2 frases curtas defendendo "${activeAngle}", sem repetir nenhuma frase já dita.`
                }`
          }${isLineupTalkShow ? liveContextBlock : ''}`;

      const liveResult = await generateLiveSpokenTurn({
        systemInstruction: liveSys,
        prompt: livePrompt,
        voice: requestedVoice,
      });

      const liveDeduped = deduplicateSpeechText(liveResult.text || '', safeHistory);
      speechText = liveDeduped.cleaned || pickUnusedFallbackLine();
      // If Gemini Live audio itself spoke a repeated sentence, discard directAudioBase64 so client speaks ONLY the clean deduplicated text!
      directAudioBase64 =
        liveResult.text && !liveDeduped.hadIntraRepeat && !liveDeduped.hadHistoryRepeat && speechText.length >= 12
          ? liveResult.audioBase64
          : undefined;
      sentiment = inferSentimentFromBrazilianSpeech(speechText);
      reactionCue =
        sentiment === 'SURPRISED'
          ? 'shock'
          : sentiment === 'DOUBTFUL'
            ? 'skeptic'
            : safePolemic >= 55
              ? 'laugh'
              : 'nod';
      rhythmCue = speechText.length < 115 ? 'fast' : sentiment === 'SURPRISED' ? 'dramatic' : 'normal';
      summaryPoint = speechText.split(/[.!?]/)[0].trim().slice(0, 68) || cleanTopic.slice(0, 68);
    }

    res.json({
      speaker: speakerRole,
      speakerName: activeName,
      text: speechText,
      sentiment,
      reactionCue,
      summaryPoint,
      voiceStyle,
      rhythmCue,
      regionId: region.id,
      speechLanguage: safeLang,
      sources,
      usage,
      ...(directAudioBase64 ? { audioBase64: directAudioBase64 } : {}),
    });
  } catch (error) {
    console.error('Error generating Talk Show turn:', error);
    const status = isTransientGeminiError(error) ? 503 : 500;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao gerar fala do Talk Show.') });
  }
});

// Live Daily Trending Talk Show Topics Generator (Google Trends RSS + last-24h Google News + Gemini Google Search grounding)
app.post('/api/talkshow/daily-topics', async (req, res) => {
  try {
    const safeDailyOriginality = Math.max(
      0,
      Math.min(100, Number.isFinite(Number(req.body?.originalityLevel)) ? Number(req.body.originalityLevel) : 75)
    );
    const todayStr = new Date().toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const categoryFeeds = [
      { category: 'Brasil & Economia', query: 'Brasil economia dólar inflação trabalho notícias' },
      { category: 'Tecnologia & IA', query: 'tecnologia inteligência artificial redes sociais Brasil' },
      { category: 'Esportes', query: 'futebol brasileirão esportes polêmica Brasil' },
      { category: 'Cultura & Viral', query: 'entretenimento cultura comportamento viral Brasil' },
    ];

    const [trendsBr, feedResults] = await Promise.all([
      fetchGoogleTrendsRss('BR', 8),
      Promise.race([
        Promise.all(
          categoryFeeds.map(async (f) => ({
            category: f.category,
            items: await fetchGoogleNewsSnippets(f.query, 3, 'BR', true),
          }))
        ),
        new Promise<Array<{ category: string; items: WebSearchSnippet[] }>>((resolve) =>
          setTimeout(() => resolve([]), 3200)
        ),
      ]),
    ]);

    const headlinePool: Array<{ category: string; title: string; source: string; url: string }> = [];
    const seenTitles = new Set<string>();
    const pushItem = (category: string, item: WebSearchSnippet) => {
      const cleanTitle = item.title.replace(/\s*-\s*[^-]+$/, '').trim();
      const key = cleanTitle.toLowerCase().slice(0, 48);
      if (cleanTitle && !seenTitles.has(key)) {
        seenTitles.add(key);
        headlinePool.push({
          category,
          title: cleanTitle,
          source: item.sourceName,
          url: item.url,
        });
      }
    };

    for (const t of trendsBr.slice(0, 5)) {
      pushItem('Em Alta Agora', t);
    }
    for (const group of feedResults) {
      for (const item of group.items) {
        pushItem(group.category, item);
      }
    }

    const buildHeadlineFallback = () => {
      if (headlinePool.length > 0) {
        return headlinePool.slice(0, 6).map((h) => ({
          label: h.title.slice(0, 26).trim() + (h.title.length > 26 ? '…' : ''),
          category: h.category,
          topic: h.title.slice(0, 140),
          hostTopic: 'Impactos positivos, oportunidades e o lado otimista da notícia de hoje',
          guestTopic: 'Críticas, riscos ocultos e o que ninguém está falando sobre esse assunto',
          isDaily: true,
        }));
      }
      return [
        {
          label: 'Economia Hoje',
          category: 'Brasil & Economia',
          topic: `Preços, salário e consumo no Brasil em ${todayStr}: dá para respirar?`,
          hostTopic: 'Sinais de retomada, planejamento financeiro e novos caminhos para renda',
          guestTopic: 'Custo de vida no mercado e a distância entre estatística e bolso real',
          isDaily: true,
        },
        {
          label: 'IA no Dia a Dia',
          category: 'Tecnologia & IA',
          topic: 'Novidades de Inteligência Artificial: ajuda real ou exageros de marketing?',
          hostTopic: 'Automação prática que economiza horas no trabalho e estudo',
          guestTopic: 'Dependência digital, empregos ameaçados e promessas infladas',
          isDaily: true,
        },
        {
          label: 'Polêmica da Rodada',
          category: 'Esportes',
          topic: 'Arbitragem, VAR e técnicos pressionados no futebol brasileiro atual',
          hostTopic: 'Tecnologia trouxe justiça e o nível tático está evoluindo',
          guestTopic: 'VAR demorado quebra a emoção e clubes demitem técnicos sem critério',
          isDaily: true,
        },
      ];
    };

    if (!geminiApiKey) {
      res.json({
        dateLabel: todayStr,
        topics: buildHeadlineFallback(),
        sources: headlinePool.slice(0, 6).map((h) => ({ title: h.title, url: h.url })),
      });
      return;
    }

    const headlinesBlock =
      headlinePool.length > 0
        ? headlinePool
            .slice(0, 12)
            .map((h, i) => `${i + 1}. [${h.category}] ${h.title} (${h.source})`)
            .join('\n')
        : `Pesquise no Google os assuntos mais quentes de HOJE (${todayStr}) no Brasil em economia, tecnologia, esportes e cultura.`;

    const dailyOrigRule =
      safeDailyOriginality >= 65
        ? `\nÍNDICE DE ORIGINALIDADE ALTO (${safeDailyOriginality}/100): FUJA COMPLETAMENTE de assuntos maçantes, burocráticos ou repetitivos! Escolha recortes curiosos, contraintuitivos, culturais, comportamentais ou bastidores inesperados das notícias de hoje que gerem faísca e surpresa real — nunca pautas genéricas de manual!`
        : '';

    const sys = `Você é produtor de pauta de um Talk Show brasileiro ao vivo hoje (${todayStr}).
Use busca atualizada na web e as manchetes/trends das ÚLTIMAS 24 HORAS abaixo para montar 6 pautas de debate super atuais, específicas de HOJE (nunca temas genéricos antigos!) e com dois lados afiados para os apresentadores debaterem.${dailyOrigRule}
Retorne EXCLUSIVAMENTE um JSON válido (sem markdown, sem \`\`\`) no formato:
{"topics":[{"label":"título curto até 22 chars","category":"categoria curta","topic":"tema do debate envolvente em até 110 chars","hostTopic":"ângulo/tese do Avatar 1 em até 120 chars","guestTopic":"contraponto afiado do Avatar 2 em até 120 chars"}]}`;

    let parsedTopics: Array<{
      label: string;
      category: string;
      topic: string;
      hostTopic: string;
      guestTopic: string;
      isDaily: boolean;
    }> = [];
    let groundedSources: StudySource[] = [];

    try {
      const interaction = await createGroundedSearchInteraction({
        systemInstruction: sys,
        input: `Trends e manchetes reais das últimas 24h (${todayStr}):\n${headlinesBlock}\n\nGere 6 pautas quentes e super atuais de hoje em JSON puro.`,
      });
      groundedSources = extractInteractionSources(interaction as Parameters<typeof extractInteractionSources>[0]);
      const rawText = (interaction.output_text ?? '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          topics?: Array<{
            label?: string;
            category?: string;
            topic?: string;
            hostTopic?: string;
            guestTopic?: string;
          }>;
        };
        if (Array.isArray(parsed.topics)) {
          parsedTopics = parsed.topics
            .filter((t) => t && typeof t.topic === 'string' && t.topic.trim())
            .slice(0, 6)
            .map((t) => ({
              label: String(t.label || t.topic).trim().slice(0, 28),
              category: String(t.category || 'Hoje').trim().slice(0, 24),
              topic: String(t.topic).trim().slice(0, 150),
              hostTopic: String(t.hostTopic || 'Visão otimista e prática sobre o tema').trim().slice(0, 160),
              guestTopic: String(t.guestTopic || 'Contraponto crítico e provocador sobre o tema').trim().slice(0, 160),
              isDaily: true,
            }));
        }
      }
    } catch (parseErr) {
      console.warn('Daily talkshow topic synthesis fallback:', parseErr instanceof Error ? parseErr.message : parseErr);
    }

    const finalTopics = parsedTopics.length >= 2 ? parsedTopics : buildHeadlineFallback();
    const combinedSources = [
      ...groundedSources,
      ...headlinePool.map((h) => ({ title: h.title, url: h.url })),
    ].slice(0, 6);

    res.json({
      dateLabel: todayStr,
      topics: finalTopics,
      sources: combinedSources,
    });
  } catch (error) {
    console.error('Error generating daily Talk Show topics:', error);
    res.status(500).json({ error: 'Não foi possível carregar a pauta do dia agora.' });
  }
});

// Live Brazil & US Social Trends (Instagram + X/Twitter + Google Trends RSS + 24h News + Gemini Search Grounding)
app.post('/api/trends/hot', async (req, res) => {
  try {
    const region = getRegionProfile(typeof req.body?.regionId === 'string' ? req.body.regionId : undefined);
    const rawPlatform = typeof req.body?.platform === 'string' ? req.body.platform.toLowerCase().trim() : 'all';
    const platform: 'all' | 'instagram' | 'x' =
      rawPlatform === 'instagram' || rawPlatform === 'x' ? rawPlatform : 'all';
    const customQuery =
      typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 80) : '';

    const todayStr = new Date().toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const isUS = region.country === 'US';
    const geoCode: 'BR' | 'US' = isUS ? 'US' : 'BR';
    const edition: 'BR' | 'US' = geoCode;
    const topicSuffix = customQuery ? ` ${customQuery}` : '';

    const feeds: Array<{
      category: string;
      platformTag: 'instagram' | 'x' | 'both';
      query: string;
      edition: 'BR' | 'US';
    }> = [];

    if (platform === 'all' || platform === 'x') {
      feeds.push(
        isUS
          ? {
              category: 'X Trending',
              platformTag: 'x',
              query: `trending on X Twitter today${topicSuffix}`,
              edition,
            }
          : {
              category: 'X (Twitter)',
              platformTag: 'x',
              query: `assuntos mais comentados no X Twitter Brasil hoje${topicSuffix}`,
              edition,
            }
      );
      if (platform === 'x') {
        feeds.push(
          isUS
            ? {
                category: 'X Viral',
                platformTag: 'x',
                query: `viral debate X Twitter hashtags USA${topicSuffix}`,
                edition,
              }
            : {
                category: 'Trending Topics X',
                platformTag: 'x',
                query: `trending topics Twitter X repercute redes sociais Brasil${topicSuffix}`,
                edition,
              }
        );
      }
    }

    if (platform === 'all' || platform === 'instagram') {
      feeds.push(
        isUS
          ? {
              category: 'Instagram Reels',
              platformTag: 'instagram',
              query: `viral Instagram Reels trend today USA${topicSuffix}`,
              edition,
            }
          : {
              category: 'Instagram',
              platformTag: 'instagram',
              query: `viral Instagram Reels trend famosos memes Brasil hoje${topicSuffix}`,
              edition,
            }
      );
      if (platform === 'instagram') {
        feeds.push(
          isUS
            ? {
                category: 'Instagram Buzz',
                platformTag: 'instagram',
                query: `Instagram influencers celebrities viral post today${topicSuffix}`,
                edition,
              }
            : {
                category: 'Reels & Stories',
                platformTag: 'instagram',
                query: `repercute no Instagram Reels polêmica influenciadores Brasil${topicSuffix}`,
                edition,
              }
        );
      }
    }

    if (platform === 'all') {
      feeds.push(
        isUS
          ? {
              category: 'Social Viral',
              platformTag: 'both',
              query: `viral social media Instagram Twitter X debate${topicSuffix}`,
              edition,
            }
          : {
              category: 'Viral IG + X',
              platformTag: 'both',
              query: `viral redes sociais Instagram X polêmica hoje Brasil${topicSuffix}`,
              edition,
            }
      );
      feeds.push(
        isUS
          ? {
              category: region.shortLabel,
              platformTag: 'both',
              query: `${region.cityState} viral social media trending${topicSuffix}`,
              edition,
            }
          : {
              category: region.shortLabel,
              platformTag: 'both',
              query: `${region.id === 'brasil-neutro' ? 'Brasil' : region.cityState} viral redes sociais${topicSuffix}`,
              edition,
            }
      );
    }

    const [liveTrendsRss, feedResults] = await Promise.all([
      customQuery ? Promise.resolve<WebSearchSnippet[]>([]) : fetchGoogleTrendsRss(geoCode, 8),
      Promise.race([
        Promise.all(
          feeds.map(async (f) => ({
            category: f.category,
            platformTag: f.platformTag,
            items: await fetchGoogleNewsSnippets(f.query, 4, f.edition, true),
          }))
        ),
        new Promise<
          Array<{ category: string; platformTag: 'instagram' | 'x' | 'both'; items: WebSearchSnippet[] }>
        >((resolve) => setTimeout(() => resolve([]), 3600)),
      ]),
    ]);

    const pool: Array<{
      category: string;
      platform: 'instagram' | 'x' | 'both';
      title: string;
      source: string;
      url: string;
    }> = [];
    const seen = new Set<string>();
    const pushTrend = (
      category: string,
      platformTag: 'instagram' | 'x' | 'both',
      item: WebSearchSnippet
    ) => {
      const cleanTitle = item.title.replace(/\s*-\s*[^-]+$/, '').trim();
      const k = cleanTitle.toLowerCase().slice(0, 44);
      if (cleanTitle && !seen.has(k)) {
        seen.add(k);
        pool.push({
          category,
          platform: platformTag,
          title: cleanTitle,
          source: item.sourceName,
          url: item.url,
        });
      }
    };

    for (const grp of feedResults) {
      for (const item of grp.items) {
        pushTrend(grp.category, grp.platformTag, item);
      }
    }
    for (const tr of liveTrendsRss.slice(0, 6)) {
      pushTrend(
        platform === 'instagram' ? 'Instagram' : platform === 'x' ? 'X (Twitter)' : 'Em Alta IG/X',
        platform === 'all' ? 'both' : platform,
        tr
      );
    }

    const defaultExpressions = [
      ...region.expressions.slice(0, 4).map((p) => ({
        phrase: p,
        meaning: `Expressão atual de ${region.label}`,
        tag: region.shortLabel,
      })),
      ...DEFAULT_TRENDING_EXPRESSIONS.slice(0, 6),
    ];

    const fallbackTopics = pool.slice(0, 6).map((h) => ({
      label: h.title.slice(0, 24).trim() + (h.title.length > 24 ? '…' : ''),
      category: h.category,
      platform: h.platform,
      hashtag: `#${h.title
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9\s]/g, '')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .join('')
        .slice(0, 20) || 'EmAlta'}`,
      buzzNote: `Bombando nas redes (${h.source || h.category})`,
      sourceUrl: h.url,
      topic: h.title.slice(0, 140),
      hostTopic: `Por que essa trend explodiu nas redes agora e o lado que a galera está defendendo`,
      guestTopic: 'Contraponto ácido: exagero das redes sociais e o outro lado que quase ninguém fala',
      isDaily: true,
    }));

    if (!geminiApiKey) {
      res.json({
        dateLabel: todayStr,
        platform,
        query: customQuery,
        region,
        topics: fallbackTopics,
        trendingExpressions: defaultExpressions,
        sources: pool.slice(0, 6).map((h) => ({ title: h.title, url: h.url })),
      });
      return;
    }

    const headlinesText =
      pool.length > 0
        ? pool
            .slice(0, 14)
            .map((h, i) => `${i + 1}. [${h.platform.toUpperCase()} · ${h.category}] ${h.title} (${h.source})`)
            .join('\n')
        : `Pesquise no Google o que está em alta AGORA (${todayStr}) no Instagram e no X (Twitter) ${isUS ? 'nos EUA' : 'no Brasil'}${customQuery ? ` sobre "${customQuery}"` : ''}.`;

    const safeTrendOriginality = Math.max(
      0,
      Math.min(100, Number.isFinite(Number(req.body?.originalityLevel)) ? Number(req.body.originalityLevel) : 75)
    );
    const trendOrigRule =
      safeTrendOriginality >= 65
        ? `\nÍNDICE DE ORIGINALIDADE ALTO (${safeTrendOriginality}/100): SAIA DO CLICHÊ! Traga os ângulos mais quentes, irônicos, engraçados ou polêmicos que realmente estão dividindo opiniões nos comentários do Instagram e do X hoje!`
        : '';

    const platformScopeDesc =
      platform === 'instagram'
        ? 'EXCLUSIVAMENTE trends que estão bombando HOJE no INSTAGRAM (Reels virais, Stories, polêmicas de famosos/influenciadores, memes visuais, desafios e assuntos dominando o Explorar). Todos os itens devem ter "platform": "instagram".'
        : platform === 'x'
          ? 'EXCLUSIVAMENTE trends que estão bombando HOJE no X (antigo Twitter — Trending Topics, hashtags, threads virais, polêmicas políticas/esportivas/pop e debates quentes da timeline). Todos os itens devem ter "platform": "x".'
          : 'Misture equilibradamente o que está bombando HOJE no INSTAGRAM (Reels, famosos, memes, tendências visuais — "platform": "instagram"), no X / Twitter (Trending Topics, hashtags, debates quentes — "platform": "x") e assuntos que explodiram nas duas redes ao mesmo tempo ("platform": "both"). Inclua pelo menos 2 do Instagram e 2 do X.';

    const queryFocusDesc = customQuery
      ? `\nFILTRO DO USUÁRIO: Foque as trends buscadas no Instagram e no X especificamente em "${customQuery}" (hoje, ${todayStr}).`
      : '';

    const sys = `Você é curador de TRENDS EM TEMPO REAL de redes sociais (Instagram e X/Twitter) ${isUS ? 'nos Estados Unidos e no Brasil' : 'no Brasil'} hoje (${todayStr}), especialista em cultura digital atual e debates de TV.
Use a ferramenta de busca na web (Google Search) para verificar o que está REALMENTE em alta AGORA no Instagram (Reels, Stories, memes, influenciadores) e no X/Twitter (Trending Topics, hashtags, polêmicas da timeline), combinando com os sinais reais das últimas 24h abaixo.
REGRA DE REDE SOCIAL: ${platformScopeDesc}${queryFocusDesc}
PROIBIDO inventar fatos falsos ou incluir expressões velhas/datadas de 2019–2023 (NUNCA retorne: "é sobre isso", "habla mesmo", "meu consagrado", "top demais", "da hora", "tá ligado", "maneiro", "chiquérrimo", "howdy", "fuhgeddaboudit").${trendOrigRule}
Gere EXCLUSIVAMENTE um JSON válido (sem markdown, sem \`\`\`) em português do Brasil com:
1. "topics": 6 assuntos REALMENTE EM ALTA HOJE (${todayStr}) no Instagram e/ou X — específicos, atuais das últimas 24h, com hashtag real/curta, motivo do hype e dois lados afiados prontos para debate de talk show.
2. "expressions": 8 expressões/gírias NOVAS E ATUAIS usadas hoje nos comentários do Instagram, X, podcasts e ruas ${isUS ? `dos EUA (${region.label}) e do Brasil` : `do Brasil e de ${region.label}`}.
Formato exato:
{"topics":[{"label":"título curto até 24 chars","platform":"instagram|x|both","hashtag":"#TagCurta","buzzNote":"por que está bombando na rede (até 75 chars)","category":"Reels|Trending X|Famosos|Esportes|Tech|Polêmica|Meme","topic":"tema completo do debate até 120 chars","hostTopic":"lado 1 (defesa/entusiasmo) até 115 chars","guestTopic":"lado 2 (contraponto afiado) até 115 chars"}],"expressions":[{"phrase":"expressão curta","meaning":"uso rápido em até 55 chars","tag":"Instagram|X|${region.shortLabel}"}]}`;

    let parsedTopics: Array<{
      label: string;
      category: string;
      platform: 'instagram' | 'x' | 'both';
      hashtag?: string;
      buzzNote?: string;
      sourceUrl?: string;
      topic: string;
      hostTopic: string;
      guestTopic: string;
      isDaily: boolean;
    }> = fallbackTopics;
    let parsedExpressions = defaultExpressions;
    let groundedSources: StudySource[] = [];

    try {
      const interaction = await createGroundedSearchInteraction({
        systemInstruction: sys,
        input: `Data de hoje: ${todayStr}\nPlataforma solicitada: ${platform === 'all' ? 'Instagram e X (Twitter)' : platform === 'instagram' ? 'Instagram' : 'X (Twitter)'}${customQuery ? `\nTema/Nicho pesquisado: ${customQuery}` : ''}\nRegião: ${region.label} (${region.cityState})\n\nSinais reais das redes sociais, Google Trends e manchetes das últimas 24h:\n${headlinesText}`,
      });
      groundedSources = extractInteractionSources(interaction as Parameters<typeof extractInteractionSources>[0]);
      const rawText = (interaction.output_text ?? '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          topics?: Array<{
            label?: string;
            platform?: string;
            hashtag?: string;
            buzzNote?: string;
            category?: string;
            topic?: string;
            hostTopic?: string;
            guestTopic?: string;
          }>;
          expressions?: Array<{
            phrase?: string;
            meaning?: string;
            tag?: string;
          }>;
        };
        if (Array.isArray(parsed.topics) && parsed.topics.length >= 2) {
          parsedTopics = parsed.topics
            .filter((t) => t && typeof t.topic === 'string' && t.topic.trim())
            .slice(0, 6)
            .map((t, idx) => {
              const rawP = String(t.platform || '').toLowerCase().trim();
              const normalizedPlatform: 'instagram' | 'x' | 'both' =
                platform === 'instagram'
                  ? 'instagram'
                  : platform === 'x'
                    ? 'x'
                    : rawP === 'instagram' || rawP === 'ig'
                      ? 'instagram'
                      : rawP === 'x' || rawP === 'twitter'
                        ? 'x'
                        : rawP === 'both' || rawP === 'ambas'
                          ? 'both'
                          : idx % 2 === 0
                            ? 'x'
                            : 'instagram';
              const rawTag = String(t.hashtag || '').trim();
              const cleanHashtag = rawTag
                ? (rawTag.startsWith('#') ? rawTag : `#${rawTag}`).replace(/\s+/g, '').slice(0, 26)
                : undefined;
              return {
                label: String(t.label || t.topic).trim().slice(0, 28),
                category: String(t.category || (normalizedPlatform === 'instagram' ? 'Reels' : 'Trending X')).trim().slice(0, 20),
                platform: normalizedPlatform,
                hashtag: cleanHashtag,
                buzzNote: typeof t.buzzNote === 'string' && t.buzzNote.trim() ? t.buzzNote.trim().slice(0, 90) : undefined,
                topic: String(t.topic).trim().slice(0, 145),
                hostTopic: String(t.hostTopic || 'Defesa entusiasmada dessa tendência atual nas redes').trim().slice(0, 155),
                guestTopic: String(t.guestTopic || 'Contraponto irônico e crítico sobre esse hype nas redes').trim().slice(0, 155),
                isDaily: true,
              };
            });
        }
        if (Array.isArray(parsed.expressions) && parsed.expressions.length >= 3) {
          const bannedSet = new Set(BANNED_DATED_EXPRESSIONS);
          const filtered = parsed.expressions
            .filter((e) => {
              if (!e || typeof e.phrase !== 'string') return false;
              const p = e.phrase.trim().toLowerCase();
              return p.length >= 2 && !bannedSet.has(p);
            })
            .slice(0, 10)
            .map((e) => ({
              phrase: String(e.phrase).trim().slice(0, 42),
              meaning: String(e.meaning || 'Expressão atual em alta').trim().slice(0, 72),
              tag: String(e.tag || 'Em Alta').trim().slice(0, 18),
            }));
          if (filtered.length >= 3) {
            parsedExpressions = filtered;
          }
        }
      }
    } catch {
      // Keep grounded fallback topics & regional expressions
    }

    const seenUrls = new Set<string>();
    const finalSources: StudySource[] = [];
    for (const s of [...groundedSources, ...pool.map((h) => ({ title: h.title, url: h.url }))]) {
      if (s.url && !seenUrls.has(s.url)) {
        seenUrls.add(s.url);
        finalSources.push(s);
        if (finalSources.length >= 6) break;
      }
    }

    res.json({
      dateLabel: todayStr,
      platform,
      query: customQuery,
      region,
      topics: parsedTopics,
      trendingExpressions: parsedExpressions,
      sources: finalSources,
    });
  } catch (error) {
    console.error('Error fetching live Instagram/X trends:', error);
    res.status(500).json({ error: 'Não foi possível buscar os trends do Instagram e X agora.' });
  }
});

// Safe Dynamic News & Topic Images Loader (Wikipedia PT + Wikimedia Commons + validated article og:image)
const ALLOWED_PROXY_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);
const MAX_PROXY_IMAGE_BYTES = 4 * 1024 * 1024;

interface NewsImageResult {
  url: string;
  displayUrl: string;
  title: string;
  source: string;
}

function normalizeCompareText(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanImageSearchTerms(rawQuery: string): string {
  const stopWords = new Set([
    'para', 'como', 'sobre', 'entre', 'onde', 'qual', 'quais', 'mais', 'menos', 'ainda',
    'hoje', 'agora', 'todo', 'toda', 'todos', 'isso', 'esse', 'essa', 'pela', 'pelo',
    'com', 'sem', 'por', 'que', 'dos', 'das', 'uma', 'uns', 'umas', 'nao', 'não', 'sim',
    'voce', 'você', 'seu', 'sua', 'seus', 'suas', 'novo', 'nova', 'esta', 'está', 'estao',
    'estão', 'pode', 'podem', 'vai', 'vão', 'vao', 'ser', 'ter', 'fazer', 'debate', 'pauta',
    'noticia', 'notícia', 'noticias', 'notícias', 'reportagem', 'ao', 'vivo', 'dia', 'hoje',
  ]);
  const tokens = rawQuery
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !stopWords.has(t.toLowerCase()));
  return (tokens.slice(0, 4).join(' ') || rawQuery.trim()).slice(0, 90);
}

async function extractVisualNewsSubjects(rawQuery: string): Promise<string[]> {
  const fallback = cleanImageSearchTerms(rawQuery);
  if (!geminiApiKey || !rawQuery.trim()) {
    return fallback ? [fallback] : [];
  }
  try {
    const interaction = await Promise.race([
      createFastTextInteraction({
        systemInstruction:
          'Você seleciona termos visuais exatos da Wikipédia em português para ilustrar manchetes de telejornal e talk show. Retorne APENAS 2 a 3 nomes concretos e fotogênicos (ex: lugares, instituições, esportes, equipamentos, empresas, fenômenos reais) diretamente ligados ao assunto, separados por ponto e vírgula (;). Nunca invente pessoas aleatórias, nunca use frases longas ou pontuação extra.',
        input: `Assunto/Manchete: "${rawQuery.slice(0, 180)}"\nRetorne 2 a 3 termos visuais exatos da Wikipédia em português:`,
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);

    const raw = (interaction?.output_text ?? '').trim();
    if (!raw) return fallback ? [fallback] : [];
    const subjects = raw
      .split(/[;\n|]+/)
      .map((s) => s.replace(/^[-•*\d.)\s]+/, '').replace(/["'*`]/g, '').trim())
      .filter((s) => s.length >= 3 && s.length <= 55)
      .slice(0, 3);
    return subjects.length > 0 ? subjects : fallback ? [fallback] : [];
  } catch {
    return fallback ? [fallback] : [];
  }
}

function isRelevantTitleMatch(pageTitle: string, subject: string): boolean {
  const normTitle = normalizeCompareText(pageTitle);
  const normSubj = normalizeCompareText(subject);
  if (!normTitle || !normSubj) return false;
  if (normTitle === normSubj || normTitle.includes(normSubj) || normSubj.includes(normTitle)) {
    return true;
  }
  const subjWords = normSubj.split(' ').filter((w) => w.length >= 4);
  if (subjWords.length === 0) return false;
  const titleWords = new Set(normTitle.split(' ').filter((w) => w.length >= 4));
  let overlap = 0;
  for (const w of subjWords) {
    if (titleWords.has(w) || normTitle.includes(w)) overlap += 1;
  }
  return overlap >= Math.min(subjWords.length, subjWords.length >= 2 ? 1 : 1) && overlap / subjWords.length >= 0.45;
}

async function fetchWikipediaPageImages(subject: string, lang: 'pt' | 'en', limit = 2): Promise<NewsImageResult[]> {
  try {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(subject)}&gsrlimit=5&prop=pageimages&piprop=thumbnail&pithumbsize=960&format=json`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'sofiatalk-studio/1.0' },
      signal: AbortSignal.timeout(2200),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          { title?: string; index?: number; thumbnail?: { source?: string; width?: number; height?: number } }
        >;
      };
    };
    const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    const results: NewsImageResult[] = [];
    for (const p of pages) {
      const pageTitle = String(p.title || '').trim();
      const thumb = p.thumbnail?.source;
      const w = p.thumbnail?.width ?? 0;
      const h = p.thumbnail?.height ?? 0;
      if (!thumb || !pageTitle || !validatePublicHttpUrl(thumb)) continue;
      if (!isRelevantTitleMatch(pageTitle, subject)) continue;
      if (
        /\.svg(\?|$)/i.test(thumb) ||
        /(flag|coat_of_arms|brasao|brasão|logo|icon|symbol|map|mapa|diagram|chart|graph|signature|assinatura|screenshot|cover|capa|portrait|bust)/i.test(
          thumb
        )
      ) {
        continue;
      }
      // Require crisp landscape/square-ish photo so broadcast OTS monitor looks professional
      if (w < 420 || h < 240 || w < h * 0.92) continue;
      results.push({
        url: thumb,
        displayUrl: thumb,
        title: pageTitle.slice(0, 90),
        source: `Wikipédia (${lang.toUpperCase()})`,
      });
      if (results.length >= limit) break;
    }
    return results;
  } catch {
    return [];
  }
}

async function extractOpenGraphImage(rawPageUrl: string): Promise<NewsImageResult | null> {
  try {
    let currentUrl = validatePublicHttpUrl(rawPageUrl);
    if (!currentUrl) return null;
    // Skip opaque Google News redirect wrappers that require JS
    if (new URL(currentUrl).hostname.includes('news.google.com')) return null;

    for (let hop = 0; hop < 3; hop++) {
      const res = await fetch(currentUrl, {
        headers: {
          'User-Agent': 'sofiatalk-studio/1.0',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(1800),
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return null;
        const resolved = validatePublicHttpUrl(new URL(loc, currentUrl).toString());
        if (!resolved) return null;
        currentUrl = resolved;
        continue;
      }
      if (!res.ok) return null;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('text/html') && !ct.includes('xhtml')) return null;

      const html = (await res.text()).slice(0, 140_000);
      const ogMatch =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
        html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
      if (!ogMatch?.[1]) return null;

      const resolvedImg = validatePublicHttpUrl(new URL(decodeHtmlEntities(ogMatch[1]), currentUrl).toString());
      if (!resolvedImg || /\.svg(\?|$)/i.test(resolvedImg)) return null;
      if (/(logo|favicon|avatar|placeholder|default-og|icon)/i.test(resolvedImg)) return null;

      const titleMatch =
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<title>([\s\S]*?)<\/title>/i);
      const hostname = new URL(currentUrl).hostname.replace(/^www\./, '');

      return {
        url: resolvedImg,
        displayUrl: `/api/news/image-proxy?url=${encodeURIComponent(resolvedImg)}`,
        title: titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]).slice(0, 90) : hostname,
        source: hostname,
      };
    }
    return null;
  } catch {
    return null;
  }
}

app.post('/api/news/images', async (req, res) => {
  try {
    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 180) : '';
    const rawUrls = Array.isArray(req.body?.urls)
      ? req.body.urls
          .filter((u: unknown): u is string => typeof u === 'string')
          .map((u: string) => validatePublicHttpUrl(u))
          .filter((u: string | null): u is string => Boolean(u))
          .slice(0, 3)
      : [];

    if (!rawQuery && rawUrls.length === 0) {
      res.status(400).json({ error: 'Informe um tema ou URL para buscar imagens.' });
      return;
    }

    const subjects = rawQuery ? await extractVisualNewsSubjects(rawQuery) : [];

    const [ogResults, wikiSubjectBatches] = await Promise.race([
      Promise.all([
        Promise.all(rawUrls.map((u) => extractOpenGraphImage(u))),
        Promise.all(subjects.map((subj) => fetchWikipediaPageImages(subj, 'pt', 2))),
      ]),
      new Promise<[Array<NewsImageResult | null>, NewsImageResult[][]]>((resolve) =>
        setTimeout(() => resolve([[], []]), 3600)
      ),
    ]);

    const combined: NewsImageResult[] = [];
    const seen = new Set<string>();
    const pushUnique = (item: NewsImageResult | null) => {
      if (!item || !item.displayUrl || seen.has(item.url)) return;
      seen.add(item.url);
      combined.push(item);
    };

    for (const r of ogResults) pushUnique(r);
    for (const batch of wikiSubjectBatches) {
      for (const r of batch) pushUnique(r);
    }

    // If PT Wikipedia had fewer than 2 strictly relevant visual photos, try EN Wikipedia for the primary extracted subject
    if (combined.length < 2 && subjects.length > 0) {
      const enBatch = await fetchWikipediaPageImages(subjects[0], 'en', 2);
      for (const r of enBatch) pushUnique(r);
    }

    res.json({
      query: rawQuery,
      subjects,
      images: combined.slice(0, 4),
    });
  } catch (error) {
    console.error('Error fetching dynamic news images:', error);
    res.status(500).json({ error: 'Não foi possível buscar imagens da pauta.' });
  }
});

app.get('/api/news/image-proxy', async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    let currentUrl = validatePublicHttpUrl(rawUrl);
    if (!currentUrl) {
      res.status(400).send('Invalid image URL');
      return;
    }

    for (let hop = 0; hop < 3; hop++) {
      const upstream = await fetch(currentUrl, {
        headers: {
          'User-Agent': 'sofiatalk-studio/1.0',
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(3500),
      });

      if (upstream.status >= 300 && upstream.status < 400) {
        const loc = upstream.headers.get('location');
        if (!loc) {
          res.status(502).send('Bad redirect');
          return;
        }
        const nextUrl = validatePublicHttpUrl(new URL(loc, currentUrl).toString());
        if (!nextUrl) {
          res.status(400).send('Blocked redirect target');
          return;
        }
        currentUrl = nextUrl;
        continue;
      }

      if (!upstream.ok) {
        res.status(502).send('Upstream image unavailable');
        return;
      }

      const rawCt = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_PROXY_IMAGE_MIMES.has(rawCt)) {
        res.status(415).send('Unsupported media type');
        return;
      }

      const contentLen = Number(upstream.headers.get('content-length') || '0');
      if (contentLen > MAX_PROXY_IMAGE_BYTES) {
        res.status(413).send('Image too large');
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length === 0 || buf.length > MAX_PROXY_IMAGE_BYTES) {
        res.status(413).send('Image size out of bounds');
        return;
      }

      res.setHeader('Content-Type', rawCt);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(buf);
      return;
    }

    res.status(502).send('Too many redirects');
  } catch {
    res.status(502).send('Image proxy failed');
  }
});

// Live Daily News Report & Sports Commentary Generator (grounded with real-time Google News RSS + Gemini)
app.post('/api/broadcast/report', async (req, res) => {
  try {
    if (!geminiApiKey) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }

    const {
      modality = 'reporter',
      category = 'tecnologia',
      customTopic = '',
      personaName = 'Sofia',
      isMale = false,
      regionId = 'brasil-neutro',
      speechLanguage = 'pt-BR',
      useTrendingExpressions = true,
      voice = '',
    } = req.body ?? {};
    const safeLang: 'pt-BR' | 'en-US' = speechLanguage === 'en-US' ? 'en-US' : 'pt-BR';
    const isEnglish = safeLang === 'en-US';
    const requestedVoice =
      typeof voice === 'string' && ALLOWED_VOICES.has(voice)
        ? voice
        : isMale
          ? 'Puck'
          : 'Zephyr';

    const region = getRegionProfile(typeof regionId === 'string' ? regionId : undefined);
    const isSports = modality === 'sports-commentator';
    const isAmericaReporter = modality === 'reporter-america' || region.country === 'US';
    const catOption =
      NEWS_CATEGORY_OPTIONS.find((c) => c.id === category) || NEWS_CATEGORY_OPTIONS[0];
    const cleanCustom = typeof customTopic === 'string' ? customTopic.trim().slice(0, 180) : '';
    const cleanPersona = String(personaName || (isMale ? 'Lucas' : 'Sofia')).trim().slice(0, 40);
    const todayStr = new Date().toLocaleDateString(isEnglish ? 'en-US' : 'pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const useUsNews = isAmericaReporter || (isEnglish && region.country === 'US');
    const usPlaceHint = region.country === 'US' && region.id !== 'us-america' ? region.cityState : 'United States';
    const newsSearchQuery = isSports
      ? cleanCustom || (useUsNews ? `NBA NFL MLB UFC sports news today ${usPlaceHint}` : 'futebol brasileirão champions league esportes hoje Brasil')
      : useUsNews
        ? cleanCustom
          ? `${cleanCustom} ${usPlaceHint} news`
          : catOption.id === 'tecnologia'
            ? `US technology AI Silicon Valley news today`
            : catOption.id === 'economia'
              ? `Wall Street US economy dollar Fed news today`
              : catOption.id === 'esportes'
                ? `NBA NFL UFC US sports headlines today`
                : `${usPlaceHint} breaking news headlines today`
        : cleanCustom
          ? `${cleanCustom} ${catOption.label} Brasil`
          : catOption.id === 'tecnologia'
            ? 'tecnologia inteligência artificial inovação Brasil hoje'
            : catOption.id === 'economia'
              ? 'economia Brasil dólar bolsa juros hoje'
              : catOption.id === 'esportes'
                ? 'esportes futebol Brasil hoje'
                : 'principais notícias Brasil hoje atualidades';

    const needsLineupVerification =
      isSports || category === 'esportes' || detectSportsLineupIntent(cleanCustom);

    const [newsSnippets, verifiedLineups] = await Promise.all([
      fetchGoogleNewsSnippets(newsSearchQuery, 6, useUsNews ? 'US' : 'BR'),
      needsLineupVerification
        ? fetchVerifiedTeamLineups({
            query: cleanCustom || (useUsNews ? 'NBA NFL MLB starting lineups today' : 'futebol brasileirão jogos hoje escalações prováveis'),
            edition: useUsNews ? 'US' : 'BR',
            includeGroundedSearch: true,
            timeoutMs: 4200,
          })
        : Promise.resolve(null),
    ]);

    const mergedSourcesMap = new Map<string, StudySource>();
    for (const s of verifiedLineups?.sources ?? []) {
      if (s.url && !mergedSourcesMap.has(s.url)) mergedSourcesMap.set(s.url, s);
    }
    for (const s of newsSnippets.slice(0, 5)) {
      if (s.url && !mergedSourcesMap.has(s.url)) {
        mergedSourcesMap.set(s.url, { title: s.title, url: s.url });
      }
    }
    const liveSources: StudySource[] = Array.from(mergedSourcesMap.values()).slice(0, 6);
    const newsDigest = newsSnippets.length > 0
      ? newsSnippets
          .slice(0, 5)
          .map((s, idx) => `[${idx + 1}] ${s.title} — ${s.sourceName}${s.publishedAt ? ` (${s.publishedAt})` : ''}\nResumo: ${s.snippet}`)
          .join('\n\n')
      : isEnglish
        ? 'No external headlines returned right now; deliver a sharp live news report on today’s top stories in this beat.'
        : 'Sem manchetes externas retornadas neste instante; faça um boletim relevante sobre os grandes temas atuais da editoria.';
    const lineupBlock = verifiedLineups
      ? `\n\n=== ESCALAÇÕES CONFERIDAS EM TEMPO REAL (${verifiedLineups.checkedAtLabel}) ===\n${verifiedLineups.digest}`
      : '';
    const lineupRuleForSystem = needsLineupVerification
      ? `\n\n${MANDATORY_LINEUP_VERIFICATION_RULE}`
      : '';

    const enExprs = (region.englishExpressions && region.englishExpressions.length > 0 ? region.englishExpressions : region.expressions)
      .slice(0, 7)
      .join(', ');
    const enAccent = region.englishAccentCue || region.accentCue;

    const regionalTouch = isEnglish
      ? `\nMANDATORY REGIONAL ENGLISH STYLE (${region.label} — ${region.cityState}): Deliver the entire broadcast in natural, fluent, native-sounding ENGLISH! Weave in 2 to 3 authentic regional expressions from ${region.cityState} (${enExprs}) and subtle local references (${region.localReferences}). Vocal cadence: ${enAccent}.`
      : region.id === 'brasil-neutro'
        ? ''
        : region.corporateStyle
          ? `\nESTILO FARIA LIMA / FINANCIAL DISTRICT (PORTUGUÊS + GÍRIAS CORPORATIVAS EM INGLÊS — OBRIGATÓRIO): Narre em português do Brasil com a cadência executiva, ágil e espirituosa da Avenida Faria Lima / Berrini / Financial District. Misture OBRIGATORIAMENTE de 3 a 4 gírias corporativas em inglês ao longo do boletim (${region.expressions.slice(0, 12).join(', ')}) — ex.: "dar um double-check nos KPIs", "alinhar o roadmap com os stakeholders", "fazer um deep dive no budget", "mindset de growth", "skin in the game", "quick win" — mantendo clareza jornalística e carisma de TV!`
          : region.id === 'sp-jardins'
            ? `\nESTILO SÃO PAULO · JARDINS (TERMOS ELITIZADOS, QUATROCENTÕES E HYPADOS COM SOTAQUE DA REGIÃO — OBRIGATÓRIO): Narre em português do Brasil com o sotaque paulistano sofisticado, elitizado, quatrocentão e hypado dos Jardins (vogais alongadas em "mêo" e "tipo assim", tom blasé-chique de Oscar Freire / Fasano / Clube Paulistano). Use OBRIGATORIAMENTE de 3 a 4 termos elitizados/quatrocentões/hypados ao longo do boletim (${region.expressions.slice(0, 12).join(', ')}) mantendo clareza jornalística e carisma de TV!`
            : region.id === 'sp-moema'
              ? `\nESTILO SÃO PAULO · MOEMA (GÍRIAS E VIBE DE MOEMA PÁSSAROS & ÍNDIOS — OBRIGATÓRIO): Narre em português do Brasil com a cadência paulistana leve, solar e esportiva de Moema (Pássaros & Índios, Parque Ibirapuera, Rua Normandia, beach tennis). Use OBRIGATORIAMENTE de 2 a 3 gírias/expressões naturais de Moema (${region.expressions.slice(0, 10).join(', ')}) mantendo clareza jornalística e carisma de TV!`
              : region.id === 'sp-vila-buarque'
                ? `\nESTILO SÃO PAULO · CENTRO / VILA BUARQUE (PRODUTOR CULTURAL — OBRIGATÓRIO): Narre em português do Brasil com a cadência criativa, urbana e culta de produtor cultural do Centro / Vila Buarque (Praça Roosevelt, Copan, Santa Cecília, Sesc Consolação, cineclubes e bares de vinil). Use OBRIGATORIAMENTE de 2 a 3 expressões da cena cultural (${region.expressions.slice(0, 10).join(', ')}) mantendo clareza jornalística e carisma de TV!`
                : region.country === 'US'
                  ? `\nCorrespondente direto de ${region.label} (${region.cityState}): narre em português do Brasil com o clima real da América, trazendo naturalmente 1 ou 2 expressões locais (${region.expressions.slice(0, 6).join(', ')}) e referências da cidade (${region.localReferences}), mantendo credibilidade e energia de correspondente ao vivo nos EUA.`
                  : `\nToque regional (${region.label} — ${region.cityState}): traga naturalmente 1 ou 2 expressões locais leves (${region.expressions.slice(0, 6).join(', ')}) mantendo credibilidade e carisma de TV.`;
    const trendTouch =
      !isEnglish &&
      !region.corporateStyle &&
      region.id !== 'sp-jardins' &&
      region.id !== 'sp-moema' &&
      region.id !== 'sp-vila-buarque' &&
      useTrendingExpressions !== false
        ? `\nSe encaixar de forma espontânea, use uma expressão atual em alta (${DEFAULT_TRENDING_EXPRESSIONS.slice(0, 5).map((e) => e.phrase).join(', ')}).`
        : '';

    const systemInstruction = isEnglish
      ? `You are ${cleanPersona}, a charismatic live TV ${
          isSports
            ? `sports commentator broadcasting from ${region.cityState}`
            : `news anchor and live correspondent reporting from ${region.cityState}`
        }. Based on today's real headlines (${todayStr}) in the "${catOption.label}" beat, write a crisp, engaging broadcast script strictly in natural ENGLISH (3 to 5 sentences, ~75 to 105 words), with zero markdown or asterisks.${regionalTouch}${lineupRuleForSystem}
Format EXACTLY like this:
MANCHETE: punchy English news headline up to 70 chars
SUBMANCHETE: crisp English subheadline up to 110 chars
SENTIMENTO: happy | neutral | surprised | doubtful
ROTEIRO: natural spoken English broadcast script ready to read live on air`
      : isSports
        ? `Você é ${cleanPersona}, comentarista esportiv${isMale ? 'o' : 'a'} de bancada de TV${isAmericaReporter ? ` transmitindo direto de ${region.cityState} (EUA)` : ' no Brasil'}. Com base nas notícias esportivas e escalações conferidas hoje (${todayStr}), escreva um comentário esportivo vibrante, técnico e pronto para leitura ao vivo em português do Brasil (3 a 5 frases, ~75 a 105 palavras), sem markdown ou asteriscos.${regionalTouch}${trendTouch}${lineupRuleForSystem}
Formate EXATAMENTE assim:
MANCHETE: manchete curta e impactante de até 70 caracteres
SUBMANCHETE: complemento de até 110 caracteres
SENTIMENTO: happy | neutral | surprised | doubtful
ROTEIRO: texto falado natural para narração ao vivo`
        : isAmericaReporter
          ? `Você é ${cleanPersona}, correspondente internacional e repórter AO VIVO direto dos Estados Unidos (${region.country === 'US' ? region.label : 'Nova York / América'}). Com base nas notícias reais dos EUA coletadas hoje (${todayStr}) na editoria "${catOption.label}", escreva uma reportagem em português do Brasil super atual, ágil e envolvente pronta para ser lida ao vivo no estúdio (3 a 5 frases, ~75 a 105 palavras), sem markdown ou asteriscos.${regionalTouch}${trendTouch}${lineupRuleForSystem}
Formate EXATAMENTE assim:
MANCHETE: manchete jornalística direta em português de até 70 caracteres
SUBMANCHETE: linha fina em português de até 110 caracteres
SENTIMENTO: happy | neutral | surprised | doubtful
ROTEIRO: boletim jornalístico falado em português do Brasil com energia de correspondente na América`
          : `Você é ${cleanPersona}, repórter e âncora de jornalismo ao vivo no Brasil. Com base nas notícias reais coletadas hoje (${todayStr}) na editoria "${catOption.label}", escreva uma reportagem objetiva, clara e envolvente pronta para ser lida ao vivo no estúdio (3 a 5 frases, ~75 a 105 palavras), sem markdown ou asteriscos.${regionalTouch}${trendTouch}${lineupRuleForSystem}
Formate EXATAMENTE assim:
MANCHETE: manchete jornalística direta de até 70 caracteres
SUBMANCHETE: linha fina de até 110 caracteres
SENTIMENTO: happy | neutral | surprised | doubtful
ROTEIRO: boletim jornalístico falado pronto para narração ao vivo`;

    const prompt = isEnglish
      ? `${
          cleanCustom
            ? `Write today's live English broadcast report (${todayStr}) about "${cleanCustom}" (${catOption.label} desk) from ${region.cityState}.`
            : `Write today's top live English broadcast report (${todayStr}) for the ${catOption.label} desk from ${region.cityState}.`
        }\n\n=== LIVE HEADLINES COLLECTED NOW ===\n${newsDigest}${lineupBlock}`
      : `${
          isSports
            ? cleanCustom
              ? `Monte o comentário esportivo de hoje (${todayStr}) sobre: ${cleanCustom}.`
              : `Monte a análise esportiva principal de hoje (${todayStr}) para o programa de bancada.`
            : isAmericaReporter
              ? cleanCustom
                ? `Monte a reportagem ao vivo direto dos EUA (${todayStr}) sobre "${cleanCustom}" na editoria de ${catOption.label}.`
                : `Monte a reportagem principal de hoje direto dos Estados Unidos (${todayStr}) na editoria de ${catOption.label}.`
              : cleanCustom
                ? `Monte a reportagem do dia (${todayStr}) sobre "${cleanCustom}" na editoria de ${catOption.label}.`
                : `Monte a reportagem principal do dia (${todayStr}) na editoria de ${catOption.label}.`
        }\n\n=== NOTÍCIAS REAIS COLETADAS AGORA ===\n${newsDigest}${lineupBlock}`;

    let script = '';
    let headline = isEnglish
      ? isSports
        ? 'Live Sports Desk'
        : `Live News · ${region.shortLabel}`
      : isSports
        ? 'Análise Esportiva do Dia'
        : `Plantão ${catOption.label}`;
    let subheadline = cleanCustom || (isEnglish ? `Live Edition · ${todayStr}` : `Edição ao vivo · ${todayStr}`);
    let sentiment: Sentiment = Sentiment.HAPPY;
    const sources = liveSources;
    let usage: ApiUsageMetadata = {
      promptTokens: Math.ceil(prompt.length / 4),
      outputTokens: 90,
      audioTokens: 260,
      hostingRequests: 1,
    };
    let directAudioBase64: string | undefined;

    try {
      const interaction = await createFastTextInteraction({
        systemInstruction,
        input: prompt,
      });

      const raw = (interaction.output_text ?? '').trim();
      const headlineMatch = raw.match(/(?:MANCHETE|HEADLINE):\s*(.+)/i);
      const subMatch = raw.match(/(?:SUBMANCHETE|SUBHEADLINE):\s*(.+)/i);
      const sentMatch = raw.match(/(?:SENTIMENTO|SENTIMENT):\s*([a-z]+)/i);
      const scriptMatch = raw.match(/(?:ROTEIRO|SCRIPT):\s*([\s\S]+)/i);

      const rawScript = (scriptMatch ? scriptMatch[1] : raw)
        .replace(/\*\*/g, '')
        .trim()
        .slice(0, 900);
      script = deduplicateSpeechText(rawScript, []).cleaned || rawScript;
      headline = (headlineMatch?.[1] || headline)
        .replace(/\*\*/g, '')
        .trim()
        .slice(0, 90);
      subheadline = (subMatch?.[1] || subheadline)
        .replace(/\*\*/g, '')
        .trim()
        .slice(0, 140);
      sentiment = parseSafeSentiment(sentMatch?.[1]);
      usage = extractInteractionUsage(interaction, prompt.length, 1);
    } catch (textErr) {
      if (!isTransientGeminiError(textErr)) {
        throw textErr;
      }
      console.warn('Text models rate-limited for /api/broadcast/report, switching directly to gemini-4-live audio+transcript:', textErr instanceof Error ? textErr.message : textErr);
      const liveSys = isEnglish
        ? `You are ${cleanPersona}, live TV ${
            isSports ? 'sports commentator' : 'news anchor and correspondent'
          } broadcasting from ${region.label} (${region.cityState}). Deliver a crisp 3 to 4 sentence live broadcast strictly in natural, native-sounding ENGLISH (60 to 85 words) based on today's headlines. NEVER read labels or technical intros, and NEVER repeat any sentence twice — just report live on air!${regionalTouch}${lineupRuleForSystem}`
        : `Você é ${cleanPersona}, ${
            isSports
              ? 'comentarista esportivo ao vivo de TV'
              : isAmericaReporter
                ? `correspondente internacional ao vivo direto de ${region.label}`
                : 'âncora e repórter de telejornal ao vivo no Brasil'
          }. Narre em português do Brasil um boletim ágil de 3 a 4 frases (60 a 85 palavras) com base nas manchetes reais enviadas. NÃO leia rótulos, introduções técnicas e NUNCA repita a mesma frase duas vezes — apenas dê a notícia ao vivo com ritmo de TV.${regionalTouch}${lineupRuleForSystem}`;
      const liveResult = await generateLiveSpokenTurn({
        systemInstruction: liveSys,
        prompt: isEnglish
          ? `Deliver today's live English broadcast report (${todayStr}) using these verified headlines and facts:\n${newsDigest}${lineupBlock}`
          : `Apresente agora o plantão ao vivo de hoje (${todayStr}) baseado nestas manchetes e dados conferidos:\n${newsDigest}${lineupBlock}`,
        voice: requestedVoice,
        maxDurationMs: 28000,
      });
      const liveScriptDeduped = deduplicateSpeechText(liveResult.text || '', []);
      script =
        liveScriptDeduped.cleaned ||
        (newsSnippets[0]?.title
          ? isEnglish
            ? `Breaking news live: ${newsSnippets[0].title}`
            : `Plantão ao vivo: ${newsSnippets[0].title}`
          : isEnglish
            ? `Live update from ${region.cityState}.`
            : `Plantão ao vivo de ${catOption.label}.`);
      directAudioBase64 =
        liveResult.text && !liveScriptDeduped.hadIntraRepeat ? liveResult.audioBase64 : undefined;
      headline = (newsSnippets[0]?.title?.replace(/\s*-\s*[^-]+$/, '').trim() || headline).slice(0, 90);
      subheadline = (newsSnippets[1]?.title?.replace(/\s*-\s*[^-]+$/, '').trim() || subheadline).slice(0, 140);
      sentiment = inferSentimentFromBrazilianSpeech(script);
    }

    const report: BroadcastReport = {
      headline,
      subheadline,
      category: isSports ? (isEnglish ? 'Sports' : 'Esportes') : catOption.label,
      script,
      sentiment,
      sources,
      generatedAt: Date.now(),
    };

    res.json({
      report,
      usage,
      speechLanguage: safeLang,
      ...(directAudioBase64 ? { audioBase64: directAudioBase64 } : {}),
    });
  } catch (error) {
    console.error('Error generating broadcast report:', error);
    const status = isTransientGeminiError(error) ? 503 : 500;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao gerar reportagem ao vivo.') });
  }
});

// Smart cooldown map so rate-limited TTS/audio models are skipped in 0ms instead of stalling
const ttsModelCooldownUntil = new Map<string, number>();

// Lightweight in-memory LRU cache for recent TTS audio clips (reduces latency and API quota usage)
const ttsAudioCache = new Map<string, { audioBase64: string; engine: string; cachedAt: number }>();
const TTS_CACHE_MAX_ITEMS = 40;
const TTS_CACHE_TTL_MS = 15 * 60 * 1000;

function parseRateLimitCooldownMs(msg: string): number | null {
  const lower = msg.toLowerCase();
  const isRateLimit =
    msg.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota');
  if (!isRateLimit) return null;

  // Parse durations like "11h15m33s", "4m12s", or "45s"
  const retryBlock = msg.match(/retry in\s+([0-9hms.\s]+)/i)?.[1];
  if (retryBlock) {
    const hours = Number(retryBlock.match(/(\d+(?:\.\d+)?)h/i)?.[1] ?? 0);
    const mins = Number(retryBlock.match(/(\d+(?:\.\d+)?)m/i)?.[1] ?? 0);
    const secs = Number(retryBlock.match(/(\d+(?:\.\d+)?)s/i)?.[1] ?? 0);
    const totalMs = Math.round((hours * 3600 + mins * 60 + secs) * 1000);
    if (totalMs > 0) {
      return Math.min(totalMs + 3000, 24 * 60 * 60 * 1000);
    }
  }
  if (lower.includes('per day')) {
    return 6 * 60 * 60 * 1000;
  }
  return 65 * 1000;
}

function pcm16ToWavBase64(pcm: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): string {
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString('base64');
}

async function synthesizeViaGeminiLiveAudio(params: {
  text: string;
  voice: string;
  style: string;
  language?: 'pt-BR' | 'en-US';
}): Promise<string> {
  const isEnglish = params.language === 'en-US';
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let firstAudioTimer: ReturnType<typeof setTimeout> | null = null;
    const clearIdle = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (firstAudioTimer) clearTimeout(firstAudioTimer);
      clearIdle();
      if (sessionRef) {
        try {
          sessionRef.close();
        } catch {
          // ignore
        }
      }
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => {
      if (totalBytes >= 2400) finish();
      else finish(new Error('Gemini Live TTS timeout'));
    }, 28000);
    firstAudioTimer = setTimeout(() => {
      if (totalBytes < 400) {
        finish(new Error('Gemini Live TTS first-chunk timeout'));
      }
    }, 7500);

    liveAi.live
      .connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: params.voice },
            },
          },
          systemInstruction: isEnglish
            ? 'You are a native English-speaking TV anchor and voice actor. Read ONLY the exact English script provided by the user ONCE ONLY from start to finish with authentic native pronunciation and the requested regional tone/energy, without adding extra commentary, reading the acting direction, or repeating any sentence or phrase.'
            : 'Você é um apresentador e ator de voz brasileiro de TV. Fale EXATAMENTE a frase enviada pelo usuário UMA ÚNICA VEZ do início ao fim em português do Brasil (pronunciando termos corporativos em inglês com fluência natural quando houver), seguindo fielmente a entonação pedida (humor, ironia, riso leve, surpresa ou ritmo ágil), sem acrescentar comentários extras, sem ler as instruções e sem repetir nenhuma frase.',
        },
        callbacks: {
          onmessage: (msg: LiveServerMessage) => {
            const parts = msg.serverContent?.modelTurn?.parts ?? [];
            let gotAudio = false;
            for (const p of parts) {
              if (p.inlineData?.data) {
                const b = Buffer.from(p.inlineData.data, 'base64');
                if (b.length >= 4) {
                  chunks.push(b);
                  totalBytes += b.length;
                  gotAudio = true;
                }
              }
            }
            if (gotAudio) {
              if (firstAudioTimer) {
                clearTimeout(firstAudioTimer);
                firstAudioTimer = null;
              }
              clearIdle();
              idleTimer = setTimeout(() => {
                if (totalBytes >= 2400) finish();
              }, 650);
            }
            if (msg.serverContent?.turnComplete || msg.serverContent?.generationComplete) {
              if (totalBytes >= 2400) finish();
            }
          },
          onerror: (e: unknown) => finish(e),
          onclose: () => {
            if (totalBytes >= 2400) finish();
            else finish(new Error('Gemini Live TTS closed without audio'));
          },
        },
      })
      .then((session) => {
        sessionRef = session;
        if (settled) {
          try {
            session.close();
          } catch {
            // ignore
          }
          return;
        }
        session.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: isEnglish
                    ? `Acting direction (DO NOT read aloud): ${params.style}.\nRead this exact English line ONCE ONLY without repeating anything:\n${params.text}`
                    : `Entonação desejada (NÃO leia isto): ${params.style}.\nFale exatamente esta fala UMA ÚNICA VEZ sem repetir nada:\n${params.text}`,
                },
              ],
            },
          ],
          turnComplete: true,
        });
      })
      .catch((err) => finish(err));
  });

  if (totalBytes < 2400) {
    throw new Error('Gemini Live Audio não retornou PCM suficiente.');
  }
  return pcm16ToWavBase64(Buffer.concat(chunks), 24000, 1, 16);
}

function ensureWavBase64(base64Data: string, mimeType?: string, sampleRateHint?: number): string {
  const rawBuf = Buffer.from(base64Data, 'base64');
  // Already a valid RIFF/WAVE container? Pass through untouched.
  if (
    rawBuf.length >= 44 &&
    rawBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    rawBuf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return base64Data;
  }
  const rateMatch = (mimeType || '').match(/rate=(\d+)/i);
  const sampleRate = rateMatch
    ? Number(rateMatch[1])
    : sampleRateHint && Number.isFinite(sampleRateHint)
      ? sampleRateHint
      : 24000;
  return pcm16ToWavBase64(rawBuf, sampleRate, 1, 16);
}

// Dedicated Natural Human Voice TTS Route (Gemini 4 Live native audio primary + Gemini 3.8 TTS fallback returning guaranteed RIFF/WAVE for frame-accurate lip-sync)
app.post('/api/tts', async (req, res) => {
  try {
    if (!geminiApiKey) {
      res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
      return;
    }

    const { text, voice = 'Zephyr', style = '', language = 'pt-BR' } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Texto obrigatório para síntese de voz.' });
      return;
    }

    const safeLanguage: 'pt-BR' | 'en-US' = language === 'en-US' ? 'en-US' : 'pt-BR';
    const rawCleanText = text.trim().slice(0, 950);
    const cleanText = deduplicateSpeechText(rawCleanText, []).cleaned || rawCleanText;
    const safeVoice = typeof voice === 'string' && ALLOWED_VOICES.has(voice) ? voice : 'Zephyr';
    const cleanStyle = typeof style === 'string' && style.trim()
      ? style.trim().slice(0, 240)
      : safeLanguage === 'en-US'
        ? 'Natural, crisp, expressive American TV broadcast English'
        : 'Natural, expressivo e claro em português do Brasil';

    const now = Date.now();
    const cacheKey = `${safeLanguage}::${safeVoice}::${cleanStyle}::${cleanText}`;
    const cached = ttsAudioCache.get(cacheKey);
    if (cached && now - cached.cachedAt < TTS_CACHE_TTL_MS) {
      res.json({
        audioBase64: cached.audioBase64,
        mimeType: 'audio/wav',
        voice: safeVoice,
        engine: cached.engine,
      });
      return;
    }

    let audioBase64: string | null = null;
    let usedEngine = '';
    let lastError: unknown = null;

    // Tier 1: Gemini 4 Live native audio (high-quota real-time expressive voice)
    const liveBlockedUntil = ttsModelCooldownUntil.get('gemini-4-live') ?? 0;
    if (liveBlockedUntil <= now) {
      try {
        audioBase64 = await synthesizeViaGeminiLiveAudio({
          text: cleanText,
          voice: safeVoice,
          style: cleanStyle,
          language: safeLanguage,
        });
        usedEngine = 'gemini-4-live';
      } catch (liveErr) {
        lastError = liveErr;
        const msg = liveErr instanceof Error ? liveErr.message : String(liveErr);
        const cooldownMs = parseRateLimitCooldownMs(msg);
        if (cooldownMs) {
          ttsModelCooldownUntil.set('gemini-4-live', Date.now() + cooldownMs);
        }
      }
    }

    // Tier 2 & 3: Dedicated Gemini 3.8 TTS models as resilient fallback
    if (!audioBase64) {
      const ttsCandidates: Array<{ model: string; supportsAnnotations: boolean }> = [
        { model: 'gemini-3.8-flash-lite-tts', supportsAnnotations: true },
        { model: 'gemini-3.8-flash-tts', supportsAnnotations: true },
      ];

      for (const candidate of ttsCandidates) {
        const blockedUntil = ttsModelCooldownUntil.get(candidate.model) ?? 0;
        if (blockedUntil > Date.now()) continue;

        try {
          const inputPart = candidate.supportsAnnotations
            ? {
                type: 'text' as const,
                text: cleanText,
                annotations: [{ type: 'speech_metadata' as const, style: cleanStyle }],
              }
            : {
                type: 'text' as const,
                text: cleanText,
              };

          const interaction = await audioAi.interactions.create(
            {
              model: candidate.model,
              input: [inputPart],
              response_format: { type: 'audio' },
              generation_config: {
                speech_config: [
                  {
                    language: safeLanguage,
                    voice: safeVoice,
                  },
                ],
              },
              store: false,
            },
            { maxRetries: 0, timeout: 9500 }
          );

          const outAudio = interaction.output_audio as
            | { data?: string; mime_type?: string; sample_rate?: number }
            | undefined;
          if (outAudio?.data) {
            audioBase64 = ensureWavBase64(outAudio.data, outAudio.mime_type, outAudio.sample_rate);
            usedEngine = candidate.model;
            break;
          }
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          const cooldownMs = parseRateLimitCooldownMs(msg);
          if (cooldownMs) {
            ttsModelCooldownUntil.set(candidate.model, Date.now() + cooldownMs);
          }
        }
      }
    }

    if (!audioBase64) {
      console.error('All Gemini voice engines unavailable for /api/tts:', lastError);
      const status = isTransientGeminiError(lastError) ? 503 : 502;
      res.status(status).json({ error: formatFriendlyApiError(lastError, 'Serviço de voz temporariamente indisponível.') });
      return;
    }

    // Store in bounded LRU cache
    if (ttsAudioCache.size >= TTS_CACHE_MAX_ITEMS) {
      const oldestKey = ttsAudioCache.keys().next().value;
      if (oldestKey) ttsAudioCache.delete(oldestKey);
    }
    ttsAudioCache.set(cacheKey, { audioBase64, engine: usedEngine, cachedAt: Date.now() });

    res.json({
      audioBase64,
      mimeType: 'audio/wav',
      voice: safeVoice,
      engine: usedEngine,
    });
  } catch (error) {
    console.error('Error synthesizing TTS audio:', error);
    const status = isTransientGeminiError(error) ? 503 : 500;
    res.status(status).json({ error: formatFriendlyApiError(error, 'Erro ao sintetizar voz do avatar.') });
  }
});

// Progressive Real-Time Streaming Voice Route (NDJSON 24kHz PCM16 chunks — first audio in ~0.8s!)
app.post('/api/tts/stream', async (req, res) => {
  if (!geminiApiKey) {
    res.status(500).json({ error: 'Chave da API Gemini não configurada no servidor.' });
    return;
  }

  const { text, voice = 'Zephyr', style = '', language = 'pt-BR' } = req.body ?? {};
  if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'Texto obrigatório para síntese de voz.' });
    return;
  }

  const safeLanguage: 'pt-BR' | 'en-US' = language === 'en-US' ? 'en-US' : 'pt-BR';
  const isEnglish = safeLanguage === 'en-US';
  const rawCleanText = text.trim().slice(0, 950);
  const cleanText = deduplicateSpeechText(rawCleanText, []).cleaned || rawCleanText;
  const safeVoice = typeof voice === 'string' && ALLOWED_VOICES.has(voice) ? voice : 'Zephyr';
  const cleanStyle = typeof style === 'string' && style.trim()
    ? style.trim().slice(0, 240)
    : isEnglish
      ? 'Natural, crisp, expressive American TV broadcast English'
      : 'Natural, expressivo e claro em português do Brasil';

  const now = Date.now();
  const cacheKey = `${safeLanguage}::${safeVoice}::${cleanStyle}::${cleanText}`;
  const cached = ttsAudioCache.get(cacheKey);

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  if (cached && now - cached.cachedAt < TTS_CACHE_TTL_MS) {
    res.write(JSON.stringify({ wav: cached.audioBase64, engine: cached.engine }) + '\n');
    res.write(JSON.stringify({ done: true }) + '\n');
    res.end();
    return;
  }

  // Fail fast in 0ms if gemini-4-live is cooling down so the client switches immediately to /api/tts (Gemini 3.8 TTS) without a 7.5s stall
  const liveBlockedUntil = ttsModelCooldownUntil.get('gemini-4-live') ?? 0;
  if (liveBlockedUntil > now) {
    res.write(JSON.stringify({ error: 'Voz ao vivo em breve resfriamento, usando voz dedicada.' }) + '\n');
    res.write(JSON.stringify({ done: true }) + '\n');
    res.end();
    return;
  }

  const pcmChunks: Buffer[] = [];
  let totalStreamPcmBytes = 0;
  let finished = false;
  let sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let firstChunkTimer: ReturnType<typeof setTimeout> | null = null;
  let safetyTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = (endResponse: boolean, errorMsg?: string) => {
    if (finished) return;
    finished = true;
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    if (firstChunkTimer) {
      clearTimeout(firstChunkTimer);
      firstChunkTimer = null;
    }
    if (safetyTimer) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (sessionRef) {
      try {
        sessionRef.close();
      } catch {
        // ignore
      }
      sessionRef = null;
    }
    if (totalStreamPcmBytes >= 2400) {
      const fullWav = pcm16ToWavBase64(Buffer.concat(pcmChunks), 24000, 1, 16);
      if (ttsAudioCache.size >= TTS_CACHE_MAX_ITEMS) {
        const oldestKey = ttsAudioCache.keys().next().value;
        if (oldestKey) ttsAudioCache.delete(oldestKey);
      }
      ttsAudioCache.set(cacheKey, { audioBase64: fullWav, engine: 'gemini-4-live', cachedAt: Date.now() });
    }
    if (endResponse && !res.writableEnded) {
      if (errorMsg && totalStreamPcmBytes < 2400) {
        res.write(JSON.stringify({ error: errorMsg }) + '\n');
      }
      res.write(JSON.stringify({ done: true }) + '\n');
      res.end();
    }
  };

  res.on('close', () => {
    if (!res.writableEnded) {
      cleanup(false);
    }
  });

  safetyTimer = setTimeout(() => {
    cleanup(true, totalStreamPcmBytes < 2400 ? 'Tempo esgotado na voz ao vivo.' : undefined);
  }, 30000);

  firstChunkTimer = setTimeout(() => {
    if (totalStreamPcmBytes < 400) {
      cleanup(true, 'Sem áudio inicial na transmissão ao vivo.');
    }
  }, 7500);

  try {
    const session = await liveAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: safeVoice },
          },
        },
        systemInstruction: isEnglish
          ? 'You are a native English-speaking TV anchor and voice actor. Read ONLY the exact English script provided by the user ONCE ONLY from start to finish with authentic native pronunciation and the requested regional tone/energy, without adding extra commentary, reading the acting direction, or repeating any sentence or phrase.'
          : 'Você é um apresentador e ator de voz brasileiro de TV. Fale EXATAMENTE a frase enviada pelo usuário UMA ÚNICA VEZ do início ao fim em português do Brasil (pronunciando termos corporativos em inglês com fluência natural quando houver), seguindo fielmente a entonação pedida (humor, ironia, riso leve, surpresa ou ritmo ágil), sem acrescentar comentários extras, sem ler as instruções e sem repetir nenhuma frase.',
      },
      callbacks: {
        onmessage: (msg: LiveServerMessage) => {
          if (finished) return;
          const parts = msg.serverContent?.modelTurn?.parts ?? [];
          let gotAudio = false;
          for (const p of parts) {
            if (p.inlineData?.data) {
              const b64 = p.inlineData.data;
              const rawBuf = Buffer.from(b64, 'base64');
              if (rawBuf.length >= 16) {
                pcmChunks.push(rawBuf);
                totalStreamPcmBytes += rawBuf.length;
                if (!res.writableEnded) {
                  res.write(JSON.stringify({ audio: b64, sampleRate: 24000 }) + '\n');
                }
                gotAudio = true;
              }
            }
          }
          if (gotAudio) {
            if (firstChunkTimer) {
              clearTimeout(firstChunkTimer);
              firstChunkTimer = null;
            }
            if (idleTimer) clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
              if (totalStreamPcmBytes >= 2400) cleanup(true);
            }, 650);
          }
          if (msg.serverContent?.turnComplete || msg.serverContent?.generationComplete) {
            cleanup(true);
          }
        },
        onerror: (err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          const cooldownMs = parseRateLimitCooldownMs(msg);
          if (cooldownMs) ttsModelCooldownUntil.set('gemini-4-live', Date.now() + cooldownMs);
          cleanup(true, 'Falha na transmissão de voz.');
        },
        onclose: () => {
          cleanup(true);
        },
      },
    });

    sessionRef = session;
    if (finished) {
      try {
        session.close();
      } catch {
        // ignore
      }
      return;
    }

    session.sendClientContent({
      turns: [
        {
          role: 'user',
          parts: [
            {
              text: isEnglish
                ? `Acting direction (DO NOT read aloud): ${cleanStyle}.\nRead this exact English line ONCE ONLY without repeating anything:\n${cleanText}`
                : `Entonação desejada (NÃO leia isto): ${cleanStyle}.\nFale exatamente esta fala UMA ÚNICA VEZ sem repetir nada:\n${cleanText}`,
            },
          ],
        },
      ],
      turnComplete: true,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const cooldownMs = parseRateLimitCooldownMs(msg);
    if (cooldownMs) ttsModelCooldownUntil.set('gemini-4-live', Date.now() + cooldownMs);
    cleanup(true, 'Serviço de voz em tempo real indisponível.');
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
                verifyLineupTool,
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
                } else if (call.name === 'conferir_escalacao') {
                  const args = (call.args ?? {}) as { time?: string; campeonato?: string };
                  const team = typeof args.time === 'string' ? args.time.trim() : '';
                  const comp = typeof args.campeonato === 'string' ? args.campeonato.trim() : '';
                  if (!team) {
                    try {
                      liveSession.sendToolResponse({
                        functionResponses: [{
                          id: call.id,
                          name: call.name,
                          response: { ok: false, error: 'Nome do time não informado.' },
                        }],
                      });
                    } catch {
                      // Ignore
                    }
                    continue;
                  }

                  activeToolCalls += 1;
                  sendToClient({
                    type: 'researchStatus',
                    status: 'searching',
                    query: `Conferindo escalação: ${team}${comp ? ` (${comp})` : ''}`,
                  });
                  fetchVerifiedTeamLineups({
                    query: team,
                    competition: comp,
                    edition: 'BR',
                    includeGroundedSearch: true,
                    timeoutMs: 6500,
                  })
                    .then((verified) => {
                      activeToolCalls = Math.max(0, activeToolCalls - 1);
                      if (isClosed) return;
                      const lineupMaterial: StudyMaterial = {
                        id: `lineup_${Date.now()}`,
                        type: 'topic',
                        title: `Escalação conferida: ${team}${comp ? ` (${comp})` : ''}`,
                        queryOrOrigin: `${team} ${comp}`.trim(),
                        summary: verified.summary,
                        keyPoints: verified.keyPoints,
                        quizQuestions: [],
                        contentForTutor: verified.digest,
                        sources: verified.sources,
                        active: true,
                        createdAt: Date.now(),
                      };
                      sessionStudyMaterials = [
                        lineupMaterial,
                        ...sessionStudyMaterials.filter((m) => m.title !== lineupMaterial.title),
                      ].slice(0, 8);
                      sendToClient({ type: 'studyMaterialAdded', material: lineupMaterial });
                      sendToClient({ type: 'researchStatus', status: 'idle' });

                      if (session === liveSession) {
                        try {
                          liveSession.sendToolResponse({
                            functionResponses: [{
                              id: call.id!,
                              name: call.name!,
                              response: {
                                ok: true,
                                dataConferencia: verified.checkedAtLabel,
                                encontrouDadosVerificados: verified.hasVerifiedData,
                                escalacaoVerificada: verified.digest.slice(0, 2600),
                                fontes: verified.sources.slice(0, 4).map((s) => s.title),
                                regraObrigatoria:
                                  'Cite SOMENTE jogadores confirmados acima. Deixe claro se é escalação oficial confirmada ou provável. NUNCA invente nomes.',
                              },
                            }],
                          });
                        } catch (respErr) {
                          console.warn('Could not send lineup tool response:', respErr);
                        }
                      }
                    })
                    .catch((err) => deliverToolError(err, 'Falha ao conferir escalação atualizada.'));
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
              newsCategory: msg.businessContext.newsCategory,
              newsCustomTopic:
                typeof msg.businessContext.newsCustomTopic === 'string'
                  ? msg.businessContext.newsCustomTopic.slice(0, 160)
                  : undefined,
              regionId:
                typeof msg.businessContext.regionId === 'string'
                  ? msg.businessContext.regionId.slice(0, 40)
                  : undefined,
              speechLanguage: msg.businessContext.speechLanguage === 'en-US' ? 'en-US' : 'pt-BR',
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
    // Start Vite middleware initialization BEFORE binding port 3000 so early requests never fall through to a white 404 page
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

    app.use((req, res, next) => {
      if (req.url === '/' || req.url.startsWith('/?')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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
              res.status(503).type('html').send(
                '<!doctype html><html><body style="background:#020617;color:#e2e8f0;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0"><div style="text-align:center"><p>Iniciando servidor...</p><script>setTimeout(()=>location.reload(),1200)</script></div></body></html>'
              );
            }
          })
          .catch(next);
        return;
      }
      next();
    });
  } else {
    app.use(express.static(distDir, { maxAge: '1y', immutable: true, index: false }));
    app.use((req, res) => {
      // Never serve HTML for missing JS/CSS asset chunks (prevents MIME-type module failure)
      if (req.path.startsWith('/assets/')) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection in server:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception in server:', err);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
