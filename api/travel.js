const MODEL = 'openai/gpt-oss-20b';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const rateBuckets = new Map();

const stopSchema = {
  type: 'object',
  properties: {
    stopTitle: { type: 'string' },
    locationTag: { type: 'string' },
    timeOfDay: { type: 'string', enum: ['Early morning', 'Morning', 'Lunch', 'Afternoon', 'Evening', 'Flexible'] },
    duration: { type: 'string' },
    description: { type: 'string' },
    wikimediaQuery: { type: 'string' },
    photoCaption: { type: 'string' },
    mapSearchQuery: { type: 'string' },
    sourceTitle: { type: 'string' },
    sourceUrl: { type: 'string' }
  },
  required: ['stopTitle', 'locationTag', 'timeOfDay', 'duration', 'description', 'wikimediaQuery', 'photoCaption', 'mapSearchQuery', 'sourceTitle', 'sourceUrl'],
  additionalProperties: false
};

const daySchema = {
  type: 'object',
  properties: {
    dayNumber: { type: 'integer' },
    dayBadge: { type: 'string' },
    dayTitle: { type: 'string' },
    areaLabel: { type: 'string' },
    notes: { type: 'array', items: { type: 'string' } },
    stops: { type: 'array', items: stopSchema }
  },
  required: ['dayNumber', 'dayBadge', 'dayTitle', 'areaLabel', 'notes', 'stops'],
  additionalProperties: false
};

const itinerarySchema = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    editorialIntro: { type: 'string' },
    destinationContext: { type: 'string' },
    bestTimeNote: { type: 'string' },
    travelNotes: { type: 'array', items: { type: 'string' } },
    heroWikimediaQuery: { type: 'string' },
    foodHighlights: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dish: { type: 'string' },
          description: { type: 'string' },
          whereToTry: { type: 'string' },
          mapSearchQuery: { type: 'string' }
        },
        required: ['dish', 'description', 'whereToTry', 'mapSearchQuery'],
        additionalProperties: false
      }
    },
    packingList: { type: 'array', items: { type: 'string' } },
    sources: {
      type: 'array',
      items: {
        type: 'object',
        properties: { title: { type: 'string' }, url: { type: 'string' } },
        required: ['title', 'url'],
        additionalProperties: false
      }
    },
    days: { type: 'array', items: daySchema }
  },
  required: ['headline', 'editorialIntro', 'destinationContext', 'bestTimeNote', 'travelNotes', 'heroWikimediaQuery', 'foodHighlights', 'packingList', 'sources', 'days'],
  additionalProperties: false
};

const dayOnlySchema = {
  type: 'object',
  properties: {
    dayNumber: { type: 'integer' },
    dayBadge: { type: 'string' },
    dayTitle: { type: 'string' },
    areaLabel: { type: 'string' },
    notes: { type: 'array', items: { type: 'string' } },
    stops: { type: 'array', items: stopSchema }
  },
  required: ['dayNumber', 'dayBadge', 'dayTitle', 'areaLabel', 'notes', 'stops'],
  additionalProperties: false
};

const discoverSchema = {
  type: 'object',
  properties: {
    intro: { type: 'string' },
    destinations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          country: { type: 'string' },
          region: { type: 'string' },
          whyItFits: { type: 'string' },
          suggestedDays: { type: 'integer' },
          budgetLowINR: { type: 'integer' },
          budgetHighINR: { type: 'integer' },
          bestMonths: { type: 'string' },
          highlights: { type: 'array', items: { type: 'string' } },
          mapSearchQuery: { type: 'string' },
          sourceTitle: { type: 'string' },
          sourceUrl: { type: 'string' },
          imageQuery: { type: 'string' }
        },
        required: ['name', 'country', 'region', 'whyItFits', 'suggestedDays', 'budgetLowINR', 'budgetHighINR', 'bestMonths', 'highlights', 'mapSearchQuery', 'sourceTitle', 'sourceUrl', 'imageQuery'],
        additionalProperties: false
      }
    }
  },
  required: ['intro', 'destinations'],
  additionalProperties: false
};

function send(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.send(JSON.stringify(body));
}

function text(value, max = 180) {
  return String(value ?? '').trim().replace(/[\u0000-\u001F\u007F]/g, ' ').slice(0, max);
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  return {};
}

function checkOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return true;
  try {
    return new URL(origin).host.toLowerCase() === String(host).toLowerCase();
  } catch (_) {
    return false;
  }
}

function rateLimit(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const current = rateBuckets.get(ip);
  if (!current || now - current.startedAt > windowMs) {
    rateBuckets.set(ip, { startedAt: now, count: 1 });
    return { ok: true, remaining: 19 };
  }
  current.count += 1;
  return { ok: current.count <= 20, remaining: Math.max(0, 20 - current.count) };
}

function trimRateBuckets() {
  const now = Date.now();
  for (const [key, value] of rateBuckets) {
    if (now - value.startedAt > 60 * 60 * 1000) rateBuckets.delete(key);
  }
}

async function groq(payload) {
  const key = process.env.GROQ_API_KEY;
  if (!key) {
    const error = new Error('The AI service is not set up yet. Add GROQ_API_KEY in Vercel Project Settings, then redeploy.');
    error.status = 503;
    throw error;
  }

  let response;
  try {
    response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: MODEL, ...payload }),
      signal: AbortSignal.timeout(130000)
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    const wrapped = new Error(timedOut ? 'The AI request took too long. Try a shorter trip or try again.' : 'Could not reach the AI service. Check the connection and try again.');
    wrapped.status = 504;
    throw wrapped;
  }

  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; }
  catch (_) {
    const error = new Error(`The AI service returned an unreadable response (HTTP ${response.status}).`);
    error.status = 502;
    throw error;
  }

  if (!response.ok) {
    const message = data?.error?.message || 'The request was rejected.';
    let friendly = `AI service error (HTTP ${response.status}): ${message}`;
    if (response.status === 401 || response.status === 403) friendly = 'The server API key was not accepted. Check GROQ_API_KEY in Vercel.';
    if (response.status === 404) friendly = `The selected model (${MODEL}) was not found or is not enabled.`;
    if (response.status === 429) friendly = 'The Groq rate limit has been reached. Wait for it to reset, then try again.';
    const error = new Error(friendly);
    error.status = response.status >= 500 ? 502 : response.status;
    throw error;
  }
  return data;
}

async function researchWeb(prompt) {
  const data = await groq({
    messages: [
      { role: 'system', content: 'You are a careful local travel researcher. Search the live web. Prefer official tourism, local government, museums, parks, heritage groups and trusted local sources. Report exact place names and town/area. Never invent venues, addresses, fees, hours, travel times or URLs. Say plainly when local information is scarce.' },
      { role: 'user', content: prompt }
    ],
    tools: [{ type: 'browser_search' }],
    tool_choice: 'required',
    reasoning_effort: 'low',
    temperature: 0.2,
    max_completion_tokens: 5200
  });
  const result = data?.choices?.[0]?.message?.content;
  if (typeof result !== 'string' || !result.trim()) {
    const error = new Error('The web research step returned no readable results. Try again with the state or country included.');
    error.status = 502;
    throw error;
  }
  return result.trim().slice(0, 18000);
}

async function structured(messages, name, schema, maxTokens = 9500) {
  const data = await groq({
    messages,
    temperature: 0.25,
    reasoning_effort: 'low',
    max_completion_tokens: maxTokens,
    response_format: {
      type: 'json_schema',
      json_schema: { name, strict: true, schema }
    }
  });
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    const error = new Error('The AI service returned an empty plan. Please try again.');
    error.status = 502;
    throw error;
  }
  try { return JSON.parse(content); }
  catch (_) {
    const error = new Error('The AI service did not return a complete structured plan. Please try again.');
    error.status = 502;
    throw error;
  }
}

function extractSourceUrls(research) {
  const found = String(research).match(/https?:\/\/[^\s<>"'\])}]+/gi) || [];
  return [...new Set(found.map(url => url.replace(/[.,;!?]+$/g, '')))];
}

function cleanSourceLinks(plan, research) {
  const allowed = new Set(extractSourceUrls(research).map(value => { try { return new URL(value).href; } catch (_) { return ''; } }));
  const safe = value => {
    const candidate = text(value, 800);
    if (!candidate) return '';
    try {
      const url = new URL(candidate);
      return ['http:', 'https:'].includes(url.protocol) && allowed.has(url.href) ? url.href : '';
    } catch (_) { return ''; }
  };
  plan.sources = (Array.isArray(plan.sources) ? plan.sources : []).slice(0, 10).map(source => ({
    title: text(source.title, 120), url: safe(source.url)
  })).filter(source => source.url);
  for (const day of plan.days || []) {
    for (const stop of day.stops || []) {
      stop.sourceTitle = text(stop.sourceTitle, 120);
      stop.sourceUrl = safe(stop.sourceUrl);
    }
  }
  return plan;
}

function validatePlan(plan, requestedDays) {
  if (!plan || !Array.isArray(plan.days) || plan.days.length !== requestedDays) return false;
  const seen = new Set();
  for (let index = 0; index < plan.days.length; index += 1) {
    const day = plan.days[index];
    if (!Array.isArray(day.stops)) return false;
    if (Number(day.dayNumber) !== index + 1) return false;
    for (const stop of day.stops) {
      const key = text(stop.stopTitle, 180).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
    }
  }
  return true;
}

function buildResearchPrompt(destination, days, origin, preferences = {}) {
  const interests = Array.isArray(preferences.interests) ? preferences.interests.map(x => text(x, 50)).slice(0, 8).join(', ') : '';
  return [
    'Research this exact destination before planning a trip.',
    `DESTINATION AS ENTERED: ${JSON.stringify(destination)}.`,
    `STARTING CITY: ${JSON.stringify(origin)}. TRIP LENGTH: ${days} days.`,
    'First identify the exact town, city, village, district, state/region and country. Check for duplicate place names. Do not silently assume the wrong destination.',
    'Search several different queries: exact destination + attractions, tourism, heritage, local places, museums, nature, walks, markets, viewpoints, local food, official tourism and nearby day trips. Search local-language sources too when useful.',
    'Find real visitor places inside the requested destination first. For each candidate, note exact public name, town/area, why it is worth visiting, and a direct source URL. Do not invent any venue or URL.',
    'Then research nearby day trips only when they are genuinely practical from this destination. Clearly name the other town and do not mix it with in-town attractions.',
    'Find well-known local dishes and the type of place or area where visitors can try them. Do not invent restaurant names.',
    'Look for practical trip facts: local transport, common route clusters, visitor rules, season notes, known closures, and accessibility limits. Report opening hours, ticket prices and travel times only when a source clearly confirms them.',
    'A small town may have only a few attractions. Be honest about that. Do not pad the report to hit a target count. It is better to find 3 real places than 12 made-up ones.',
    `Interests to prioritize: ${interests || 'general sightseeing'}. Travel style: ${text(preferences.style, 60) || 'balanced'}. Pace: ${text(preferences.pace, 40) || 'balanced'}.`,
    'Return a useful, concise research dossier with headings: Exact destination and location; Verified places in the destination; Nearby day trips; Local food; Transport and route notes; Best time and weather notes; Sources. Keep direct URLs next to facts. Do not create a day-by-day itinerary.'
  ].join('\n\n');
}

function buildItineraryMessages(research, input, previousPlan = null) {
  const interests = Array.isArray(input.interests) ? input.interests.map(x => text(x, 50)).slice(0, 8).join(', ') : '';
  const preferences = [
    `Destination: ${input.destination}`,
    `Start city: ${input.origin || 'Not supplied'}`,
    `Duration: exactly ${input.days} days and ${input.days - 1} nights.`,
    `People: ${input.people || 1}. Stay style: ${input.hotel || 'Not selected'}. Flight cabin: ${input.cabin || 'Not selected'}. Departure date: ${input.date || 'Flexible'}.`,
    `Travel style: ${input.style || 'Balanced'}. Pace: ${input.pace || 'Balanced'}. Interests: ${interests || 'General sightseeing'}. Budget target in INR: ${input.budget || 'Not supplied'}.`,
    `Inclusions: ${input.addons || 'None selected'}.`
  ].join('\n');
  const prompt = [
    'Create a high-quality, useful, realistic trip plan using the factual research dossier below.',
    preferences,
    'FACTUAL RESEARCH DOSSIER:\n' + research,
    'Use only places that are named in the dossier. Do not invent, rename, or replace attractions, restaurants, hotels, events, addresses, opening times, ticket prices or travel times.',
    'Prioritize the exact requested destination. Use nearby trips only when clearly researched; label the town and say it is a day trip. Do not present nearby places as local attractions.',
    'Group stops by one neighbourhood or a sensible nearby area each day. Avoid criss-crossing the town. Use realistic pacing and space between visits.',
    'Use 2 or 3 stops per day when there are enough verified places. Use fewer when the destination is small. For a long stay, include genuine rest/free days instead of repeating places or making up activities.',
    'Make the first and last day lighter. Do not assume exact arrival or departure times. Put meals, rest and local wandering into notes instead of pretending everything is a timed booking.',
    'Never state exact opening hours, prices or journey times unless the research dossier confirms them. A visit duration can be your rough suggestion, not an official fact.',
    'Each stop must have a clear short explanation, area, time of day, rough visit duration, photo search phrase, and a Google Maps search phrase. Source URLs must be copied from the dossier for that exact place. Leave sourceUrl empty when no direct source is present.',
    'Include a few real local dishes in foodHighlights. If research did not confirm any, return an empty array. Add a simple packingList based on the destination and date; avoid medical or safety claims.',
    'Include the best-time note only when research supports it. Be clear when seasons vary or facts are uncertain.',
    `Return exactly ${input.days} day objects numbered 1 through ${input.days}. Keep descriptions practical and specific.`
  ];
  if (previousPlan) prompt.push('The previous draft failed the final checks. Rebuild it from the research dossier, with exactly ' + input.days + ' day objects numbered 1 through ' + input.days + ', and no repeated named stops. Do not copy the errors from the previous draft. Previous draft for reference:\n' + JSON.stringify(previousPlan).slice(0, 7000));
  return [
    { role: 'system', content: 'You are a thoughtful professional travel planner. Research facts are the source of truth. Never hallucinate attractions. Plan a real-world route with honest gaps and useful local detail. Return only data matching the supplied JSON Schema.' },
    { role: 'user', content: prompt.join('\n\n') }
  ];
}

async function generateTrip(input) {
  const research = await researchWeb(buildResearchPrompt(input.destination, input.days, input.origin, input));
  let plan = await structured(buildItineraryMessages(research, input), 'dreamworld_itinerary', itinerarySchema, 11000);
  if (!validatePlan(plan, input.days)) {
    plan = await structured(buildItineraryMessages(research, input, plan), 'dreamworld_itinerary', itinerarySchema, 11000);
  }
  if (!validatePlan(plan, input.days)) {
    const error = new Error('The research was found, but the plan did not pass the final checks. Try fewer days or add the state and country to the place name.');
    error.status = 422;
    throw error;
  }
  plan = cleanSourceLinks(plan, research);
  return { plan, researchDossier: research, model: MODEL };
}

async function discoverTrips(input) {
  const prompt = [
    'Find travel destinations that fit the traveller. Search live sources before recommending anything.',
    `Starting city: ${input.origin || 'Not supplied'}. Budget total in INR: ${input.budget || 'Flexible'}.`,
    `Travel month/date: ${input.date || 'Flexible'}. Trip length: ${input.days || 'Flexible'} days.`,
    `Travel style: ${input.style || 'Balanced'}. Interests: ${(input.interests || []).join(', ') || 'A mix of things'}.`,
    'Suggest 4 to 6 destinations in India or elsewhere only when they realistically fit. Give country, region, why it fits, a useful range for total ground-plus-travel spending in INR only when you can make a sensible evidence-based estimate, suggested stay length, best months, and 3 to 5 real highlights.',
    'Do not pretend rough budgets are live quotes. Do not invent destinations or attractions. Prefer credible tourism sources and include direct URLs. If budget is tight, favour destinations that are reachable from the starting city.',
    'Return a concise research note to use as the basis for structured recommendations.'
  ].join('\n\n');
  const research = await researchWeb(prompt);
  const schema = discoverSchema;
  const result = await structured([
    { role: 'system', content: 'You are a careful travel editor. Recommend only destinations grounded in the research note. Budgets are rough planning ranges, never live quotes. Follow the JSON schema.' },
    { role: 'user', content: 'Create 4 to 6 recommendations based only on this research:\n' + research }
  ], 'dreamworld_discovery', schema, 6000);
  const allowed = new Set(extractSourceUrls(research).map(value => { try { return new URL(value).href; } catch (_) { return ''; } }));
  result.destinations = (result.destinations || []).slice(0, 6).map(item => {
    let url = '';
    try { const candidate = new URL(item.sourceUrl); if (['http:', 'https:'].includes(candidate.protocol) && allowed.has(candidate.href)) url = candidate.href; } catch (_) {}
    return { ...item, sourceUrl: url };
  });
  result.researchDossier = research;
  return result;
}

async function regenerateDay(input) {
  const dossier = String(input.researchDossier || '').slice(0, 18000);
  const currentPlan = input.plan && typeof input.plan === 'object' ? input.plan : null;
  const dayIndex = Number(input.dayIndex);
  if (!dossier || !currentPlan || !Array.isArray(currentPlan.days) || !Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= currentPlan.days.length) {
    const error = new Error('The saved trip details are incomplete. Generate or open the trip again, then retry.');
    error.status = 400;
    throw error;
  }
  const otherDays = currentPlan.days.filter((_, index) => index !== dayIndex);
  const prompt = [
    `Rebuild only day ${dayIndex + 1} of ${currentPlan.days.length} for ${text(input.destination, 140)}.`,
    `Requested pace: ${text(input.pace, 40) || 'Balanced'}. Interests: ${Array.isArray(input.interests) ? input.interests.join(', ') : 'same as original trip'}.`,
    'Use only real places in the research dossier. Do not invent attractions. Keep the day in one sensible area cluster. Use fewer stops if the destination has limited verified places.',
    'Do not repeat any place already used in these other days: ' + otherDays.flatMap(day => day.stops || []).map(stop => stop.stopTitle).join('; '),
    'RESEARCH DOSSIER:\n' + dossier,
    'CURRENT PLAN:\n' + JSON.stringify(currentPlan).slice(0, 9000),
    `Return one day object. Set dayNumber to ${dayIndex + 1} and dayBadge to DAY ${String(dayIndex + 1).padStart(2, '0')}.`
  ].join('\n\n');
  const day = await structured([
    { role: 'system', content: 'You are a careful local travel planner. Use only researched places, do not repeat an existing stop, and follow the JSON schema exactly.' },
    { role: 'user', content: prompt }
  ], 'dreamworld_regenerated_day', dayOnlySchema, 5000);
  const allowedUrls = new Set(extractSourceUrls(dossier).map(value => { try { return new URL(value).href; } catch (_) { return ''; } }));
  for (const stop of day.stops || []) {
    stop.sourceTitle = text(stop.sourceTitle, 120);
    try { const source = new URL(text(stop.sourceUrl, 800)); stop.sourceUrl = ['http:', 'https:'].includes(source.protocol) && allowedUrls.has(source.href) ? source.href : ''; } catch (_) { stop.sourceUrl = ''; }
  }
  const used = new Set(otherDays.flatMap(day => day.stops || []).map(stop => text(stop.stopTitle, 180).toLowerCase()));
  const repeated = (day.stops || []).some(stop => used.has(text(stop.stopTitle, 180).toLowerCase()));
  if (repeated) {
    const error = new Error('The replacement day repeated a place from another day. Try again.');
    error.status = 422;
    throw error;
  }
  return day;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'GET') {
    return send(res, 200, { ok: true, aiConfigured: Boolean(process.env.GROQ_API_KEY), model: MODEL });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return send(res, 405, { error: 'Method not allowed.' });
  }
  if (!checkOrigin(req)) return send(res, 403, { error: 'This request did not come from the website.' });
  trimRateBuckets();
  const limit = rateLimit(req);
  res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
  if (!limit.ok) return send(res, 429, { error: 'Too many requests from this connection. Please try again in an hour.' });

  try {
    const body = parseBody(req);
    const action = text(body.action, 30);
    if (Buffer.byteLength(JSON.stringify(body)) > 100000) return send(res, 413, { error: 'The request is too large. Please reopen the trip and try again.' });

    if (action === 'generate') {
      const input = {
        destination: text(body.destination, 140), origin: text(body.origin, 140),
        days: Math.min(14, Math.max(2, Number(body.days) || 5)),
        people: Math.min(10, Math.max(1, Number(body.people) || 1)),
        hotel: text(body.hotel, 60), cabin: text(body.cabin, 60), date: text(body.date, 30),
        style: text(body.style, 60), pace: text(body.pace, 40), budget: Math.max(0, Number(body.budget) || 0),
        interests: Array.isArray(body.interests) ? body.interests.slice(0, 8).map(x => text(x, 50)) : [],
        addons: text(body.addons, 240)
      };
      if (input.destination.length < 2) return send(res, 400, { error: 'Enter a destination first.' });
      const result = await generateTrip(input);
      return send(res, 200, result);
    }

    if (action === 'discover') {
      const input = {
        origin: text(body.origin, 140), budget: Math.max(0, Number(body.budget) || 0),
        date: text(body.date, 30), days: Math.min(14, Math.max(2, Number(body.days) || 5)),
        style: text(body.style, 60),
        interests: Array.isArray(body.interests) ? body.interests.slice(0, 8).map(x => text(x, 50)) : []
      };
      const result = await discoverTrips(input);
      return send(res, 200, result);
    }

    if (action === 'regenerateDay') {
      const day = await regenerateDay({
        destination: text(body.destination, 140),
        dayIndex: Number(body.dayIndex),
        pace: text(body.pace, 40),
        interests: Array.isArray(body.interests) ? body.interests.slice(0, 8).map(x => text(x, 50)) : [],
        researchDossier: body.researchDossier,
        plan: body.plan
      });
      return send(res, 200, { day });
    }

    return send(res, 400, { error: 'Unknown action.' });
  } catch (error) {
    const status = Number(error?.status) || 500;
    return send(res, status, { error: error?.message || 'Something went wrong. Please try again.' });
  }
};
