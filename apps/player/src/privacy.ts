// `/privacy` (spec 5.1): the notice, stop messages, delete my data. It asks nothing about the launch gate.
import {
  PRIVACY_NOTICE,
  okResponseSchema,
  otpCodeSchema,
  phoneSchema,
  privacyContactSchema,
  type ConsentLanguage,
  type PrivacyContact,
} from '@phirse/shared';
import { button, el, messageOf, show } from './dom';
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
    deleteTitle: 'Delete my data',
    deleteHelp: 'We send a code to your number on WhatsApp to check that it is yours. Deleting cannot be undone.',
    phone: 'Mobile number (+91)',
    badPhone: 'Enter your 10-digit mobile number.',
    send: 'Send code',
    code: 'Code',
    badCode: 'Enter the 4-digit code.',
    confirm: 'Delete my data',
    another: 'Use another number',
    deleted: 'Your data is deleted.',
    officer: 'Grievance Officer',
    support: 'Write to us',
  },
  hi: {
    title: 'निजता',
    other: 'English',
    stopTitle: 'ऑफ़र संदेश बंद करें',
    stopByLink: 'हमारे भेजे किसी भी ऑफ़र में दिए बंद करने वाले लिंक का उपयोग करें।',
    stopButton: 'सभी संदेश बंद करें',
    stopped: 'हो गया। अब हम आपको ऑफ़र नहीं भेजेंगे।',
    deleteTitle: 'मेरा डेटा मिटाएँ',
    deleteHelp: 'नंबर आपका ही है, यह जाँचने के लिए हम WhatsApp पर कोड भेजते हैं। मिटाने के बाद वापस नहीं लाया जा सकता।',
    phone: 'मोबाइल नंबर (+91)',
    badPhone: 'अपना 10 अंकों का मोबाइल नंबर लिखें।',
    send: 'कोड भेजें',
    code: 'कोड',
    badCode: '4 अंकों का कोड लिखें।',
    confirm: 'मेरा डेटा मिटाएँ',
    another: 'दूसरा नंबर लिखें',
    deleted: 'आपका डेटा मिटा दिया गया है।',
    officer: 'शिकायत अधिकारी',
    support: 'हमें लिखें',
  },
} as const;

export function openPrivacy(root: HTMLElement): void {
  let language: ConsentLanguage = 'en';
  // The token of an offer's stop link sits after `#`, so it stays out of server logs.
  const token = new URLSearchParams(location.hash.slice(1)).get('token');
  let stopped = false;
  let phone = '';
  // What is in the box now, so that a redraw (language, stop button) does not empty it.
  let typed = '';
  let step: 'phone' | 'code' | 'deleted' = 'phone';
  let contact: PrivacyContact | null = null;
  // Filled on its own: a late answer must not redraw the page under someone who is typing.
  const contactSlot = el('div');

  /** Run one request; its failure is shown under the control that started it. */
  async function send(control: HTMLButtonElement, error: HTMLElement, path: string, body: unknown, done: () => void) {
    error.textContent = '';
    control.disabled = true;
    try {
      await call(path, okResponseSchema, body);
    } catch (failure) {
      error.textContent = messageOf(failure);
      control.disabled = false;
      return;
    }
    done();
    draw();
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

  function deleteCard(): HTMLElement {
    const text = TEXT[language];
    const title = el('h2', { textContent: text.deleteTitle });
    if (step === 'deleted') return el('section', { className: 'card' }, title, el('p', { role: 'status', textContent: text.deleted }));

    const entering = step === 'phone';
    const input = el('input', {
      id: 'erase-input',
      inputMode: 'numeric',
      maxLength: entering ? 10 : 4,
      autocomplete: entering ? 'tel-national' : 'one-time-code',
      value: typed,
      oninput: () => {
        typed = input.value;
      },
    });
    const error = el('p', { className: 'error', role: 'alert' });
    const submit = el('button', { type: 'submit', className: 'button-primary', textContent: entering ? text.send : text.confirm });
    const form = el(
      'form',
      {
        noValidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          const value = input.value.trim();
          if (!(entering ? phoneSchema : otpCodeSchema).safeParse(value).success) {
            error.textContent = entering ? text.badPhone : text.badCode;
            return;
          }
          if (entering) {
            // Only the mock check exists so far; the Turnstile widget comes with the live adapter.
            const body = { phone: value, turnstileToken: 'mock' };
            void send(submit, error, '/v1/privacy/erase/request', body, () => {
              phone = value;
              typed = '';
              step = 'code';
            });
            return;
          }
          void send(submit, error, '/v1/privacy/erase/confirm', { phone, code: value }, () => {
            step = 'deleted';
          });
        },
      },
      el('label', { htmlFor: 'erase-input', textContent: entering ? text.phone : `${text.code} (+91 ${phone})` }),
      input,
      error,
      submit,
    );
    const back = entering
      ? null
      : button(text.another, () => {
          step = 'phone';
          typed = phone;
          draw();
        }, 'button-link');
    return el('section', { className: 'card' }, title, el('p', { textContent: text.deleteHelp }), form, back);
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
    document.documentElement.lang = language;
    const toggle = button(text.other, () => {
      language = language === 'en' ? 'hi' : 'en';
      draw();
    }, 'button-link');
    fillContact();
    show(
      root,
      'privacy',
      null,
      el('h1', { textContent: text.title }),
      toggle,
      ...PRIVACY_NOTICE[language].map(({ heading, body }) =>
        el('section', {}, el('h2', { textContent: heading }), el('p', { textContent: body })),
      ),
      stopCard(),
      deleteCard(),
      contactSlot,
    );
  }

  draw();
  void call('/v1/privacy/contact', privacyContactSchema).then(
    (answer) => {
      contact = answer;
      fillContact();
    },
    // The notice and both rights work without the contact.
    () => undefined,
  );
}
