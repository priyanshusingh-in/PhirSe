import { Suspense, lazy, useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { useLocation } from 'react-router';
import {
  codeFromRedeemLink,
  counterTodaySchema,
  redeemCodeResponseSchema,
  voucherCodeSchema,
  type CounterToday,
} from '@phirse/shared';

import { cardClass, errorClass, inputClass, labelClass, pageTitleClass, primaryButtonClass, secondaryButtonClass } from '../shared/ui';
import { errorText, ownerRequest } from './api';

const Scanner = lazy(() => import('./Scanner'));

export function Redeem() {
  const hash = useLocation().hash;
  const [code, setCode] = useState(() => new URLSearchParams(hash.slice(1)).get('code') ?? '');
  const [today, setToday] = useState<CounterToday | null>(null);
  const [reward, setReward] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    ownerRequest('/vouchers/today', {}, counterTodaySchema).then(setToday).catch(() => undefined);
  }, []);

  const redeemCode = useCallback((value: string) => {
    setError('');
    setReward('');
    if (!voucherCodeSchema.safeParse(value).success) {
      setError('A code has 6 letters and digits.');
      return;
    }
    setBusy(true);
    ownerRequest('/vouchers/redeem-code', { method: 'POST', body: { code: value } }, redeemCodeResponseSchema)
      .then((answer) => {
        setReward(answer.rewardTitle);
        setToday(answer.today);
        setCode('');
      })
      .catch((failure: unknown) => { setError(errorText(failure)); })
      .finally(() => { setBusy(false); });
  }, []);

  // Scanning is the staff member's own action, so it redeems at once. A code that arrives in a link only fills the box:
  // opening a page must never spend a voucher.
  const onText = useCallback((text: string) => {
    setScanning(false);
    const found = codeFromRedeemLink(text, window.location.origin);
    if (found === null) {
      setCode('');
      setError('That is not a PhirSe voucher.');
      return;
    }
    setCode(found);
    redeemCode(found);
  }, [redeemCode]);
  const onUnavailable = useCallback(() => {
    setScanning(false);
    setError('The camera is not available. Type the code.');
  }, []);

  function redeem(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    redeemCode(code);
  }

  return (
    <div className="max-w-md">
      <h1 className={pageTitleClass}>Redeem a voucher</h1>
      {today !== null && (
        <p className="mt-2 text-ink-muted">Today: {today.won} won of {today.dailyLimit}, {today.redeemed} redeemed.</p>
      )}
      <form className={`mt-4 ${cardClass}`} onSubmit={redeem}>
        <label className={labelClass} htmlFor="code">Voucher code</label>
        <input
          autoCapitalize="characters"
          autoComplete="off"
          className={`${inputClass} font-mono text-2xl uppercase tracking-widest`}
          id="code"
          maxLength={6}
          onChange={(event) => { setCode(event.target.value.toUpperCase()); }}
          value={code}
        />
        <div className="mt-4 flex gap-2">
          <button className={primaryButtonClass} disabled={busy} type="submit">Redeem</button>
          <button className={secondaryButtonClass} onClick={() => { setScanning((now) => !now); }} type="button">
            {scanning ? 'Stop camera' : 'Scan QR'}
          </button>
        </div>
        {error !== '' && <p className={errorClass} role="alert">{error}</p>}
        {scanning && (
          <Suspense fallback={<p className="mt-4 text-ink-muted">Starting camera</p>}>
            <Scanner onText={onText} onUnavailable={onUnavailable} />
          </Suspense>
        )}
      </form>
      {reward !== '' && (
        <p className="mt-4 rounded-md bg-leaf p-4 text-xl font-bold text-brand" role="status">Hand over: {reward}</p>
      )}
    </div>
  );
}
