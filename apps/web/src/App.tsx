import { LazyMotion, MotionConfig } from 'motion/react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { Assistant } from './components/assistant/Assistant';
import { Diagnostics } from './components/assistant/Diagnostics';
import { OrbLayer } from './components/assistant/OrbLayer';
import { Header } from './components/navigation/Header';
import { useRoute } from './hooks/useLocale';
import { getI18n } from './i18n';
import { About } from './pages/About';
import { Certifications } from './pages/Certifications';
import { Contact } from './pages/Contact';
import { Experience } from './pages/Experience';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';
import { ProjectDetail } from './pages/ProjectDetail';
import { Projects } from './pages/Projects';
import { Skills } from './pages/Skills';
import { headFor } from './routes';
import { watchConnection } from './services/connection';
import { useAssistant } from './stores/assistant';
import { connectNavigation } from './tools/execute';

function Content() {
  const { page, projectId } = useRoute();
  switch (page) {
    case 'home':
      return <Home />;
    case 'about':
      return <About />;
    case 'experience':
      return <Experience />;
    case 'projects':
      return <Projects />;
    case 'project':
      return <ProjectDetail key={projectId} id={projectId!} />;
    case 'skills':
      return <Skills />;
    case 'certifications':
      return <Certifications />;
    case 'contact':
      return <Contact />;
    case 'not-found':
      return <NotFound />;
  }
}

/** Title, language, scroll and focus follow the route. */
function useRouteEffects() {
  const { pathname, hash } = useLocation();
  const route = useRoute();
  const first = useRef(true);
  const navigate = useNavigate();

  useLayoutEffect(() => connectNavigation((to) => void navigate(to)), [navigate]);

  useEffect(() => {
    const head = headFor(route);
    document.title = head.title;
    document.documentElement.lang = route.locale;
    document.querySelector('meta[name="description"]')?.setAttribute('content', head.description);
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else if (!first.current) window.scrollTo(0, 0);
    // Someone typing to the assistant keeps the cursor; everyone else moves to the new page.
    if (!first.current && !document.activeElement?.closest('.assistant')) {
      document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
    }
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- route derives from pathname
  }, [pathname, hash]);
}

function Shell() {
  const { t } = useTranslation();
  const { page, locale, projectId } = useRoute();
  const anchor = useRef<HTMLDivElement>(null);
  const started = useAssistant((s) => s.messages.length > 0);
  useRouteEffects();
  useEffect(watchConnection, []);
  return (
    <div className="shell" data-view={page === 'home' ? 'home' : 'panel'} data-chat={started}>
      {(
        [
          ['#content', 'skip'],
          ['#composer', 'skipChat'],
        ] as const
      ).map(([target, key]) => (
        <a
          key={key}
          href={target}
          className="sr-only z-30 rounded bg-ink px-4 py-2 text-void focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          {t(`nav.${key}`)}
        </a>
      ))}
      <Header />
      <OrbLayer anchor={anchor} />
      <main
        id="content"
        className="content"
        tabIndex={-1}
        key={`${page}${projectId ?? ''}${locale}`}
      >
        <Content />
      </main>
      <Assistant anchor={anchor} />
      <Diagnostics />
    </div>
  );
}

const loadMotion = () => import('./services/motion-features').then((m) => m.default);

export function App() {
  const { locale } = useRoute();
  return (
    <I18nextProvider i18n={getI18n(locale)}>
      <LazyMotion features={loadMotion} strict>
        <MotionConfig reducedMotion="user">
          <Shell />
        </MotionConfig>
      </LazyMotion>
    </I18nextProvider>
  );
}
