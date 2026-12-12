# DREAMWORLDHOLIDAYS — upgraded travel website

This folder is the complete website source. It is built for Vercel and uses a server-side Groq API route.

## What is included

- Premium responsive homepage and mobile layout.
- Trip builder with travel style, pace, interests, budget, dates and group size.
- “Find my escape” destination discovery using live web research.
- Two-step itinerary flow: web research first, strict JSON plan second.
- Exact day count checks and duplicate-stop checks before showing a plan.
- Local food ideas, season notes, source links and photo searches.
- Google Maps links for individual stops and each day route.
- Edit stops, add a custom stop, move stops, remove stops and rebuild a day.
- Save trips on the current device, share a trip link, and print/save the plan as PDF.
- Packing checklist saved on the current device.
- Destination filters and compare-up-to-three shortlist.
- Basic app-shell offline support through a service worker.
- Server-side API key, same-origin check and a basic per-process request limit.

## Deploy on Vercel

1. Upload **all files and folders** in this package to the root of your existing GitHub repository. Keep the `api` folder in the root. Do not upload only `index.html`.
2. In Vercel, open the project linked to this repository.
3. Open **Settings → Environment Variables**.
4. Add a variable named `GROQ_API_KEY` and paste a newly generated Groq API key as its value. Select Production and Preview (and Development if you use it).
5. Save the variable and redeploy the project. Vercel does not apply changed environment variables to old deployments.
6. Open `https://YOUR-DOMAIN/api/travel` in a browser. The response should contain `"ok":true` and `"aiConfigured":true`.
7. Open the website, create a short 2-day test trip to a place with a clear state/country, then test saving, sharing, maps and printing.

Official Vercel instructions: https://vercel.com/docs/environment-variables/managing-environment-variables

## API key safety

- Do not paste a Groq key into `index.html`, `client.js`, GitHub, CodePen or a public chat.
- The key belongs only in Vercel's `GROQ_API_KEY` environment variable.
- A key that has already been shared publicly should be revoked and replaced.
- The browser calls `/api/travel`; the server reads `process.env.GROQ_API_KEY` and talks to Groq.

## Groq model behaviour

The backend uses `openai/gpt-oss-20b`. It makes separate requests for live browser research and strict JSON planning because Groq documents that browser search is not compatible with structured outputs. Both features are documented for this model.

- Browser search: https://console.groq.com/docs/tool-use/built-in-tools/browser-search
- Strict JSON output: https://console.groq.com/docs/structured-outputs

Groq free-tier limits still apply. A trip plan uses more than one model call. A plan that has very little verified local information may contain fewer stops or more free time; the site is designed not to invent attractions just to fill a schedule.

## Before a business launch

Vercel currently describes the Hobby plan as for non-commercial, personal projects. Because this site is for a travel brand, check the current Vercel plan terms and move to a suitable plan before using it for commercial bookings: https://vercel.com/docs/plans/hobby

## Honest limits

This is a strong trip-planning and enquiry website, not a complete online booking engine yet.

- Flight, hotel and add-on amounts are **sample planning estimates**, not live prices or confirmed quotes.
- Booking enquiries open WhatsApp. The site does not take payment or issue tickets.
- Saved trips and packing checks stay in the current browser/device. There is no login or cloud account sync.
- A shared trip link includes the itinerary data in the URL fragment. Anyone with that link can view the shared plan; do not put private personal details in a trip.
- The simple rate limit is kept in a server process and is not a durable, shared rate-limit database. Before a public launch with real traffic, add a durable rate-limit provider and bot protection.
- Maps, photo search and AI generation need an internet connection. The service worker only keeps the basic website shell available offline.
- AI research can still miss local changes. Visitors should check official opening times, prices, access rules and travel advice before departure.

## WhatsApp

The current project number is set in `client.js` as `919370221910`. Check that it is the correct business number before launch.

## Files

- `index.html` — website structure and styles
- `client.js` — browser features
- `api/travel.js` — secure server-side AI API
- `vercel.json` — Vercel function duration and security headers
- `manifest.webmanifest`, `sw.js`, `favicon.svg`, `icon-192.png`, `icon-512.png` — install and offline shell files
