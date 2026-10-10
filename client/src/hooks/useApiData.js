import { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../api';

// Loads data once on mount and tracks { data, loading, error }.
// load: () => Promise<data>. Results that arrive after unmount are ignored.
export default function useApiData(load, errorFallback = 'Could not load this information.') {
  const loadRef = useRef(load);
  const [state, setState] = useState({ data: null, loading: true, error: '' });

  useEffect(() => {
    let active = true;
    loadRef.current()
      .then((data) => active && setState({ data, loading: false, error: '' }))
      .catch((err) => active && setState({ data: null, loading: false, error: getErrorMessage(err, errorFallback) }));
    return () => { active = false; };
  }, [errorFallback]);

  return state;
}
