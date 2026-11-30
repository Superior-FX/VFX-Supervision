import { SHOW_MODES, SORT_MODES } from "../lib/reviewBrowse.js";

// Sort by + Show, shared by Review & Dailies and the Shot Viewer (see
// lib/reviewBrowse.js). Each second dropdown only appears when its mode
// needs a value.
export default function BrowseControls({
  sortMode,
  onSortMode,
  sortValue,
  sortValueOptions,
  onSortValue,
  show,
  onShow,
  showValue,
  showValueOptions,
  onShowValue,
  shown,
  total,
  extra,
}) {
  return (
    <div className="review-browse">
      <div className="review-sort">
        <span className="label">Sort by</span>
        <select className="review-select" value={sortMode} onChange={(e) => onSortMode(e.target.value)}>
          {SORT_MODES.map((m) => (
            <option value={m.id} key={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        {sortValueOptions.length > 0 && (
          <select className="review-select" value={sortValue} onChange={(e) => onSortValue(e.target.value)}>
            {sortValueOptions.map((v) => (
              <option value={v} key={v}>
                {v}
              </option>
            ))}
          </select>
        )}
        <span className="review-sort-count">
          {shown} of {total}
        </span>
      </div>
      <div className="review-sort">
        <span className="label">Show</span>
        <div className="review-show-modes" role="group">
          {SHOW_MODES.map((m) => (
            <button
              type="button"
              key={m.id}
              className={`review-show-mode${show === m.id ? " is-active" : ""}`}
              onClick={() => onShow(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        {show !== "all" && showValueOptions.length > 0 && (
          <select className="review-select mono" value={showValue} onChange={(e) => onShowValue(e.target.value)}>
            {showValueOptions.map((o) => (
              <option value={o.value} key={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        {extra}
      </div>
    </div>
  );
}
