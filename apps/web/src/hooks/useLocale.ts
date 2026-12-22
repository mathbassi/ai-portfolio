import { useLocation } from 'react-router';
import { href, parseRoute, type Page } from '../routes';

export function useRoute() {
  const route = parseRoute(useLocation().pathname);
  return {
    ...route,
    to: (page?: Page, projectId?: string) => href(route.locale, page, projectId),
  };
}
