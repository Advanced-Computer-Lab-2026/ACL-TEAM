import { MenuIcon, ThemeToggle } from '../ui';

// Frame for the signed-out pages (log in, reset password): an illustration on wide screens,
// the form on a soft panel beside it. The drawing uses theme colours through classes in theme.css.
function StudyIllustration() {
  return (
    <svg className="auth-art" viewBox="0 0 480 400" aria-hidden="true" focusable="false">
      <path className="art-blob" d="M92 118C118 62 196 74 246 58c58-18 132-6 158 52 22 50-2 92 18 140 18 44-14 82-72 78-60-4-96 22-160 16-70-6-130-30-136-92-4-46 18-62 38-134Z" />

      {/* Timetable pinned to the wall */}
      <rect className="art-paper" x="86" y="96" width="96" height="74" rx="6" />
      <circle className="art-ink" cx="134" cy="96" r="4" />
      <rect className="art-slot" x="98" y="110" width="22" height="14" rx="2" />
      <rect className="art-slot-alt" x="124" y="110" width="22" height="14" rx="2" />
      <rect className="art-slot" x="150" y="130" width="22" height="14" rx="2" />
      <rect className="art-slot-lab" x="98" y="130" width="22" height="14" rx="2" />
      <rect className="art-slot-alt" x="124" y="150" width="22" height="10" rx="2" />

      {/* Wall clock at 8:15, the first slot of the day */}
      <circle className="art-clock" cx="372" cy="112" r="34" />
      <circle className="art-ink" cx="372" cy="112" r="3" />
      <path className="art-hand" d="M372 112l-15 6M372 112h22" />

      {/* Student */}
      <path className="art-hair" d="M212 200c-4-50 80-56 78-2l6 58c-16 8-74 8-90 0Z" />
      <path className="art-shirt" d="M176 320c0-42 18-70 74-70s74 28 74 70Z" />
      <rect className="art-skin" x="240" y="226" width="20" height="28" rx="8" />
      <circle className="art-skin" cx="250" cy="200" r="34" />
      <path className="art-hair" d="M216 194c2-26 30-38 54-30 12 4 18 14 18 28-14-10-30-14-44-10-10 2-20 6-28 12Z" />
      <circle className="art-ink" cx="238" cy="206" r="3" />
      <circle className="art-ink" cx="262" cy="206" r="3" />
      <path className="art-line" d="M242 220q8 6 16 0" />

      {/* Laptop, seen from behind */}
      <rect className="art-laptop" x="194" y="262" width="112" height="60" rx="6" />
      <circle className="art-paper" cx="250" cy="290" r="6" />
      <path className="art-arm" d="M188 276c-10 18-10 34 4 42M312 276c10 18 10 34-4 42" />
      <circle className="art-skin" cx="194" cy="318" r="8" />
      <circle className="art-skin" cx="306" cy="318" r="8" />

      {/* Mug and plant */}
      <path className="art-steam" d="M104 268c-6-8 6-14 0-22M116 268c-6-8 6-14 0-22" />
      <rect className="art-mug" x="94" y="282" width="32" height="38" rx="5" />
      <path className="art-handle" d="M126 292h4a8 8 0 0 1 0 16h-4" />
      <ellipse className="art-leaf" cx="372" cy="272" rx="9" ry="22" transform="rotate(-24 372 272)" />
      <ellipse className="art-leaf" cx="392" cy="266" rx="9" ry="24" transform="rotate(14 392 266)" />
      <ellipse className="art-leaf-alt" cx="384" cy="280" rx="8" ry="18" />
      <path className="art-mug" d="M368 292h36l-4 28h-28Z" />

      <rect className="art-desk" x="48" y="320" width="400" height="12" rx="6" />
    </svg>
  );
}

export default function AuthLayout({ children }) {
  return (
    <main className="auth-page">
      <div className="auth-theme"><ThemeToggle /></div>
      <div className="auth-art-panel">
        <StudyIllustration />
      </div>
      <div className="auth-panel">
        <p className="auth-brand"><MenuIcon name="schedule" />Slotboard</p>
        {children}
      </div>
    </main>
  );
}
