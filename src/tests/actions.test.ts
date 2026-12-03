import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import * as sharedActions from '../shared/actions.ts';
import ts from 'typescript';
import { actionRecipients, actionPage, followableActionURL, compareNavigation, followTarget, mutationKey, parsePaneAction, parsePaneScroll, repeatsLeaderMutation, replayWindowMs, sameActionPage } from '../shared/actions.ts';

const origin = 'https://workbench-fixture.example';
const url = origin + '/login?r=%2F';
const alternate = origin + '/login';
const nonce = 'action-test-session';
const preload = ts.transpileModule(readFileSync(new URL('../preload/action-preload.cts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.CommonJS },
}).outputText;

test('action replay requires an exact address, independent of the site', () => {
  assert.equal(sameActionPage(url, url), true);
  assert.equal(sameActionPage(url, alternate), false);
  assert.equal(sameActionPage(url, origin + '/login?r=%2Fmail'), false);
  assert.equal(sameActionPage(origin + '/mail', origin + '/calendar'), false);
  assert.equal(sameActionPage(url, 'https://elsewhere.test/login?r=%2F'), false);
  assert.equal(sameActionPage('https://example.org/login?r=%2F', 'https://example.org/login'), false);
  assert.equal(actionPage('http://example.org')?.origin, undefined);
  assert.equal(actionPage('http://127.0.0.1:8080')?.origin, 'http://127.0.0.1:8080');
  assert.equal(parsePaneAction({kind:'click',target:{kind:'css',tag:'button',key:'a',variant:''}}), undefined);
});

function frame(href: string) {
  const nodes: Base[] = [];
  const sent: unknown[][] = [];
  const ipc = new Map<string, (...args: any[]) => unknown>();
  const listeners = new Map<string, (event: any) => void>();
  const form = { action: origin + '/login', method:'post', elements:nodes, submits:0, requestSubmit() { this.submits++; } };
  class Base {
    children = []; textContent = ''; form = form; disabled = false;
    localName: string; attrs: Record<string,string>;
    constructor(localName: string, attrs: Record<string, string>) { this.localName = localName; this.attrs = attrs; nodes.push(this); }
    matches(selector: string) { return selector === ':disabled' ? this.disabled : selector.includes(this.localName); }
    closest(selector: string) { return this.matches(selector) ? this : null; }
    getClientRects() { return [{}]; }
    getAttribute(name: string) { return this.attrs[name] ?? null; }
    click() { throw new Error('not a button'); }
    dispatchEvent(e: { type: string }) { listeners.get(e.type)?.({ target:this, type:e.type, isTrusted:false }); }
  }
  class Input extends Base {
    #value = '';
    maxLength = -1; readOnly = false; labels = []; autocomplete = '';
    type: string;
    constructor(type: string, name: string) { super('input',{ name }); this.type = type; }
    set value(v: string) { this.#value = v; }
    get value() { return this.#value; }
  }
  class Button extends Base {
    clicks = 0;
    type = 'submit';
    constructor() { super('button', {'aria-label':'Sign in'}); }
    click() { this.clicks++; form.submits++; }
  }
  class Textarea extends Base {}
  class Select extends Base {}
  const location = {href};
  const username = new Input('text','username');
  const password = new Input('password','password');
  const button = new Button();
  const document = { activeElement: password, addEventListener: (type: string, fn: (e: any) => void) => listeners.set(type,fn),
    getElementsByTagName: (tag: string) => nodes.filter(node => node.localName === tag) };
  const window = { top:null as unknown };
  window.top = window;
  runInNewContext(preload, {
    exports: {},
    require: (name: string) => {
      if (name === '../shared/actions.ts') return sharedActions;
      assert.equal(name, 'electron');
      return { ipcRenderer: { on: (name: string, cb: (...args: any[]) => void) => ipc.set(name,cb), send:(...args: unknown[])=>sent.push(args) } };
    },
    document, window, location, URL, HTMLElement:Base, HTMLInputElement:Input, HTMLButtonElement:Button,
    HTMLTextAreaElement:Textarea, HTMLSelectElement:Select, SVGElement:class {}, getComputedStyle: () => ({visibility:'visible'}),
    Event: class { type: string; constructor(type: string) { this.type = type; } }
  });
  return { sent, username, password, button, form,
    configure: () => ipc.get('action-sync:config')?.({}, {id:nonce, origin}),
    apply: (id: string, src: string, event: unknown) => ipc.get('action-sync:apply')?.({},id,src,event),
    emit: (type: string, target: unknown, extra = {}) => listeners.get(type)?.({type, target,isTrusted:true,button:0,...extra}) };
}

test('explicit action mode copies test credentials and a submit click to an independent profile', () => {
  const a = frame(url), b = frame(url);
  a.password.value = 'mock-only-fixture';
  a.emit('input',a.password);
  assert.equal(a.sent.length,0);
  a.configure(); b.configure();
  a.username.value = 'qa-user'; a.emit('input',a.username);
  a.emit('input',a.password);
  a.emit('click',a.button);
  a.emit('submit',a.form,{submitter:a.button});
  assert.equal(a.sent.length,3);
  assert.equal((a.sent[2][3] as {credentialSubmit?:boolean}).credentialSubmit,true);
  for (const [,id,page,event] of a.sent) {
    const parsed = parsePaneAction(event)!;
    const { recipients } = actionRecipients(parsed, 'profile-a', [{ partition: 'profile-b', frame: b }]);
    for (const peer of recipients) peer.frame.apply(id as string,page as string,event);
  }
  assert.equal(b.username.value,'qa-user');
  assert.equal(b.password.value,'mock-only-fixture');
  assert.equal(b.button.clicks,1);
  assert.equal(b.form.submits,1);
  assert.equal(b.sent.length,0);
  b.apply('old',url,a.sent[2][3]);
  b.apply(nonce,'https://unrelated.test/login',a.sent[2][3]);
  assert.equal(b.button.clicks,1);
});

test('buttonless submit forwards once, while synthetic input and clicks never echo', () => {
  const a = frame(url), b = frame(url);
  a.configure(); b.configure();
  a.emit('click',a.button,{isTrusted:false});
  a.emit('input',a.password,{isTrusted:false});
  a.emit('submit',a.form,{submitter:null});
  assert.equal(a.sent.length,0);
  a.emit('keydown',a.password,{key:'Enter'});
  a.emit('submit',a.form,{submitter:null});
  const actions = a.sent.filter(([channel]) => channel === 'action-sync:event');
  assert.equal(a.sent.filter(([channel]) => channel === 'action-sync:intent').length,1);
  assert.equal(actions.length,1);
  assert.equal((actions[0][3] as {credentialSubmit?:boolean}).credentialSubmit,true);
  const [,id,page,event] = actions[0];
  b.apply(id as string,page as string,event);
  assert.equal(b.form.submits,1);
  assert.equal(b.button.clicks,0);
});

test('passive navigation reports divergence without choosing a navigation command', () => {
  const route = origin + '/board?filter=unread#list';
  const input = { origin, current: origin + '/home', reference: route, loading:false };
  assert.equal(compareNavigation(input), 'different');
  assert.equal(compareNavigation({...input, loading:true}), 'moving');
  assert.equal(compareNavigation({...input, current:route}), 'same');
  assert.equal(compareNavigation({...input, current:'https://example.org/home'}), 'outside');
  assert.equal(compareNavigation({...input, reference:origin + '/home?tab=2'}), 'different');
  assert.equal(compareNavigation({...input, reference:origin + '/home#section'}), 'different');
});

test('a follower reopens a different route, or any new leader document, only on the shareable site', () => {
  const route = origin + '/board?filter=unread#list';
  const input = { origin, current: origin + '/home', reference: route, newDocument: false };
  assert.equal(followTarget(input), route);
  assert.equal(followTarget({...input, current: route}), undefined, 'a replayed SPA route already arrived');
  assert.equal(followTarget({...input, current: route, newDocument: true}), route, 'a server can answer a form on the same address');
  assert.equal(followTarget({...input, reference: 'https://elsewhere.test/'}), undefined);
  assert.equal(followTarget({...input, reference: origin + '/callback?token=example'}), undefined);
});

test('only a change the leader just sent, repeated right after a replay, counts as a duplicate', () => {
  assert.equal(mutationKey('get', origin + '/mail'), undefined);
  assert.equal(mutationKey('options', origin + '/mail'), undefined);
  assert.equal(mutationKey('post', origin + '/auth/logout'), 'POST ' + origin + '/auth/logout');
  const now = 100_000;
  assert.equal(repeatsLeaderMutation({ leaderSentAt: now - 200, replayedAt: now - 100, now }), true);
  assert.equal(repeatsLeaderMutation({ leaderSentAt: now - 200, now }), false, 'a follower\'s own request is not a replay');
  assert.equal(repeatsLeaderMutation({ replayedAt: now - 100, now }), false, 'the leader never sent it');
  assert.equal(repeatsLeaderMutation({ leaderSentAt: now - replayWindowMs - 1, replayedAt: now - 100, now }), false);
  assert.equal(repeatsLeaderMutation({ leaderSentAt: now - 200, replayedAt: now - replayWindowMs - 1, now }), false);
});

test('scroll positions are fractions with an optional named scroller', () => {
  assert.deepEqual(parsePaneScroll({ x: 0, y: 0.5 }), { x: 0, y: 0.5 });
  assert.deepEqual(parsePaneScroll({ x: 0, y: 1, target: { tag: 'main', kind: 'id', key: 'content' } }),
    { x: 0, y: 1, target: { tag: 'main', kind: 'id', key: 'content' } });
  assert.deepEqual(parsePaneScroll({ x: 0, y: 0.3, target: { tag: 'div', kind: 'primary', key: '' } }),
    { x: 0, y: 0.3, target: { tag: 'div', kind: 'primary', key: '' } });
  for (const raw of [{ x: 0, y: 1.2 }, { x: -0.1, y: 0 }, { x: 0, y: Number.NaN }, { x: 0, y: 0, target: { tag: 'div', kind: 'class', key: 'a' } }, { x: 0, y: 0, target: { tag: 'div', kind: 'tag', key: '' } },
    { x: 0, y: 0, target: { tag: 'DIV', kind: 'id', key: 'a' } }]) assert.equal(parsePaneScroll(raw), undefined, JSON.stringify(raw));
});

test('navigation never follows other origins or auth callbacks and does not ignore normal route params', () => {
  for (const target of [
    'https://example.org/home', origin + '/auth/callback?x=1', origin + '/oauth/login',
    origin + '/login?code=test', origin + '/#access_token=test', origin + '/#route?api_key=test',
    'https://foo:bar@workbench-fixture.example/'
  ]) assert.equal(followableActionURL(target, origin), undefined, target);
  const page = origin + '/board?name=code#state';
  assert.equal(followableActionURL(page, origin), page);
});

test('a click can resolve through a secondary descriptor on another layout', () => {
  const a = frame(url), b = frame(url);
  a.configure(); b.configure();
  a.button.attrs['data-testid'] = 'desktop-only';
  b.button.attrs['data-testid'] = 'mobile-only';
  a.emit('click', a.button);
  assert.equal(a.sent.length, 1);
  const [,id,page,event] = a.sent[0];
  b.apply(id as string,page as string,event);
  assert.equal(b.button.clicks,1);
});

test('login submission is replayed at most once per independent storage partition', () => {
  const source = frame(url), shared = frame(url), independent = frame(url), secondIndependent = frame(url);
  source.configure(); shared.configure(); independent.configure(); secondIndependent.configure();
  // Users can unmask the password without changing the purpose of the form.
  source.password.type = 'text';
  source.password.autocomplete = 'current-password';
  source.emit('click', source.button);
  const [,id,page,event] = source.sent[0];
  const parsed = parsePaneAction(event);
  assert.ok(parsed && parsed.kind === 'click' && parsed.credentialSubmit);
  const peers = [
    {partition:'common', frame:shared}, {partition:'independent', frame:independent},
    {partition:'independent', frame:secondIndependent}
  ];
  const {recipients,skipped} = actionRecipients(parsed, 'common', peers);
  assert.deepEqual(skipped.map(x => x.frame), [shared,secondIndependent]);
  for (const peer of recipients) peer.frame.apply(id as string,page as string,event);
  assert.equal(shared.form.submits,0);
  assert.equal(independent.form.submits,1);
  assert.equal(secondIndependent.form.submits,0);
});

test('a normal submit or non-submit control in a credential form is not treated as a login', () => {
  const source = frame(url);
  source.configure();
  source.button.type = 'button';
  source.emit('click', source.button);
  let event = parsePaneAction(source.sent.at(-1)?.[3]);
  assert.ok(event && event.kind === 'click' && !event.credentialSubmit);
  source.button.type = 'submit';
  source.password.type = 'text';
  source.password.autocomplete = '';
  source.emit('click', source.button);
  event = parsePaneAction(source.sent.at(-1)?.[3]);
  assert.ok(event && event.kind === 'click' && !event.credentialSubmit);
  assert.equal(actionRecipients(event, 'common', [{partition:'common'}]).recipients.length, 1);
});
