# Middle Distance (Meet in the Middle)

**Middle Distance** is an interactive group meetup planner that helps friends find the fairest place to meet based on real-world travel times rather than just straight-line distance. Users can add multiple friends by searching places or dropping pins on a Geoapify-powered dark map, choose travel modes (car, two-wheeler, or walking), and pick from categories like cafés, restaurants, bars, malls, fast food spots, parks, and movie theatres. The app queries OpenStreetMap via Overpass and Nominatim around the group's midpoint and uses OSRM to calculate travel durations, apply traffic estimates, and rank venues so nobody commutes significantly longer than anyone else. Results are displayed with animated route lines, travel-time breakdowns, filters, Google Maps links, and instant URL-hash sharing with no backend database required.

## Tech Stack

- **Frontend**: React 18, TypeScript, Vite, MapLibre GL JS (Geoapify Dark Matter basemap)
- **Geospatial APIs**: Photon (geocoding), Overpass & Nominatim (venue discovery), OSRM (routing & travel-time matrix)
- **Hosting**: Cloudflare Workers Static Assets (`wrangler.jsonc`, `worker/index.ts`)

## Getting Started

1. Copy `.env.example` to `.env` and set your Geoapify API key:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies and start the dev server:
   ```bash
   npm install
   npm run dev
   ```
3. Build or run with Cloudflare Workers:
   ```bash
   npm run build
   npm run worker:dev
   ```
