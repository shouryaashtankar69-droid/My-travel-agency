const MODEL = 'gemini-3.5-flash-lite';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const rateBuckets = new Map();

const stopSchema = {
  type: 'object',
  properties: {
    stopTitle: { type: 'string' },
    locationTag: { type: 'string' },
    timeOfDay: {
      type: 'string',
      enum: ['Early morning', 'Morning', 'Lunch', 'Afternoon', 'Evening', 'Flexible']
    },
    duration: { type: 'string' },
    description: { type: 'string' },
    wikimediaQuery: { type: 'string' },
    photoCaption: { type: 'string' },
    mapSearchQuery: { type: 'string' },
    sourceTitle: { type: 'string' },
    sourceUrl: { type: 'string' }
  },
  required: [
    'stopTitle', 'locationTag', 'timeOfDay', 'duration',
    'description', 'wikimediaQuery', 'photoCaption',
    'mapSearchQuery', 'sourceTitle', 'sourceUrl'
  ],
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
  required: [
    'dayNumber', 'dayBadge', 'dayTitle',
    'areaLabel', 'notes', 'stops'
  ],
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
        required: [
          'dish', 'description', 'whereToTry', 'mapSearchQuery'
        ],
        additionalProperties: false
      }
    },
    packingList: { type: 'array', items: { type: 'string' } },
    sources: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          url: { type: 'string' }
        },
        required: ['title', 'url'],
        additionalProperties: false
      }
    },
    days: { type: 'array', items: daySchema }
  },
  required: [
    'headline', 'editorialIntro', 'destinationContext',
    'bestTimeNote', 'travelNotes', 'heroWikimediaQuery',
    'foodHighlights', 'packingList', 'sources', 'days'
  ],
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
  required: [
    'dayNumber', 'dayBadge', 'dayTitle',
    'areaLabel', 'notes', 'stops'
  ],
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
        required: [
          'name', 'country', 'region', 'whyItFits',
          'suggestedDays', 'budgetLowINR', 'budgetHighINR',
          'bestMonths', 'highlights', 'mapSearchQuery',
          'sourceTitle', 'sourceUrl', 'imageQuery'
        ],
        additionalProperties: false
      }
    }
  },
  required: ['intro', 'destinations'],
  additionalProperties: false
};

function send(res, status, body) {
  res.status(status);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.send(JSON.stringify(body));
}

function text(value, max = 180) {
  return String(value ?? '')
    .trim()
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .slice(0, max);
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
    return new URL(origin).host.toLowerCase() ===
      String(host).toLowerCase();
  } catch (_) {
    return false;
  }
}

function rateLimit(req) {
  const forwarded = String(
    req.headers['x-forwarded-for'] || ''
  ).split(',')[0].trim();

  const ip = forwarded || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const current = rateBuckets.get(ip);

  if (!current || now - current.startedAt > windowMs) {
    rateBuckets.set(ip, { startedAt: now, count: 1 });    return { ok: true, remaining: 19 };
  }

  current.count += 1;

  return {
    ok: current.count <= 20,
    remaining: Math.max(0, 20 - current.count)
  };
}

function trimRateBuckets() {
  const now = Date.now();

  for (const [key, value] of rateBuckets) {
    if (now - value.startedAt > 60 * 60 * 1000) {
      rateBuckets.delete(key);
    }
  }
}

/* Convert JSON Schema types to Google's schema format. */
function geminiSchema(schema) {
  if (Array.isArray(schema)) {
    return schema.map(geminiSchema);
  }

  if (!schema || typeof schema !== 'object') {
    return schema;
  }

  const result = {};

  for (const [key, value] of Object.entries(schema)) {
    if (key === 'additionalProperties') continue;

    if (key === 'type' && typeof value === 'string') {
      result.type = value.toUpperCase();
    } else {
      result[key] = geminiSchema(value);
    }
  }

  return result;
}

/* All Gemini requests go through this function. */
async function geminiRequest(payload) {
  const key = process.env.GEMINI_API_KEY;

  if (!key) {
    const error = new Error(
      'Gemini is not set up. Add GEMINI_API_KEY in Vercel Project Settings → Environment Variables, then redeploy.'
    );
    error.status = 503;
    throw error;
  }

  let response;

  try {
    response = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(100000)
    });
  } catch (cause) {
    const error = new Error(
      cause?.name === 'TimeoutError' || cause?.name === 'AbortError'
        ? 'Gemini took too long to reply. Try a shorter trip.'
        : 'Could not reach Google Gemini. Check the connection and try again.'
    );

    error.status = 504;
    throw error;
  }

  const raw = await response.text();
  let data = {};

  try {
    data = raw ? JSON.parse(raw) : {};
  } catch (_) {
    const error = new Error(
      `Gemini returned an unreadable response (HTTP ${response.status}).`
    );
    error.status = 502;
    throw error;
  }

  if (!response.ok) {
    const detail = data?.error?.message || 'The request was rejected.';
    let message = `Gemini API error (${response.status}): ${detail}`;

    if (response.status === 400) {
      message = `Gemini could not accept this request: ${detail}`;
    } else if (response.status === 401 || response.status === 403) {
      message = 'Gemini did not accept the API key. Check that GEMINI_API_KEY is correct in Vercel.';
    } else if (response.status === 404) {
      message = `The Gemini model ${MODEL} is not available for this API key.`;
    } else if (response.status === 429) {
      message = 'Gemini has reached a free-tier rate or daily limit. Wait for the limit to reset, then try again.';
    }

    const error = new Error(message);
    error.status = response.status >= 500 ? 502 : response.status;
    throw error;
  }

  return data;
}

function candidateText(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];

  return parts
    .filter(part => typeof part.text === 'string' && !part.thought)
    .map(part => part.text)
    .join('\n')
    .trim();
}

/* Live research using Google's Search grounding. */
async function researchWeb(prompt) {
  const data = await geminiRequest({
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }]
      }
    ],

    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 2200
    }
  });

  const result = candidateText(data);

  if (!result) {
    const finish = data?.candidates?.[0]?.finishReason || 'unknown';

    const error = new Error(
      `Gemini's research step returned no text (finish reason: ${finish}). Try again with a more exact destination.`
    );

    error.status = 502;
    throw error;
  }

  const chunks =
    data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];

  const sources = [];

  for (const chunk of chunks) {
    const web = chunk?.web;

    if (web?.uri && /^https?:\/\//i.test(web.uri)) {
      sources.push({
        title: text(web.title || 'Web source', 140),
        url: web.uri
      });
    }
  }

  const sourceLines = [
    ...new Map(sources.map(source => [source.url, source])).values()
  ]
    .slice(0, 12)
    .map(source => `- ${source.title}: ${source.url}`);

  return (
    sourceLines.length
      ? result + '\n\nGoogle Search sources:\n' + sourceLines.join('\n')
      : result
  ).slice(0, 10000);
}

/* Structured JSON generation for the website. */
async function structured(messages, name, schema, maxTokens = 4000) {
  const systemText = messages
    .filter(message => message.role === 'system')
    .map(message => message.content)
    .join('\n\n');

  const contents = messages
    .filter(message => message.role !== 'system')
    .map(message => ({
      role: message.role === 'assistant' ? 'model' : 'user',      parts: [{ text: String(message.content || '') }]
    }));

  const data = await geminiRequest({
    ...(systemText
      ? { systemInstruction: { parts: [{ text: systemText }] } }
      : {}),
    contents,
    generationConfig: {
      temperature: 0.25,
      maxOutputTokens: maxTokens,
      responseMimeType: 'application/json',
      responseSchema: geminiSchema(schema)
    }
  });

  const content = candidateText(data);

  if (!content) {
    const finish = data?.candidates?.[0]?.finishReason || 'unknown';

    const error = new Error(
      `Gemini returned no itinerary data (finish reason: ${finish}). Please try fewer days.`
    );

    error.status = 502;
    throw error;
  }

  try {
    return JSON.parse(content);
  } catch (_) {
    const error = new Error(
      'Gemini returned incomplete JSON. Try a shorter trip or try again after a minute.'
    );

    error.status = 502;
    throw error;
  }
}

function extractSourceUrls(research) {
  const found =
    String(research).match(/https?:\/\/[^\s<>"'\])}]+/gi) || [];

  return [...new Set(
    found.map(url => url.replace(/[.,;!?]+$/g, ''))
  )];
}

function cleanSourceLinks(plan, research) {
  const allowed = new Set(
    extractSourceUrls(research).map(value => {
      try {
        return new URL(value).href;
      } catch (_) {
        return '';
      }
    })
  );

  const safe = value => {
    const candidate = text(value, 800);

    if (!candidate) return '';

    try {
      const url = new URL(candidate);

      return ['http:', 'https:'].includes(url.protocol) &&
        allowed.has(url.href)
        ? url.href
        : '';
    } catch (_) {
      return '';
    }
  };

  plan.sources = (
    Array.isArray(plan.sources) ? plan.sources : []
  )
    .slice(0, 8)
    .map(source => ({
      title: text(source.title, 120),
      url: safe(source.url)
    }))
    .filter(source => source.url);

  for (const day of plan.days || []) {
    for (const stop of day.stops || []) {
      stop.sourceTitle = text(stop.sourceTitle, 120);
      stop.sourceUrl = safe(stop.sourceUrl);
    }
  }

  return plan;
}

function validatePlan(plan, requestedDays, sightseeingCount = 4, sightseeingStrict = true) {
  if (
    !plan ||
    !Array.isArray(plan.days) ||
    plan.days.length !== requestedDays
  ) {
    return false;
  }

  const seen = new Set();

  for (let index = 0; index < plan.days.length; index++) {
    const day = plan.days[index];

    if (!Array.isArray(day.stops)) return false;
    if (Number(day.dayNumber) !== index + 1) return false;
    if (sightseeingStrict && day.stops.length !== sightseeingCount) return false;
    if (!sightseeingStrict && day.stops.length > sightseeingCount) return false;

    for (const stop of day.stops) {
      const key = text(stop.stopTitle, 180)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

      if (!key || seen.has(key)) return false;
      seen.add(key);
    }
  }

  return true;
}

function buildResearchPrompt(destination, days, origin, preferences = {}) {
  const interests = Array.isArray(preferences.interests)
    ? preferences.interests
        .map(x => text(x, 50))
        .slice(0, 6)
        .join(', ')
    : '';

  return [
    'Research this exact travel destination before planning a trip.',
    `DESTINATION: ${JSON.stringify(destination)}.`,
    `STARTING CITY: ${JSON.stringify(origin)}. TRIP LENGTH: ${days} days.`,
    'First confirm the exact town, city, state or region and country. Check for duplicate place names.',
    'Search focused queries for official tourism, main attractions, local food and useful transport information.',
    'Find real visitor places inside the requested destination first. Give the exact public name, area, why it is worth visiting and a direct source URL.',
    'Only include nearby day trips when they are genuinely practical. Clearly name the other town.',
    'Find a few real local dishes and where visitors can try them. Do not invent restaurant names.',
    'Include useful season and transport notes. Only give prices, hours or travel times when a source confirms them.',
    'A small town may have few attractions. Do not invent places or pad the list.',
    `Interests: ${interests || 'general sightseeing'}.`,
    `Travel style: ${text(preferences.style, 60) || 'balanced'}.`,
    `Pace: ${text(preferences.pace, 40) || 'balanced'}.`,
    'Return a compact research note of no more than about 700 words. Use headings: Exact location; Verified places; Nearby day trips; Local food; Transport and season notes; Sources. Keep direct URLs. Do not create an itinerary.'
  ].join('\n\n');
}

function buildItineraryMessages(research, input) {
  const interests = Array.isArray(input.interests)
    ? input.interests
        .map(x => text(x, 50))
        .slice(0, 6)
        .join(', ')
    : '';

  const preferences = [
    `Destination: ${input.destination}`,
    `Starting city: ${input.origin || 'Not supplied'}`,
    `Duration: exactly ${input.days} days and ${input.days - 1} nights.`,
    `People: ${input.people || 1}. Stay: ${input.hotel || 'Not selected'}. Cabin: ${input.cabin || 'Not selected'}. Date: ${input.date || 'Flexible'}.`,
    `Style: ${input.style || 'Balanced'}. Pace: ${input.pace || 'Balanced'}. Interests: ${interests || 'General sightseeing'}. Budget INR: ${input.budget || 'Not supplied'}.`,
    `Daily sightseeing target: ${input.sightseeingCount} real sightseeing places per day. Strict exact count: ${input.sightseeingStrict ? 'YES' : 'NO'}.`,
    `Inclusions: ${input.addons || 'None selected'}.`
  ].join('\n');

  const prompt = [
    'Create a high-quality, useful and realistic trip plan using the factual research below.',
    preferences,
    'FACTUAL RESEARCH:\n' + research,
    'Use only places named in the research. Never invent attractions, restaurants, hotels, events, addresses, hours, ticket prices or travel times.',
    'Prioritize the requested destination. Clearly label any nearby town as a day trip.',
    'Group stops by nearby areas. Avoid unnecessary travel across the town.',
    input.sightseeingStrict
      ? `Each day must contain exactly ${input.sightseeingCount} real sightseeing places. If the research does not support that many real places for a day, do not invent or repeat anything; return fewer real places and let validation reject the plan with a clear error.`
      : `Each day may contain no more than ${input.sightseeingCount} real sightseeing places. Use fewer when that makes the route more realistic or the destination has fewer verified places.`,
    'Count only actual sightseeing attractions and visitor places. Do not count restaurants, meals, hotels, transfers, breaks, shopping time or generic free time as sightseeing places.',
    'Group nearby places together, check opening times when research confirms them, allow realistic travel time and breaks, and never repeat a place.',
    'Make the first and last day lighter. Include realistic rest time.',
    'Do not state exact opening hours, prices or journey times unless the research confirms them.',
    'Keep each stop description short and useful. Include its area, time of day, rough visit duration, photo search phrase and Google Maps search phrase.',
    'Copy source URLs only from the research. Leave sourceUrl empty if no direct source is available.',
    'Include a few real local dishes in foodHighlights. If none are confirmed, use an empty array.',
    'Include a simple packing list based on the destination and date.',
    `Return exactly ${input.days} day objects numbered 1 to ${input.days}. Keep the whole result concise.`
  ];

  return [
    {
      role: 'system',
      content:
        'You are a thoughtful professional travel planner. Research facts are the source of truth. Never invent attractions. Plan realistic routes with useful local detail. Return only data matching the supplied JSON Schema.'
    },
    {
      role: 'user',
      content: prompt.join('\n\n')
    }
  ];
}/* One research request + one itinerary request. */
async function generateTrip(input) {
  const research = await researchWeb(
    buildResearchPrompt(
      input.destination,
      input.days,
      input.origin,
      input
    )
  );

  const plan = await structured(
    buildItineraryMessages(research, input),
    'dreamworld_itinerary',
    itinerarySchema,
    Math.min(8000, 1600 + input.days * 850)
  );

  if (!validatePlan(plan, input.days, input.sightseeingCount, input.sightseeingStrict)) {
    const error = new Error(
      'The plan did not meet your daily sightseeing count, was incomplete, or repeated a place. Try flexible count, fewer days, or a more exact destination.'
    );

    error.status = 422;
    throw error;
  }

  cleanSourceLinks(plan, research);

  return {
    plan,
    researchDossier: research,
    model: MODEL
  };
}

async function discoverTrips(input) {
  const prompt = [
    'Find travel destinations that fit the traveller. Search live sources before recommending anything.',
    `Starting city: ${input.origin || 'Not supplied'}. Budget INR: ${input.budget || 'Flexible'}.`,
    `Travel date: ${input.date || 'Flexible'}. Trip length: ${input.days || 'Flexible'} days.`,
    `Style: ${input.style || 'Balanced'}. Interests: ${(input.interests || []).join(', ') || 'A mix of things'}.`,
    'Suggest 4 destinations that realistically fit. Give country, region, why it fits, suggested stay length, best months, and a few real highlights.',
    'Give rough budget ranges only when there is enough evidence. Do not pretend estimates are live quotes.',
    'Do not invent destinations or attractions. Include direct source URLs.',
    'Keep the research short and useful.'
  ].join('\n\n');

  const research = await researchWeb(prompt);

  const result = await structured(
    [
      {
        role: 'system',
        content:
          'You are a careful travel editor. Recommend only destinations grounded in the research note. Budgets are rough estimates, never live quotes. Follow the JSON schema.'
      },
      {
        role: 'user',
        content:
          'Create 4 destination recommendations based only on this research:\n' +
          research
      }
    ],
    'dreamworld_discovery',
    discoverSchema,
    2600
  );

  const allowed = new Set(
    extractSourceUrls(research).map(value => {
      try {
        return new URL(value).href;
      } catch (_) {
        return '';
      }
    })
  );

  result.destinations = (result.destinations || [])
    .slice(0, 4)
    .map(item => {
      let url = '';

      try {
        const candidate = new URL(item.sourceUrl);

        if (
          ['http:', 'https:'].includes(candidate.protocol) &&
          allowed.has(candidate.href)
        ) {
          url = candidate.href;
        }
      } catch (_) {}

      return {
        ...item,
        sourceUrl: url
      };
    });

  result.researchDossier = research;

  return result;
}

async function regenerateDay(input) {
  const dossier = String(
    input.researchDossier || ''
  ).slice(0, 6000);

  const currentPlan =
    input.plan && typeof input.plan === 'object'
      ? input.plan
      : null;

  const dayIndex = Number(input.dayIndex);

  if (
    !dossier ||
    !currentPlan ||
    !Array.isArray(currentPlan.days) ||
    !Number.isInteger(dayIndex) ||
    dayIndex < 0 ||
    dayIndex >= currentPlan.days.length
  ) {
    const error = new Error(
      'The saved trip details are incomplete. Generate or open the trip again, then retry.'
    );

    error.status = 400;
    throw error;
  }

  const otherDays = currentPlan.days.filter(
    (_, index) => index !== dayIndex
  );

  const prompt = [
    `Rebuild only day ${dayIndex + 1} of ${currentPlan.days.length} for ${text(input.destination, 140)}.`,
    `Pace: ${text(input.pace, 40) || 'Balanced'}.`,
    `Interests: ${Array.isArray(input.interests) ? input.interests.join(', ') : 'Same as original trip'}.`,
    `Daily sightseeing target: ${Math.min(7, Math.max(2, Number(input.sightseeingCount) || 4))} places. Strict exact count: ${input.sightseeingStrict !== false ? 'YES' : 'NO'}.`,
    input.sightseeingStrict !== false
      ? `Return exactly ${Math.min(7, Math.max(2, Number(input.sightseeingCount) || 4))} real sightseeing places for this day. If there are not enough verified places, do not invent or repeat any; return fewer and let validation reject the rebuild.`
      : `Return no more than ${Math.min(7, Math.max(2, Number(input.sightseeingCount) || 4))} real sightseeing places for this day.`,
    'Count only sightseeing attractions, not food, restaurants, hotels, transfers, breaks or free time.',
    'Use only real places in the research dossier. Do not invent attractions.',
    'Keep the day in one sensible area. Do not repeat places already used on other days.',
    'Already used places: ' +
      otherDays
        .flatMap(day => day.stops || [])
        .map(stop => stop.stopTitle)
        .join('; '),
    'RESEARCH:\n' + dossier,
    'Return one day object. Keep descriptions short.',
    `Set dayNumber to ${dayIndex + 1} and dayBadge to DAY ${String(dayIndex + 1).padStart(2, '0')}.`
  ].join('\n\n');

  const day = await structured(
    [
      {
        role: 'system',
        content:
          'You are a careful local travel planner. Use only researched places, do not repeat existing stops, and follow the JSON schema exactly.'
      },
      {
        role: 'user',
        content: prompt
      }
    ],
    'dreamworld_regenerated_day',
    dayOnlySchema,
    2200
  );

  const targetCount = Math.min(7, Math.max(2, Number(input.sightseeingCount) || 4));
  const strictCount = input.sightseeingStrict !== false;

  if (!Array.isArray(day.stops) || (strictCount && day.stops.length !== targetCount) || (!strictCount && day.stops.length > targetCount)) {
    const error = new Error('The rebuilt day did not match your daily sightseeing count. Try rebuilding again or switch to flexible count.');
    error.status = 422;
    throw error;
  }  const allowedUrls = new Set(
    extractSourceUrls(dossier).map(value => {
      try {
        return new URL(value).href;
      } catch (_) {
        return '';
      }
    })
  );

  for (const stop of day.stops || []) {
    stop.sourceTitle = text(stop.sourceTitle, 120);

    try {
      const source = new URL(text(stop.sourceUrl, 800));

      stop.sourceUrl =
        ['http:', 'https:'].includes(source.protocol) &&
        allowedUrls.has(source.href)
          ? source.href
          : '';
    } catch (_) {
      stop.sourceUrl = '';
    }
  }

  const used = new Set(
    otherDays
      .flatMap(day => day.stops || [])
      .map(stop =>
        text(stop.stopTitle, 180).toLowerCase()
      )
  );

  const repeated = (day.stops || []).some(stop =>
    used.has(text(stop.stopTitle, 180).toLowerCase())
  );

  if (repeated) {
    const error = new Error(
      'The replacement day repeated a place from another day. Try again.'
    );

    error.status = 422;
    throw error;
  }

  return day;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'GET') {
    return send(res, 200, {
      ok: true,
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      model: MODEL
    });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');

    return send(res, 405, {
      error: 'Method not allowed.'
    });
  }

  if (!checkOrigin(req)) {
    return send(res, 403, {
      error: 'This request did not come from the website.'
    });
  }

  trimRateBuckets();

  const limit = rateLimit(req);

  res.setHeader(
    'X-RateLimit-Remaining',
    String(limit.remaining)
  );

  if (!limit.ok) {
    return send(res, 429, {
      error: 'Too many requests from this connection. Please try again in an hour.'
    });
  }

  try {
    const body = parseBody(req);
    const action = text(body.action, 30);

    if (
      Buffer.byteLength(JSON.stringify(body)) > 100000
    ) {
      return send(res, 413, {
        error: 'The request is too large. Please reopen the trip and try again.'
      });
    }

    if (action === 'generate') {
      const input = {
        destination: text(body.destination, 140),
        origin: text(body.origin, 140),
        days: Math.min(14, Math.max(2, Number(body.days) || 5)),
        people: Math.min(10, Math.max(1, Number(body.people) || 1)),
        hotel: text(body.hotel, 60),
        cabin: text(body.cabin, 60),
        date: text(body.date, 30),
        style: text(body.style, 60),
        pace: text(body.pace, 40),
        sightseeingCount: Math.min(7, Math.max(2, Number(body.sightseeingCount) || 4)),
        sightseeingStrict: body.sightseeingStrict !== false,
        budget: Math.max(0, Number(body.budget) || 0),
        interests: Array.isArray(body.interests)
          ? body.interests
              .slice(0, 6)
              .map(x => text(x, 50))
          : [],
        addons: text(body.addons, 240)
      };

      if (input.destination.length < 2) {
        return send(res, 400, {
          error: 'Enter a destination first.'
        });
      }

      const result = await generateTrip(input);

      return send(res, 200, result);
    }

    if (action === 'discover') {
      const input = {
        origin: text(body.origin, 140),
        budget: Math.max(0, Number(body.budget) || 0),
        date: text(body.date, 30),
        days: Math.min(14, Math.max(2, Number(body.days) || 5)),
        style: text(body.style, 60),
        interests: Array.isArray(body.interests)
          ? body.interests
              .slice(0, 6)
              .map(x => text(x, 50))
          : []
      };

      const result = await discoverTrips(input);

      return send(res, 200, result);
    }

    if (action === 'regenerateDay') {
      const day = await regenerateDay({
        destination: text(body.destination, 140),
        dayIndex: Number(body.dayIndex),
        pace: text(body.pace, 40),
        interests: Array.isArray(body.interests)
          ? body.interests
              .slice(0, 6)
              .map(x => text(x, 50))
          : [],
        sightseeingCount: Math.min(7, Math.max(2, Number(body.sightseeingCount) || 4)),
        sightseeingStrict: body.sightseeingStrict !== false,
        researchDossier: body.researchDossier,
        plan: body.plan
      });

      return send(res, 200, { day });
    }

    return send(res, 400, {
      error: 'Unknown action.'
    });

  } catch (error) {
    const status = Number(error?.status) || 500;

    return send(res, status, {
      error:
        error?.message ||
        'Something went wrong. Please try again.'
    });
  }
};
