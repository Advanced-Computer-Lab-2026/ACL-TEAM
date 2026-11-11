// Code-based artwork follows the site's color tokens and stays sharp on mobile.
export function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="google-brand-mark" aria-hidden="true" focusable="false">
      <path className="google-blue" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.8-3.5 6.1-8.6 6.1-15Z" />
      <path className="google-green" d="M24 44c5.4 0 10-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.9-3.6-11.5-8.5H5.7v5.3A20.4 20.4 0 0 0 24 44Z" />
      <path className="google-yellow" d="M12.5 27.4a12.3 12.3 0 0 1 0-7V15H5.7a20.4 20.4 0 0 0 0 18l6.8-5.6Z" />
      <path className="google-red" d="M24 12c3 0 5.6 1 7.7 3l5.8-5.8A19.6 19.6 0 0 0 24 4 20.4 20.4 0 0 0 5.7 15l6.8 5.4C14.1 15.6 18.7 12 24 12Z" />
    </svg>
  );
}

export default function CalendarIllustration({ connected }) {
  return (
    <div className="calendar-art" aria-hidden="true">
      <svg viewBox="0 0 360 300" focusable="false">
        <path className="calendar-art-blob" d="M30 116C57 59 143 17 211 38c48 15 38 49 66 85 30 38 67 68 46 111-20 43-76 52-135 40-66-14-108 11-144-21C12 224 4 171 30 116Z" />
        <ellipse className="calendar-art-shadow" cx="173" cy="263" rx="126" ry="12" />
        <g transform="translate(67 85) rotate(-9 105 80)">
          <rect className="calendar-art-rim" x="0" y="0" width="211" height="165" rx="17" />
          <rect className="calendar-art-paper" x="7" y="7" width="197" height="151" rx="11" />
          <path className="calendar-art-header" d="M17 0h177a17 17 0 0 1 17 17v27H0V17A17 17 0 0 1 17 0Z" />
          <path className="calendar-art-binding" d="M48 15V-4c0-16 17-16 17 0V7M139 15V-4c0-16 17-16 17 0V7" />
          {[0, 1, 2].flatMap((row) => [0, 1, 2, 3, 4].map((column) => (
            <rect key={`${row}-${column}`} className={row === 1 && column === 2 ? 'calendar-art-selected' : 'calendar-art-day'}
              x={19 + column * 36} y={58 + row * 31} width="26" height="23" rx="4" />
          )))}
          <path className="calendar-art-tick" d="m96 100 5 5 10-12" />
        </g>
        <g transform="translate(30 233)">
          <rect className="calendar-art-book-dark" width="119" height="24" rx="10" />
          <rect className="calendar-art-paper" x="77" y="5" width="47" height="14" rx="3" />
          <path className="calendar-art-book-line" d="M87 12h35" />
          <rect className="calendar-art-book-light" x="-7" y="24" width="131" height="23" rx="10" />
          <rect className="calendar-art-paper" x="82" y="29" width="48" height="13" rx="3" />
          <path className="calendar-art-book-line" d="M93 35h35" />
        </g>
        <g className="calendar-art-google-tile" transform="translate(242 63)">
          <rect className="calendar-art-paper" x="-7" y="-7" width="91" height="91" rx="19" />
          <path className="google-blue" d="M9 7h52v52H9Z" />
          <path className="google-yellow" d="M61 7h10v52H61Z" />
          <path className="google-green" d="M9 59h52L48 72H9Z" />
          <path className="google-red" d="m61 59 10-13v13L58 72H48Z" />
          <path className="calendar-art-paper" d="M20 20h41v39H20Z" />
          <text className="calendar-art-date google-blue" x="40" y="49" textAnchor="middle">31</text>
        </g>
        <path className="calendar-art-spark" d="m315 39 8-12M330 57l14-4M297 29l2-14" />
        {connected && <g transform="translate(255 211)">
          <circle className="calendar-art-paper" r="27" />
          <circle className="calendar-art-selected" r="21" />
          <path className="calendar-art-tick" d="m-10 0 7 7 14-15" />
        </g>}
      </svg>
    </div>
  );
}
