// `/privacy` (spec 5.1): the notice, stop messages, account deletion and contact details. It works while the platform is closed.
import {
  PRIVACY_NOTICE,
  accountStatusSchema,
  okResponseSchema,
  privacyContactSchema,
  type AccountStatus,
  type ConsentLanguage,
  type PrivacyContact,
} from '@phirse/shared';
import { button, el, longDate, messageOf, show } from './dom';
import { googleSignIn, takeSignInFailed } from './google';
import { call } from './request';

// The Hindi here needs a Hindi-speaking reviewer, like the notice itself.
const TEXT = {
  en: {
    title: 'Privacy',
    other: 'हिन्दी',
    stopTitle: 'Stop offer messages',
    stopByLink: 'Use the stop link in any offer we send you.',
    stopButton: 'Stop all messages',
    stopped: 'Done. We will not send you offers.',
    loading: 'Loading',
    accountTitle: 'Your account',
    signedOutHelp: 'Sign in with Google to delete your account.',
    deleteTitle: 'Delete my account',
    deleteHelp:
      'Deleting starts a 30-day wait. During it you cannot play or get offers. If you sign in during the 30 days, we ask whether you want to restore your account. After 30 days we erase your email, your Google link and the browser and IP details in your consent record for good. Your scores, vouchers and the record of your choices stay, without those details.',
    deleteButton: 'Delete my account',
    confirmTitle: 'Are you sure?',
    confirmHelp: 'Your account goes into the 30-day wait now. You can restore it by signing in before then.',
    confirm: 'Yes, delete my account',
    cancel: 'Cancel',
    requested: 'Your account is set for deletion. You can restore it by signing in with Google within 30 days.',
    pending: (date: string) => `Your account will be deleted on ${date}. Restore it?`,
    restore: 'Restore my account',
    signOut: 'Sign out',
    officer: 'Grievance Officer',
    support: 'Write to us',
  },
  hi: {
    title: 'गोपनीयता',
    other: 'English',
    stopTitle: 'ऑफ़र संदेश बंद करें',
    stopByLink: 'हमारे भेजे किसी भी ऑफ़र में दिए बंद करने के लिंक का इस्तेमाल करें।',
    stopButton: 'सभी संदेश बंद करें',
    stopped: 'हो गया। अब हम आपको ऑफ़र नहीं भेजेंगे।',
    loading: 'लोड हो रहा है',
    accountTitle: 'आपका खाता',
    signedOutHelp: 'अपना खाता मिटाने के लिए Google से साइन इन करें।',
    deleteTitle: 'मेरा खाता मिटाएँ',
    deleteHelp:
      'मिटाने पर 30 दिन का इंतज़ार शुरू होता है। इस दौरान आप न खेल सकते हैं, न ऑफ़र पा सकते हैं। इन 30 दिनों में फिर से साइन इन करने पर हम पूछेंगे कि क्या आप खाता वापस चाहते हैं। 30 दिन बाद आपका ईमेल, Google से जुड़ी पहचान और सहमति रिकॉर्ड में ब्राउज़र व IP की जानकारी हमेशा के लिए हट जाती है। स्कोर, वाउचर और आपकी पसंद का रिकॉर्ड इन विवरणों के बिना रहते हैं।',
    deleteButton: 'मेरा खाता मिटाएँ',
    confirmTitle: 'क्या आप पक्का चाहते हैं?',
    confirmHelp: 'आपका खाता अभी 30 दिन के इंतज़ार में चला जाएगा। उससे पहले साइन इन करके आप इसे वापस ला सकते हैं।',
    confirm: 'हाँ, मेरा खाता मिटाएँ',
    cancel: 'रद्द करें',
    requested: 'आपका खाता मिटाने के लिए चिह्नित है। 30 दिन के अंदर Google से साइन इन करके आप इसे वापस ला सकते हैं।',
    pending: (date: string) => `आपका खाता ${date} को मिटा दिया जाएगा। क्या आप इसे वापस लाना चाहते हैं?`,
    restore: 'खाता वापस लाएँ',
    signOut: 'साइन आउट',
    officer: 'शिकायत अधिकारी',
    support: 'हमें लिखें',
  },
} as const;

/** What the account card shows. One state at a time. */
type View =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'active' }
  | { kind: 'confirm' }
  | { kind: 'pending'; deletionDate: string }
  | { kind: 'requested' };

function viewOf(status: AccountStatus): View {
  if (status.state === 'DELETION_PENDING') return { kind: 'pending', deletionDate: status.deletionDate };
  if (status.state === 'ACTIVE') return { kind: 'active' };
  return { kind: 'signed-out' };
}

export function openPrivacy(root: HTMLElement): void {
  let language: ConsentLanguage = 'en';
  // The token of an offer's stop link sits after `#`, so it stays out of server logs.
  const token = new URLSearchParams(location.hash.slice(1)).get('token');
  const failed = takeSignInFailed();
  let stopped = false;
  let view: View = { kind: 'loading' };
  let contact: PrivacyContact | null = null;
  // Each answer that arrives in the background fills only its own node, so a late answer never redraws the page (FE-014).
  const accountSlot = el('div');
  const contactSlot = el('div');

  /** Run one request; its failure is shown under the control that started it. */
  async function send(
    control: HTMLButtonElement,
    error: HTMLElement,
    path: string,
    body: unknown,
    done: () => void | Promise<void>,
  ): Promise<void> {
    error.textContent = '';
    control.disabled = true;
    try {
      await call(path, okResponseSchema, body);
    } catch (failure) {
      error.textContent = messageOf(failure);
      control.disabled = false;
      return;
    }
    await done();
    draw();
  }

  /** Read the account state. A failed read shows the sign-in, which works either way. */
  async function refreshView(): Promise<void> {
    try {
      view = viewOf(await call('/v1/auth/session', accountStatusSchema));
    } catch {
      view = { kind: 'signed-out' };
    }
    fillAccount();
  }

  function stopCard(): HTMLElement {
    const text = TEXT[language];
    const title = el('h2', { textContent: text.stopTitle });
    if (token === null) return el('section', { className: 'card' }, title, el('p', { textContent: text.stopByLink }));
    if (stopped) return el('section', { className: 'card' }, title, el('p', { role: 'status', textContent: text.stopped }));
    const error = el('p', { className: 'error', role: 'alert' });
    const stop = button(text.stopButton, () => {
      void send(stop, error, '/v1/privacy/opt-out', { token }, () => {
        stopped = true;
      });
    });
    return el('section', { className: 'card' }, title, stop, error);
  }

  function accountCard(): HTMLElement {
    const text = TEXT[language];
    const locale = language === 'hi' ? 'hi-IN' : 'en-IN';
    const current = view;
    const error = el('p', { className: 'error', role: 'alert' });
    switch (current.kind) {
      case 'loading':
        return el('section', { className: 'card' }, el('p', { className: 'loading', textContent: text.loading }));
      case 'signed-out':
        return el(
          'section',
          { className: 'card' },
          el('h2', { textContent: text.accountTitle }),
          el('p', { textContent: text.signedOutHelp }),
          googleSignIn(language, failed),
        );
      case 'active': {
        const remove = button(text.deleteButton, () => {
          view = { kind: 'confirm' };
          fillAccount();
        });
        return el('section', { className: 'card' }, el('h2', { textContent: text.deleteTitle }), el('p', { textContent: text.deleteHelp }), remove);
      }
      case 'confirm': {
        const confirm = button(
          text.confirm,
          () => {
            void send(confirm, error, '/v1/privacy/delete', {}, () => {
              view = { kind: 'requested' };
            });
          },
          'button-primary button-danger',
        );
        const cancel = button(
          text.cancel,
          () => {
            view = { kind: 'active' };
            fillAccount();
          },
          'button-link',
        );
        return el('section', { className: 'card' }, el('h2', { textContent: text.confirmTitle }), el('p', { textContent: text.confirmHelp }), error, el('div', { className: 'actions' }, confirm, cancel));
      }
      case 'pending': {
        const restore = button(text.restore, () => {
          void send(restore, error, '/v1/privacy/restore', {}, refreshView);
        });
        const leave = button(
          text.signOut,
          () => {
            void send(leave, error, '/v1/auth/logout', {}, () => {
              view = { kind: 'signed-out' };
            });
          },
          'button-link',
        );
        return el(
          'section',
          { className: 'card' },
          el('h2', { textContent: text.accountTitle }),
          el('p', { textContent: text.pending(longDate(current.deletionDate, locale)) }),
          error,
          el('div', { className: 'actions' }, restore, leave),
        );
      }
      case 'requested':
        return el('section', { className: 'card' }, el('h2', { textContent: text.deleteTitle }), el('p', { role: 'status', textContent: text.requested }));
    }
  }

  function fillAccount(): void {
    accountSlot.replaceChildren(accountCard());
  }

  function fillContact(): void {
    contactSlot.replaceChildren();
    if (!contact) return;
    const text = TEXT[language];
    const officer = contact.grievanceOfficer;
    const email = officer?.email ?? contact.supportEmail;
    if (email === '') return;
    contactSlot.append(
      el(
        'section',
        { className: 'card' },
        el('h2', { textContent: officer ? text.officer : text.support }),
        officer ? el('p', { textContent: officer.name }) : null,
        el('p', {}, el('a', { href: `mailto:${email}`, textContent: email })),
      ),
    );
  }

  function draw(): void {
    const text = TEXT[language];
    const toggle = button(text.other, () => {
      language = language === 'en' ? 'hi' : 'en';
      draw();
    }, 'button-link');
    fillAccount();
    fillContact();
    show(
      root,
      'privacy',
      null,
      el('h1', { textContent: text.title }),
      toggle,
      // The two things a person came here to do come before the long notice.
      stopCard(),
      accountSlot,
      ...PRIVACY_NOTICE[language].map(({ heading, body }) =>
        el('section', {}, el('h2', { textContent: heading }), el('p', { textContent: body })),
      ),
      contactSlot,
    );
    document.documentElement.lang = language;
  }

  draw();
  void refreshView();
  void call('/v1/privacy/contact', privacyContactSchema).then(
    (answer) => {
      contact = answer;
      fillContact();
    },
    // The notice and both rights work without the contact.
    () => undefined,
  );
}
