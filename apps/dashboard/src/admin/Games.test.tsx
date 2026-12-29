import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';

const ADMIN = { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' };

const UNREACHABLE = 'Could not reach PhirSe. Check your connection and try again.';
const CHECK_FIELDS = 'Check the fields and try again.';
const BAD_CONFIG = 'The configuration must be a JSON object.';
const WRONG = 'Something went wrong. Try again.';
const SESSION_ENDED = 'Your session ended. Sign in again.';
const HOSTILE = '<img src=x onerror=alert(1)>';

interface GameRecord {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  defaultConfig: Record<string, unknown>;
  version: number;
  createdAt: string;
}

function game(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    id: 'perfect-pour',
    name: 'Perfect Pour',
    description: '',
    isActive: true,
    defaultConfig: {},
    version: 1,
    createdAt: '2026-12-13T00:00:00.000Z',
    ...overrides,
  };
}

const CHAI = game({ id: 'chai-catch', name: 'Chai Catch', isActive: false });
const MASALA = game({ id: 'masala-mix', name: 'Masala Mix', defaultConfig: { speed: 2 }, version: 2 });

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const apiError = (code: string, status: number): Response => json({ code, message: 'SERVER MESSAGE MUST NOT SHOW' }, status);
const badGateway = (): Response =>
  new Response('<html><body>bad gateway</body></html>', { status: 502, headers: { 'content-type': 'text/html' } });

function deferred() {
  let resolve: (value: Response) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<Response>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

interface Behaviour {
  games?: GameRecord[];
  /** Answer the n-th list read (from 1); `undefined` answers with the stored games. */
  list?: (n: number) => Response | Promise<Response> | undefined;
  patch?: (id: string, body: Record<string, unknown>) => Response | Promise<Response>;
  post?: (body: Record<string, unknown>) => Response | Promise<Response>;
}

const urlOf = (input: string | URL | Request): string => (input instanceof Request ? input.url : input.toString());

/** Requests nothing in the stub answers. Checked after every test. */
const unexpected: string[] = [];

/** A stand-in for the API that keeps its own list, like the real one. */
function stubApi({ games = [game()], list, patch, post }: Behaviour = {}) {
  const store = games.map((item) => ({ ...item }));
  let lists = 0;
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};

    if (url === '/v1/admin/auth/me' && method === 'GET') return Promise.resolve(json({ admin: ADMIN }));
    if (url === '/v1/admin/games' && method === 'GET') {
      lists += 1;
      return Promise.resolve(list?.(lists) ?? json({ games: store }));
    }
    if (url === '/v1/admin/games' && method === 'POST') {
      if (post) return Promise.resolve(post(body));
      const created = game({ ...(body as Partial<GameRecord>), isActive: false });
      store.push(created);
      return Promise.resolve(json(created, 201));
    }
    const id = /^\/v1\/admin\/games\/([^/]+)$/.exec(url)?.[1];
    const index = store.findIndex((item) => item.id === id);
    const current = store[index];
    if (id !== undefined && method === 'PATCH') {
      if (patch) return Promise.resolve(patch(id, body));
      if (current === undefined) return Promise.resolve(apiError('NOT_FOUND', 404));
      const next = { ...current, ...(body as Partial<GameRecord>) };
      if (JSON.stringify(next.defaultConfig) !== JSON.stringify(current.defaultConfig)) next.version += 1;
      store[index] = next;
      return Promise.resolve(json(next));
    }
    unexpected.push(`${method} ${url}`);
    return Promise.reject(new Error(`unexpected request: ${method} ${url}`));
  });
  return fetchMock;
}

type FetchMock = ReturnType<typeof stubApi>;

/** The bodies of the game requests sent with this method, oldest first. */
function sent(fetchMock: FetchMock, method: 'GET' | 'PATCH' | 'POST'): unknown[] {
  return fetchMock.mock.calls
    .filter(([input, init]) => urlOf(input).startsWith('/v1/admin/games') && (init?.method ?? 'GET') === method)
    .map(([, init]) => (typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null));
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/games']}>
      <App />
    </MemoryRouter>,
  );
}

async function ready(behaviour: Behaviour = {}) {
  const fetchMock = stubApi(behaviour);
  renderPage();
  await screen.findByRole('heading', { name: 'Register a game' });
  return fetchMock;
}

/** Let every answer that is already on its way arrive. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

function sectionOf(headingId: string): HTMLElement {
  const section = document.querySelector<HTMLElement>(`section[aria-labelledby="${headingId}"]`);
  if (section === null) throw new Error(`no section ${headingId}`);
  return section;
}

/** The controls of one game panel, found by id so a rename does not lose the panel. */
function panel(id: string) {
  const inside = within(sectionOf(`game-${id}-heading`));
  return {
    ...inside,
    name: () => inside.getByLabelText<HTMLInputElement>('Name'),
    description: () => inside.getByLabelText<HTMLTextAreaElement>('Description'),
    config: () => inside.getByLabelText<HTMLTextAreaElement>('Default configuration (JSON)'),
    onSwitch: () => inside.getByRole<HTMLInputElement>('checkbox', { name: 'Turn this game on' }),
    save: () => inside.getByRole<HTMLButtonElement>('button', { name: /^(Save changes|Saving)$/ }),
  };
}

function registerForm() {
  const inside = within(sectionOf('register-heading'));
  return {
    ...inside,
    id: () => inside.getByLabelText<HTMLInputElement>('Id'),
    name: () => inside.getByLabelText<HTMLInputElement>('Name'),
    description: () => inside.getByLabelText<HTMLTextAreaElement>('Description'),
    config: () => inside.getByLabelText<HTMLTextAreaElement>('Default configuration (JSON, optional)'),
    button: () => inside.getByRole<HTMLButtonElement>('button', { name: /^(Register game|Registering)$/ }),
  };
}

const type = (control: HTMLElement, value: string) => {
  fireEvent.change(control, { target: { value } });
};

const gameHeadings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

/** The alert is under the control that caused it, and the control points at it. */
function expectProblem(control: HTMLElement, text: string) {
  const alert = screen.getByRole('alert');
  expect(alert.textContent).toBe(text);
  expect(control.getAttribute('aria-describedby')?.split(' ')).toContain(alert.id);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  expect(unexpected.splice(0)).toEqual([]);
});

describe('loading the catalog', () => {
  it('shows the heading and Loading, then reads the list exactly once', async () => {
    const answer = deferred();
    // A fresh copy for every read, so a page that asks twice gets two good answers.
    const fetchMock = stubApi({ list: () => answer.promise.then((response) => response.clone()) });
    renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: 'Game catalog' })).toBeTruthy();
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(document.querySelector('[data-screen="loading"]')).not.toBeNull();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    // The request is sent from an effect, which can run after the heading is already on the page.
    await settle();
    expect(sent(fetchMock, 'GET')).toHaveLength(1);

    answer.resolve(json({ games: [game()] }));
    await screen.findByRole('heading', { name: 'Register a game' });
    await settle();
    expect(sent(fetchMock, 'GET')).toHaveLength(1);
  });

  it.each([
    ['a version below 1', { games: [game({ version: 0 })] }],
    ['a missing field', { games: [{ ...game(), name: undefined }] }],
    ['an id that breaks the id rule', { games: [game({ id: 'Bad_Id' })] }],
    ['an unknown shape', { items: [] }],
  ])('shows the load failure, not half a page, for %s', async (_case, body) => {
    stubApi({ list: () => json(body) });
    renderPage();

    expect(await screen.findByText(UNREACHABLE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
  });

  it.each([
    ['a 500', () => json({ error: 'x' }, 500)],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('offers Try again after %s', async (_case, failure) => {
    const second = deferred();
    const fetchMock = stubApi({ list: (n) => (n === 1 ? failure() : second.promise) });
    renderPage();

    const retry = await screen.findByRole<HTMLButtonElement>('button', { name: 'Try again' });
    expect(screen.getByText(UNREACHABLE)).toBeTruthy();
    fireEvent.click(retry);
    expect(retry.disabled).toBe(true);
    expect(retry.textContent).toBe('Trying again');

    second.resolve(json({ games: [game()] }));
    expect(await screen.findByRole('heading', { name: 'Perfect Pour' })).toBeTruthy();
    expect(sent(fetchMock, 'GET')).toHaveLength(2);
  });

  it('goes to sign-in when the first read says the session ended', async () => {
    stubApi({ list: () => apiError('UNAUTHENTICATED', 401) });
    renderPage();

    expect(await screen.findByText(SESSION_ENDED)).toBeTruthy();
  });
});

describe('the list', () => {
  it('shows the seeded game with its fields filled, nothing to save, and the register panel', async () => {
    await ready();

    const perfect = panel('perfect-pour');
    expect(perfect.getByRole('heading', { level: 2, name: 'Perfect Pour' })).toBeTruthy();
    expect(perfect.getByText('perfect-pour')).toBeTruthy();
    expect(perfect.getByText('On')).toBeTruthy();
    expect(perfect.getByText('Version 1')).toBeTruthy();
    expect(perfect.name().value).toBe('Perfect Pour');
    expect(perfect.description().value).toBe('');
    expect(perfect.config().value).toBe('{}');
    expect(perfect.onSwitch().checked).toBe(true);
    expect(perfect.save().disabled).toBe(true);
    expect(registerForm().button().disabled).toBe(true);
  });

  it('keeps the order received, each game with its own tag and version', async () => {
    await ready({ games: [game(), CHAI, MASALA] });

    expect(gameHeadings()).toEqual(['Perfect Pour', 'Chai Catch', 'Masala Mix', 'Register a game']);
    expect(panel('chai-catch').getByText('Off')).toBeTruthy();
    expect(panel('chai-catch').getByText('Version 1')).toBeTruthy();
    expect(panel('masala-mix').getByText('On')).toBeTruthy();
    expect(panel('masala-mix').getByText('Version 2')).toBeTruthy();
    expect(panel('masala-mix').config().value).toBe('{\n  "speed": 2\n}');
  });

  it('still offers the register panel when there is no game', async () => {
    await ready({ games: [] });

    expect(gameHeadings()).toEqual(['Register a game']);
  });

  it('gives every field a label and an id of its own', async () => {
    await ready({ games: [game(), CHAI] });

    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    const controls = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
    expect(controls).toHaveLength(12);
    for (const control of controls) expect(control.labels?.length, control.id).toBe(1);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
  });

  it('flips the switch when the words beside it are clicked', async () => {
    await ready();

    fireEvent.click(panel('perfect-pour').getByText('Turn this game on'));
    expect(panel('perfect-pour').onSwitch().checked).toBe(false);
  });

  it('shows markup in a name, description or configuration as plain text', async () => {
    await ready({ games: [game({ name: HOSTILE, description: HOSTILE, defaultConfig: { note: '<b>x</b>' } })] });

    const perfect = panel('perfect-pour');
    expect(perfect.getByRole('heading', { level: 2 }).textContent).toBe(HOSTILE);
    expect(perfect.name().value).toBe(HOSTILE);
    expect(perfect.description().value).toBe(HOSTILE);
    expect(perfect.config().value).toContain('<b>x</b>');
    expect(document.querySelector('img[src="x"], b')).toBeNull();
  });
});

describe('saving a game', () => {
  it.each([
    ['the trimmed name', {}, (p: ReturnType<typeof panel>) => { type(p.name(), '  Renamed  '); }, { name: 'Renamed' }],
    ['the description', {}, (p: ReturnType<typeof panel>) => { type(p.description(), 'Pour it'); }, { description: 'Pour it' }],
    ['a cleared description', { description: 'Old' }, (p: ReturnType<typeof panel>) => { type(p.description(), ''); }, { description: '' }],
    ['the configuration', {}, (p: ReturnType<typeof panel>) => { type(p.config(), '{"speed": 2}'); }, { defaultConfig: { speed: 2 } }],
  ])('sends only %s, with no dialog', async (_case, saved, change, body) => {
    const fetchMock = await ready({ games: [game(saved)] });

    change(panel('perfect-pour'));
    fireEvent.click(panel('perfect-pour').save());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent(fetchMock, 'PATCH')).toStrictEqual([body]);
    expect(await panel('perfect-pour').findByText('Saved.')).toBeTruthy();
  });

  it('locks the panel and ignores a second click while the save runs', async () => {
    const answer = deferred();
    const fetchMock = await ready({ patch: () => answer.promise });
    const perfect = panel('perfect-pour');

    type(perfect.name(), 'Renamed');
    fireEvent.click(perfect.save());

    expect(perfect.save().textContent).toBe('Saving');
    expect(perfect.save().disabled).toBe(true);
    expect(perfect.name().disabled).toBe(true);
    expect(perfect.description().disabled).toBe(true);
    expect(perfect.config().disabled).toBe(true);
    expect(perfect.onSwitch().disabled).toBe(true);
    fireEvent.click(perfect.save());
    expect(sent(fetchMock, 'PATCH')).toHaveLength(1);

    answer.resolve(json(game({ name: 'Renamed' })));
    expect(await perfect.findByText('Saved.')).toBeTruthy();
  });

  it('then shows what the server answered, says Saved. and reads the list again', async () => {
    const server = game({ name: 'Server name', defaultConfig: { speed: 2 }, version: 2, isActive: false });
    const fetchMock = await ready({ patch: () => json(server), list: (n) => (n === 1 ? undefined : json({ games: [server] })) });

    type(panel('perfect-pour').name(), 'Renamed');
    fireEvent.click(panel('perfect-pour').save());

    const perfect = panel('perfect-pour');
    const status = await perfect.findByRole('status');
    expect(status.textContent).toBe('Saved.');
    expect(perfect.getByRole('heading', { level: 2 }).textContent).toBe('Server name');
    expect(perfect.getByText('Version 2')).toBeTruthy();
    expect(perfect.getByText('Off')).toBeTruthy();
    expect(perfect.name().value).toBe('Server name');
    expect(perfect.config().value).toBe('{\n  "speed": 2\n}');
    expect(perfect.onSwitch().checked).toBe(false);
    expect(perfect.save().disabled).toBe(true);
    await settle();
    expect(sent(fetchMock, 'GET')).toHaveLength(2);
  });

  it('raises the version shown only when the server raised it', async () => {
    await ready();
    const perfect = panel('perfect-pour');

    type(perfect.name(), 'Renamed');
    fireEvent.click(perfect.save());
    expect(await perfect.findByText('Saved.')).toBeTruthy();
    expect(perfect.getByText('Version 1')).toBeTruthy();

    type(perfect.config(), '{"speed": 3}');
    fireEvent.click(perfect.save());
    expect(await perfect.findByText('Version 2')).toBeTruthy();
  });

  it('keeps what was typed in other panels', async () => {
    await ready({ games: [game(), CHAI] });

    type(panel('chai-catch').description(), 'Not saved yet');
    type(panel('perfect-pour').name(), 'Renamed');
    fireEvent.click(panel('perfect-pour').save());
    expect(await panel('perfect-pour').findByText('Saved.')).toBeTruthy();
    await settle();

    expect(panel('chai-catch').description().value).toBe('Not saved yet');
    expect(panel('chai-catch').save().disabled).toBe(false);
  });

  it('has nothing to save once a field is put back, or only spaces were added to the name', async () => {
    await ready();
    const perfect = panel('perfect-pour');

    type(perfect.name(), 'Renamed');
    expect(perfect.save().disabled).toBe(false);
    type(perfect.name(), 'Perfect Pour');
    expect(perfect.save().disabled).toBe(true);
    type(perfect.name(), '  Perfect Pour ');
    expect(perfect.save().disabled).toBe(true);
  });

  it('counts a configuration that differs only in spacing as changed, and sends it', async () => {
    const fetchMock = await ready();
    const perfect = panel('perfect-pour');

    // The server compares by value and changes nothing; the page compares the text.
    type(perfect.config(), '{ }');
    expect(perfect.save().disabled).toBe(false);
    fireEvent.click(perfect.save());

    expect(sent(fetchMock, 'PATCH')).toStrictEqual([{ defaultConfig: {} }]);
    expect(await perfect.findByText('Saved.')).toBeTruthy();
    expect(perfect.getByText('Version 1')).toBeTruthy();
  });
});

describe('the on or off switch', () => {
  const dialogButtons = () => within(screen.getByRole('dialog')).getAllByRole('button').map((button) => button.textContent);

  it.each([
    ['on', false, 'Turn on this game?', 'Cafes can offer it as soon as you confirm. Check that its module is in the player app.', 'Turn on', 'bg-marigold'],
    ['off', true, 'Turn off this game?', 'Cafes stop offering it as soon as you confirm.', 'Turn off', 'bg-danger'],
  ])('asks before turning a game %s', async (_case, wasActive, heading, text, confirm, style) => {
    const fetchMock = await ready({ games: [game({ isActive: wasActive })] });
    const perfect = panel('perfect-pour');
    const open = () => {
      fireEvent.click(perfect.save());
      return screen.getByRole('dialog');
    };

    fireEvent.click(perfect.onSwitch());
    const dialog = open();
    expect(within(dialog).getByRole('heading').textContent).toBe(heading);
    expect(within(dialog).getByText(text)).toBeTruthy();
    expect(dialogButtons()).toEqual(['Cancel', confirm]);
    expect(within(dialog).getByRole('button', { name: confirm }).className).toContain(style);
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(open(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    open();
    fireEvent.click(screen.getByTestId('dialog-scrim'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(perfect.onSwitch().checked).toBe(!wasActive);
    expect(sent(fetchMock, 'PATCH')).toHaveLength(0);

    fireEvent.click(within(open()).getByRole('button', { name: confirm }));
    expect(sent(fetchMock, 'PATCH')).toStrictEqual([{ isActive: !wasActive }]);
    expect(await perfect.findByText('Saved.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(perfect.getByText(wasActive ? 'Off' : 'On')).toBeTruthy();
  });

  it('sends the switch and the other changes in one request', async () => {
    const fetchMock = await ready();
    const perfect = panel('perfect-pour');

    type(perfect.name(), 'Renamed');
    fireEvent.click(perfect.onSwitch());
    fireEvent.click(perfect.save());
    expect(sent(fetchMock, 'PATCH')).toHaveLength(0);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Turn off' }));

    expect(sent(fetchMock, 'PATCH')).toStrictEqual([{ name: 'Renamed', isActive: false }]);
    expect(await perfect.findByText('Saved.')).toBeTruthy();
  });

  it.each([
    ['on', false, 'Turn on', 'Turning on'],
    ['off', true, 'Turn off', 'Turning off'],
  ])('stays open and busy while turning a game %s, and Escape does nothing', async (_case, wasActive, confirm, busy) => {
    const answer = deferred();
    await ready({ games: [game({ isActive: wasActive })], patch: () => answer.promise });

    fireEvent.click(panel('perfect-pour').onSwitch());
    fireEvent.click(panel('perfect-pour').save());
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirm }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: busy }).disabled).toBe(true);
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled).toBe(true);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('dialog-scrim'));
    expect(screen.getByRole('dialog')).toBeTruthy();

    answer.resolve(json(game({ isActive: !wasActive })));
    expect(await panel('perfect-pour').findByText('Saved.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the dialog and shows the error when the switch could not be saved', async () => {
    await ready({ patch: () => apiError('INTERNAL_ERROR', 500) });
    const perfect = panel('perfect-pour');

    fireEvent.click(perfect.onSwitch());
    fireEvent.click(perfect.save());
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Turn off' }));

    expect((await perfect.findByRole('alert')).textContent).toBe(WRONG);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(perfect.onSwitch().checked).toBe(false);
  });
});

/** Every configuration the page must refuse without asking the server. */
const BAD_CONFIGS = [
  ['text that is not JSON', 'not json'],
  ['an empty array', '[]'],
  ['an array', '[1]'],
  ['a string', '"x"'],
  ['a number', '5'],
  ['null', 'null'],
  ['an object over the size limit', JSON.stringify({ a: 'x'.repeat(16384) })],
  ['an unfinished object', '{"a":'],
];

describe('what the page refuses to send', () => {
  it.each(BAD_CONFIGS)('rejects a configuration that is %s', async (_case, text) => {
    const fetchMock = await ready();
    const perfect = panel('perfect-pour');

    type(perfect.config(), text);
    fireEvent.click(perfect.save());

    expectProblem(perfect.config(), BAD_CONFIG);
    expect(perfect.config().getAttribute('aria-invalid')).toBe('true');
    expect(perfect.name().getAttribute('aria-invalid')).toBe('false');
    expect(sent(fetchMock, 'PATCH')).toHaveLength(0);
  });

  it.each([
    ['an empty name', 'name' as const, ''],
    ['a name of 61 characters', 'name' as const, 'x'.repeat(61)],
    ['a description of 281 characters', 'description' as const, 'x'.repeat(281)],
  ])('rejects %s', async (_case, field, value) => {
    const fetchMock = await ready();
    const perfect = panel('perfect-pour');

    type(perfect[field](), value);
    fireEvent.click(perfect.save());

    expectProblem(perfect[field](), CHECK_FIELDS);
    expect(sent(fetchMock, 'PATCH')).toHaveLength(0);
  });

  it('clears the message as soon as the admin types again', async () => {
    await ready();
    const perfect = panel('perfect-pour');

    type(perfect.config(), '[]');
    fireEvent.click(perfect.save());
    type(perfect.config(), '{}');

    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a save the server refuses', () => {
  it.each([
    ['400 VALIDATION_ERROR', () => apiError('VALIDATION_ERROR', 400), CHECK_FIELDS],
    ['404 NOT_FOUND', () => apiError('NOT_FOUND', 404), 'This game is gone. Reload the page.'],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch')), UNREACHABLE],
    ['a 502 with an HTML body', badGateway, UNREACHABLE],
    ['an unknown code', () => apiError('TEAPOT', 418), WRONG],
  ])('shows the message for %s in that panel only', async (_case, failure, message) => {
    await ready({ games: [game(), CHAI], patch: () => failure() });
    const perfect = panel('perfect-pour');

    type(perfect.name(), 'Renamed');
    fireEvent.click(perfect.save());

    expect((await perfect.findByRole('alert')).textContent).toBe(message);
    expectProblem(perfect.save(), message);
    expect(perfect.name().value).toBe('Renamed');
    expect(perfect.save().disabled).toBe(false);
    expect(panel('chai-catch').queryByRole('alert')).toBeNull();
    type(panel('chai-catch').name(), 'Chai Catcher');
    expect(panel('chai-catch').save().disabled).toBe(false);
    expect(screen.queryByText('SERVER MESSAGE MUST NOT SHOW')).toBeNull();
  });

  it('goes to sign-in when the session ended', async () => {
    await ready({ patch: () => apiError('UNAUTHENTICATED', 401) });

    type(panel('perfect-pour').name(), 'Renamed');
    fireEvent.click(panel('perfect-pour').save());

    expect(await screen.findByText(SESSION_ENDED)).toBeTruthy();
  });
});

describe('registering a game', () => {
  const fill = (id: string, name: string) => {
    type(registerForm().id(), id);
    type(registerForm().name(), name);
  };

  it('keeps the button disabled until there is an id and a name', async () => {
    await ready();
    const form = registerForm();

    expect(form.button().disabled).toBe(true);
    fill('chai-catch', '');
    expect(form.button().disabled).toBe(true);
    fill('', 'Chai Catch');
    expect(form.button().disabled).toBe(true);
    fill('chai-catch', '   ');
    expect(form.button().disabled).toBe(true);
    fill('chai-catch', 'Chai Catch');
    expect(form.button().disabled).toBe(false);
  });

  it('sends only the id and the trimmed name, then lists the game last and off', async () => {
    const answer = deferred();
    const created = game({ id: 'chai-catch', name: 'Chai Catch', isActive: false });
    const fetchMock = await ready({ post: () => answer.promise, list: (n) => (n === 1 ? undefined : json({ games: [game(), created] })) });
    const form = registerForm();

    fill('chai-catch', '  Chai Catch  ');
    fireEvent.click(form.button());
    expect(sent(fetchMock, 'POST')).toStrictEqual([{ id: 'chai-catch', name: 'Chai Catch' }]);
    expect(form.button().textContent).toBe('Registering');
    expect(form.button().disabled).toBe(true);
    expect(form.id().disabled).toBe(true);
    fireEvent.click(form.button());
    expect(sent(fetchMock, 'POST')).toHaveLength(1);

    answer.resolve(json(created, 201));
    expect((await form.findByRole('status')).textContent).toBe('Registered. It is off until you turn it on.');
    expect([form.id().value, form.name().value, form.description().value, form.config().value]).toEqual(['', '', '', '']);
    expect(gameHeadings()).toEqual(['Perfect Pour', 'Chai Catch', 'Register a game']);
    expect(panel('chai-catch').getByText('Off')).toBeTruthy();
    expect(panel('chai-catch').getByText('Version 1')).toBeTruthy();
    await settle();
    expect(sent(fetchMock, 'GET')).toHaveLength(2);
  });

  it('sends the description and the configuration when they are filled', async () => {
    const fetchMock = await ready();
    const form = registerForm();

    fill('chai-catch', 'Chai Catch');
    type(form.description(), ' Catch the chai ');
    type(form.config(), '{"speed": 2}');
    fireEvent.click(form.button());

    expect(sent(fetchMock, 'POST')).toStrictEqual([
      { id: 'chai-catch', name: 'Chai Catch', description: 'Catch the chai', defaultConfig: { speed: 2 } },
    ]);
    expect(await form.findByRole('status')).toBeTruthy();
  });

  it.each(['ab', 'Chai', 'chai_catch', '-chai', 'chai-', 'chai--catch', 'a'.repeat(41)])(
    'rejects the id %s',
    async (id) => {
      const fetchMock = await ready();

      fill(id, 'Chai Catch');
      fireEvent.click(registerForm().button());

      expectProblem(registerForm().id(), CHECK_FIELDS);
      expect(sent(fetchMock, 'POST')).toHaveLength(0);
    },
  );

  it.each([
    ['name' as const, 'x'.repeat(61)],
    ['description' as const, 'x'.repeat(281)],
  ])('rejects a %s that is too long', async (field, value) => {
    const fetchMock = await ready();

    fill('chai-catch', 'Chai Catch');
    type(registerForm()[field](), value);
    fireEvent.click(registerForm().button());

    expectProblem(registerForm()[field](), CHECK_FIELDS);
    expect(sent(fetchMock, 'POST')).toHaveLength(0);
  });

  it('sends nothing when the form is submitted with an empty name', async () => {
    const fetchMock = await ready();

    fill('chai-catch', '');
    const form = registerForm().id().closest('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);

    expect(sent(fetchMock, 'POST')).toHaveLength(0);
  });

  it.each(BAD_CONFIGS)('rejects a configuration that is %s', async (_case, text) => {
    const fetchMock = await ready();

    fill('chai-catch', 'Chai Catch');
    type(registerForm().config(), text);
    fireEvent.click(registerForm().button());

    expectProblem(registerForm().config(), BAD_CONFIG);
    expect(sent(fetchMock, 'POST')).toHaveLength(0);
  });

  it('says so under the id when it is taken, keeping what was typed', async () => {
    await ready({ post: () => apiError('CONFLICT', 409) });
    const form = registerForm();

    fill('perfect-pour', 'Duplicate');
    fireEvent.click(form.button());

    await form.findByRole('alert');
    expectProblem(form.id(), 'A game with this id already exists.');
    expect(form.id().value).toBe('perfect-pour');
    expect(form.name().value).toBe('Duplicate');
    expect(form.button().disabled).toBe(false);
  });

  it.each([
    ['400 VALIDATION_ERROR', () => apiError('VALIDATION_ERROR', 400), CHECK_FIELDS],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch')), UNREACHABLE],
    ['a 502 with an HTML body', badGateway, UNREACHABLE],
    ['any other error', () => apiError('INTERNAL_ERROR', 500), WRONG],
  ])('shows the message for %s under the button', async (_case, failure, message) => {
    await ready({ post: () => failure() });
    const form = registerForm();

    fill('chai-catch', 'Chai Catch');
    fireEvent.click(form.button());

    await form.findByRole('alert');
    expectProblem(form.button(), message);
    expect(form.id().value).toBe('chai-catch');
  });
});

describe('when the page asks the server', () => {
  it('sends nothing while typing, and nothing more after 30 minutes', async () => {
    const fetchMock = await ready();
    const total = fetchMock.mock.calls.length;

    vi.useFakeTimers();
    type(panel('perfect-pour').name(), 'Renamed');
    type(panel('perfect-pour').config(), '{"speed": 2}');
    type(registerForm().id(), 'chai-catch');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
    });

    expect(fetchMock.mock.calls).toHaveLength(total);
    expect(panel('perfect-pour').name().value).toBe('Renamed');
  });

  it('keeps the page and Saved. when the read after a save fails, and Try again reads again', async () => {
    const fetchMock = await ready({ list: (n) => (n === 2 ? Promise.reject(new TypeError('Failed to fetch')) : undefined) });

    type(panel('perfect-pour').name(), 'Renamed');
    fireEvent.click(panel('perfect-pour').save());

    expect((await screen.findByRole('alert')).textContent).toBe(UNREACHABLE);
    expect(panel('perfect-pour').getByRole('status').textContent).toBe('Saved.');
    expect(panel('perfect-pour').name().value).toBe('Renamed');
    expect(gameHeadings()).toEqual(['Renamed', 'Register a game']);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(panel('perfect-pour').getByRole('status').textContent).toBe('Saved.');
    expect(sent(fetchMock, 'GET')).toHaveLength(3);
  });

  it('ignores an older list that arrives after a newer one', async () => {
    const old = deferred();
    await ready({ games: [game(), CHAI], list: (n) => (n === 2 ? old.promise : undefined) });

    type(panel('perfect-pour').name(), 'First');
    fireEvent.click(panel('perfect-pour').save());
    expect(await panel('perfect-pour').findByText('Saved.')).toBeTruthy();
    type(panel('chai-catch').name(), 'Second');
    fireEvent.click(panel('chai-catch').save());
    expect(await panel('chai-catch').findByText('Saved.')).toBeTruthy();
    await settle();

    old.resolve(json({ games: [game({ name: 'First' }), CHAI] }));
    await settle();
    expect(gameHeadings()).toEqual(['First', 'Second', 'Register a game']);
  });
});
