import { knowledge } from '@portfolio/shared';
import { useRoute } from '../hooks/useLocale';

export function Home() {
  const { locale } = useRoute();
  const { profile } = knowledge;
  return (
    <div className="rise">
      <h1 className="text-[clamp(34px,3.6vw,54px)] leading-[1.05] font-light tracking-[-0.035em]">
        {profile.name}
      </h1>
      <p className="mt-3 text-[17px] text-ink">{profile.headline}</p>
      <p className="text-[15px] text-soft">{profile.disciplines.join(', ')}</p>
      <p className="extra mt-5 max-w-[34ch] text-[14px] text-mute max-lg:hidden">
        {profile.summary[locale]}
      </p>
    </div>
  );
}
