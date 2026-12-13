import '../styles/app.css';
import { createFrame } from '../ui/frame';
import { createRouter } from '../lib/router';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) {
  throw new Error('Missing #app root');
}

const portalFrame = createFrame({
  portalName: 'U-Safe',
  navItems: [
    { label: 'Home', path: '/' },
    { label: 'About', path: '/about' },
  ],
});

root.append(portalFrame.element);

const router = createRouter(portalFrame.content);

const portals = [
  {
    label: 'Student Portal',
    path: '/student/index.html',
    mark: 'S',
    description:
      'File a complaint, support other students, and track your own cases.',
  },
  {
    label: 'University Portal',
    path: '/university/index.html',
    mark: 'U',
    description:
      'Manage complaints, update case status, and review evidence.',
  },
  {
    label: 'UGC Portal',
    path: '/ugc/index.html',
    mark: 'G',
    description:
      'National overview, reopen cases, and add notes across universities.',
  },
];

// ---------------------------------------------------------------------------
// Mock-mode banner
// ---------------------------------------------------------------------------
// The shared portal frame renders the banner from `/api/health`, so the
// landing page gets the same live element as the student, university and UGC
// portals (M048 / AGENT.md section 6). No cloned, never-updated node here.

// ---------------------------------------------------------------------------
// Home route: the landing page
// ---------------------------------------------------------------------------
router.register('/', () => {
  const section = document.createElement('section');
  section.className = 'mx-auto flex w-full max-w-5xl flex-col gap-10 py-4 sm:py-8';

  const hero = document.createElement('div');
  hero.className =
    'flex flex-col gap-5 rounded-2xl border border-slate-200 bg-surface p-6 shadow-sm sm:p-10';

  const eyebrow = document.createElement('span');
  eyebrow.className =
    'inline-flex w-fit items-center rounded-full bg-primary-light px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary-dark';
  eyebrow.textContent = 'Anonymous · Student-first';

  const heading = document.createElement('h1');
  heading.className =
    'max-w-2xl text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl';
  heading.textContent = 'File a complaint without revealing who you are.';

  const intro = document.createElement('p');
  intro.className = 'max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg';
  intro.textContent =
    'U-Safe helps students file anonymous ragging complaints at their university. Your identity is never stored together with your complaint. Choose a portal below to get started.';

  const status = document.createElement('div');
  status.className = 'flex items-center gap-2 text-xs font-medium text-slate-500';
  const statusDot = document.createElement('span');
  statusDot.className = 'h-2 w-2 rounded-full bg-slate-300';
  const health = document.createElement('span');
  health.textContent = 'Checking server status…';
  status.append(statusDot, health);

  void fetch('/api/health')
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`health ${response.status}`);
      }
      const data = (await response.json()) as { ok?: boolean; mode?: string };
      const online = data.ok === true;
      statusDot.className = `h-2 w-2 rounded-full ${online ? 'bg-success' : 'bg-danger'}`;
      health.textContent =
        `Server: ${online ? 'online' : 'unavailable'} · ` +
        `mode: ${typeof data.mode === 'string' ? data.mode : 'unknown'}`;
    })
    .catch(() => {
      statusDot.className = 'h-2 w-2 rounded-full bg-danger';
      health.textContent = 'Server status unavailable.';
    });

  hero.append(eyebrow, heading, intro, status);

  const portalsSection = document.createElement('section');
  portalsSection.className = 'flex flex-col gap-5';

  const portalsHeading = document.createElement('div');
  portalsHeading.className = 'flex flex-col gap-1';
  const heading2 = document.createElement('h2');
  heading2.className = 'text-xl font-semibold tracking-tight text-slate-900';
  heading2.textContent = 'Choose a portal';
  const headingText = document.createElement('p');
  headingText.className = 'text-sm text-slate-600';
  headingText.textContent = 'Each portal is built for a different role in the process.';
  portalsHeading.append(heading2, headingText);

  const grid = document.createElement('div');
  grid.className = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3';

  for (const portal of portals) {
    const card = document.createElement('a');
    card.href = portal.path;
    card.className =
      'group flex flex-col gap-3 rounded-xl border border-slate-200 bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md';

    const mark = document.createElement('span');
    mark.className =
      'flex h-10 w-10 items-center justify-center rounded-lg bg-primary-light text-sm font-bold text-primary-dark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = portal.mark;

    const title = document.createElement('h3');
    title.className = 'text-base font-semibold text-slate-900';
    title.textContent = portal.label;

    const description = document.createElement('p');
    description.className = 'flex-1 text-sm leading-relaxed text-slate-600';
    description.textContent = portal.description;

    const open = document.createElement('span');
    open.className = 'inline-flex items-center gap-1 text-sm font-semibold text-primary';
    open.textContent = 'Open portal →';

    card.append(mark, title, description, open);
    grid.append(card);
  }

  portalsSection.append(portalsHeading, grid);
  section.append(hero, portalsSection);
  return section;
});

// ---------------------------------------------------------------------------
// About route
// ---------------------------------------------------------------------------
router.register('/about', () => {
  const section = document.createElement('section');
  section.className =
    'mx-auto flex w-full max-w-3xl flex-col gap-4 rounded-2xl border border-slate-200 bg-surface p-6 shadow-sm sm:p-8';

  const heading = document.createElement('h2');
  heading.className = 'text-2xl font-bold tracking-tight text-slate-900';
  heading.textContent = 'About';

  const intro = document.createElement('p');
  intro.className = 'text-base leading-relaxed text-slate-600';
  intro.textContent =
    'U-Safe is an anonymous ragging complaint system for universities. Complaints, evidence and identities are protected.';

  const detail = document.createElement('p');
  detail.className = 'text-sm leading-relaxed text-slate-600';
  detail.textContent =
    'The server never sees your email together with your commitment, so a filed complaint cannot be traced back to you.';

  section.append(heading, intro, detail);
  return section;
});

router.start();
