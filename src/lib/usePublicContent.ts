import { useEffect, useState } from 'react';
import { api } from './api';
import type { PublicContent } from './types';

/** Load the public Government content (departments, news, laws, offices). */
export function usePublicContent() {
  const [content, setContent] = useState<PublicContent | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    api<PublicContent>('/api/public/content')
      .then((data) => {
        if (active) setContent(data);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  return { content, error };
}
