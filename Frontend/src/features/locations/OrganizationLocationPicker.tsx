import { useId, useState } from "react";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { LocationMapPicker } from "./LocationMapPicker";
import { useLocationAutocomplete } from "./useLocationAutocomplete";
import type { LocationContext, LocationSelection } from "./selection-api";
import "./selection.css";

export function OrganizationLocationPicker({
  context,
  value,
  onChange,
  disabled = false,
}: {
  context: LocationContext;
  value?: LocationSelection;
  onChange: (value: LocationSelection | undefined) => void;
  disabled?: boolean;
}) {
  const [method, setMethod] = useState<"SEARCH" | "MAP_MARKER">("SEARCH");
  const [query, setQuery] = useState("");
  const [point, setPoint] = useState<{ latitude: number; longitude: number }>();
  const [draft, setDraft] = useState<LocationSelection>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const lookup = useLocationAutocomplete(
    context,
    method === "SEARCH"
      ? open
        ? { query }
        : undefined
      : point
        ? { point }
        : undefined,
  );
  const preview = method === "MAP_MARKER" && point ? lookup.rows[0] : draft;
  const choose = (selection: LocationSelection) => {
    setDraft(selection);
    setQuery(selection.address);
    setOpen(false);
    setActive(-1);
    onChange(undefined);
  };
  const pick = (p: { latitude: number; longitude: number }) => {
    setPoint(p);
    setDraft(undefined);
    onChange(undefined);
  };
  const confirm = () => {
    if (preview) onChange(preview);
  };
  const clear = () => {
    setDraft(undefined);
    setPoint(undefined);
    setQuery("");
    setOpen(false);
    onChange(undefined);
  };
  const displayed = value ?? preview;
  return (
    <section
      className="organization-location-picker"
      aria-label="Organization location selection"
    >
      <p className="text-sm text-muted-foreground">
        Search or select a point, then confirm it. The organization changes only
        when you save the complete form.
      </p>
      <div className="location-methods" aria-label="Location selection method">
        <Button
          type="button"
          variant={method === "SEARCH" ? "primary" : "secondary"}
          aria-pressed={method === "SEARCH"}
          disabled={disabled}
          onClick={() => {
            setMethod("SEARCH");
            if (value) {
              setDraft(undefined);
              setPoint(undefined);
              setQuery(value.address);
              setOpen(false);
            }
          }}
        >
          Search location
        </Button>
        <Button
          type="button"
          variant={method === "MAP_MARKER" ? "primary" : "secondary"}
          aria-pressed={method === "MAP_MARKER"}
          disabled={disabled}
          onClick={() => {
            setMethod("MAP_MARKER");
            if (value) {
              setDraft(undefined);
              setPoint(undefined);
            }
          }}
        >
          Select on map
        </Button>
      </div>
      {method === "SEARCH" && (
        <div
          className="location-combobox"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setOpen(false);
          }}
        >
          <label htmlFor={`${id}-search`} className="text-sm font-medium">
            Search public address in India
          </label>
          <Input
            id={`${id}-search`}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open && lookup.rows.length > 0}
            aria-controls={`${id}-results`}
            aria-activedescendant={
              open && active >= 0 ? `${id}-${active}` : undefined
            }
            value={query}
            disabled={disabled}
            maxLength={256}
            autoComplete="off"
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
              setActive(-1);
              setDraft(undefined);
              if (value && event.target.value !== value.address)
                onChange(undefined);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                setOpen(false);
                return;
              }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setOpen(true);
                setActive((i) =>
                  lookup.rows.length
                    ? event.key === "ArrowDown"
                      ? (i + 1) % lookup.rows.length
                      : i <= 0
                        ? lookup.rows.length - 1
                        : i - 1
                    : -1,
                );
              }
              if (event.key === "Enter") {
                event.preventDefault();
                if (open && active >= 0 && lookup.rows[active])
                  choose(lookup.rows[active]);
              }
            }}
          />
          {open && lookup.rows.length > 0 && (
            <ul
              id={`${id}-results`}
              role="listbox"
              aria-label="Address suggestions"
            >
              {lookup.rows.map((row, index) => (
                <li
                  key={row.featureId}
                  id={`${id}-${index}`}
                  role="option"
                  aria-selected={active === index}
                >
                  <button
                    type="button"
                    disabled={disabled}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(row)}
                  >
                    {row.address}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim().length < 3 && (
            <p className="text-sm text-muted-foreground">
              Enter at least three characters.
            </p>
          )}
        </div>
      )}
      {lookup.status === "loading" && <p role="status">Looking up location…</p>}
      {lookup.status === "ready" && !lookup.rows.length && (
        <p role="status">
          No matching address. Refine your search or choose another point.
        </p>
      )}
      {lookup.status === "error" && (
        <div role="alert">
          Location lookup failed. Your form is preserved.{" "}
          <Button
            type="button"
            variant="secondary"
            disabled={disabled}
            onClick={lookup.retry}
          >
            Retry location lookup
          </Button>
        </div>
      )}
      <LocationMapPicker
        onMoving={() => {
          setDraft(undefined);
          setPoint(undefined);
          onChange(undefined);
        }}
        point={method === "MAP_MARKER" ? (point ?? displayed) : displayed}
        onPick={(p) => {
          setMethod("MAP_MARKER");
          pick(p);
        }}
        disabled={disabled}
      />
      {displayed && (
        <div className="location-selection-summary">
          <p className="font-medium break-words">{displayed.address}</p>
          <dl>
            <div>
              <dt>Latitude</dt>
              <dd>{displayed.latitude}</dd>
            </div>
            <div>
              <dt>Longitude</dt>
              <dd>{displayed.longitude}</dd>
            </div>
          </dl>
          <p className="text-sm">
            {value === displayed
              ? "Confirmed — pending organization save"
              : "Preview — confirmation required"}
          </p>
        </div>
      )}
      <div className="location-methods">
        <Button
          type="button"
          variant="secondary"
          disabled={disabled || !preview || lookup.status === "loading"}
          onClick={confirm}
        >
          Confirm location
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={disabled}
          onClick={clear}
        >
          Clear location
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        © Mapbox. Preview results are temporary. A separately billed permanent
        resolution runs only when the organization form is submitted.
      </p>
    </section>
  );
}
