import { useState, type SubmitEvent } from 'react';
import { LANGUAGES, contrastRatio, ownerCafeSchema, textOnAccent } from '@phirse/shared';

import { cardClass, errorClass, hintClass, inputClass, labelClass, pageTitleClass, primaryButtonClass, statusClass } from '../shared/ui';
import { errorText, ownerRequest, useOwner } from './api';

const LANGUAGE_NAMES = { en: 'English', hi: 'हिन्दी', hinglish: 'Hinglish' };
const PLAYER_ORIGIN = import.meta.env.VITE_PLAYER_ORIGIN ?? 'https://play.phirse.in';

export function CafeSettings() {
  const { cafe, setCafe } = useOwner();
  const [name, setName] = useState(cafe.name);
  const [accent, setAccent] = useState(cafe.accent);
  const [language, setLanguage] = useState(cafe.language);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const textColour = textOnAccent(accent);

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSaved(false);
    const body = { name, accent, language, ...(pin === '' ? {} : { staffPin: pin }) };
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
        <button className={`mt-4 ${primaryButtonClass}`} disabled={busy} type="submit">Save cafe</button>
        {error !== '' && <p className={errorClass} role="alert">{error}</p>}
        {saved && <p className={statusClass} role="status">Saved.</p>}
      </form>
    </div>
  );
}
