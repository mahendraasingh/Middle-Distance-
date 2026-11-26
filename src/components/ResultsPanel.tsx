import {
  MAX_TRIP_OPTIONS,
  PLACE_TYPE_NOUNS,
  SORT_OPTIONS,
  TRAFFIC_LABELS,
  TRAFFIC_LEVELS,
  TRAFFIC_MULTIPLIERS,
  TRAFFIC_NOTES,
} from '../lib/constants';
import { formatDistance, formatHeadline, formatTimeRange, initialLetter } from '../lib/geo';
import type { Filters, Friend, PlaceType, RankedPlace, TrafficLevel, TravelMode } from '../types';

interface ResultsPanelProps {
  open: boolean;
  loading: boolean;
  friends: Friend[];
  friendModes: TravelMode[];
  ranked: RankedPlace[];
  totalCount: number;
  placeType: PlaceType;
  placeTypeIsFood: boolean;
  selectedId: string;
  traffic: TrafficLevel;
  filters: Filters;
  routesLoading: boolean;
  onFilters: (filters: Filters) => void;
  onTraffic: (traffic: TrafficLevel) => void;
  onSelect: (id: string) => void;
  onShare: () => void;
  onClose: () => void;
}

export function ResultsPanel({
  open,
  loading,
  friends,
  friendModes,
  ranked,
  totalCount,
  placeType,
  placeTypeIsFood,
  selectedId,
  traffic,
  filters,
  routesLoading,
  onFilters,
  onTraffic,
  onSelect,
  onShare,
  onClose,
}: ResultsPanelProps) {
  const selectedPlace = ranked.find((p) => p.id === selectedId) ?? ranked[0];
  const maxBarTime = Math.max(1, ...ranked.flatMap((p) => p.times));
  const showSkeleton = loading || totalCount === 0;
  const hasRoadTraveler = friendModes.some((m) => m !== 'walk');
  const hasActiveFilters = filters.hideChains || filters.vegOnly || filters.maxMin > 0;

  const updateFilters = (patch: Partial<Filters>) => onFilters({ ...filters, ...patch });
  const trafficIdx = TRAFFIC_LEVELS.indexOf(traffic);

  return (
    <aside
      className={`panel results${open ? ' open' : ''}`}
      aria-label="Results"
      aria-hidden={!open}
      data-testid="results"
    >
      <button
        className="icon-btn close"
        onClick={onClose}
        aria-label="Close results"
        title="Close"
      >
        ×
      </button>

      {showSkeleton ? (
        <>
          <p className="eyebrow">Finding the fairest spot...</p>
          <div className="skeleton sk-title" />
          <div className="skeleton sk-line" />
          <div className="cards">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="skeleton sk-card"
                style={{ animationDelay: `${i * 120}ms` }}
              />
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="eyebrow">
            Fairest {PLACE_TYPE_NOUNS[placeType]} for {friends.length} friends
          </p>

          <h1 className="headline" data-testid="headline">
            {selectedPlace ? formatHeadline(selectedPlace.times) : 'No places match your filters.'}
          </h1>

          {hasRoadTraveler && (
            <div className="traffic" data-testid="traffic">
              <div className="traffic-top">
                <span className="opt-label">Traffic</span>
                <span className="traffic-value">
                  {TRAFFIC_LABELS[traffic]}{' '}
                  <span className="muted">· ×{TRAFFIC_MULTIPLIERS[traffic]} road time</span>
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={TRAFFIC_LEVELS.length - 1}
                step={1}
                value={trafficIdx}
                onChange={(e) => onTraffic(TRAFFIC_LEVELS[Number(e.target.value)])}
                aria-label="Traffic level"
                aria-valuetext={TRAFFIC_LABELS[traffic]}
                className="slider"
                style={{ '--fill': `${(trafficIdx / (TRAFFIC_LEVELS.length - 1)) * 100}%` } as React.CSSProperties}
                data-testid="traffic-slider"
              />

              <div className="traffic-ticks" aria-hidden="true">
                {TRAFFIC_LEVELS.map((level) => (
                  <button
                    key={level}
                    className={level === traffic ? 'on' : ''}
                    onClick={() => onTraffic(level)}
                    tabIndex={-1}
                  >
                    {TRAFFIC_LABELS[level]}
                  </button>
                ))}
              </div>

              <p className="note">{TRAFFIC_NOTES[traffic]} Estimates, not live traffic.</p>
            </div>
          )}

          <div className="filters" data-testid="filters">
            <div className="seg" role="radiogroup" aria-label="Sort places">
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  role="radio"
                  aria-checked={filters.sort === opt.id}
                  className={filters.sort === opt.id ? 'on' : ''}
                  onClick={() => updateFilters({ sort: opt.id })}
                  data-testid={`sort-${opt.id}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="filter-row">
              <label className="select-wrap">
                <span className="opt-label">Max trip</span>
                <select
                  value={filters.maxMin}
                  onChange={(e) => updateFilters({ maxMin: Number(e.target.value) })}
                  data-testid="max-trip"
                >
                  {MAX_TRIP_OPTIONS.map((mins) => (
                    <option key={mins} value={mins}>
                      {mins === 0 ? 'Any' : `${mins} min`}
                    </option>
                  ))}
                </select>
              </label>

              <button
                className={`toggle-chip${filters.hideChains ? ' on' : ''}`}
                aria-pressed={filters.hideChains}
                onClick={() => updateFilters({ hideChains: !filters.hideChains })}
                data-testid="hide-chains"
              >
                Hide chains
              </button>

              {placeTypeIsFood && (
                <button
                  className={`toggle-chip${filters.vegOnly ? ' on' : ''}`}
                  aria-pressed={filters.vegOnly}
                  onClick={() => updateFilters({ vegOnly: !filters.vegOnly })}
                  data-testid="veg-only"
                  title="Places tagged vegetarian in OpenStreetMap"
                >
                  🥬 Veg
                </button>
              )}
            </div>

            <p className="note" data-testid="showing">
              Showing {ranked.length} of {totalCount} places
              {hasActiveFilters && (
                <>
                  {' · '}
                  <button
                    className="link-btn"
                    onClick={() =>
                      updateFilters({ hideChains: false, vegOnly: false, maxMin: 0 })
                    }
                  >
                    Clear filters
                  </button>
                </>
              )}
            </p>
          </div>

          {ranked.length === 0 ? (
            <div className="empty-state" data-testid="empty-filters">
              <p>No places match these filters.</p>
              <p className="note">
                Try a longer max trip, turn off a filter, or pick a bigger search area.
              </p>
            </div>
          ) : (
            <ol className="cards" data-testid="cards">
              {ranked.map((place, idx) => {
                const isSelected = place.id === selectedPlace?.id;
                return (
                  <li
                    key={place.id}
                    style={{ animationDelay: `${idx * 70}ms` }}
                    className="card-in"
                  >
                    <button
                      className={`place-card${isSelected ? ' selected' : ''}${idx === 0 ? ' winner' : ''}`}
                      onClick={() => onSelect(place.id)}
                      aria-pressed={isSelected}
                      data-testid="place-card"
                    >
                      <span className="rank">{idx === 0 ? '★' : idx + 1}</span>
                      <span className="card-body">
                        <span className="place-name">
                          {place.name}
                          {place.veg && <span className="tag veg">Veg</span>}
                          {place.chain && <span className="tag">Chain</span>}
                        </span>
                        <span className="place-meta">
                          {formatDistance(place.distM)}
                          {isSelected && routesLoading && (
                            <span className="mini-spin" aria-label="Loading routes" />
                          )}
                        </span>
                        <span className="times" data-testid="times">
                          {friends.map((friend, fIdx) => (
                            <span
                              key={friend.id}
                              className="time-chip"
                              title={`${friend.name}: ${formatTimeRange(place.times[fIdx])}`}
                            >
                              <span
                                className="avatar xs"
                                style={{ background: friend.color }}
                              >
                                {initialLetter(friend.name)}
                              </span>
                              {formatTimeRange(place.times[fIdx])}
                            </span>
                          ))}
                        </span>
                      </span>
                      <span className="bars" aria-hidden="true">
                        {place.times.map((t, fIdx) => (
                          <span
                            key={fIdx}
                            className="bar"
                            style={{
                              height: `${Math.max(8, (t / maxBarTime) * 100)}%`,
                              background: friends[fIdx]?.color,
                            }}
                          />
                        ))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}

          {selectedPlace && (
            <div className="actions">
              <a
                className="secondary"
                href={`https://www.google.com/maps/search/?api=1&query=${selectedPlace.lat},${selectedPlace.lon}`}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="gmaps-link"
              >
                Open in Google Maps
              </a>
              <button
                className="primary"
                onClick={onShare}
                data-testid="share-btn"
              >
                Share with group
              </button>
            </div>
          )}
        </>
      )}
    </aside>
  );
}

