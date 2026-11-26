import { useEffect, useRef, useState } from 'react';
import {
  MAX_FRIENDS,
  PLACE_TYPE_OPTIONS,
  SEARCH_AREA_LABELS,
  SEARCH_AREAS,
  TRAVEL_MODE_ICONS,
  TRAVEL_MODE_LABELS,
} from '../lib/constants';
import { initialLetter } from '../lib/geo';
import { isAbortError } from '../lib/http';
import { searchPlaces } from '../services/photon';
import type { Friend, GeocodeSuggestion, LatLon, PlaceType, SearchArea } from '../types';

interface FriendsCardProps {
  friends: Friend[];
  placeType: PlaceType;
  busy: boolean;
  nameDraft: string;
  onNameDraft: (name: string) => void;
  getBias: () => LatLon;
  onAdd: (name: string, loc: { lat: number; lon: number; label: string }) => void;
  onRemove: (id: string) => void;
  onType: (type: PlaceType) => void;
  area: SearchArea;
  onArea: (area: SearchArea) => void;
  onMode: (id: string) => void;
  onFind: () => void;
}

export function FriendsCard({
  friends,
  placeType,
  busy,
  nameDraft,
  onNameDraft,
  getBias,
  onAdd,
  onRemove,
  onType,
  area,
  onArea,
  onMode,
  onFind,
}: FriendsCardProps) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();
  const blurTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const openDropdown = () => {
    clearTimeout(blurTimerRef.current);
    setOpen(true);
  };

  const atLimit = friends.length >= MAX_FRIENDS;

  const runSearch = async (text: string): Promise<GeocodeSuggestion[]> => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('loading');
    try {
      const results = await searchPlaces(text, getBias(), controller.signal);
      if (controller.signal.aborted) return [];
      setSuggestions(results);
      setActiveIdx(0);
      setStatus('done');
      return results;
    } catch (err) {
      if (!isAbortError(err)) {
        setSuggestions([]);
        setStatus('error');
      }
      return [];
    }
  };

  useEffect(() => {
    clearTimeout(debounceRef.current);
    if (query.trim().length < 2) {
      abortRef.current?.abort();
      setSuggestions([]);
      setStatus('idle');
      return;
    }
    debounceRef.current = setTimeout(() => void runSearch(query), 300);
    return () => clearTimeout(debounceRef.current);
  }, [query]);

  const pickSuggestion = (item: GeocodeSuggestion) => {
    onAdd(nameDraft, { lat: item.lat, lon: item.lon, label: item.label });
    setQuery('');
    setSuggestions([]);
    setStatus('idle');
    setOpen(false);
    nameInputRef.current?.focus();
  };

  const handleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActiveIdx((i) => Math.min(i + 1, Math.max(suggestions.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (suggestions[activeIdx] && status === 'done') {
        pickSuggestion(suggestions[activeIdx]);
        return;
      }
      if (query.trim().length >= 2) {
        clearTimeout(debounceRef.current);
        setOpen(true);
        const results = await runSearch(query);
        if (results[0]) pickSuggestion(results[0]);
      }
    }
  };

  const showDropdown = open && query.trim().length >= 2 && status !== 'idle';

  return (
    <section className="panel friends-card" aria-label="Who's coming?">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <img src="/favicon.png" alt="" width={22} height={22} />
        </span>
        <span className="brand-name">Meet in the Middle</span>
        <span className={`brand-pill${friends.length >= 2 ? ' ready' : ''}`}>
          {friends.length >= 2 ? `${friends.length} ready` : `${friends.length}/${MAX_FRIENDS}`}
        </span>
      </div>

      <h2 className="card-title">Who&apos;s coming?</h2>

      {friends.length > 0 && (
        <ul className="friend-list" data-testid="friend-list">
          {friends.map((friend) => (
            <li key={friend.id} className="friend-row" data-testid="friend-row">
              <span className="avatar" style={{ background: friend.color }}>
                {initialLetter(friend.name)}
              </span>
              <span className="friend-text">
                <span className="friend-name">{friend.name}</span>
                <span className="friend-place">{friend.label}</span>
              </span>
              <button
                className="mode-btn"
                onClick={() => onMode(friend.id)}
                disabled={busy}
                title={`${TRAVEL_MODE_LABELS[friend.mode]}. Click to change how ${friend.name} travels.`}
                aria-label={`${friend.name} travels by ${TRAVEL_MODE_LABELS[friend.mode]}. Change`}
                data-testid="mode-btn"
              >
                {TRAVEL_MODE_ICONS[friend.mode]}
              </button>
              <button
                className="icon-btn"
                onClick={() => onRemove(friend.id)}
                aria-label={`Remove ${friend.name}`}
                title="Remove"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="add-row">
        <input
          ref={nameInputRef}
          className="input name-input"
          placeholder={`Name (Friend ${friends.length + 1})`}
          value={nameDraft}
          maxLength={40}
          disabled={atLimit}
          onChange={(e) => onNameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') document.getElementById('location-input')?.focus();
          }}
          aria-label="Friend's name"
          data-testid="name-input"
        />

        <div className="search-wrap">
          <input
            id="location-input"
            className="input"
            placeholder="Search a place, e.g. Indiranagar"
            value={query}
            disabled={atLimit}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
              openDropdown();
            }}
            onFocus={openDropdown}
            onBlur={() => {
              clearTimeout(blurTimerRef.current);
              blurTimerRef.current = setTimeout(() => setOpen(false), 150);
            }}
            onKeyDown={handleKeyDown}
            aria-label="Friend's location"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls="suggestions"
            data-testid="location-input"
          />

          {showDropdown && (
            <ul
              className="dropdown"
              id="suggestions"
              role="listbox"
              data-testid="suggestions"
            >
              {status === 'loading' && suggestions.length === 0 && (
                <li className="dropdown-note">Searching…</li>
              )}
              {status === 'error' && (
                <li className="dropdown-note">
                  Search is unavailable right now. Try again, or click the map to drop a pin.
                </li>
              )}
              {status === 'done' && suggestions.length === 0 && (
                <li className="dropdown-note">No places found. Try another name.</li>
              )}
              {suggestions.map((item, idx) => (
                <li
                  key={item.id + idx}
                  role="option"
                  aria-selected={idx === activeIdx}
                  className={`dropdown-item${idx === activeIdx ? ' active' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickSuggestion(item);
                  }}
                  onMouseEnter={() => setActiveIdx(idx)}
                >
                  <span className="dd-label">{item.label}</span>
                  {item.detail && <span className="dd-detail">{item.detail}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="hint">
        {atLimit
          ? `That's ${MAX_FRIENDS} friends, the maximum.`
          : 'Or click on the map to drop a pin. Tap 🚗 to change how someone travels.'}
      </p>

      <div className="chips" role="radiogroup" aria-label="Place type">
        {PLACE_TYPE_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            role="radio"
            aria-checked={placeType === opt.id}
            className={`chip${placeType === opt.id ? ' on' : ''}`}
            onClick={() => onType(opt.id)}
            data-testid={`chip-${opt.id}`}
          >
            <span aria-hidden="true">{opt.icon}</span> {opt.label}
          </button>
        ))}
      </div>

      <div className="area-row">
        <span className="opt-label">Search area</span>
        <div className="seg small" role="radiogroup" aria-label="Search area">
          {SEARCH_AREAS.map((opt) => (
            <button
              key={opt}
              role="radio"
              aria-checked={area === opt}
              className={area === opt ? 'on' : ''}
              onClick={() => onArea(opt)}
              data-testid={`area-${opt}`}
            >
              {SEARCH_AREA_LABELS[opt]}
            </button>
          ))}
        </div>
      </div>

      <button
        className="primary"
        disabled={friends.length < 2 || busy}
        onClick={onFind}
        data-testid="find-btn"
      >
        {busy ? 'Finding…' : 'Find the fair spot'}
      </button>

      {friends.length < 2 && (
        <p className="hint center">Add at least 2 friends to find a fair spot.</p>
      )}
    </section>
  );
}

