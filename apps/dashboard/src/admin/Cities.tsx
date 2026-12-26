import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { adminCitiesResponseSchema, type AdminCity } from '@phirse/shared';

import {
  cardClass,
  errorClass,
  inputClass,
  labelClass,
  pageTitleClass,
  primaryButtonClass,
  secondaryButtonClass,
  tagOffClass,
  tagOnClass,
} from '../shared/ui';
import { AdminApiError, type AdminRequestOptions } from './api';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

const textFor = (error: unknown): string =>
  error instanceof AdminApiError && error.code === 'CONFLICT' ? 'That city is already in the list.' : adminErrorText(error);

function CityRow({ city, save }: { city: AdminCity; save: (path: string, options: AdminRequestOptions) => Promise<boolean> }) {
  const [name, setName] = useState(city.name);
  const change = (body: unknown) => void save(`/cities/${city.id}`, { method: 'PATCH', body });

  return (
    <li className="flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1 basis-48">
        <label className="sr-only" htmlFor={city.id}>Name of {city.name}</label>
        <input className={inputClass} id={city.id} maxLength={60} onChange={(event) => { setName(event.target.value); }} value={name} />
      </div>
      <span className={city.isActive ? tagOnClass : tagOffClass}>{city.isActive ? 'On' : 'Off'}</span>
      <span className="text-sm text-ink-muted">{city.cafes} cafes</span>
      <button className={secondaryButtonClass} disabled={name.trim() === city.name} onClick={() => { change({ name }); }} type="button">
        Rename
      </button>
      <button className={secondaryButtonClass} onClick={() => { change({ isActive: !city.isActive }); }} type="button">
        {city.isActive ? 'Turn off' : 'Turn on'}
      </button>
    </li>
  );
}

/** The cities a cafe can choose from. The public directory filters by them. */
export function Cities() {
  const request = useAdminRequest();
  const [cities, setCities] = useState<AdminCity[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const save = useCallback(
    async (path: string, options: AdminRequestOptions): Promise<boolean> => {
      setError('');
      try {
        const answer = await request(path, options, adminCitiesResponseSchema);
        setCities(answer.cities);
        return true;
      } catch (failure) {
        setError(textFor(failure));
        return false;
      }
    },
    [request],
  );

  useEffect(() => {
    void save('/cities', {});
  }, [save]);

  function add(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // A refused name stays in the box, to be corrected.
    void save('/cities', { method: 'POST', body: { name } }).then((added) => { if (added) setName(''); });
  }

  return (
    <div className="max-w-2xl">
      <h1 className={pageTitleClass}>Cities</h1>
      <p className="mt-2 text-ink-muted">Cafes pick one of these. A city that is off cannot be picked; cafes that have it keep it.</p>
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      <form className={`mt-4 flex flex-wrap items-end gap-2 ${cardClass}`} onSubmit={add}>
        <div className="min-w-0 flex-1 basis-48">
          <label className={labelClass} htmlFor="new-city">New city</label>
          <input className={inputClass} id="new-city" maxLength={60} minLength={2} onChange={(event) => { setName(event.target.value); }} required value={name} />
        </div>
        <button className={primaryButtonClass} type="submit">Add city</button>
      </form>
      {cities !== null && cities.length > 0 && (
        <ul className={`mt-4 space-y-3 ${cardClass}`}>
          {cities.map((city) => <CityRow city={city} key={`${city.id}-${city.name}`} save={save} />)}
        </ul>
      )}
      {cities?.length === 0 && <p className="mt-4 text-ink-muted">No cities yet.</p>}
    </div>
  );
}
