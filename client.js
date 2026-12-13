(() => {
  'use strict';

  const WHATSAPP_NUMBER = '919370221910';
  const $ = id => document.getElementById(id);
  const MODEL_STATUS = $('api-status');
  let destination = $('destination-input').value.trim();
  let lastPlan = null;
  let lastEstimate = null;
  let researchDossier = '';
  let activeRegion = 'All';
  let directoryRenderToken = 0;
  let comparePlaces = [];
  let directoryPhotoCache = new Map();
  const imageCache = new Map();
  const usedImageUrls = new Set();
  const SAVED_KEY = 'dwh_saved_trips_v2';
  const PACK_KEY = 'dwh_packing_checks_v1';

  const destinations = [
    {name:'Tokyo, Japan',region:'Asia',desc:'Old temples, tiny food streets and a bright city that never feels the same twice.',tags:['Shibuya','Asakusa','Shinjuku']},
    {name:'Kyoto, Japan',region:'Asia',desc:'Wooden lanes, gardens, shrines and quiet corners made for slow days.',tags:['Gion','Arashiyama','Fushimi Inari']},
    {name:'Singapore',region:'Asia',desc:'Gardens, street food, modern design and easy city travel.',tags:['Marina Bay','Chinatown','Sentosa']},
    {name:'Bangkok, Thailand',region:'Asia',desc:'River temples, busy markets, night food and rich local culture.',tags:['Old City','Chao Phraya','Yaowarat']},
    {name:'Jaipur, India',region:'Asia',desc:'Pink streets, old forts, craft markets and Rajasthani food.',tags:['Amber Fort','Hawa Mahal','Old City']},
    {name:'Udaipur, India',region:'Asia',desc:'Lake views, old havelis, slow boat rides and colourful lanes.',tags:['Lake Pichola','City Palace','Bagore Ki Haveli']},
    {name:'Goa, India',region:'Asia',desc:'Quiet beaches, Portuguese lanes, cafés and coastal sunsets.',tags:['Fontainhas','South Goa','Chapora']},
    {name:'Paris, France',region:'Europe',desc:'Museums, grand streets, small bakeries and riverside walks.',tags:['Le Marais','Louvre','Montmartre']},
    {name:'Rome, Italy',region:'Europe',desc:'Ancient ruins, piazzas, neighbourhood trattorias and timeless streets.',tags:['Colosseum','Trastevere','Vatican']},
    {name:'London, United Kingdom',region:'Europe',desc:'World-class museums, parks, theatre and lively neighbourhoods.',tags:['South Bank','Soho','Notting Hill']},
    {name:'Swiss Alps, Switzerland',region:'Europe',desc:'Mountain railways, clear lakes, scenic villages and walking trails.',tags:['Lauterbrunnen','Interlaken','Grindelwald']},
    {name:'Cape Town, South Africa',region:'Africa',desc:'Mountain views, coastal roads, vineyards and bold local food.',tags:['Table Mountain','Waterfront','Cape Point']},
    {name:'Marrakech, Morocco',region:'Africa',desc:'Colourful souks, courtyards, gardens and rich craft traditions.',tags:['Medina','Majorelle Garden','Atlas']},
    {name:'New York City, USA',region:'Americas',desc:'Museums, skyline views, food from everywhere and endless walks.',tags:['Central Park','SoHo','Brooklyn']},
    {name:'Rio de Janeiro, Brazil',region:'Americas',desc:'Beaches, green hills, music and dramatic city views.',tags:['Ipanema','Santa Teresa','Sugarloaf']},
    {name:'Sydney, Australia',region:'Oceania',desc:'Harbour walks, beaches, coastal trails and relaxed city life.',tags:['Circular Quay','Bondi','Manly']}
  ];

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&':'&amp;',
      '<':'&lt;',
      '>':'&gt;',
      '"':'&quot;',
      "'":'&#39;'
    }[ch]));
  }

  function safeUrl(value) {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch (_) {
      return '';
    }
  }

  function money(value) {
    return '₹' + Math.round(value).toLocaleString('en-IN');
  }

  function pax() {
    return Number($('adults-input').value) + Number($('children-input').value);
  }

  function interests() {
    return [...document.querySelectorAll('[data-interest]:checked')]
      .map(item => item.value);
  }

  function currentOptions() {
    const labels = [
      ['transfer-check','Local transfers'],
      ['meal-check','Meals'],
      ['tour-check','Guided tours'],
      ['visa-check','Visa and insurance']
    ];

    return {
      origin: $('origin-input').value.trim() || 'Not supplied',
      days: Math.min(40, Math.max(1, Math.round(Number($('days-input').value) || 1))),
      people: pax(),
      hotel: $('hotel-input').value,
      cabin: $('cabin-input').value,
      date: $('date-input').value,
      style: $('travel-style').value,
      pace: $('travel-pace').value,
      sightseeingCount: Math.min(7, Math.max(2, Number($('sightseeing-count').value) || 4)),
      sightseeingStrict: $('sightseeing-strict').checked,
      adults: Number($('adults-input').value),
      children: Number($('children-input').value),
      budget: Number($('budget-input').value) || 0,
      interests: interests(),
      addons: labels
        .filter(([id]) => $(id).checked)
        .map(([,label]) => label)
        .join(', ') || 'None'
    };
  }

  async function callApi(action, payload = {}) {
    let response;

    try {
      response = await fetch('/api/travel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload })
      });
    } catch (error) {
      throw new Error('Could not reach the trip service. Check your internet connection and try again.');
    }

    const raw = await response.text();
    let data;

    try {
      data = raw ? JSON.parse(raw) : {};
    } catch (_) {
      throw new Error('The trip service returned an unreadable response. Please try again.');
    }

    if (!response.ok) {
      throw new Error(data.error || `Trip service error (${response.status}).`);
    }

    return data;
  }

  // Retry a failed request without losing the days already created.
  async function callApiWithRetry(action, payload = {}, maxAttempts = 2) {
    let lastError;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await callApi(action, payload);
      } catch (error) {
        lastError = error;

        if (attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, 1200 * attempt));
        }
      }
    }

    throw lastError || new Error('The request failed. Please try again.');
  }

  async function checkApi() {
    try {
      const response = await fetch('/api/travel', { cache: 'no-store' });
      const data = await response.json();

      if (response.ok && data.aiConfigured) {
        MODEL_STATUS.textContent = 'Ready · secure server connection';
        MODEL_STATUS.parentElement.classList.add('good');
      } else {
        MODEL_STATUS.textContent = 'Needs setup · add GEMINI_API_KEY in Vercel';
        MODEL_STATUS.parentElement.classList.remove('good');
      }
    } catch (_) {
      MODEL_STATUS.textContent = 'AI service not available on this preview';
      MODEL_STATUS.classList.remove('good');
    }
  }

  function setProgress(step, message) {
    $('progress-box').classList.remove('hidden');
    $('progress-text').textContent = message;
    [1,2,3].forEach(n => {
      $('progress-' + n).classList.toggle('done', n <= step);
    });
    $('itinerary-status').textContent = message;
  }

  function showError(message) {
    $('progress-box').classList.add('hidden');
    $('itinerary-list').innerHTML =
      '<div class="card error-card">' +
      '<h3>We could not finish this plan.</h3>' +
      '<p>' + escapeHtml(message) + '</p>' +
      '<button class="btn primary" id="retry-button" type="button">Try again</button>' +
      '</div>';

    $('retry-button').addEventListener('click', () => generateItinerary(false));
    $('itinerary-status').textContent = 'The plan was not created.';
  }

  function validateClientPlan(plan, days, sightseeingCount, sightseeingStrict) {
    if (!plan || !Array.isArray(plan.days) || plan.days.length !== days) {
      return false;
    }

    const seen = new Set();

    for (let i = 0; i < plan.days.length; i += 1) {
      const day = plan.days[i];

      if (!Array.isArray(day.stops) || Number(day.dayNumber) !== i + 1) {
        return false;
      }

      if (sightseeingStrict && day.stops.length !== sightseeingCount) {
        return false;
      }

      if (!sightseeingStrict && day.stops.length > sightseeingCount) {
        return false;
      }

      for (const stop of day.stops) {
        const name = String(stop.stopTitle || '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();

        if (!name || seen.has(name)) {
          return false;
        }

        seen.add(name);
      }
    }

    return true;
  }

  async function commonsSearch(query) {
    const q = String(query || '').trim();

    if (!q) return [];

    if (imageCache.has(q)) {
      return imageCache.get(q);
    }

    const url =
      'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*' +
      '&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=' +
      encodeURIComponent(q + ' filetype:bitmap') +
      '&prop=imageinfo&iiprop=url|mime&iiurlwidth=1200';

    try {
      const response = await fetch(url);

      if (!response.ok) return [];

      const data = await response.json();
      const pages = data?.query?.pages
        ? Object.values(data.query.pages)
        : [];

      const photos = pages
        .filter(page => {
          const title = (page.title || '').toLowerCase();
          const info = page.imageinfo?.[0];
          const mime = (info?.mime || '').toLowerCase();
          const src = info?.thumburl || info?.url || '';

          return !!src &&
            ['image/jpeg','image/png','image/webp'].includes(mime) &&
            !['logo','flag_','coat_of_arms','locator','map','icon']
              .some(word => title.includes(word));
        })
        .map(page => page.imageinfo[0].thumburl || page.imageinfo[0].url);

      imageCache.set(q, photos);
      return photos;
    } catch (_) {
      return [];
    }
  }

  async function uniquePhoto(query, place) {
    const exactQuery = String(query || place || '').trim();

    if (!exactQuery) return '';

    const list = await commonsSearch(exactQuery);
    const best = list.find(url => !usedImageUrls.has(url)) || '';

    if (best) {
      usedImageUrls.add(best);
    }

    return best;
  }

  async function mapConcurrent(items, limit, worker) {
    const result = new Array(items.length);
    let next = 0;

    const runners = Array.from(
      { length: Math.min(limit, items.length) },
      async () => {
        while (true) {
          const index = next++;

          if (index >= items.length) return;

          result[index] = await worker(items[index], index);
        }
      }
    );

    await Promise.all(runners);
    return result;
  }

  async function loadPhotos(plan, progressCallback = null) {
    usedImageUrls.clear();

    let hero = plan.heroPhotoUrl || '';

    if (!hero) {
      hero = await uniquePhoto(
        plan.heroWikimediaQuery || destination,
        destination
      );
    }

    if (hero) {
      usedImageUrls.add(hero);
      $('hero-photo').src = hero;
      plan.heroPhotoUrl = hero;
    }

    const stops = plan.days.flatMap(day => day.stops || []);
    let completed = 0;

    await mapConcurrent(stops, 3, async stop => {
      if (stop.photoUrl && !usedImageUrls.has(stop.photoUrl)) {
        usedImageUrls.add(stop.photoUrl);
      } else {
        stop.photoUrl = await uniquePhoto(
          stop.wikimediaQuery || (stop.stopTitle + ', ' + destination),
          destination
        );
      }

      completed += 1;

      if (progressCallback) {
        progressCallback(completed, stops.length);
      }

      return stop;
    });
  }

  function googleMapSearch(query) {
    return 'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(query);
  }

  function googleDayRoute(day) {
    const stops = (day.stops || []).filter(stop => stop.stopTitle);

    if (!stops.length) {
      return googleMapSearch(destination);
    }

    if (stops.length === 1) {
      return googleMapSearch(
        stops[0].mapSearchQuery ||
        (stops[0].stopTitle + ', ' + destination)
      );
    }

    const origin = stops[0].mapSearchQuery ||
      (stops[0].stopTitle + ', ' + destination);

    const end = stops[stops.length - 1].mapSearchQuery ||
      (stops[stops.length - 1].stopTitle + ', ' + destination);

    const vias = stops.slice(1, -1).map(stop =>
      stop.mapSearchQuery || (stop.stopTitle + ', ' + destination)
    );

    let url =
      'https://www.google.com/maps/dir/?api=1&origin=' +
      encodeURIComponent(origin) +
      '&destination=' + encodeURIComponent(end);

    if (vias.length) {
      url += '&waypoints=' + encodeURIComponent(vias.join('|'));
    }

    return url + '&travelmode=driving';
  }

  async function generateItinerary(scrollToPlan = true) {
    const button = $('generate-button');

    destination = $('destination-input').value.trim() || destination;

    if (destination.length < 2) {
      alert('Enter a city, town or country first.');
      return;
    }

    const options = currentOptions();

    if (!Number.isInteger(options.days) ||
        options.days < 1 ||
        options.days > 40) {
      alert('Choose a trip length from 1 to 40 days.');
      return;
    }

    const payload = {
      destination,
      origin: options.origin,
      days: options.days,
      people: options.people,
      hotel: options.hotel,
      cabin: options.cabin,
      date: options.date,
      style: options.style,
      pace: options.pace,
      budget: options.budget,
      sightseeingCount: options.sightseeingCount,
      sightseeingStrict: options.sightseeingStrict,
      interests: options.interests,
      addons: options.addons
    };

    $('itinerary-title').textContent =
      options.days + ' days in ' + destination;

    updateCosts();

    if (scrollToPlan) {
      $('itinerary').scrollIntoView({
        behavior: 'smooth',
        block: 'start'
      });
    }

    button.disabled = true;
    button.textContent = 'Building your trip...';

    $('itinerary-list').innerHTML =
      '<div class="card itinerary-empty">' +
      '<div class="icon">✳</div>' +
      '<h3>Starting your research.</h3>' +
      '<p>We are checking the exact destination, finding real local places and building your trip in small parts so longer trips do not overload one request.</p>' +
      '</div>';

    $('save-trip').disabled = true;
    $('share-trip').disabled = true;
    $('print-trip').disabled = true;

    try {
      setProgress(
        1,
        'Step 1 of 3 · Researching real places and local details...'
      );

      const research = await callApiWithRetry('research', payload, 2);

      researchDossier =
        research.researchDossier ||
        research.dossier ||
        '';

      const basePlan = research.plan || research.overview || {};

      lastPlan = {
        ...basePlan,
        days: []
      };

      if (!researchDossier) {
        throw new Error(
          'The research step returned no research notes. Please try again.'
        );
      }

      // Generate three days at a time.
      // If one group fails, retry only that group.
      const chunkSize = 3;
      const totalChunks = Math.ceil(options.days / chunkSize);

      for (
        let startDay = 1;
        startDay <= options.days;
        startDay += chunkSize
      ) {
        const endDay = Math.min(
          options.days,
          startDay + chunkSize - 1
        );

        const chunkNumber =
          Math.floor((startDay - 1) / chunkSize) + 1;

        setProgress(
          2,
          'Step 2 of 3 · Building days ' +
          startDay + '–' + endDay +
          ' of ' + options.days +
          ' (' + chunkNumber + '/' + totalChunks + ')...'
        );

        const chunkPayload = {
          ...payload,
          startDay,
          endDay,
          totalDays: options.days,
          researchDossier,
          existingDays: lastPlan.days.map(day => ({
            dayNumber: day.dayNumber,
            stops: (day.stops || []).map(stop => stop.stopTitle)
          }))
        };

        const chunk = await callApiWithRetry(
          'generateChunk',
          chunkPayload,
          2
        );

        const days = Array.isArray(chunk.days)
          ? chunk.days
          : (
              Array.isArray(chunk.plan?.days)
                ? chunk.plan.days
                : null
            );

        if (!days || days.length !== endDay - startDay + 1) {
          throw new Error(
            'The trip service returned an incomplete set of days (' +
            startDay + '–' + endDay +
            '). Please try again.'
          );
        }

        lastPlan.days.push(...days);
      }

      lastPlan.days.forEach((day, index) => {
        day.dayNumber = index + 1;
      });

      if (!validateClientPlan(
        lastPlan,
        options.days,
        options.sightseeingCount,
        options.sightseeingStrict
      )) {
        throw new Error(
          'The plan did not match your daily sightseeing count or failed the final checks. Please try again.'
        );
      }

      setProgress(
        3,
        'Step 3 of 3 · Finding photos for the real places...'
      );

      await loadPhotos(lastPlan, (done, total) => {
        $('progress-text').textContent = total
          ? 'Step 3 of 3 · Finding photos (' + done + '/' + total + ')...'
          : 'Step 3 of 3 · Finishing your plan...';
      });

      renderItinerary(lastPlan);

      $('progress-box').classList.add('hidden');
      $('itinerary-status').textContent =
        'Research complete · ' + destination;

      $('save-trip').disabled = false;
      $('share-trip').disabled = false;
      $('print-trip').disabled = false;

      updateBookingLink();

      if (
        window.gsap &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        gsap.fromTo(
          '.day-card',
          { opacity: 0, y: 18 },
          {
            opacity: 1,
            y: 0,
            duration: .45,
            stagger: .07,
            ease: 'power2.out'
          }
        );
      }
    } catch (error) {
      console.error(error);
      showError(error.message || 'Something went wrong. Please try again.');
    } finally {
      button.disabled = false;
      button.textContent = 'Generate itinerary';
    }
  }

  function renderItinerary(plan) {
    const safeSources = (
      Array.isArray(plan.sources) ? plan.sources : []
    ).filter(source => safeUrl(source.url)).slice(0, 8);

    const notes = (
      Array.isArray(plan.travelNotes) ? plan.travelNotes : []
    ).map(note => '<li>' + escapeHtml(note) + '</li>').join('');

    const sourceLinks = safeSources.map(source =>
      '<a href="' + escapeHtml(safeUrl(source.url)) +
      '" target="_blank" rel="noopener noreferrer">' +
      escapeHtml(source.title || 'Source') + ' ↗</a>'
    ).join('');

    const food = (
      Array.isArray(plan.foodHighlights) ? plan.foodHighlights : []
    ).map(item =>
      '<article class="mini-card">' +
      '<strong>' + escapeHtml(item.dish) + '</strong>' +
      '<p>' + escapeHtml(item.description) + '</p>' +
      '<span>' + escapeHtml(item.whereToTry) + '</span>' +
      '<a href="' + escapeHtml(googleMapSearch(
        item.mapSearchQuery || item.whereToTry + ', ' + destination
      )) + '" target="_blank" rel="noopener noreferrer">Find on map ↗</a>' +
      '</article>'
    ).join('');

    const savedChecks = getPackingChecks();

    const packing = (
      Array.isArray(plan.packingList) ? plan.packingList : []
    ).map((item, index) => {
      const checked = !!savedChecks[destination + '|' + index];

      return '<label class="packing-item">' +
        '<input type="checkbox" data-pack-index="' + index + '" ' +
        (checked ? 'checked' : '') + '>' +
        '<span>' + escapeHtml(item) + '</span>' +
        '</label>';
    }).join('');

    let html =
      '<section class="card overview">' +
      '<div class="eyebrow">Web-researched trip overview</div>' +
      '<h3>' + escapeHtml(
        plan.headline || ('Your trip in ' + destination)
      ) + '</h3>' +
      '<p>' + escapeHtml(plan.editorialIntro || '') + '</p>' +
      '<p class="context">' + escapeHtml(
        plan.destinationContext || ''
      ) + '</p>';

    if (plan.bestTimeNote) {
      html +=
        '<div class="best-time">' +
        '<span>WHEN TO GO</span>' +
        '<p>' + escapeHtml(plan.bestTimeNote) + '</p>' +
        '</div>';
    }

    if (notes) {
      html += '<ul class="note-list">' + notes + '</ul>';
    }

    if (sourceLinks) {
      html +=
        '<div class="source-list">' +
        '<span class="source-label">Research sources</span>' +
        sourceLinks +
        '</div>';
    }

    html +=
      '<div class="overview-actions">' +
      '<a class="btn" href="' +
      escapeHtml(
        'https://www.google.com/search?q=' +
        encodeURIComponent('weather in ' + destination)
      ) +
      '" target="_blank" rel="noopener noreferrer">Check local weather ↗</a>' +
      '<a class="btn" href="' +
      escapeHtml(
        'https://www.google.com/search?q=' +
        encodeURIComponent('best time to visit ' + destination)
      ) +
      '" target="_blank" rel="noopener noreferrer">Season guide ↗</a>' +
      '</div>' +
      '<p class="context">AI research can miss local changes. Check current opening times, tickets, transport and access rules before you travel.</p>' +
      '</section>';

    if (food) {
      html +=
        '<section class="card extra-panel">' +
        '<div class="eyebrow">Taste the place</div>' +
        '<h3>Local food to look for.</h3>' +
        '<div class="mini-grid">' + food + '</div>' +
        '</section>';
    }

    if (packing) {
      html +=
        '<section class="card extra-panel">' +
        '<div class="eyebrow">Your travel companion</div>' +
        '<h3>Trip packing checklist.</h3>' +
        '<p class="context">Tick items as you pack. Your checklist stays on this device.</p>' +
        '<div class="packing-grid">' + packing + '</div>' +
        '</section>';
    }

    for (let dayIndex = 0; dayIndex < plan.days.length; dayIndex += 1) {
      const day = plan.days[dayIndex];

      const stops = (day.stops || []).map((stop, stopIndex) => {
        const mapUrl = googleMapSearch(
          stop.mapSearchQuery || stop.stopTitle + ', ' + destination
        );

        const sourceUrl = safeUrl(stop.sourceUrl);

        const image = stop.photoUrl
          ? '<img src="' + escapeHtml(stop.photoUrl) +
            '" alt="' + escapeHtml(stop.photoCaption || stop.stopTitle) +
            '" loading="lazy" onerror="this.onerror=null;this.parentElement.classList.add(\'is-failed\');this.remove();">'
          : '';

        return '<article class="stop-card">' +
          '<div class="photo-frame">' + image +
          '<span class="time-chip">' +
          escapeHtml(stop.timeOfDay || 'Flexible') +
          '</span></div>' +
          '<div class="stop-content">' +
          '<div class="stop-area">' +
          escapeHtml(stop.locationTag || destination) +
          '</div>' +
          '<h4>' + escapeHtml(stop.stopTitle) + '</h4>' +
          '<div class="stop-duration">' +
          escapeHtml(stop.duration || 'Time to explore') +
          '</div>' +
          '<p>' + escapeHtml(stop.description || '') + '</p>' +
          '<div class="stop-actions">' +
          '<a href="' + escapeHtml(mapUrl) +
          '" target="_blank" rel="noopener noreferrer">Open in Maps ↗</a>' +
          (sourceUrl
            ? '<a class="source" href="' + escapeHtml(sourceUrl) +
              '" target="_blank" rel="noopener noreferrer">Source ↗</a>'
            : '') +
          '<button type="button" data-stop-action="up" data-day="' +
          dayIndex + '" data-stop="' + stopIndex +
          '" aria-label="Move stop up">↑</button>' +
          '<button type="button" data-stop-action="down" data-day="' +
          dayIndex + '" data-stop="' + stopIndex +
          '" aria-label="Move stop down">↓</button>' +
          '<button type="button" data-stop-action="remove" data-day="' +
          dayIndex + '" data-stop="' + stopIndex + '">Remove</button>' +
          '</div></div></article>';
      }).join('');

      const route = googleDayRoute(day);
      const dailyCount = (day.stops || []).length;

      const countLabel =
        dailyCount + ' / ' +
        currentOptions().sightseeingCount +
        ' places';

      html +=
        '<section class="card day-card">' +
        '<div class="day-head">' +
        '<div>' +
        '<div class="day-number">' +
        escapeHtml(
          day.dayBadge ||
          ('DAY ' + String(day.dayNumber).padStart(2, '0'))
        ) +
        '</div>' +
        '<h3>' + escapeHtml(
          day.dayTitle || ('Day ' + day.dayNumber)
        ) + '</h3>' +
        '<div class="day-area">' +
        escapeHtml(day.areaLabel || '') +
        '</div></div>' +
        '<div class="day-count">' + countLabel + '</div>' +
        '</div>';

      if (day.notes?.length) {
        html +=
          '<ul class="day-notes">' +
          day.notes.map(note =>
            '<li>' + escapeHtml(note) + '</li>'
          ).join('') +
          '</ul>';
      }

      if (stops) {
        html += '<div class="stops-grid">' + stops + '</div>';
      }

      if (!stops) {
        html +=
          '<p class="context">A slower day with free time. No extra attraction has been added just to fill the schedule.</p>';
      }

      html +=
        '<div class="day-tools">' +
        '<a class="btn" href="' + escapeHtml(route) +
        '" target="_blank" rel="noopener noreferrer">Open day route in Maps ↗</a>' +
        '<button class="btn" type="button" data-day-action="add" data-day="' +
        dayIndex + '">+ Add a place</button>' +
        '<button class="btn" type="button" data-day-action="regenerate" data-day="' +
        dayIndex + '">Rebuild this day</button>' +
        '</div></section>';
    }

    $('itinerary-list').innerHTML = html;

    $('itinerary-list')
      .querySelectorAll('[data-pack-index]')
      .forEach(input => input.addEventListener('change', event => {
        const current = getPackingChecks();

        current[destination + '|' + event.target.dataset.packIndex] =
          event.target.checked;

        localStorage.setItem(PACK_KEY, JSON.stringify(current));
      }));
  }

  function getPackingChecks() {
    try {
      return JSON.parse(localStorage.getItem(PACK_KEY) || '{}');
    } catch (_) {
      return {};
    }
  }

  function updateCosts() {
    const options = currentOptions();
    const nights = Math.max(0, options.days - 1);
    const domestic = /india/i.test(destination);

    const cabinFactor = {
      'Economy': 1,
      'Premium Economy': 1.45,
      'Business': 2.5,
      'First': 3.8
    }[options.cabin] || 1;

    const hotelFactor = {
      '3-Star': .75,
      '4-Star': 1.15,
      '5-Star': 1.85,
      'Private Villa': 2.8
    }[options.hotel] || 1.15;

    const baseFlight = domestic ? 7800 : 36000;
    const flight = Math.round(
      baseFlight * cabinFactor * options.people / 100
    ) * 100;

    const baseNight = domestic ? 5200 : 11500;
    const rooms = Math.ceil(options.people / 2);

    const stay = Math.round(
      baseNight * hotelFactor * nights * rooms / 100
    ) * 100;

    let extras = 0;
    const labels = [];

    if ($('transfer-check').checked) {
      extras += 4200 * rooms;
      labels.push('Transfers');
    }

    if ($('meal-check').checked) {
      extras += 1800 * nights * options.people;
      labels.push('Meals');
    }

    if ($('tour-check').checked) {
      extras += 3200 * options.people;
      labels.push('Guided tours');
    }

    if ($('visa-check').checked) {
      extras += (domestic ? 600 : 6500) * options.people;
      labels.push('Visa / insurance');
    }

    const total = flight + stay + extras;

    $('days-label').textContent =
      options.days + ' days · ' + nights + ' nights';

    $('estimate-destination').textContent =
      'For ' + destination + ' · ' +
      options.people + ' traveller' +
      (options.people === 1 ? '' : 's');

    $('flight-caption').textContent =
      options.origin + ' → ' + destination;

    $('stay-caption').textContent =
      nights + ' nights · ' + options.hotel;

    $('extras-caption').textContent =
      labels.join(', ') || 'No extras selected';

    $('flight-price').textContent = money(flight);
    $('stay-price').textContent = money(stay);
    $('extras-price').textContent = money(extras);
    $('total-price').textContent = money(total);

    $('per-person').textContent =
      money(total / Math.max(1, options.people)) +
      ' per person · estimate';

    lastEstimate = {
      destination,
      origin: options.origin,
      days: options.days,
      nights,
      people: options.people,
      cabin: options.cabin,
      hotel: options.hotel,
      total: money(total),
      perPerson: money(total / Math.max(1, options.people)),
      addons: labels.join(', ')
    };

    updateBookingLink();
  }

  function updateBookingLink() {
    const estimate = lastEstimate || {};
    const days = lastPlan?.days || [];

    const lines = [
      'DREAMWORLDHOLIDAYS booking enquiry',
      'Destination: ' + (estimate.destination || destination),
      'From: ' + (estimate.origin || $('origin-input').value),
      'Duration: ' + (estimate.days || $('days-input').value) + ' days',
      'Travellers: ' + (estimate.people || pax()),
      'Cabin: ' + (estimate.cabin || $('cabin-input').value),
      'Stay: ' + (estimate.hotel || $('hotel-input').value),
      'Planning estimate: ' + (estimate.total || 'To be discussed'),
      'Inclusions: ' + (estimate.addons || 'Not selected')
    ];

    if (days.length) {
      lines.push(
        '',
        'Draft itinerary:',
        ...days.map(day => day.dayBadge + ': ' + day.dayTitle)
      );
    }

    const url =
      'https://wa.me/' + WHATSAPP_NUMBER +
      '?text=' + encodeURIComponent(lines.join('\n'));

    $('book-button').href = url;
    $('nav-book').href = url;
  }

  function getSavedTrips() {
    try {
      return JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    } catch (_) {
      return [];
    }
  }

  function saveCurrentTrip() {
    if (!lastPlan) return;

    const saved = getSavedTrips();

    const record = {
      id: (
        crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now())
      ),
      destination,
      savedAt: new Date().toISOString(),
      plan: lastPlan,
      researchDossier,
      estimate: lastEstimate,
      options: currentOptions()
    };

    const rest = saved.filter(
      item => item.destination !== destination
    );

    rest.unshift(record);

    try {
      localStorage.setItem(
        SAVED_KEY,
        JSON.stringify(rest.slice(0, 15))
      );

      renderSavedTrips();
      $('save-trip').textContent = 'Saved ✓';
    } catch (_) {
      alert(
        'This trip is too large to save on this device. Try sharing or printing it instead.'
      );
    }
  }

  function renderSavedTrips() {
    const saved = getSavedTrips();

    $('saved-count').textContent =
      saved.length + ' saved trip' +
      (saved.length === 1 ? '' : 's');

    $('saved-grid').innerHTML = saved.map(item =>
      '<article class="card saved-card">' +
      '<div class="eyebrow">Saved ' +
      escapeHtml(new Date(item.savedAt).toLocaleDateString()) +
      '</div>' +
      '<h3>' + escapeHtml(item.destination) + '</h3>' +
      '<p>' + escapeHtml(
        item.plan?.headline || 'Your saved trip'
      ) + '</p>' +
      '<div>' +
      '<button class="btn primary" type="button" data-saved-action="open" data-id="' +
      escapeHtml(item.id) + '">Open trip</button>' +
      '<button class="btn" type="button" data-saved-action="delete" data-id="' +
      escapeHtml(item.id) + '">Delete</button>' +
      '</div></article>'
    ).join('') ||
      '<p class="context">Your saved trips will appear here. They stay on this device only.</p>';
  }

  async function openSavedTrip(id) {
    const item = getSavedTrips().find(trip => trip.id === id);

    if (!item) return;

    destination = item.destination;
    $('destination-input').value = destination;

    if (item.options) {
      $('origin-input').value =
        item.options.origin || $('origin-input').value;

      $('days-input').value =
        item.options.days || item.plan.days.length;

      $('adults-input').value = String(
        item.options.adults ||
        Math.min(6, Math.max(1, item.options.people || 1))
      );

      $('children-input').value =
        String(item.options.children || 0);

      $('hotel-input').value =
        item.options.hotel || $('hotel-input').value;

      $('cabin-input').value =
        item.options.cabin || $('cabin-input').value;

      $('date-input').value = item.options.date || '';

      $('travel-style').value =
        item.options.style || 'Balanced';

      $('travel-pace').value =
        item.options.pace || 'Balanced';

      $('sightseeing-count').value =
        String(item.options.sightseeingCount || 4);

      $('sightseeing-strict').checked =
        item.options.sightseeingStrict !== false;

      $('budget-input').value = item.options.budget || '';

      document.querySelectorAll('[data-interest]').forEach(input => {
        input.checked =
          (item.options.interests || []).includes(input.value);
      });
    }

    lastPlan = item.plan;
    researchDossier = item.researchDossier || '';
    lastEstimate = item.estimate || null;

    updateCosts();
    await loadPhotos(lastPlan);
    renderItinerary(lastPlan);

    $('save-trip').disabled = false;
    $('share-trip').disabled = false;
    $('print-trip').disabled = false;

    $('itinerary-status').textContent =
      'Saved trip opened · ' + destination;

    $('itinerary').scrollIntoView({ behavior: 'smooth' });
  }

  async function shareCurrentTrip() {
    if (!lastPlan) return;

    const cleanPlan = JSON.parse(JSON.stringify(lastPlan));

    cleanPlan.days.forEach(day =>
      day.stops.forEach(stop => {
        delete stop.photoUrl;
      })
    );

    delete cleanPlan.heroPhotoUrl;

    const data = {
      destination,
      plan: cleanPlan,
      estimate: lastEstimate
    };

    const json = JSON.stringify(data);
    let encoded;

    try {
      if (
        'CompressionStream' in window &&
        'DecompressionStream' in window
      ) {
        const stream = new Blob([json])
          .stream()
          .pipeThrough(new CompressionStream('gzip'));

        const buffer = await new Response(stream).arrayBuffer();

        let binary = '';

        new Uint8Array(buffer).forEach(byte => {
          binary += String.fromCharCode(byte);
        });

        encoded = btoa(binary)
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/g, '');

        data.compressed = true;
      }
    } catch (_) {
      encoded = null;
    }

    if (!encoded) {
      encoded = btoa(unescape(encodeURIComponent(json)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
    }

    const shareUrl =
      location.origin + location.pathname +
      '#trip=' + (data.compressed ? 'gz.' : 'raw.') +
      encoded;

    if (shareUrl.length > 18000) {
      const message =
        'My trip plan: ' + destination +
        '. I planned it with DREAMWORLDHOLIDAYS.';

      if (navigator.share) {
        await navigator.share({
          title: 'My trip plan',
          text: message,
          url: location.origin + location.pathname
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(message);
      } else {
        alert(
          'This trip is too large for a share link. Use Print / PDF instead.'
        );
      }

      return;
    }

    if (navigator.share) {
      await navigator.share({
        title: 'My ' + destination + ' trip',
        text: 'Here is my trip plan from DREAMWORLDHOLIDAYS.',
        url: shareUrl
      });
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl);
      $('share-trip').textContent = 'Link copied ✓';
    } else {
      prompt('Copy this trip link:', shareUrl);
    }
  }

  function renderDirectory() {
    const term = $('directory-search').value.trim().toLowerCase();

    const visible = destinations.filter(item =>
      (activeRegion === 'All' || item.region === activeRegion) &&
      (
        !term ||
        (
          item.name + ' ' +
          item.desc + ' ' +
          item.tags.join(' ')
        ).toLowerCase().includes(term)
      )
    );

    $('directory-grid').innerHTML = visible.map(item =>
      '<article class="card destination-card">' +
      '<div class="destination-image" data-image-place="' +
      escapeHtml(item.name) + '">' +
      '<span>' + escapeHtml(item.region) + '</span>' +
      '</div>' +
      '<div class="destination-card-body">' +
      '<div class="destination-region">' +
      escapeHtml(item.region) + '</div>' +
      '<h3>' + escapeHtml(item.name) + '</h3>' +
      '<p>' + escapeHtml(item.desc) + '</p>' +
      '<div class="destination-tags">' +
      item.tags.map(tag =>
        '<span>' + escapeHtml(tag) + '</span>'
      ).join('') +
      '</div>' +
      '<button class="btn primary" type="button" data-place="' +
      escapeHtml(item.name) + '">Plan this trip ↗</button>' +
      '<button class="btn compare-btn" type="button" data-compare="' +
      escapeHtml(item.name) + '">' +
      (
        comparePlaces.includes(item.name)
          ? 'Added to compare ✓'
          : 'Compare'
      ) +
      '</button></div></article>'
    ).join('') ||
      '<p class="context">No matching places. Try another search.</p>';

    $('directory-grid')
      .querySelectorAll('[data-place]')
      .forEach(button => button.addEventListener('click', () => {
        destination = button.dataset.place;
        $('destination-input').value = destination;
        updateCosts();

        $('top').scrollIntoView({ behavior: 'smooth' });
      }));

    $('directory-grid')
      .querySelectorAll('[data-compare]')
      .forEach(button => button.addEventListener('click', () => {
        toggleCompare(button.dataset.compare);
      }));

    const renderToken = ++directoryRenderToken;

    mapConcurrent(visible, 3, async item => {
      if (directoryPhotoCache.has(item.name)) {
        const cachedTarget = $('directory-grid').querySelector(
          '[data-image-place="' + CSS.escape(item.name) + '"]'
        );

        if (cachedTarget) {
          cachedTarget.style.backgroundImage =
            'linear-gradient(0deg,rgba(0,0,0,.38),rgba(0,0,0,.03)),url("' +
            directoryPhotoCache.get(item.name).replace(/"/g, '%22') +
            '")';
        }

        return;
      }

      const photos = await commonsSearch(
        item.name + ' landscape travel'
      );

      if (!photos.length || renderToken !== directoryRenderToken) {
        return;
      }

      directoryPhotoCache.set(item.name, photos[0]);

      const liveTarget = $('directory-grid').querySelector(
        '[data-image-place="' + CSS.escape(item.name) + '"]'
      );

      if (liveTarget) {
        liveTarget.style.backgroundImage =
          'linear-gradient(0deg,rgba(0,0,0,.38),rgba(0,0,0,.03)),url("' +
          photos[0].replace(/"/g, '%22') +
          '")';
      }
    }).catch(error => {
      console.warn('Destination photos could not be loaded', error);
    });
  }

  function toggleCompare(name) {
    if (comparePlaces.includes(name)) {
      comparePlaces = comparePlaces.filter(item => item !== name);
    } else if (comparePlaces.length < 3) {
      comparePlaces.push(name);
    } else {
      alert('Compare up to three places at a time. Remove one first.');
      return;
    }

    renderDirectory();
    renderCompare();
  }

  function renderCompare() {
    if (!comparePlaces.length) {
      $('compare-box').classList.add('hidden');
      $('compare-box').innerHTML = '';
      return;
    }

    const entries = comparePlaces
      .map(name => destinations.find(item => item.name === name))
      .filter(Boolean);

    $('compare-box').classList.remove('hidden');

    $('compare-box').innerHTML =
      '<div class="compare-head">' +
      '<div><div class="eyebrow">Your shortlist</div>' +
      '<h3>Compare places.</h3></div>' +
      '<button class="btn" type="button" id="clear-compare">Clear</button>' +
      '</div>' +
      '<div class="compare-grid">' +
      entries.map(item =>
        '<article class="mini-card">' +
        '<strong>' + escapeHtml(item.name) + '</strong>' +
        '<p>' + escapeHtml(item.region) + '</p>' +
        '<p>' + escapeHtml(item.desc) + '</p>' +
        '<div class="destination-tags">' +
        item.tags.map(tag =>
          '<span>' + escapeHtml(tag) + '</span>'
        ).join('') +
        '</div></article>'
      ).join('') +
      '</div>';

    $('clear-compare').addEventListener('click', () => {
      comparePlaces = [];
      renderCompare();
      renderDirectory();
    });
  }

  async function findMyEscape() {
    const button = $('find-escape-button');

    button.disabled = true;
    button.textContent = 'Finding places...';

    $('escape-results').innerHTML =
      '<div class="card itinerary-empty">' +
      '<h3>Looking for your kind of trip.</h3>' +
      '<p>We are checking destinations against your budget, travel month and interests.</p>' +
      '</div>';

    const options = currentOptions();

    try {
      const result = await callApi('discover', {
        origin: options.origin,
        budget: options.budget,
        date: options.date,
        days: options.days,
        style: options.style,
        interests: options.interests
      });

      $('escape-intro').textContent =
        result.intro || 'A few places that may suit your trip.';

      const rows = result.destinations || [];

      $('escape-results').innerHTML = rows.map((item, index) =>
        '<article class="card escape-card">' +
        '<div class="escape-photo" data-escape-photo="' +
        index + '">' +
        '<span>' + escapeHtml(item.region || 'Destination') + '</span>' +
        '</div>' +
        '<div class="escape-body">' +
        '<div class="eyebrow">' +
        escapeHtml(item.country || '') + ' · ' +
        escapeHtml(item.suggestedDays || options.days) +
        ' days</div>' +
        '<h3>' + escapeHtml(item.name) + '</h3>' +
        '<p>' + escapeHtml(item.whyItFits) + '</p>' +
        '<div class="destination-tags">' +
        (item.highlights || []).map(tag =>
          '<span>' + escapeHtml(tag) + '</span>'
        ).join('') +
        '</div>' +
        '<div class="escape-facts">' +
        '<span>Best months: ' +
        escapeHtml(item.bestMonths || 'Check season') +
        '</span>' +
        '<strong>' +
        (
          item.budgetLowINR && item.budgetHighINR
            ? money(item.budgetLowINR) + '–' +
              money(item.budgetHighINR)
            : 'Budget to confirm'
        ) +
        '</strong></div>' +
        '<div class="escape-actions">' +
        '<button class="btn primary" type="button" data-use-escape="' +
        index + '">Build this trip ↗</button>' +
        (
          safeUrl(item.sourceUrl)
            ? '<a class="btn" href="' +
              escapeHtml(safeUrl(item.sourceUrl)) +
              '" target="_blank" rel="noopener noreferrer">Research source ↗</a>'
            : ''
        ) +
        '</div></div></article>'
      ).join('') ||
        '<p class="context">No good matches found. Try a wider budget or more interests.</p>';

      $('escape-results')
        .querySelectorAll('[data-use-escape]')
        .forEach(button => button.addEventListener('click', () => {
          const item = rows[Number(button.dataset.useEscape)];

          destination =
            item.name + (item.country ? ', ' + item.country : '');

          $('destination-input').value = destination;
          updateCosts();

          $('top').scrollIntoView({ behavior: 'smooth' });
        }));

      mapConcurrent(rows, 3, async (item, index) => {
        const photos = await commonsSearch(
          item.imageQuery || item.name + ' travel'
        );

        if (photos[0]) {
          const el = $('escape-results').querySelector(
            '[data-escape-photo="' + index + '"]'
          );

          if (el) {
            el.style.backgroundImage =
              'linear-gradient(0deg,rgba(0,0,0,.35),rgba(0,0,0,.02)),url("' +
              photos[0].replace(/"/g, '%22') +
              '")';
          }
        }
      }).catch(error => {
        console.warn('Discovery photos could not be loaded', error);
      });

      $('escape-results').scrollIntoView({
        behavior: 'smooth',
        block: 'nearest'
      });
    } catch (error) {
      $('escape-results').innerHTML =
        '<div class="card error-card">' +
        '<h3>We could not find a good match.</h3>' +
        '<p>' + escapeHtml(error.message) + '</p>' +
        '</div>';
    } finally {
      button.disabled = false;
      button.textContent = 'Find my escape ↗';
    }
  }

  async function regenerateDay(index) {
    if (!lastPlan || !researchDossier) {
      alert(
        'This is a shared trip without its research notes. Generate your own trip to rebuild a day.'
      );
      return;
    }

    const buttons = $('itinerary-list')
      .querySelectorAll('[data-day-action="regenerate"]');

    buttons.forEach(button => {
      if (Number(button.dataset.day) === index) {
        button.disabled = true;
        button.textContent = 'Rebuilding...';
      }
    });

    try {
      const options = currentOptions();

      const result = await callApiWithRetry('regenerateDay', {
        destination,
        dayIndex: index,
        pace: options.pace,
        interests: options.interests,
        sightseeingCount: options.sightseeingCount,
        sightseeingStrict: options.sightseeingStrict,
        researchDossier,
        plan: lastPlan
      }, 2);

      lastPlan.days[index] = result.day;

      const updated = [lastPlan.days[index]];

      await mapConcurrent(updated[0].stops || [], 3, async stop => {
        stop.photoUrl = await uniquePhoto(
          stop.wikimediaQuery || stop.stopTitle + ', ' + destination,
          destination
        );
      });

      renderItinerary(lastPlan);
      updateBookingLink();
    } catch (error) {
      alert(error.message || 'Could not rebuild this day.');
      renderItinerary(lastPlan);
    }
  }

  function editStop(action, dayIndex, stopIndex) {
    if (!lastPlan?.days?.[dayIndex]) return;

    const stops = lastPlan.days[dayIndex].stops;

    if (action === 'remove') {
      stops.splice(stopIndex, 1);
    }

    if (action === 'up' && stopIndex > 0) {
      [stops[stopIndex - 1], stops[stopIndex]] =
        [stops[stopIndex], stops[stopIndex - 1]];
    }

    if (action === 'down' && stopIndex < stops.length - 1) {
      [stops[stopIndex + 1], stops[stopIndex]] =
        [stops[stopIndex], stops[stopIndex + 1]];
    }

    renderItinerary(lastPlan);
    updateBookingLink();
  }

  function addCustomStop(dayIndex) {
    const name = prompt('Enter the exact place you want to add:');

    if (!name || !name.trim()) return;

    const place = name.trim().slice(0, 140);
    const area = prompt('Area or neighbourhood (optional):') || destination;

    lastPlan.days[dayIndex].stops.push({
      stopTitle: place,
      locationTag: area.slice(0, 120),
      timeOfDay: 'Flexible',
      duration: 'Check locally',
      description:
        'Added by you. Check this place, its opening times and access before visiting.',
      wikimediaQuery: place + ', ' + destination,
      photoCaption: place,
      mapSearchQuery: place + ', ' + destination,
      sourceTitle: '',
      sourceUrl: '',
      userAdded: true
    });

    renderItinerary(lastPlan);
    updateBookingLink();
  }

  function handleTripActions(event) {
    const stopButton = event.target.closest('[data-stop-action]');

    if (stopButton) {
      editStop(
        stopButton.dataset.stopAction,
        Number(stopButton.dataset.day),
        Number(stopButton.dataset.stop)
      );
      return;
    }

    const dayButton = event.target.closest('[data-day-action]');

    if (dayButton) {
      const index = Number(dayButton.dataset.day);

      if (dayButton.dataset.dayAction === 'add') {
        addCustomStop(index);
      }

      if (dayButton.dataset.dayAction === 'regenerate') {
        regenerateDay(index);
      }
    }
  }

  async function openShareDataOnLoad() {
    const hash = location.hash;

    if (!hash.startsWith('#trip=')) return;

    try {
      const parts = hash.slice(6).split('.', 2);
      const type = parts[0];
      const token = parts[1];

      const base64 = token
        .replace(/-/g, '+')
        .replace(/_/g, '/');

      const binary = atob(
        base64 + '='.repeat((4 - base64.length % 4) % 4)
      );

      let json;

      if (type === 'gz' && 'DecompressionStream' in window) {
        const bytes = Uint8Array.from(
          binary,
          char => char.charCodeAt(0)
        );

        const stream = new Blob([bytes])
          .stream()
          .pipeThrough(new DecompressionStream('gzip'));

        json = await new Response(stream).text();
      } else {
        json = decodeURIComponent(escape(binary));
      }

      const shared = JSON.parse(json);

      if (!shared?.plan?.days?.length) return;

      destination = shared.destination || 'Shared trip';
      $('destination-input').value = destination;

      lastPlan = shared.plan;
      lastEstimate = shared.estimate || null;

      await loadPhotos(lastPlan);
      renderItinerary(lastPlan);

      $('save-trip').disabled = false;
      $('share-trip').disabled = false;
      $('print-trip').disabled = false;

      $('itinerary-status').textContent =
        'Shared trip opened · save a copy to keep it on this device.';

      history.replaceState(
        null,
        '',
        location.pathname + location.search
      );

      $('itinerary').scrollIntoView({ behavior: 'smooth' });
    } catch (error) {
      console.warn('Unable to open shared itinerary:', error);
    }
  }

  $('destination-form').addEventListener('submit', event => {
    event.preventDefault();
    destination = $('destination-input').value.trim();
    updateCosts();
    generateItinerary(true);
  });

  $('generate-button').addEventListener('click', () => {
    generateItinerary(false);
  });

  $('days-input').addEventListener('input', updateCosts);

  [
    'origin-input',
    'date-input',
    'adults-input',
    'children-input',
    'cabin-input',
    'hotel-input',
    'transfer-check',
    'meal-check',
    'tour-check',
    'visa-check',
    'travel-style',
    'travel-pace',
    'sightseeing-count',
    'sightseeing-strict',
    'budget-input'
  ].forEach(id => {
    $(id).addEventListener('input', updateCosts);
    $(id).addEventListener('change', updateCosts);
  });

  document.querySelectorAll('[data-interest]').forEach(input => {
    input.addEventListener('change', updateCosts);
  });

  $('directory-search').addEventListener('input', renderDirectory);

  $('region-filters').addEventListener('click', event => {
    const button = event.target.closest('[data-region]');

    if (!button) return;

    activeRegion = button.dataset.region;

    document.querySelectorAll('#region-filters [data-region]')
      .forEach(item => {
        item.classList.toggle('active', item === button);
      });

    renderDirectory();
  });

  $('find-escape-button').addEventListener('click', findMyEscape);
  $('save-trip').addEventListener('click', saveCurrentTrip);
  $('share-trip').addEventListener('click', shareCurrentTrip);
  $('print-trip').addEventListener('click', () => window.print());

  $('itinerary-list').addEventListener('click', handleTripActions);

  $('saved-grid').addEventListener('click', event => {
    const button = event.target.closest('[data-saved-action]');

    if (!button) return;

    const id = button.dataset.id;

    if (button.dataset.savedAction === 'open') {
      openSavedTrip(id);
    }

    if (button.dataset.savedAction === 'delete') {
      const remaining = getSavedTrips()
        .filter(item => item.id !== id);

      localStorage.setItem(
        SAVED_KEY,
        JSON.stringify(remaining)
      );

      renderSavedTrips();
    }
  });

  function start() {
    $('days-input').min = '1';
    $('days-input').max = '40';

    $('days-input').value = String(
      Math.min(
        40,
        Math.max(1, Number($('days-input').value) || 1)
      )
    );

    $('year').textContent = new Date().getFullYear();

    updateCosts();
    renderDirectory();
    renderSavedTrips();
    renderCompare();
    checkApi();

    $('hero-photo').src =
      'https://images.unsplash.com/photo-150053085697-b586d89ba3ee?auto=format&fit=crop&w=2000&q=85';

    if (
      window.gsap &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      gsap.set('#pre-name', { opacity: 0, y: 8 });

      gsap.timeline()
        .to('#pre-name', {
          opacity: 1,
          y: 0,
          duration: .55,
          delay: .18
        })
        .to('#preloader', {
          yPercent: -105,
          duration: .8,
          ease: 'power4.inOut',
          delay: .25
        })
        .from(
          '.hero-content > *',
          {
            opacity: 0,
            y: 18,
            stagger: .1,
            duration: .55,
            ease: 'power2.out'
          },
          '-=.25'
        );
    } else {
      $('preloader').remove();
    }

    openShareDataOnLoad();

    if (
      'serviceWorker' in navigator &&
      location.protocol.startsWith('http')
    ) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
