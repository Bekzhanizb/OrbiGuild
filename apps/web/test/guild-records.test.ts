import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { MemberInputSchema, QuestInputSchema, RecordIdSchema, type Member, type Quest } from '@orbiguild/contracts';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { createRunnerClient } from '../src/runner-client.js';

const inOneHour = () => new Date(Date.now() + 3_600_000).toISOString();
const json = (body: unknown, code = 200) => new Response(JSON.stringify(body), { status: code });
const error = (name: string, code: number) => () => json({ error: name }, code);
const offline = (): Response => { throw new TypeError('Failed to fetch'); };
const at = '2027-01-02T10:00:00.000Z';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ada = (): Member => ({ id: uuid(1), name: 'Ada', class: 'smith', instructions: 'Write tests.', createdAt: at, updatedAt: at });
const map = (assigneeId: string | null = uuid(1)): Quest => ({
  id: uuid(2), title: 'Draw a map', goal: 'Chart the docs.', assigneeId, state: 'draft', createdAt: at, updatedAt: at,
});

type Call = { route: string; id: string; body: unknown };
type Answer = (store: () => Response) => Response | Promise<Response>;

// Behaves like the runner: one session, real schemas, and replace-or-create by ID.
function fakeRunner(members: Member[] = [], quests: Quest[] = []) {
  const runner = {
    members,
    quests,
    calls: [] as Call[],
    /** Replaces the answer for a route such as "PUT members" until it is deleted. */
    answers: {} as Record<string, Answer>,
    token: '',
  };
  return Object.assign(runner, {
    writes: () => runner.calls.filter((call) => /^(PUT|DELETE) (members|quests)$/.test(call.route)),
    fetch: (async (input: string | URL | Request, init: RequestInit = {}) => {
      const [, version, kind = '', id = ''] = new URL(String(input)).pathname.split('/');
      assert.equal(version, 'v2');
      const route = `${init.method} ${kind}`;
      const body: unknown = init.body ? JSON.parse(String(init.body)) : null;
      runner.calls.push({ route, id, body });
      const answer = runner.answers[route];
      const used = new Headers(init.headers).get('authorization');
      const store = () => handle(route, id, body, used);
      return answer ? answer(store) : store();
    }) as typeof fetch,
  });

  function handle(route: string, id: string, body: unknown, used: string | null): Response {
    const session = { protocolVersion: 2, scopes: ['status:read', 'definitions:write'], expiresAt: inOneHour() };
    if (route === 'POST pairing') {
      runner.token = String(runner.calls.length % 10).repeat(43);
      return json({ ...session, token: runner.token }, 201);
    }
    if (used !== `Bearer ${runner.token}`) return json({ error: 'unauthorized' }, 401);
    const empty = new Response(null, { status: 204 });
    if (route === 'GET status') return json({ ...session, runner: { stage: 'foundation', state: 'idle', connectedAgents: 0 } });
    if (route === 'DELETE session') { runner.token = ''; return empty; }
    if (route === 'GET guild') return json({ protocolVersion: 2, members: runner.members, quests: runner.quests });
    assert.ok(RecordIdSchema.safeParse(id).success);
    if (route === 'PUT members') {
      const saved = { ...MemberInputSchema.parse(body), id, createdAt: at, updatedAt: at };
      const known = runner.members.some((item) => item.id === id);
      runner.members = known ? runner.members.map((item) => item.id === id ? saved : item) : [...runner.members, saved];
      return json(saved);
    }
    if (route === 'PUT quests') {
      const fields = QuestInputSchema.parse(body);
      if (fields.assigneeId && !runner.members.some((item) => item.id === fields.assigneeId)) return json({ error: 'unknown_member' }, 409);
      const saved = { ...fields, id, state: 'draft' as const, createdAt: at, updatedAt: at };
      const known = runner.quests.some((item) => item.id === id);
      runner.quests = known ? runner.quests.map((item) => item.id === id ? saved : item) : [...runner.quests, saved];
      return json(saved);
    }
    if (route === 'DELETE members') {
      runner.members = runner.members.filter((item) => item.id !== id);
      runner.quests = runner.quests.map((item) => item.assigneeId === id ? { ...item, assigneeId: null } : item);
      return empty;
    }
    assert.equal(route, 'DELETE quests');
    runner.quests = runner.quests.filter((item) => item.id !== id);
    return empty;
  }
}

describe('guild records', () => {
  const scope = globalThis as unknown as Record<string, unknown>;
  const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  let previous: unknown[];
  let dom: JSDOM;
  let root: Root | undefined;

  beforeEach(() => {
    previous = names.map((name) => scope[name]);
    dom = new JSDOM('<div id="root"></div>', { url: 'http://127.0.0.1:5173/' });
    scope.window = dom.window;
    scope.document = dom.window.document;
    scope.IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    dom.window.close();
    names.forEach((name, index) => { scope[name] = previous[index]; });
  });

  const document = () => dom.window.document;
  const text = () => document().body.textContent ?? '';
  const settle = () => act(async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve)); });
  const button = (name: string) => [...document().querySelectorAll('button')]
    .find((item) => (item.getAttribute('aria-label') ?? item.textContent) === name);
  const live = () => [...document().querySelectorAll('.records [aria-live="polite"]')].map((item) => item.textContent).join(' ');

  function field(label: string) {
    const target = [...document().querySelectorAll('label')].find((item) => item.textContent?.startsWith(label));
    assert.ok(target, `missing label ${label}`);
    const control = target.control ?? document().getElementById(target.htmlFor);
    assert.ok(control, `label ${label} has no control`);
    return control as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  }

  // Comparing nodes with assert.equal would print the whole document on failure.
  function assertFocused(expected: Element | undefined) {
    const actual = document().activeElement;
    assert.ok(expected && actual === expected, `focus is on ${actual?.tagName} ${actual?.id}`);
  }

  async function type(label: string, value: string) {
    const control = field(label);
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value')?.set;
    await act(async () => {
      setter?.call(control, value);
      control.dispatchEvent(new dom.window.Event(control.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
  }

  async function click(name: string) {
    const target = button(name);
    assert.ok(target, `missing button ${name}`);
    // A real click also moves focus to the button.
    await act(async () => { target.focus(); target.click(); });
    await settle();
  }

  async function pair() {
    (document().getElementById('pairing-code') as HTMLInputElement).value = 'ABCDEFGHJK';
    await click('Pair');
    assert.match(text(), /Runner paired/);
  }

  async function open(runner = fakeRunner(), paired = true) {
    const { createRoot } = await import('react-dom/client');
    const { App } = await import('../src/App.js');
    const created = createRoot(document().getElementById('root') as HTMLElement);
    root = created;
    await act(async () => created.render(createElement(App, { client: createRunnerClient(runner.fetch) })));
    if (paired) await pair();
    return runner;
  }

  async function writeQuest() {
    await click('Add quest');
    await type('Title', 'Long quest');
    await type('Goal', 'Many careful words');
  }
  function assertQuestText() {
    assert.equal(field('Title').value, 'Long quest');
    assert.equal(field('Goal').value, 'Many careful words');
  }

  test('an unpaired page says how to open the records and contacts nothing', async () => {
    const runner = await open(fakeRunner([ada()]), false);
    assert.match(text(), /Pair with the runner to open your guild records\./);
    assert.match(text(), /Your guild hall is quiet\. No agents are connected and no quests are running\./);
    assert.equal(button('Add member'), undefined);
    assert.equal(runner.calls.length, 0);
  });

  test('a paired empty guild shows the empty copy and zero counts', async () => {
    await open();
    assert.match(text(), /No members yet\. Add one to describe an agent you want\./);
    assert.match(text(), /No quests yet\. Write one down for later\./);
    assert.match(text(), /no quests are running\. 0 members and 0 quests are saved\./);
    assert.doesNotMatch(text(), /Pair with the runner to open/);
  });

  test('a member can be added, edited and deleted', async () => {
    const runner = await open();
    await click('Add member');
    assert.match(text(), /Saved as plain text on this computer\. Do not enter passwords or keys\./);
    assertFocused(field('Name'));
    await type('Name', '  Ada  ');
    await act(async () => { field('Smith (code)').click(); });
    await type('Instructions', 'Write tests.');
    await click('Save member');
    assert.deepEqual(runner.writes()[0]?.body, { name: 'Ada', class: 'smith', instructions: 'Write tests.' });
    assert.match(text(), /Smith \(code\)/);
    assert.match(live(), /Saved Ada\./);
    assert.match(text(), /1 member and 0 quests are saved\./);
    assert.equal(document().activeElement?.textContent, 'Ada');

    await click('Edit Ada');
    assert.equal(field('Name').value, 'Ada');
    await type('Name', 'Ada L.');
    await click('Save member');
    assert.equal(runner.members.length, 1);
    assert.equal(runner.members[0]?.name, 'Ada L.');

    await click('Delete Ada L.');
    assert.match(text(), /Delete “Ada L\.”\? Their quests will stay but become unassigned\./);
    assert.equal(runner.members.length, 1);
    await click('Keep member');
    assertFocused(button('Delete Ada L.'));
    await click('Delete Ada L.');
    await click('Delete member');
    assert.equal(runner.members.length, 0);
    assert.match(live(), /Deleted Ada L\./);
    assert.equal(document().activeElement?.textContent, 'Member roster');
  });

  test('a quest can be added with an assignee, edited and deleted', async () => {
    const runner = await open(fakeRunner([ada()]));
    await writeQuest();
    await type('Assigned to', uuid(1));
    await click('Save quest');
    assert.equal(runner.quests[0]?.assigneeId, uuid(1));
    assert.match(text(), /Draft\. Quests cannot run yet\./);
    assert.match(text(), /Assigned to Ada/);
    await click('Edit Long quest');
    await type('Assigned to', '');
    await click('Save quest');
    assert.equal(runner.quests[0]?.assigneeId, null);
    assert.match(text(), /Unassigned/);
    await click('Delete Long quest');
    assert.match(text(), /Delete “Long quest”\?/);
    await click('Delete quest');
    assert.equal(runner.quests.length, 0);
    assert.match(text(), /No quests yet/);
  });

  test('deleting a member shows their quests as unassigned', async () => {
    await open(fakeRunner([ada()], [map()]));
    assert.match(text(), /Assigned to Ada/);
    await click('Delete Ada');
    await click('Delete member');
    assert.match(text(), /Draw a map/);
    assert.match(text(), /Unassigned/);
  });

  test('invalid fields are explained, associated and focused without contacting the runner', async () => {
    const runner = await open();
    await click('Add quest');
    await type('Goal', 'x'.repeat(4001));
    await click('Save quest');
    const title = field('Title');
    assertFocused(title);
    const described = (control: Element) => (control.getAttribute('aria-describedby') ?? '').split(' ')
      .map((id) => document().getElementById(id)?.textContent).join(' ');
    assert.equal(title.getAttribute('aria-invalid'), 'true');
    assert.match(described(title), /Enter a title\./);
    assert.match(described(field('Goal')), /4000 characters or fewer/);
    assert.equal(field('Goal').value.length, 4001);
    assert.equal(runner.writes().length, 0);
  });

  test('pressing Save twice sends one request', async () => {
    const runner = await open();
    let answer: () => void = () => undefined;
    runner.answers['PUT quests'] = (store) => new Promise((resolve) => { answer = () => resolve(store()); });
    await writeQuest();
    await act(async () => { button('Save quest')?.click(); button('Save quest')?.click(); });
    await act(async () => { document().querySelector<HTMLButtonElement>('.records form button[type="submit"]')?.click(); });
    await act(async () => answer());
    await settle();
    assert.equal(runner.writes().length, 1);
    assert.equal(runner.quests.length, 1);
  });

  test('a retry after a lost response reuses the ID', async () => {
    const runner = await open();
    runner.answers['PUT quests'] = (store) => { store(); return offline(); };
    await writeQuest();
    await click('Save quest');
    assertQuestText();
    assert.match(live(), /Not saved/);
    delete runner.answers['PUT quests'];
    await pair();
    assert.match(live(), /earlier save reached the runner/);
    await click('Save quest');
    const [first, second] = runner.writes();
    assert.equal(first?.id, second?.id);
    assert.equal(runner.quests.length, 1);
  });

  for (const [name, answer, losesPairing] of [
    ['storage_failed', error('storage_failed', 500), false],
    ['unreachable', offline, true],
    ['unauthorized', error('unauthorized', 401), true],
  ] as const) {
    test(`after ${name} the form keeps its text, says so, and can be saved later`, async () => {
      const runner = await open(fakeRunner([ada()]));
      runner.answers['PUT quests'] = answer;
      await writeQuest();
      await type('Assigned to', uuid(1));
      await click('Save quest');
      assertQuestText();
      assert.match(live(), /Not saved/);
      assert.match(live(), /Your text is still here/);
      if (losesPairing) {
        assert.doesNotMatch(text(), /Ada/);
        assert.match(text(), /Pair with the runner to open/);
        await pair();
        assertQuestText();
      }
      assert.equal(field('Assigned to').value, uuid(1));
      delete runner.answers['PUT quests'];
      await click('Save quest');
      assert.equal(runner.quests[0]?.title, 'Long quest');
      assert.equal(runner.quests[0]?.assigneeId, uuid(1));
      assert.equal(button('Save quest'), undefined);
    });
  }

  test('losing the pairing removes saved records but not unsaved forms', async () => {
    await open(fakeRunner([ada()], [map()]));
    await writeQuest();
    await click('Edit Ada');
    await type('Instructions', 'Half-written');
    await click('Disconnect');
    assert.doesNotMatch(text(), /Draw a map|Write tests/);
    assert.equal(button('Delete Ada'), undefined);
    assertQuestText();
    assert.equal(field('Instructions').value, 'Half-written');
    await click('Save quest');
    assertQuestText();
    assert.match(live(), /Pair with the runner again, then save\./);
  });

  test('a result message naming a saved record leaves with the pairing', async () => {
    await open(fakeRunner([ada()]));
    await click('Edit Ada');
    await click('Save member');
    assert.match(live(), /Saved Ada/);
    await click('Disconnect');
    assert.doesNotMatch(text(), /Ada/);
  });

  test('a record or assignee deleted in the meantime is explained and the text is kept', async () => {
    const runner = await open(fakeRunner([ada()], [map()]));
    await click('Edit Draw a map');
    await type('Goal', 'A better goal');
    await click('Disconnect');
    runner.members = [];
    runner.quests = [];
    await pair();
    assert.match(live(), /This quest was deleted after you opened it\. Saving adds it again\./);
    assert.match(text(), /The chosen member was deleted/);
    await click('Save quest');
    assert.equal(field('Goal').value, 'A better goal');
    assert.match(live(), /Not saved\. The chosen member no longer exists/);
    assertFocused(field('Assigned to'));
    await type('Assigned to', '');
    await click('Save quest');
    assert.equal(runner.quests[0]?.goal, 'A better goal');
    assert.equal(runner.quests[0]?.id, uuid(2));
  });

  test('at the limit the form stays open and a record can still be deleted', async () => {
    const runner = await open(fakeRunner([ada()], [map()]));
    runner.answers['PUT quests'] = error('limit_reached', 409);
    await writeQuest();
    await click('Save quest');
    assert.match(live(), /Not saved\. The guild already has 200 quests\./);
    await click('Delete Draw a map');
    await click('Delete quest');
    assertQuestText();
    delete runner.answers['PUT quests'];
    await click('Save quest');
    assert.deepEqual(runner.quests.map((quest) => quest.title), ['Long quest']);
  });

  test('a failed deletion is reported and keeps the record', async () => {
    const runner = await open(fakeRunner([ada()]));
    runner.answers['DELETE members'] = error('storage_failed', 500);
    await click('Delete Ada');
    await click('Delete member');
    assert.match(live(), /Not deleted/);
    assert.ok(button('Edit Ada'));
    assertFocused(button('Delete Ada'));
    runner.answers['DELETE members'] = offline;
    await click('Delete Ada');
    await click('Delete member');
    assert.match(live(), /did not confirm the deletion/);
    assert.doesNotMatch(text(), /Ada/);
  });

  test('a list read before a save finished does not hide the saved record', async () => {
    const runner = fakeRunner();
    let answer: (response: Response) => void = () => undefined;
    await open(runner);
    await writeQuest();
    await click('Disconnect');
    runner.answers['GET guild'] = () => new Promise((resolve) => { answer = resolve; });
    await pair();
    await click('Save quest');
    delete runner.answers['GET guild'];
    await act(async () => answer(json({ protocolVersion: 2, members: [], quests: [] })));
    await settle();
    assert.ok(button('Edit Long quest'));
  });

  test('answers that arrive after the pairing ended never show records', async () => {
    const runner = fakeRunner([ada()]);
    const late: (() => void)[] = [];
    runner.answers['GET guild'] = (store) => {
      const response = store();
      return new Promise((resolve) => { late.push(() => resolve(response)); });
    };
    await open(runner);
    await click('Disconnect');
    await act(async () => late.forEach((send) => send()));
    await settle();
    assert.doesNotMatch(text(), /Ada/);
  });

  test('a save confirmed after pairing again appears in the new list', async () => {
    const runner = await open();
    let answer: () => void = () => undefined;
    runner.answers['PUT quests'] = (store) => {
      const response = store();
      const [saved] = runner.quests;
      runner.quests = [];
      // The new pairing reads its list before this save lands.
      return new Promise((resolve) => { answer = () => { if (saved) runner.quests = [saved]; resolve(response); }; });
    };
    await writeQuest();
    await click('Save quest');
    await click('Disconnect');
    await pair();
    assert.equal(button('Delete Long quest'), undefined);
    await act(async () => answer());
    await settle();
    assert.equal(button('Save quest'), undefined);
    assert.ok(button('Edit Long quest'));
  });

  test('a guild file that cannot be read is explained and can be tried again', async () => {
    const runner = fakeRunner([ada()]);
    runner.answers['GET guild'] = error('storage_failed', 500);
    await open(runner);
    assert.match(live(), /could not read its guild file/);
    assert.doesNotMatch(text(), /No members yet|are saved\./);
    delete runner.answers['GET guild'];
    await click('Try again');
    assert.ok(button('Edit Ada'));
    assert.equal(document().activeElement?.textContent, 'Guild records');
  });

  test('markup, Cyrillic and emoji are shown as plain text', async () => {
    const name = '<img src=x onerror=alert(1)>';
    const goal = 'Кузнец ⚒️ <b>"bold"</b> & \'quotes\'\nsecond line';
    await open(fakeRunner([{ ...ada(), name }], [{ ...map(), goal }]));
    assert.equal(document().querySelectorAll('.records img, .records b').length, 0);
    assert.ok(button(`Edit ${name}`));
    assert.ok(text().includes(goal));
  });

  test('long text is shortened with a control that shows all of it', async () => {
    await open(fakeRunner([], [{ ...map(null), goal: 'word '.repeat(799).trim() }]));
    const toggle = button('Show all text of Draw a map');
    assert.equal(toggle?.getAttribute('aria-expanded'), 'false');
    await click('Show all text of Draw a map');
    assert.equal(button('Show less text of Draw a map')?.getAttribute('aria-expanded'), 'true');
  });

  test('no control runs anything and nothing is written to web storage', async () => {
    await open(fakeRunner([ada()], [map()]));
    await click('Add member');
    await click('Add quest');
    const labels = [...document().querySelectorAll('button')].map((item) => item.getAttribute('aria-label') ?? item.textContent ?? '');
    assert.ok(labels.length > 4);
    assert.ok(labels.every((label) => !/\b(run|start|launch|execute)\b/i.test(label)));
    assert.equal(document().querySelectorAll('progress, meter, [role="progressbar"]').length, 0);
    assert.doesNotMatch(text(), /\b(XP|level|experience points|reward)/i);
    assert.equal(document().querySelector('h1')?.textContent, 'Foundation / No connected agents');
    assert.equal(dom.window.localStorage.length + dom.window.sessionStorage.length, 0);
    assert.equal(document().cookie, '');
  });
});
