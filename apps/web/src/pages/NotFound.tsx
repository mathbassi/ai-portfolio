import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Page } from '../components/ui/Page';
import { useRoute } from '../hooks/useLocale';

export function NotFound() {
  const { t } = useTranslation();
  const { to } = useRoute();
  return (
    <Page title={t('notFound.title')} lead={t('notFound.text')}>
      <Link to={to()} className="link">
        {t('notFound.action')}
      </Link>
    </Page>
  );
}
