import '../styles/app.css';
import { createFrame } from '../ui/frame';
import { createRouter } from '../lib/router';
import { button } from '../ui/button';
import { createLoginView } from '../university/login';
import {
  clearSession,
  loadSession,
  saveSession,
  type StaffSession,
} from '../university/auth';
import { renderUgcKeySetup } from './keySetup';
import { renderUgcActions } from './actions';
import { renderUgcUniversities } from './universities';
import { renderUgcSummary } from './summary';
import { renderUgcComplaints } from './complaints';
import { renderUgcComplaintDetail } from './detail';
import { clearLoadedUgcKey, getLoadedUgcKey } from './ugcKeys';

const UGC_SESSION_KEY = 'usafe.ugc.session';
const UGC_ROLE = 'ugc_officer';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) {
  throw new Error('Missing #app root');
}

const portalFrame = createFrame({
  portalName: 'UGC Portal',
  navItems: [],
});

root.append(portalFrame.element);

const router = createRouter(portalFrame.content);
let session: StaffSession | null = loadSession(UGC_SESSION_KEY);
if (session !== null && session.staff.role !== UGC_ROLE) {
  clearSession(UGC_SESSION_KEY);
  session = null;
}
let logoutButton: HTMLButtonElement | null = null;

const buildNavigation = (): void => {
  if (session === null) {
    portalFrame.setNav([]);
    return;
  }
  portalFrame.setNav([
    { label: 'Dashboard', path: '/' },
    { label: 'Complaints', path: '/complaints' },
    { label: 'Universities', path: '/universities' },
    { label: 'Actions', path: '/actions' },
    { label: 'Key setup', path: '/keys' },
    { label: 'About', path: '/about' },
  ]);
};

const buildHeader = (): void => {
  logoutButton?.remove();
  logoutButton = null;
  if (session === null) {
    portalFrame.setRoleBadge(null);
    return;
  }
  portalFrame.setRoleBadge(
    `${session.staff.displayName ?? 'UGC officer'} · UGC officer`,
  );
  logoutButton = button({
    label: 'Log out',
    variant: 'secondary',
    onClick: () => {
      clearSession(UGC_SESSION_KEY);
      clearLoadedUgcKey();
      session = null;
      buildHeader();
      buildNavigation();
      router.navigate('/');
    },
  });
  portalFrame.header.append(logoutButton);
};

const loginView = (): HTMLElement =>
  createLoginView({
    title: 'UGC officer sign-in',
    sessionKey: UGC_SESSION_KEY,
    allowedRoles: [UGC_ROLE],
    onLoggedIn: (active) => {
      session = active;
      saveSession(active, UGC_SESSION_KEY);
      buildHeader();
      buildNavigation();
      router.navigate('/');
    },
  });

const keySetupView = (): HTMLElement => {
  const section = document.createElement('section');
  if (session === null) {
    return loginView();
  }
  void renderUgcKeySetup(section, {
    onChanged: () => router.navigate(router.currentPath()),
    session,
  });
  return section;
};

const requireOfficer = (
  render: (section: HTMLElement, officer: StaffSession) => void,
  requireKey: boolean,
): HTMLElement => {
  if (session === null) {
    return loginView();
  }
  if (session.staff.role !== UGC_ROLE) {
    clearSession(UGC_SESSION_KEY);
    session = null;
    buildHeader();
    buildNavigation();
    return loginView();
  }
  if (requireKey && getLoadedUgcKey() === null) {
    return keySetupView();
  }
  const section = document.createElement('section');
  render(section, session);
  return section;
};

router.register('/', () =>
  requireOfficer((section, officer) => {
    section.textContent = 'Loading the national summary…';
    void renderUgcSummary(section, officer);
  }, false),
);

router.register('/complaints', () =>
  requireOfficer((section, officer) => {
    section.textContent = 'Loading complaints…';
    void renderUgcComplaints(section, officer);
  }, false),
);

router.register('/complaints/:id', (params) =>
  requireOfficer((section, officer) => {
    const complaintId = params.id ?? '';
    if (complaintId === '') {
      router.navigate('/complaints');
      return;
    }
    section.textContent = 'Loading complaint…';
    void renderUgcComplaintDetail(section, {
      session: officer,
      complaintId,
    });
  }, true),
);

router.register('/keys', () => keySetupView());

router.register('/universities', () =>
  requireOfficer((section, officer) => {
    void renderUgcUniversities(section, officer);
  }, false),
);

router.register('/actions', () =>
  requireOfficer((section, officer) => {
    void renderUgcActions(section, officer);
  }, false),
);

router.register('/about', () =>
  requireOfficer((section) => {
    section.className = 'flex max-w-2xl flex-col gap-2';
    const heading = document.createElement('h2');
    heading.className = 'text-xl font-semibold text-slate-900';
    heading.textContent = 'UGC overview';
    const text = document.createElement('p');
    text.className = 'text-sm text-slate-600';
    text.textContent =
      'This portal provides UGC officers with an overview of complaints across registered universities.';
    section.append(heading, text);
  }, false),
);

buildHeader();
buildNavigation();
router.start();
