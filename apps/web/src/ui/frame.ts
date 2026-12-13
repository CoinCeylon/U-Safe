import { badge } from './badge';

export interface FrameNavItem {
  label: string;
  path: string;
  onClick?: () => void;
}

export interface FrameOptions {
  portalName: string;
  roleBadge?: string | null;
  navItems?: FrameNavItem[];
  onNavigate?: (path: string) => void;
  contentClassName?: string;
}

export interface PortalFrame {
  element: HTMLElement;
  header: HTMLElement;
  nav: HTMLElement;
  content: HTMLElement;
  toastHost: HTMLElement;
  setRoleBadge: (label: string | null) => void;
  setNav: (items: FrameNavItem[]) => void;
}

type FrameInput = string | FrameOptions;

/**
 * AGENT.md section 6: every portal shows the mock-mode warning only when
 * `/api/health` reports `mock`. Kept as a pure predicate so it can be tested.
 */
export function shouldShowMockBanner(mode: string | undefined): boolean {
  return mode === 'mock';
}

export function modeBannerText(mode: string | undefined): string | null {
  if (mode === 'mock') return 'MOCK MODE: anonymity is simulated';
  if (mode === 'testnet') return 'TESTNET: connected to real chains';
  return null;
}

// Creates the hidden banner and reveals it after `/api/health` resolves. The
// same element instance stays mounted, so a late health response still makes
// it visible (unlike the old landing-page clone that was never updated).
function buildModeBanner(): HTMLElement {
  const banner = document.createElement('div');
  banner.className =
    'border-b border-warning bg-warning-light px-4 py-2.5 text-sm font-medium text-warning sm:px-6 lg:px-8';
  banner.setAttribute('role', 'status');
  banner.hidden = true;
  return banner;
}

function normalizeOptions(input: FrameInput): FrameOptions {
  if (typeof input === 'string') {
    return { portalName: input };
  }
  const source = input as unknown as Record<string, unknown>;
  const portalName =
    typeof source.portalName === 'string'
      ? source.portalName
      : typeof source.title === 'string'
        ? source.title
        : typeof source.name === 'string'
          ? source.name
          : 'Portal';

  const navSource =
    source.navItems ?? source.nav ?? source.navigation ?? source.links ?? source.menu;
  const navItems = Array.isArray(navSource)
    ? (navSource as FrameNavItem[])
    : undefined;

  const roleBadge =
    source.roleBadge === undefined && source.role === undefined
      ? undefined
      : (source.roleBadge as string | null | undefined) ??
        (source.role as string | null | undefined);

  return {
    portalName,
    roleBadge,
    navItems,
    onNavigate: typeof source.onNavigate === 'function' ? (source.onNavigate as (path: string) => void) : undefined,
    contentClassName: typeof source.contentClassName === 'string' ? source.contentClassName : undefined,
  };
}

function buildNav(navElement: HTMLElement, items: FrameNavItem[] | undefined, onNavigate?: (path: string) => void): void {
  navElement.replaceChildren();
  const list = document.createElement('ul');
  list.className = 'flex flex-col gap-1';

  for (const item of items ?? []) {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.textContent = item.label;
    const path = item.path.startsWith('#') ? item.path : `#${item.path.startsWith('/') ? item.path : `/${item.path}`}`;
    link.href = path;
    link.className =
      'flex items-center rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900';
    if (item.onClick) {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        item.onClick?.();
        onNavigate?.(item.path);
      });
    } else if (onNavigate) {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        onNavigate(item.path);
      });
    }
    li.append(link);
    list.append(li);
  }

  navElement.append(list);
}

export function createFrame(input: FrameInput = 'Portal'): PortalFrame {
  const options = normalizeOptions(input);

  const root = document.createElement('div');
  root.className = 'flex min-h-screen flex-col bg-slate-50 text-slate-900';

  const header = document.createElement('header');
  header.className =
    'sticky top-0 z-40 flex items-center gap-3 border-b border-slate-200/80 bg-surface/85 px-4 py-3 shadow-sm backdrop-blur sm:px-6 lg:px-8';

  const brand = document.createElement('span');
  brand.className =
    'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-bold text-crust shadow-sm';
  brand.setAttribute('aria-hidden', 'true');
  brand.textContent = 'U';

  const title = document.createElement('h1');
  title.className = 'mr-auto truncate text-lg font-semibold tracking-tight text-slate-900';
  title.textContent = options.portalName;
  header.append(brand, title);

  const roleBadge = badge(options.roleBadge ?? '', 'primary');
  if (!options.roleBadge) {
    roleBadge.hidden = true;
  }
  header.append(roleBadge);

  const modeBanner = buildModeBanner();

  const body = document.createElement('div');
  body.className = 'flex flex-1 flex-col md:flex-row';

  const nav = document.createElement('nav');
  nav.className =
    'w-full border-b border-slate-200 bg-surface p-3 md:w-60 md:shrink-0 md:border-b-0 md:border-r md:px-3 md:py-6';
  buildNav(nav, options.navItems, options.onNavigate);

  const content = document.createElement('main');
  content.className =
    options.contentClassName ?? 'w-full min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8';
  content.id = 'main-content';
  content.tabIndex = -1;
  body.append(nav, content);

  const toastHost = document.createElement('div');
  toastHost.className = 'fixed bottom-4 right-4 z-50 flex flex-col gap-2';
  toastHost.setAttribute('aria-live', 'polite');

  // Keyboard users can jump straight past the navigation to the content.
  const skipLink = document.createElement('a');
  skipLink.href = '#main-content';
  skipLink.className =
    'sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 ' +
    'focus:rounded-md focus:bg-primary-dark focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-crust';
  skipLink.textContent = 'Skip to main content';
  skipLink.addEventListener('click', (event) => {
    event.preventDefault();
    content.focus();
  });

  root.append(skipLink, header, modeBanner, body, toastHost);

  // Ask the server for its chain mode once. Until it answers the banner stays
  // hidden; if the server cannot be reached it also stays hidden.
  if (typeof fetch === 'function') {
    void fetch('/api/health')
      .then(async (response) => {
        if (!response.ok) {
          return;
        }
        const health = (await response.json()) as { mode?: unknown };
        const mode = typeof health.mode === 'string' ? health.mode : undefined;
        const text = modeBannerText(mode);
        if (text) {
          modeBanner.textContent = text;
          // Testnet uses a different color to make the mode obvious.
          modeBanner.className =
            mode === 'testnet'
              ? 'border-b border-primary bg-primary-light px-4 py-2 text-sm font-medium text-primary-dark'
              : 'border-b border-warning bg-warning-light px-4 py-2 text-sm font-medium text-warning';
          modeBanner.hidden = false;
        } else {
          modeBanner.hidden = true;
        }
      })
      .catch(() => {
        // Leave the banner hidden when health is unavailable.
      });
  }

  const setRoleBadge = (label: string | null): void => {
    if (label === null || label === '') {
      roleBadge.hidden = true;
      roleBadge.textContent = '';
    } else {
      roleBadge.hidden = false;
      roleBadge.textContent = label;
    }
  };

  const setNav = (items: FrameNavItem[]): void => {
    buildNav(nav, items, options.onNavigate);
  };

  return { element: root, header, nav, content, toastHost, setRoleBadge, setNav };
}

export function frame(input?: FrameInput): HTMLElement {
  const created = createFrame(input ?? 'Portal');
  const element = created.element;
  (element as HTMLElement & { content: HTMLElement; toastHost: HTMLElement }).content = created.content;
  (element as HTMLElement & { content: HTMLElement; toastHost: HTMLElement }).toastHost = created.toastHost;
  return element;
}

export const renderFrame = frame;
export type { PortalFrame as Frame };
export const createPortalFrame = createFrame;

export default frame;