import { knowledge } from '@portfolio/shared';
import { useTranslation } from 'react-i18next';
import { Page } from '../components/ui/Page';

export function Certifications() {
  const { t } = useTranslation();
  return (
    <Page title={t('nav.certifications')}>
      <ul>
        {knowledge.certifications.map((c) => (
          <li key={c.id} className="flex gap-5 border-t border-line py-6">
            {c.image && (
              <img src={c.image} alt="" className="size-16 object-contain" loading="lazy" />
            )}
            <div>
              <h2 className="text-[19px] font-medium">
                {c.url ? (
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="link">
                    {c.name}
                  </a>
                ) : (
                  c.name
                )}
              </h2>
              <p className="text-soft">
                {[c.issuer, c.date, c.credentialId].filter(Boolean).join(', ')}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </Page>
  );
}
