import { useEffect, useState, type SubmitEvent } from 'react';
import { DIFFICULTIES, MAX_PLAYS_PER_PLAYER, MAX_VOUCHER_VALID_DAYS, ownerGameSchema, ownerGamesResponseSchema, textOnAccent, type OwnerGame } from '@phirse/shared';

import { cardClass, errorClass, inputClass, labelClass, headingClass, pageTitleClass, primaryButtonClass, statusClass } from '../shared/ui';
import { errorText, ownerRequest, useOwner } from './api';

const LEVEL_NAMES = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

/** One game's reward and limits, with a preview of the card the customer sees. */
function GameForm({ game }: { game: OwnerGame }) {
  const { cafe } = useOwner();
  const [on, setOn] = useState(game.isEnabled);
  const [reward, setReward] = useState(game.rewardTitle);
  const [consolation, setConsolation] = useState(game.consolationText ?? '');
  const [daily, setDaily] = useState(String(game.dailyRedemptionLimit));
  const [wins, setWins] = useState(String(game.maxWinsPerPlayerPerDay));
  const [plays, setPlays] = useState(String(game.maxPlaysPerPlayerPerDay));
  const [days, setDays] = useState(String(game.voucherValidDays));
  const [difficulty, setDifficulty] = useState(DIFFICULTIES.find((item) => item === game.config.difficulty) ?? 'normal');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const id = (name: string) => `${game.id}-${name}`;

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSaved(false);
    const body = {
      isEnabled: on,
      ...(reward.trim() === '' ? {} : { rewardTitle: reward }),
      consolationText: consolation.trim() === '' ? null : consolation,
      dailyRedemptionLimit: Number(daily),
      maxWinsPerPlayerPerDay: Number(wins),
      maxPlaysPerPlayerPerDay: Number(plays),
      voucherValidDays: Number(days),
      config: { difficulty },
    };
    ownerRequest(`/games/${game.id}`, { method: 'PATCH', body }, ownerGameSchema)
      .then(() => { setSaved(true); })
      .catch((failure: unknown) => { setError(errorText(failure)); })
      .finally(() => { setBusy(false); });
  }

  const text = (name: string, label: string, value: string, set: (next: string) => void, type = 'text') => (
    <>
      <label className={`mt-4 ${labelClass}`} htmlFor={id(name)}>{label}</label>
      <input className={inputClass} id={id(name)} onChange={(event) => { set(event.target.value); }} type={type} value={value} />
    </>
  );

  const hint = (words: string) => <p className="mt-1 text-sm text-ink-muted">{words}</p>;

  return (
    <section aria-label={game.name} className={`mt-4 flex flex-wrap items-start gap-6 ${cardClass}`}>
      <form className="min-w-0 flex-1 basis-72" onSubmit={save}>
        <h2 className={headingClass}>{game.name}</h2>
        {text('reward', 'Reward', reward, setReward)}
        {hint('What a winner gets, as a voucher used once at your counter.')}
        {text('consolation', 'Message for players who do not win (optional)', consolation, setConsolation)}
        {hint('Shown after a round that does not win, as coming from your cafe. A message only: no voucher and no code.')}
        {text('daily', 'Rewards per day', daily, setDaily, 'number')}
        {hint('After this many winners, players are told to come back tomorrow.')}
        {text('plays', `Tries per customer per day (1 to ${String(MAX_PLAYS_PER_PLAYER)})`, plays, setPlays, 'number')}
        {hint('Every round started counts as one try.')}
        {text('wins', 'Wins per customer per day', wins, setWins, 'number')}
        {hint('After this many wins, a customer cannot play again today.')}
        {text('days', `Days a voucher stays valid (1 to ${String(MAX_VOUCHER_VALID_DAYS)})`, days, setDays, 'number')}
        {hint('1 means only the day it is won.')}
        <label className={`mt-4 ${labelClass}`} htmlFor={id('difficulty')}>Difficulty</label>
        <select
          className={inputClass}
          id={id('difficulty')}
          onChange={(event) => { setDifficulty(DIFFICULTIES.find((item) => item === event.target.value) ?? 'normal'); }}
          value={difficulty}
        >
          {DIFFICULTIES.map((item) => <option key={item} value={item}>{LEVEL_NAMES[item]}</option>)}
        </select>
        <label className="mt-4 flex min-h-11 items-center gap-2 font-semibold text-ink">
          <input checked={on} className="h-5 w-5 accent-brand" onChange={(event) => { setOn(event.target.checked); }} type="checkbox" />
          Offer this game
        </label>
        <button className={`mt-4 ${primaryButtonClass}`} disabled={busy} type="submit">Save game</button>
        {error !== '' && <p className={errorClass} role="alert">{error}</p>}
        {saved && <p className={statusClass} role="status">Saved.</p>}
      </form>
      <figure aria-label="Phone preview" className="w-64 overflow-hidden rounded-md border border-border bg-canvas">
        <p className="px-3 py-2 font-bold" style={{ background: cafe.accent, color: textOnAccent(cafe.accent) }}>{cafe.name}</p>
        <div className="m-3 rounded-md border border-border bg-surface p-3">
          <p className="font-bold text-ink">{game.name}</p>
          <p className="text-sm text-ink-muted">{game.description}</p>
          <p className="mt-2 text-sm text-ink">Win: {reward === '' ? 'your reward' : reward}</p>
        </div>
      </figure>
    </section>
  );
}

export function CafeGames() {
  const [games, setGames] = useState<OwnerGame[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    ownerRequest('/games', {}, ownerGamesResponseSchema)
      .then((answer) => { setGames(answer.games); })
      .catch((failure: unknown) => { setError(errorText(failure)); });
  }, []);

  return (
    <div>
      <h1 className={pageTitleClass}>Games</h1>
      <p className="mt-2 max-w-xl text-ink-muted">Customers play free. You choose how many tries each gets a day, and a win gives them a voucher for your reward.</p>
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      {games === null && error === '' && <p className={statusClass}>Loading</p>}
      {games?.length === 0 && <p className={statusClass}>No games are available yet.</p>}
      {games?.map((game) => <GameForm game={game} key={game.id} />)}
    </div>
  );
}
