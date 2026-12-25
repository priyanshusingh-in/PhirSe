import { useEffect, useState, type SubmitEvent } from 'react';
import { LANGUAGES, citiesResponseSchema, contrastRatio, ownerCafeSchema, textOnAccent, type CityOption } from '@phirse/shared';

import { cardClass, errorClass, hintClass, inputClass, labelClass, pageTitleClass, primaryButtonClass, statusClass } from '../shared/ui';
import { PLAYER_ORIGIN, errorText, ownerRequest, useOwner } from './api';
import { CafePhoto } from './CafePhoto';

const LANGUAGE_NAMES = { en: 'English', hi: 'हिन्दी', hinglish: 'Hinglish' };

export function CafeSettings() {
  const { cafe, setCafe } = useOwner();
  const [name, setName] = useState(cafe.name);
  const [accent, setAccent] = useState(cafe.accent);
  const [language, setLanguage] = useState(cafe.language);
  const [pin, setPin] = useState('');
  const [cities, setCities] = useState<CityOption[] | null>(null);
  const [cityId, setCityId] = useState(cafe.cityId ?? '');
  const [area, setArea] = useState(cafe.area ?? '');
  const [address, setAddress] = useState(cafe.address ?? '');
  const [listed, setListed] = useState(cafe.isListed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const textColour = textOnAccent(accent);

  useEffect(() => {
    ownerRequest('/cities', {}, citiesResponseSchema)
      .then((answer) => { setCities(answer.cities); })
      .catch((failure: unknown) => { setError(errorText(failure)); });
  }, []);

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSaved(false);
    const body = {
      name,
      accent,
      language,
      area,
      address,
      isListed: listed,
      // Left out until the list has loaded, so that a failed load cannot clear the city.
      ...(cities === null ? {} : { cityId: cityId === '' ? null : cityId }),
      ...(pin === '' ? {} : { staffPin: pin }),
    };
    ownerRequest('/tenant', { method: 'PATCH', body }, ownerCafeSchema)
      .then((next) => {
        setCafe(next);
        setPin('');
        setSaved(true);
      })
      .catch((failure: unknown) => { setError(errorText(failure)); })
      .finally(() => { setBusy(false); });
  }

  return (
    <div className="max-w-xl">
      <h1 className={pageTitleClass}>Your cafe</h1>
      {!cafe.emailVerified && (
        <p className="mt-2 text-danger" role="alert">Confirm your email to open the cafe to players. The link is in your inbox.</p>
      )}
      <p className={hintClass}>Player address: <span className="font-mono">{`${PLAYER_ORIGIN}/${cafe.slug}`}</span></p>
      <form className={`mt-4 ${cardClass}`} onSubmit={save}>
        <label className={labelClass} htmlFor="name">Cafe name</label>
        <input className={inputClass} id="name" maxLength={60} onChange={(event) => { setName(event.target.value); }} value={name} />
        <label className={`mt-4 ${labelClass}`} htmlFor="accent">Brand colour</label>
        <input className={inputClass} id="accent" onChange={(event) => { setAccent(event.target.value); }} type="color" value={accent} />
        <p className="mt-2 rounded-sm px-3 py-2 font-semibold" style={{ background: accent, color: textColour }}>
          {name} · contrast {contrastRatio(accent, textColour).toFixed(1)}:1
        </p>
        <label className={`mt-4 ${labelClass}`} htmlFor="language">Language</label>
        <select
          className={inputClass}
          id="language"
          onChange={(event) => { setLanguage(LANGUAGES.find((item) => item === event.target.value) ?? 'en'); }}
          value={language}
        >
          {LANGUAGES.map((item) => <option key={item} value={item}>{LANGUAGE_NAMES[item]}</option>)}
        </select>
        <label className={`mt-4 ${labelClass}`} htmlFor="pin">Staff PIN (4 digits)</label>
        <input
          autoComplete="off"
          className={inputClass}
          id="pin"
          inputMode="numeric"
          maxLength={4}
          onChange={(event) => { setPin(event.target.value); }}
          type="password"
          value={pin}
        />
        <p className={hintClass}>{cafe.hasStaffPin ? 'A PIN is set. Leave empty to keep it.' : 'Staff type it on the customer’s phone to redeem.'}</p>
        <fieldset className="mt-6 border-t border-border pt-4">
          <legend className="font-bold text-ink">Cafe directory</legend>
          <p className={hintClass}>
            Your cafe is listed on PhirSe once your email is confirmed and city and address are filled in. The card shows
            the reward of your first game.
          </p>
          <label className={`mt-4 ${labelClass}`} htmlFor="city">City</label>
          <select className={inputClass} id="city" onChange={(event) => { setCityId(event.target.value); }} value={cityId}>
            <option value="">Choose a city</option>
            {cities?.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
          </select>
          <label className={`mt-4 ${labelClass}`} htmlFor="area">Area</label>
          <input className={inputClass} id="area" maxLength={60} onChange={(event) => { setArea(event.target.value); }} value={area} />
          <label className={`mt-4 ${labelClass}`} htmlFor="address">Full address</label>
          <input className={inputClass} id="address" maxLength={200} onChange={(event) => { setAddress(event.target.value); }} value={address} />
          <label className="mt-4 flex min-h-11 items-center gap-2 font-semibold text-ink">
            <input checked={listed} className="h-5 w-5 accent-brand" onChange={(event) => { setListed(event.target.checked); }} type="checkbox" />
            List my cafe in the directory
          </label>
        </fieldset>
        <button className={`mt-4 ${primaryButtonClass}`} disabled={busy} type="submit">Save cafe</button>
        {error !== '' && <p className={errorClass} role="alert">{error}</p>}
        {saved && <p className={statusClass} role="status">Saved.</p>}
      </form>
      <CafePhoto />
    </div>
  );
}
