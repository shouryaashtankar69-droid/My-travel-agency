
const MODEL = 'gemini-3.5-flash-lite';
const GEMINI_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const MAX_DAYS = 40;
const CHUNK_SIZE = 3;
const DEFAULT_SIGHTSEEING = 4;
const rateBuckets = new Map();

/* -------------------- DATA SCHEMAS -------------------- */

const stopSchema = {
  type: 'object',
  properties: {
    stopTitle: { type: 'string' },
    locationTag: { type: 'string' },
    timeOfDay: {
      type: 'string',
      enum: [
        'Early morning', 'Morning', 'Lunch',
        'Afternoon', 'Evening', 'Flexible'
      ]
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
    notes: {
      type: 'array',
      items: { type: 'string' }
    },
    stops: {
      type: 'array',
      items: stopSchema
    }
  },
  required: [
    'dayNumber', 'dayBadge', 'dayTitle',
    'areaLabel', 'notes', 'stops'
  ],
  additionalProperties: false
};

const chunkSchema = {
  type: 'object',
  properties: {
    days: {
      type: 'array',
      items: daySchema
    }
  },
  required: ['days'],
  additionalProperties: false
};

const itinerarySchema = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    editorialIntro: { type: 'string' },
    destinationContext: { type: 'string' },
    bestTimeNote: { type: 'string' },
    travelNotes: {
      type: 'array',
      items: { type: 'string' }
    },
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
          'dish', 'description',
          'whereToTry', 'mapSearchQuery'
        ],
        additionalProperties: false
      }
    },
    packingList: {
      type: 'array',
      items: { type: 'string' }
    },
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
    days: {
      type: 'array',
      items: daySchema
    }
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
    notes: {
      type: 'array',
      items: { type: 'string' }
    },
    stops: {
      type: 'array',
      items: stopSchema
    }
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
          highlights: {
            type: 'array',
            items: { type: 'string' }
          },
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

/* -------------------- BASIC HELPERS -------------------- */

function send(res, status, body) {
  res.status(status);
  res.setHeader(
    'Content-Type',
    'application/json; charset=utf-8'
  );
  res.setHeader('Cache-Control', 'no-store');

  return res.send(JSON.stringify(body));
}

function text(value, max = 180) {
  return String(value ?? '')
    .trim()
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .slice(0, max);
}

function clamp(value, min, max, fallback) {
  const number = Number(value);

  if (!Number.isFinite(number)) return fallback;

  return Math.min(max, Math.max(min, number));
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }

  if (typeof req.body === 'string') {
    return JSON.parse(req.body);
  }

  return {};
}

function cleanInterests(value) {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, 6)
    .map(item => text(item, 50))
    .filter(Boolean);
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

/* -------------------- RATE LIMIT -------------------- */

function rateLimit(req) {
  const forwarded = String(
    req.headers['x-forwarded-for'] || ''
  ).split(',')[0].trim();

  const ip =
    forwarded ||
    req.socket?.remoteAddress ||
    'unknown';

  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const current = rateBuckets.get(ip);

  if (!current || now - current.startedAt > windowMs) {
    rateBuckets.set(ip, {
      startedAt: now,
      count: 1
    });

    return {
      ok: true,
      remaining: 19
    };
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

/* -------------------- GEMINI API -------------------- */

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
      cause?.name === 'TimeoutError' ||
      cause?.name === 'AbortError'
        ? 'Gemini took too long to reply. Please retry.'
        : 'Could not reach Gemini. Check your connection and try again.'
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
    const detail =
      data?.error?.message ||
      'The request was rejected.';

    let message =
      `Gemini API error (${response.status}): ${detail}`;

    if (response.status === 400) {
      message = `Gemini could not accept this request: ${detail}`;
    } else if (
      response.status === 401 ||
      response.status === 403
    ) {
      message =
        'Gemini did not accept the API key. Check GEMINI_API_KEY in Vercel.';
    } else if (response.status === 404) {
      message =
        `The Gemini model ${MODEL} is not available for this API key.`;
    } else if (response.status === 429) {
      message =
        'Gemini has reached a free-tier rate or daily limit. Wait for the limit to reset, then try again.';
    }

    const error = new Error(message);
    error.status =
      response.status >= 500 ? 502 : response.status;

    throw error;
  }

  return data;
}

function candidateText(data) {
  const parts =
    data?.candidates?.[0]?.content?.parts || [];

  return parts
    .filter(part =>
      typeof part.text === 'string' &&
      !part.thought
    )
    .map(part => part.text)
    .join('\n')
    .trim();
}

async function structured(
  messages,
  name,
  schema,
  maxTokens = 5000
) {
  const systemText = messages
    .filter(message => message.role === 'system')
    .map(message => message.content)
    .join('\n\n');

  const contents = messages
    .filter(message => message.role !== 'system')
    .map(message => ({
      role:
        message.role === 'assistant'
          ? 'model'
          : 'user',
      parts: [{
        text: String(message.content || '')
      }]
    }));

  const data = await geminiRequest({
    ...(systemText
      ? {
          systemInstruction: {
            parts: [{ text: systemText }]
          }
        }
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
    const finish =
      data?.candidates?.[0]?.finishReason ||
      'unknown';

    const error = new Error(
      `Gemini returned no data (finish reason: ${finish}). Please retry.`
    );

    error.status = 502;
    throw error;
  }

  try {
    return JSON.parse(content);
  } catch (_) {
    const error = new Error(
      'Gemini returned incomplete JSON. Please retry.'
    );

    error.status = 502;
    throw error;
  }
}

/* -------------------- LIVE DESTINATION RESEARCH -------------------- */

async function researchWeb(prompt) {
  const data = await geminiRequest({
    contents: [{
      role: 'user',
      parts: [{ text: prompt }]
    }],
    tools: [{
      google_search: {}
    }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 3500
    }
  });

  const result = candidateText(data);

  if (!result) {
    const finish =
      data?.candidates?.[0]?.finishReason ||
      'unknown';

    const error = new Error(
      `Gemini's research step returned no text (finish reason: ${finish}). Please try again.`
    );

    error.status = 502;
    throw error;
  }

  const chunks =
    data?.candidates?.[0]?.groundingMetadata
      ?.groundingChunks || [];

  const sources = [];

  for (const chunk of chunks) {
    const web = chunk?.web;

    if (
      web?.uri &&
      /^https?:\/\//i.test(web.uri)
    ) {
      sources.push({
        title: text(web.title || 'Web source', 140),
        url: web.uri
      });
    }
  }

  const uniqueSources = [
    ...new Map(
      sources.map(source => [
        source.url,
        source
      ])
    ).values()
  ].slice(0, 15);

  const sourceLines = uniqueSources.map(
    source => `- ${source.title}: ${source.url}`
  );

  return (
    sourceLines.length
      ? result +
        '\n\nGoogle Search sources:\n' +
        sourceLines.join('\n')
      : result
  ).slice(0, 16000);
}

function buildResearchPrompt(input) {
  const interests =
    input.interests.join(', ') ||
    'General sightseeing';

  return [
    'Research this exact travel destination before creating an itinerary.',
    `DESTINATION: ${JSON.stringify(input.destination)}.`,
    `STARTING CITY: ${JSON.stringify(input.origin || 'Not supplied')}.`,
    `TRIP LENGTH: ${input.days} days and ${input.days - 1} nights.`,
    `TRAVEL DATE: ${input.date || 'Flexible'}.`,
    `TRAVEL STYLE: ${input.style || 'Balanced'}.`,
    `TRAVEL PACE: ${input.pace || 'Balanced'}.`,
    `INTERESTS: ${interests}.`,
    'First confirm the exact city, town, region and country. Check for places with the same name.',
    'Use Google Search to find real visitor places, official tourism pages, local food and useful transport details.',
    'For every place, find its correct public name, area and why it is worth visiting.',
    'Give direct source URLs wherever possible.',
    'Prioritize places inside the requested destination.',
    'Only include nearby towns when a day trip is genuinely practical. Clearly name the other town.',
    'Find real local dishes and where visitors can try them. Do not invent restaurant names.',
    'Do not invent attractions, events, restaurants, opening hours, prices or travel times.',
    'A small town may have few attractions. Do not pad the research with made-up places.',
    'Keep the research useful and organized.',
    'Use these headings: Exact location; Verified places; Nearby day trips; Local food; Transport and season notes; Sources.',
    'Do not create the itinerary yet.'
  ].join('\n\n');
}

/* -------------------- SOURCE CHECKING -------------------- */

function extractSourceUrls(research) {
  const found =
    String(research).match(
      /https?:\/\/[^\s<>"'\])}]+/gi
    ) || [];

  return [...new Set(
    found.map(url =>
      url.replace(/[.,;!?]+$/g, '')
    )
  )];
}

function allowedSourceSet(research) {
  return new Set(
    extractSourceUrls(research).map(value => {
      try {
        return new URL(value).href;
      } catch (_) {
        return '';
      }
    }).filter(Boolean)
  );
}

function safeSourceUrl(value, allowed) {
  try {
    const url = new URL(text(value, 800));

    if (
      ['http:', 'https:'].includes(url.protocol) &&
      allowed.has(url.href)
    ) {
      return url.href;
    }
  } catch (_) {}

  return '';
}

function cleanDaySources(days, research) {
  const allowed = allowedSourceSet(research);

  for (const day of days || []) {
    for (const stop of day.stops || []) {
      stop.sourceTitle =
        text(stop.sourceTitle, 120);

      stop.sourceUrl =
        safeSourceUrl(stop.sourceUrl, allowed);
    }
  }

  return days;
}

function cleanPlanSources(plan, research) {
  const allowed = allowedSourceSet(research);

  plan.sources = (
    Array.isArray(plan.sources)
      ? plan.sources
      : []
  )
    .slice(0, 10)
    .map(source => ({
      title: text(source.title, 120),
      url: safeSourceUrl(source.url, allowed)
    }))
    .filter(source => source.url);

  cleanDaySources(plan.days, research);

  return plan;
}

/* -------------------- DAY VALIDATION -------------------- */

function placeKey(value) {
  return text(value, 180)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function existingStopNames(existingDays) {
  const names = new Set();

  if (!Array.isArray(existingDays)) {
    return names;
  }

  for (const day of existingDays) {
    if (typeof day === 'string') {
      names.add(placeKey(day));
      continue;
    }

    if (Array.isArray(day?.stops)) {
      for (const stop of day.stops) {
        const name =
          typeof stop === 'string'
            ? stop
            : stop?.stopTitle;

        const key = placeKey(name);

        if (key) names.add(key);
      }
    }

    if (Array.isArray(day?.stopTitles)) {
      for (const name of day.stopTitles) {
        const key = placeKey(name);

        if (key) names.add(key);
      }
    }
  }

  return names;
}

function validateDays(options) {
  const {
    days,
    startDay,
    endDay,
    sightseeingCount,
    sightseeingStrict,
    existingDays
  } = options;

  const expectedCount =
    endDay - startDay + 1;

  if (
    !Array.isArray(days) ||
    days.length !== expectedCount
  ) {
    return {
      ok: false,
      message:
        `The AI returned the wrong number of days. Expected ${expectedCount}, received ${days?.length || 0}.`
    };
  }

  const seen =
    existingStopNames(existingDays);

  for (let index = 0; index < days.length; index++) {
    const day = days[index];
    const expectedDay = startDay + index;

    if (
      !day ||
      Number(day.dayNumber) !== expectedDay
    ) {
      return {
        ok: false,
        message:
          `Day numbering is incorrect. Expected day ${expectedDay}.`
      };
    }

    if (!Array.isArray(day.stops)) {
      return {
        ok: false,
        message:
          `Day ${expectedDay} has no valid stops list.`
      };
    }

    if (
      sightseeingStrict &&
      day.stops.length !== sightseeingCount
    ) {
      return {
        ok: false,
        message:
          `Day ${expectedDay} must contain exactly ${sightseeingCount} sightseeing places.`
      };
    }

    if (
      !sightseeingStrict &&
      day.stops.length > sightseeingCount
    ) {
      return {
        ok: false,
        message:
          `Day ${expectedDay} has too many sightseeing places.`
      };
    }

    for (const stop of day.stops) {
      const key = placeKey(stop?.stopTitle);

      if (!key) {
        return {
          ok: false,
          message:
            `Day ${expectedDay} contains a stop without a name.`
        };
      }

      if (seen.has(key)) {
        return {
          ok: false,
          message:
            `The place "${stop.stopTitle}" is repeated. Please retry this group.`
        };
      }

      seen.add(key);
    }
  }

  return { ok: true };
}

/* -------------------- TRIP INPUT -------------------- */

function makeTripInput(body) {
  return {
    destination: text(body.destination, 140),
    origin: text(body.origin, 140),
    days: clamp(body.days, 1, MAX_DAYS, 5),
    people: clamp(body.people, 1, 10, 1),
    hotel: text(body.hotel, 60),
    cabin: text(body.cabin, 60),
    date: text(body.date, 30),
    style: text(body.style, 60),
    pace: text(body.pace, 40),
    budget: Math.max(0, Number(body.budget) || 0),
    sightseeingCount: clamp(
      body.sightseeingCount,
      2,
      7,
      DEFAULT_SIGHTSEEING
    ),
    sightseeingStrict:
      body.sightseeingStrict !== false,
    interests: cleanInterests(body.interests),
    addons: text(body.addons, 240)
  };
}

/* -------------------- RESEARCH ACTION -------------------- */

async function researchTrip(input) {
  if (input.destination.length < 2) {
    const error = new Error(
      'Enter a destination first.'
    );

    error.status = 400;
    throw error;
  }

  const researchDossier = await researchWeb(
    buildResearchPrompt(input)
  );

  return {
    researchDossier,
    destination: input.destination,
    totalDays: input.days,
    nights: input.days - 1,
    model: MODEL
  };
}

/* -------------------- GENERATE ONE CHUNK -------------------- */

function buildChunkPrompt(input) {
  const interests =
    input.interests.join(', ') ||
    'General sightseeing';

  const usedPlaces = [
    ...existingStopNames(input.existingDays)
  ];

  return [
    'Create only the requested section of a larger travel itinerary.',
    `DESTINATION: ${input.destination}.`,
    `STARTING CITY: ${input.origin || 'Not supplied'}.`,
    `TOTAL TRIP: ${input.totalDays} days and ${input.totalDays - 1} nights.`,
    `CREATE DAYS: ${input.startDay} to ${input.endDay}, inclusive.`,
    `CHUNK: ${input.chunkNumber} of ${input.totalChunks}.`,
    `DATE: ${input.date || 'Flexible'}.`,
    `TRAVEL STYLE: ${input.style || 'Balanced'}.`,
    `PACE: ${input.pace || 'Balanced'}.`,
    `INTERESTS: ${interests}.`,
    `PEOPLE: ${input.people || 1}.`,
    `HOTEL: ${input.hotel || 'Not selected'}.`,
    `BUDGET INR: ${input.budget || 'Not supplied'}.`,
    `DAILY SIGHTSEEING TARGET: ${input.sightseeingCount}.`,
    `STRICT EXACT COUNT: ${input.sightseeingStrict ? 'YES' : 'NO'}.`,
    'RESEARCH DOSSIER:\n' + input.researchDossier,
    'PLACES ALREADY USED IN EARLIER DAYS:\n' +
      (usedPlaces.join('; ') || 'None'),
    'Use only real places supported by the research dossier.',
    'Never invent attractions, restaurants, events, hotels, addresses, prices or opening hours.',
    'Never repeat a place already used in an earlier day or in this group.',
    'Do not repeat a place just to fill the daily sightseeing target.',
    input.sightseeingStrict
      ? `Each day must have exactly ${input.sightseeingCount} real sightseeing places. If the research does not support that many places, return fewer real places rather than inventing or repeating anything.`
      : `Each day must have no more than ${input.sightseeingCount} real sightseeing places. Use fewer when that is more realistic.`,
    'Only count actual visitor attractions as sightseeing places. Do not count restaurants, meals, hotels, transfers, breaks, shopping or free time.',
    'Group places that are near each other. Keep each day in a sensible area.',
    'Make routes realistic and allow time for travel, meals and rest.',
    'Use a lighter plan when the requested day is the first or last day of the whole trip.',
    'For each stop, include its real name, area, time of day, visit duration, short description, Wikimedia Commons photo search phrase, photo caption, Google Maps search phrase and source details.',
    'Use empty sourceUrl when no direct source URL is available in the research.',
    'Do not add days outside the requested day range.',
    `Return exactly ${input.endDay - input.startDay + 1} day objects.`,
    `The first dayNumber must be ${input.startDay}. The last dayNumber must be ${input.endDay}.`,
    'Return only JSON matching the supplied schema.'
  ].join('\n\n');
}

async function generateChunk(input) {
  if (!input.destination) {
    const error = new Error(
      'The destination is missing.'
    );

    error.status = 400;
    throw error;
  }

  if (!input.researchDossier) {
    const error = new Error(
      'The research details are missing. Please restart trip research.'
    );

    error.status = 400;
    throw error;
  }

  const totalDays =
    clamp(input.totalDays, 1, MAX_DAYS, 5);

  const startDay =
    clamp(input.startDay, 1, totalDays, 1);

  const endDay =
    clamp(
      input.endDay,
      startDay,
      Math.min(totalDays, startDay + CHUNK_SIZE - 1),
      Math.min(totalDays, startDay + CHUNK_SIZE - 1)
    );

  if (endDay - startDay + 1 > CHUNK_SIZE) {
    const error = new Error(
      'A generation group cannot contain more than 3 days.'
    );

    error.status = 400;
    throw error;
  }

  const sightseeingCount =
    clamp(
      input.sightseeingCount,
      2,
      7,
      DEFAULT_SIGHTSEEING
    );

  const sightseeingStrict =
    input.sightseeingStrict !== false;

  const existingDays =
    Array.isArray(input.existingDays)
      ? input.existingDays
      : [];

  const chunkNumber =
    clamp(
      input.chunkNumber,
      1,
      20,
      Math.floor((startDay - 1) / CHUNK_SIZE) + 1
    );

  const totalChunks =
    Math.ceil(totalDays / CHUNK_SIZE);

  const prompt = buildChunkPrompt({
    ...input,
    totalDays,
    startDay,
    endDay,
    chunkNumber,
    totalChunks,
    sightseeingCount,
    sightseeingStrict,
    existingDays,
    interests: cleanInterests(input.interests)
  });

  const result = await structured(
    [
      {
        role: 'system',
        content:
          'You are a careful professional local travel planner. Use the research dossier as the source of truth. Do not invent or repeat places. Return only valid JSON matching the supplied schema.'
      },
      {
        role: 'user',
        content: prompt
      }
    ],
    'dreamworld_trip_chunk',
    chunkSchema,
    7000
  );

  const days = result.days;

  const validation = validateDays({
    days,
    startDay,
    endDay,
    sightseeingCount,
    sightseeingStrict,
    existingDays
  });

  if (!validation.ok) {
    const error = new Error(validation.message);
    error.status = 422;
    throw error;
  }

  cleanDaySources(
    days,
    input.researchDossier
  );

  return {
    days,
    startDay,
    endDay,
    chunkNumber,
    totalChunks,
    model: MODEL
  };
}

/* -------------------- FULL TRIP (OLDER CLIENT SUPPORT) -------------------- */

async function generateTrip(input) {
  const research = await researchTrip(input);
  const allDays = [];

  const totalChunks =
    Math.ceil(input.days / CHUNK_SIZE);

  for (
    let startDay = 1;
    startDay <= input.days;
    startDay += CHUNK_SIZE
  ) {
    const endDay =
      Math.min(input.days, startDay + CHUNK_SIZE - 1);

    const chunk = await generateChunk({
      ...input,
      totalDays: input.days,
      startDay,
      endDay,
      chunkNumber:
        Math.floor((startDay - 1) / CHUNK_SIZE) + 1,
      totalChunks,
      researchDossier: research.researchDossier,
      existingDays: allDays.map(day => ({
        dayNumber: day.dayNumber,
        stops: day.stops
      }))
    });

    allDays.push(...chunk.days);
  }

  const plan = {
    headline:
      `${input.days} days in ${input.destination}`,
    editorialIntro:
      `A researched ${input.days}-day trip to ${input.destination}.`,
    destinationContext: input.destination,
    bestTimeNote: '',
    travelNotes: [],
    heroWikimediaQuery: input.destination,
    foodHighlights: [],
    packingList: [],
    sources: [],
    days: allDays
  };

  cleanPlanSources(
    plan,
    research.researchDossier
  );

  return {
    plan,
    researchDossier: research.researchDossier,
    model: MODEL
  };
}

/* -------------------- DISCOVER DESTINATIONS -------------------- */

async function discoverTrips(input) {
  const prompt = [
    'Find travel destinations that fit this traveller. Use Google Search before recommending anything.',
    `Starting city: ${input.origin || 'Not supplied'}.`,
    `Budget INR: ${input.budget || 'Flexible'}.`,
    `Travel date: ${input.date || 'Flexible'}.`,
    `Trip length: ${input.days || 'Flexible'} days.`,
    `Style: ${input.style || 'Balanced'}.`,
    `Interests: ${input.interests.join(', ') || 'A mix of things'}.`,
    'Suggest 4 destinations that realistically fit.',
    'Give country, region, why it fits, suggested stay length, best months and real highlights.',
    'Give rough budget ranges only when there is enough evidence. Do not present estimates as live quotes.',
    'Do not invent destinations or attractions.',
    'Include direct source URLs.',
    'Keep the research short and useful.'
  ].join('\n\n');

  const research = await researchWeb(prompt);

  const result = await structured(
    [
      {
        role: 'system',
        content:
          'You are a careful travel editor. Recommend only destinations grounded in the research. Budgets are rough estimates, never live quotes. Follow the JSON schema.'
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
    3000
  );

  const allowed = allowedSourceSet(research);

  result.destinations = (
    result.destinations || []
  )
    .slice(0, 4)
    .map(item => ({
      ...item,
      sourceTitle: text(item.sourceTitle, 120),
      sourceUrl: safeSourceUrl(
        item.sourceUrl,
        allowed
      )
    }));

  result.researchDossier = research;

  return result;
}

/* -------------------- REBUILD ONE DAY -------------------- */

async function regenerateDay(input) {
  const dossier = String(
    input.researchDossier || ''
  ).slice(0, 16000);

  const currentPlan =
    input.plan &&
    typeof input.plan === 'object'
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
      'The saved trip details are incomplete. Open the trip again and retry.'
    );

    error.status = 400;
    throw error;
  }

  const targetDayNumber = dayIndex + 1;

  const otherDays =
    currentPlan.days.filter(
      (_, index) => index !== dayIndex
    );

  const sightseeingCount =
    clamp(
      input.sightseeingCount,
      2,
      7,
      DEFAULT_SIGHTSEEING
    );

  const sightseeingStrict =
    input.sightseeingStrict !== false;

  const usedNames = [
    ...existingStopNames(otherDays)
  ];

  const prompt = [
    `Rebuild only day ${targetDayNumber} of ${currentPlan.days.length}.`,
    `Destination: ${text(input.destination, 140)}.`,
    `Pace: ${text(input.pace, 40) || 'Balanced'}.`,
    `Interests: ${cleanInterests(input.interests).join(', ') || 'Same as original trip'}.`,
    `Daily sightseeing target: ${sightseeingCount}.`,
    `Strict exact count: ${sightseeingStrict ? 'YES' : 'NO'}.`,
    sightseeingStrict
      ? `Return exactly ${sightseeingCount} real sightseeing places. If there are not enough verified places, return fewer rather than inventing or repeating places.`
      : `Return no more than ${sightseeingCount} real sightseeing places.`,
    'Count only real sightseeing attractions. Do not count food, restaurants, hotels, transfers, breaks or free time.',
    'Use only places in the research dossier.',
    'Keep the day in one sensible area.',
    'Do not repeat any of these places already used on other days:\n' +
      usedNames.join('; '),
    'RESEARCH DOSSIER:\n' + dossier,
    'Return one day object only.',
    `Set dayNumber to ${targetDayNumber}.`,
    `Set dayBadge to DAY ${String(targetDayNumber).padStart(2, '0')}.`,
    'Return only JSON matching the supplied schema.'
  ].join('\n\n');

  const day = await structured(
    [
      {
        role: 'system',
        content:
          'You are a careful local travel planner. Use only researched places. Never invent or repeat attractions. Return only the requested day in the given JSON format.'
      },
      {
        role: 'user',
        content: prompt
      }
    ],
    'dreamworld_regenerated_day',
    dayOnlySchema,
    3000
  );

  if (
    Number(day.dayNumber) !== targetDayNumber ||
    !Array.isArray(day.stops)
  ) {
    const error = new Error(
      'Gemini returned an invalid replacement day. Please retry.'
    );

    error.status = 422;
    throw error;
  }

  if (
    sightseeingStrict &&
    day.stops.length !== sightseeingCount
  ) {
    const error = new Error(
      `The rebuilt day must contain exactly ${sightseeingCount} sightseeing places. Please retry.`
    );

    error.status = 422;
    throw error;
  }

  if (
    !sightseeingStrict &&
    day.stops.length > sightseeingCount
  ) {
    const error = new Error(
      'The rebuilt day contains too many sightseeing places. Please retry.'
    );

    error.status = 422;
    throw error;
  }

  const validation = validateDays({
    days: [day],
    startDay: targetDayNumber,
    endDay: targetDayNumber,
    sightseeingCount,
    sightseeingStrict,
    existingDays: otherDays
  });

  if (!validation.ok) {
    const error = new Error(validation.message);
    error.status = 422;
    throw error;
  }

  cleanDaySources([day], dossier);

  return day;
}

/* -------------------- API HANDLER -------------------- */

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'X-Content-Type-Options',
    'nosniff'
  );

  if (req.method === 'GET') {
    return send(res, 200, {
      ok: true,
      aiConfigured: Boolean(
        process.env.GEMINI_API_KEY
      ),
      model: MODEL,
      maxTripDays: MAX_DAYS,
      chunkSize: CHUNK_SIZE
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
      error:
        'This request did not come from the website.'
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
      error:
        'Too many requests from this connection. Please try again in an hour.'
    });
  }

  try {
    const body = parseBody(req);
    const action = text(body.action, 30);

    const bodySize =
      Buffer.byteLength(JSON.stringify(body));

    if (bodySize > 500000) {
      return send(res, 413, {
        error:
          'The request is too large. Please reopen the trip and try again.'
      });
    }

    /* ACTION: RESEARCH */

    if (action === 'research') {
      const input = makeTripInput(body);
      const result = await researchTrip(input);

      return send(res, 200, result);
    }

    /* ACTION: GENERATE CHUNK */

    if (action === 'generateChunk') {
      const input = {
        destination: text(body.destination, 140),
        origin: text(body.origin, 140),
        totalDays: clamp(
          body.totalDays || body.days,
          1,
          MAX_DAYS,
          5
        ),
        startDay: Number(body.startDay),
        endDay: Number(body.endDay),
        chunkNumber: Number(body.chunkNumber),
        researchDossier: String(
          body.researchDossier || ''
        ).slice(0, 16000),
        existingDays: Array.isArray(body.existingDays)
          ? body.existingDays
          : [],
        people: clamp(body.people, 1, 10, 1),
        hotel: text(body.hotel, 60),
        cabin: text(body.cabin, 60),
        date: text(body.date, 30),
        style: text(body.style, 60),
        pace: text(body.pace, 40),
        budget: Math.max(
          0,
          Number(body.budget) || 0
        ),
        sightseeingCount: clamp(
          body.sightseeingCount,
          2,
          7,
          DEFAULT_SIGHTSEEING
        ),
        sightseeingStrict:
          body.sightseeingStrict !== false,
        interests: cleanInterests(body.interests),
        addons: text(body.addons, 240)
      };

      if (!input.destination) {
        return send(res, 400, {
          error: 'The destination is missing.'
        });
      }

      if (
        !Number.isInteger(input.startDay) ||
        !Number.isInteger(input.endDay) ||
        input.startDay < 1 ||
        input.endDay < input.startDay ||
        input.endDay > input.totalDays
      ) {
        return send(res, 400, {
          error: 'The requested day range is invalid.'
        });
      }

      const result = await generateChunk(input);

      return send(res, 200, result);
    }

    /* ACTION: GENERATE (OLDER CLIENT SUPPORT) */

    if (action === 'generate') {
      const input = makeTripInput(body);

      if (input.destination.length < 2) {
        return send(res, 400, {
          error: 'Enter a destination first.'
        });
      }

      const result = await generateTrip(input);

      return send(res, 200, result);
    }

    /* ACTION: DISCOVER */

    if (action === 'discover') {
      const input = {
        origin: text(body.origin, 140),
        budget: Math.max(
          0,
          Number(body.budget) || 0
        ),
        date: text(body.date, 30),
        days: clamp(body.days, 1, MAX_DAYS, 5),
        style: text(body.style, 60),
        interests: cleanInterests(body.interests)
      };

      const result = await discoverTrips(input);

      return send(res, 200, result);
    }

    /* ACTION: REGENERATE ONE DAY */

    if (action === 'regenerateDay') {
      const day = await regenerateDay({
        destination: text(body.destination, 140),
        dayIndex: Number(body.dayIndex),
        pace: text(body.pace, 40),
        interests: cleanInterests(body.interests),
        sightseeingCount: clamp(
          body.sightseeingCount,
          2,
          7,
          DEFAULT_SIGHTSEEING
        ),
        sightseeingStrict:
          body.sightseeingStrict !== false,
        researchDossier: body.researchDossier,
        plan: body.plan
      });

      return send(res, 200, { day });
    }

    return send(res, 400, {
      error: 'Unknown action.'
    });

  } catch (error) {
    const status =
      Number(error?.status) || 500;

    return send(res, status, {
      error:
        error?.message ||
        'Something went wrong. Please try again.'
    });
  }
};
