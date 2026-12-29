import { useCallback, useEffect, useState } from 'react';
import {
  CAMPAIGN_MESSAGE_MAX,
  CAMPAIGN_STARTERS,
  COPY_DRAFT_MAX,
  TRANSLATION_LANGUAGES,
  campaignMessageSchema,
  campaignsResponseSchema,
  estimateResponseSchema,
  improveCopyResponseSchema,
  renderCampaign,
  translateResponseSchema,
  type Campaign,
  type CampaignScope,
  type CampaignSegment,
  type CampaignsResponse,
  type EstimateResponse,
  type ImproveCopyResponse,
  type Language,
  type TranslationLanguage,
} from '@phirse/shared';

import {
  cardClass,
  errorClass,
  headingClass,
  hintClass,
  inputClass,
  labelClass,
  pageTitleClass,
  primaryButtonClass,
  secondaryButtonClass,
  statusClass,
} from '../shared/ui';
import { errorText, ownerRequest, useOwner } from './api';

/**
 * The platform sends at most this many offer emails a day, across all cafes (the rest of the day's
 * sending is kept for owner mail). Anyone over today's limit gets the offer over the next few days.
 */
const DAILY_EMAIL_LIMIT = 80;

const peopleText = (count: number) => (count === 1 ? '1 person' : `${String(count)} people`);

/** The server answers `{ id }`; the list is read again for the rest. */
const createdSchema = {
  safeParse: (input: unknown) =>
    typeof (input as { id?: unknown } | null)?.id === 'string'
      ? { success: true as const, data: input }
      : { success: false as const },
};

const STATUS_TEXT: Record<Campaign['status'], string> = {
  PENDING_APPROVAL: 'Waiting for PhirSe to approve',
  QUEUED: 'Waiting to send',
  SENDING: 'Sending',
  COMPLETED: 'Finished',
  REJECTED: 'Not approved. Nothing was sent.',
};

const SCOPES: [CampaignScope, string][] = [
  ['CAFE_ONLY', 'My own players'],
  ['NETWORK_ALL', 'Everyone who agreed to PhirSe offers'],
];

const SEGMENTS: [CampaignSegment, string][] = [
  ['ALL', 'All my players'],
  ['WINNERS', 'Players who have won'],
  ['NON_WINNERS', 'Players who have not won yet'],
];

const LANGUAGES: [Language, string][] = [
  ['en', 'English'],
  ['hi', 'Hindi'],
  ['hinglish', 'Hinglish'],
];

function History({ campaigns }: { campaigns: Campaign[] }) {
  return (
    <section aria-label="Sent offers" className={cardClass}>
      <h2 className={headingClass}>Your offers</h2>
      {campaigns.length === 0 && <p className="mt-2 text-ink-muted">None yet.</p>}
      <ul className="mt-2 space-y-3">
        {campaigns.map(({ id, message, status, progress, recipientCount, createdAt }) => (
          <li className="border-t border-border pt-3" key={id}>
            <p className="text-ink">{message}</p>
            <p className="mt-1 text-sm text-ink-muted">
              {new Date(createdAt).toLocaleDateString('en-IN')}, {STATUS_TEXT[status]}, {peopleText(recipientCount)}
            </p>
            {status !== 'REJECTED' && (
              <p className="text-sm text-ink-muted">
                {progress.waiting} waiting, {progress.sent} sent, {progress.failed} failed, {progress.skipped} skipped.
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Offers() {
  const { cafe } = useOwner();
  const [list, setList] = useState<CampaignsResponse | null>(null);
  const [scope, setScope] = useState<CampaignScope>('CAFE_ONLY');
  const [segment, setSegment] = useState<CampaignSegment>('ALL');
  const [language, setLanguage] = useState<Language>(cafe.language);
  const [message, setMessage] = useState('');
  const [drafts, setDrafts] = useState<ImproveCopyResponse['drafts']>([]);
  const [translateTo, setTranslateTo] = useState<TranslationLanguage>('hi-IN');
  const [translation, setTranslation] = useState<{ text: string; to: TranslationLanguage } | null>(null);
  const [estimate, setEstimate] = useState<(EstimateResponse & { requestId: string }) | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    ownerRequest('/campaigns', {}, campaignsResponseSchema)
      .then(setList)
      .catch((failure: unknown) => { setError(errorText(failure)); });
  }, []);
  useEffect(load, [load]);

  function run<T>(work: Promise<T>, done: (value: T) => void) {
    setError('');
    setNotice('');
    setBusy(true);
    work
      .then(done)
      .catch((failure: unknown) => { setError(errorText(failure)); })
      .finally(() => { setBusy(false); });
  }

  // The same id until the target changes, so that a repeated tap or a retry cannot send twice.
  const check = () => {
    run(ownerRequest('/campaigns/estimate', { method: 'POST', body: { scope, segment } }, estimateResponseSchema), (next) => {
      setEstimate({ ...next, requestId: crypto.randomUUID() });
    });
  };

  const send = () => {
    if (estimate === null) return;
    if (!campaignMessageSchema.safeParse(message).success) {
      setError(`Write a message of 10 to ${String(CAMPAIGN_MESSAGE_MAX)} characters.`);
      return;
    }
    const body = { scope, segment, language, message, requestId: estimate.requestId };
    run(ownerRequest('/campaigns', { method: 'POST', body }, createdSchema), () => {
      setEstimate(null);
      setMessage('');
      setDrafts([]);
      setTranslation(null);
      setNotice(scope === 'NETWORK_ALL' ? 'Sent to PhirSe for approval.' : 'Your offer is on its way.');
      load();
    });
  };

  const improve = () => {
    const draft = message.trim();
    if (draft.length < 5 || draft.length > COPY_DRAFT_MAX) {
      setError(`Write a rough line of 5 to ${String(COPY_DRAFT_MAX)} characters first.`);
      return;
    }
    run(ownerRequest('/campaigns/improve-copy', { method: 'POST', body: { draft, language } }, improveCopyResponseSchema), (next) => {
      setDrafts(next.drafts);
    });
  };

  const translate = () => {
    const text = message.trim();
    if (text.length < 5) {
      setError('Write your message first.');
      return;
    }
    const to = translateTo;
    run(ownerRequest('/campaigns/translate', { method: 'POST', body: { text, to } }, translateResponseSchema), (next) => {
      setTranslation({ text: next.text, to });
    });
  };

  // The email's subject and stop line exist in English and Hindi only.
  const useTranslation = () => {
    if (translation === null) return;
    setMessage(translation.text);
    setLanguage(translation.to === 'hi-IN' ? 'hi' : 'en');
    setTranslation(null);
  };

  const select = <T extends string>(id: string, label: string, value: T, options: [T, string][], change: (next: T) => void) => (
    <div>
      <label className={labelClass} htmlFor={id}>{label}</label>
      <select
        className={inputClass}
        // Changing the target while its recipients are being checked would show one audience for another.
        disabled={busy}
        id={id}
        onChange={(event) => {
          change(event.target.value as T);
          setEstimate(null);
        }}
        value={value}
      >
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </div>
  );

  const preview = renderCampaign(language, cafe.name, message.replace(/\s+/g, ' ').trim(), '[stop link]');

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <h1 className={`xl:col-span-2 ${pageTitleClass}`}>Offers by email</h1>
      <section aria-label="New offer" className={cardClass}>
        <div className="flex flex-wrap gap-3">
          {select('scope', 'Send to', scope, SCOPES, (next) => {
            setScope(next);
            setSegment('ALL');
          })}
          {scope === 'CAFE_ONLY' && select('segment', 'Which players', segment, SEGMENTS, setSegment)}
          {select('language', 'Language', language, LANGUAGES, setLanguage)}
        </div>
        {scope === 'NETWORK_ALL' && (
          <p className={hintClass}>A network offer starts only after PhirSe approves it. Nothing is sent before then.</p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {CAMPAIGN_STARTERS[language].map((starter) => (
            <button className={secondaryButtonClass} key={starter.label} onClick={() => { setMessage(starter.text); }} type="button">
              {starter.label}
            </button>
          ))}
        </div>
        <label className={`mt-4 ${labelClass}`} htmlFor="message">Your message</label>
        <textarea
          className={inputClass}
          id="message"
          maxLength={CAMPAIGN_MESSAGE_MAX}
          onChange={(event) => { setMessage(event.target.value); }}
          rows={4}
          value={message}
        />
        {list?.canImproveCopy === true && (
          <button className={`mt-2 ${secondaryButtonClass}`} disabled={busy} onClick={improve} type="button">Improve copy</button>
        )}
        {drafts.map((draft) => (
          <div className="mt-2 rounded-sm border border-border p-3" key={draft.style}>
            <p className="text-sm font-semibold text-ink-muted">{draft.style}</p>
            <p className="text-ink">{draft.text}</p>
            <button className={`mt-2 ${secondaryButtonClass}`} onClick={() => { setMessage(draft.text); }} type="button">
              Use this
            </button>
          </div>
        ))}
        {list?.canImproveCopy === true && (
          <div className="mt-3">
            <label className={labelClass} htmlFor="translate-to">Translate into</label>
            <select
              className={inputClass}
              disabled={busy}
              id="translate-to"
              onChange={(event) => {
                setTranslateTo(event.target.value as TranslationLanguage);
                setTranslation(null);
              }}
              value={translateTo}
            >
              {Object.entries(TRANSLATION_LANGUAGES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
            <button className={`mt-2 ${secondaryButtonClass}`} disabled={busy} onClick={translate} type="button">Translate</button>
          </div>
        )}
        {translation !== null && (
          <div className="mt-2 rounded-sm border border-border p-3">
            <p className="text-sm font-semibold text-ink-muted">{TRANSLATION_LANGUAGES[translation.to]}. Read it before you send.</p>
            <p className="text-ink" lang={translation.to.slice(0, 2)}>{translation.text}</p>
            <button className={`mt-2 ${secondaryButtonClass}`} onClick={useTranslation} type="button">Use translation</button>
          </div>
        )}
        <p className={hintClass}>Customers get this email. The stop link is added at the end.</p>
        <div className="rounded-sm bg-leaf p-3 text-ink" lang={language === 'hi' ? 'hi' : undefined}>
          <p className="font-semibold">{preview.subject}</p>
          <p className="mt-2 whitespace-pre-line">{preview.text}</p>
        </div>
        <button className={`mt-4 ${secondaryButtonClass}`} disabled={busy} onClick={check} type="button">Check recipients</button>
        {estimate !== null && (
          <div className="mt-3">
            {estimate.recipientCount === 0 ? (
              <p className="text-ink">No one can get this offer right now.</p>
            ) : (
              <>
                <p className="text-ink">{peopleText(estimate.recipientCount)} can get this offer.</p>
                {scope === 'NETWORK_ALL' ? (
                  <p className="text-ink">Starts after PhirSe approves it.</p>
                ) : (
                  <>
                    <p className="text-ink">{String(estimate.sendNowCount)} go now.</p>
                    {estimate.waitingCount > 0 && (
                      <p className="text-ink">
                        {String(estimate.waitingCount)} follow over the next few days because PhirSe sends at most {DAILY_EMAIL_LIMIT}{' '}
                        offer emails a day.
                      </p>
                    )}
                  </>
                )}
                <p className={hintClass}>Each person gets at most one offer a week, and one from you in two weeks.</p>
                <button className={`mt-2 ${primaryButtonClass}`} disabled={busy} onClick={send} type="button">
                  {scope === 'NETWORK_ALL' ? 'Send to PhirSe for approval' : `Send to ${peopleText(estimate.recipientCount)}`}
                </button>
              </>
            )}
          </div>
        )}
        {error !== '' && <p className={errorClass} role="alert">{error}</p>}
        {notice !== '' && <p className={statusClass} role="status">{notice}</p>}
      </section>
      <div className="space-y-4">
        {list !== null && <History campaigns={list.campaigns} />}
        <button className={secondaryButtonClass} disabled={busy} onClick={load} type="button">Refresh</button>
      </div>
    </div>
  );
}
