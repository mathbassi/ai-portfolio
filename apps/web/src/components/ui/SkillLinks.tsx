import { getSkill } from '@portfolio/shared';
import { Link } from 'react-router';
import { useRoute } from '../../hooks/useLocale';

export function SkillLinks({ ids }: { ids: string[] }) {
  const { to, locale } = useRoute();
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-[15px]">
      {ids.map((id) => (
        <li key={id}>
          <Link to={`${to('skills')}?skill=${id}`} className="link text-soft hover:text-ink">
            {getSkill(id)?.name[locale]}
          </Link>
        </li>
      ))}
    </ul>
  );
}
