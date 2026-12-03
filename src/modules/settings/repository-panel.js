import { h } from '../../utils/dom.js';
import { t, formatNumber, getLocale } from '../../i18n/index.js';
import {
  loadRepoConfig,
  saveRepoConfig,
  validateRepoConfig,
  loadSyncState,
  saveSyncState,
  readSessionToken,
  writeSessionToken,
  clearSessionToken,
  loadDusurLinks,
  saveDusurLinks,
  DEFAULT_CLIENTS_FOLDER,
} from '../../config/repo-sync.js';
import { testConnection, getLocalSyncStatus, pushSnapshot, pullSnapshot, SyncConflictError } from '../../services/repo-sync.js';
import { fetchClientRecord } from '../../services/dusur-clients.js';
import { messageBox, setMessage, sectionCard, textField } from './form-helpers.js';

function formatDate(iso) {
  return new Date(iso).toLocaleString(getLocale() === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

function describeError(error) {
  if (error instanceof SyncConflictError) return t('sync.conflict');
  return t('sync.error', { message: error.message });
}

/**
 * Repository connection (snapshot sync) and Dusur client lookup.
 * Both use the same repository settings and token.
 * @returns {HTMLElement[]} two cards: sync and Dusur clients
 */
export function renderRepositoryPanels(ctx) {
  const storage = globalThis.localStorage;
  const session = globalThis.sessionStorage;
  const format = (value) => formatNumber(value, { numerals: ctx.preferences.numerals });

  const loaded = loadRepoConfig(storage);
  let syncState = loadSyncState(storage);
  let links = loadDusurLinks(storage);
  const remembered = readSessionToken(session);

  const owner = textField(t('sync.owner'), { id: 'sync-owner', value: loaded.config.owner, ltr: true });
  const repo = textField(t('sync.repo'), { id: 'sync-repo', value: loaded.config.repo, ltr: true });
  const branch = textField(t('sync.branch'), { id: 'sync-branch', value: loaded.config.branch, ltr: true });
  const path = textField(t('sync.path'), { id: 'sync-path', value: loaded.config.path, ltr: true });
  const clientsFolder = textField(t('sync.clientsFolder'), {
    id: 'sync-clients',
    value: loaded.config.clientsFolder ?? DEFAULT_CLIENTS_FOLDER,
    ltr: true,
  });
  const token = textField(t('sync.token'), {
    id: 'sync-token',
    value: remembered ?? '',
    type: 'password',
    ltr: true,
    autocomplete: 'new-password',
  });
  const remember = h('input', { type: 'checkbox', id: 'sync-remember', checked: remembered ? true : undefined });

  const saveButton = h('button', { type: 'button' }, t('sync.save'));
  const testButton = h('button', { type: 'button' }, t('sync.test'));
  const pushButton = h('button', { type: 'button', class: 'primary' }, t('sync.push'));
  const pullButton = h('button', { type: 'button' }, t('sync.pull'));
  const fetchButton = h('button', { type: 'button', class: 'primary' }, t('dusur.fetch'));
  const controls = [saveButton, testButton, pushButton, pullButton, fetchButton];

  const message = messageBox();
  const statusLine = h('p', { class: 'muted' });
  const clientId = textField(t('dusur.clientId'), { id: 'dusur-client-id', ltr: true, placeholder: 'DS-CL-1234' });
  const secretKey = textField(t('dusur.secretKey'), { id: 'dusur-secret', type: 'password', ltr: true });
  const dusurMessage = messageBox();
  const details = h('div', { class: 'client-details' });
  const linkList = h('ul', { class: 'link-list' });

  let busy = false;
  async function guarded(target, action) {
    if (busy) return;
    busy = true;
    controls.forEach((control) => {
      control.disabled = true;
    });
    setMessage(target, '', t('sync.busy'));
    try {
      await action();
    } catch (error) {
      setMessage(target, 'error', describeError(error));
    } finally {
      busy = false;
      controls.forEach((control) => {
        control.disabled = false;
      });
    }
  }

  const readConfig = () => ({
    owner: owner.input.value,
    repo: repo.input.value,
    branch: branch.input.value,
    path: path.input.value,
    clientsFolder: clientsFolder.input.value,
  });

  function validConfig(target) {
    const check = validateRepoConfig(readConfig());
    if (!check.valid) {
      setMessage(target, 'error', t('sync.invalidConfig', { message: check.errors.join(' ') }));
      return null;
    }
    return check.value;
  }

  function readToken(target) {
    const value = token.input.value.trim();
    if (!value) {
      setMessage(target, 'error', t('sync.noToken'));
      return null;
    }
    if (remember.checked) {
      writeSessionToken(value, session);
    } else {
      clearSessionToken(session);
    }
    return value;
  }

  async function refreshStatus() {
    if (!ctx.db) {
      statusLine.textContent = t('data.noDb');
      return;
    }
    const config = validateRepoConfig(readConfig()).value;
    const info = await getLocalSyncStatus({ db: ctx.db, config, state: syncState });
    statusLine.textContent = t('sync.statusLine', {
      when: info.lastSyncedAt ? formatDate(info.lastSyncedAt) : t('sync.never'),
      changes: info.localChanged ? t('sync.yes') : t('sync.no'),
      records: format(info.localRecords),
    });
  }
  const refreshSafely = () =>
    refreshStatus().catch((error) => setMessage(message, 'error', describeError(error)));

  saveButton.addEventListener('click', () => {
    const result = saveRepoConfig(readConfig(), storage);
    if (!result.ok) {
      const text = result.reason === 'storage'
        ? t('sync.storageFailed')
        : t('sync.invalidConfig', { message: result.errors.join(' ') });
      setMessage(message, 'error', text);
      return;
    }
    setMessage(message, 'success', t('sync.configSaved'));
    refreshSafely();
  });

  testButton.addEventListener('click', () =>
    guarded(message, async () => {
      const config = validConfig(message);
      if (!config) return;
      const value = readToken(message);
      if (!value) return;
      const info = await testConnection({ config, token: value });
      setMessage(
        message,
        'success',
        `${t('sync.connected', { repo: `${config.owner}/${config.repo}`, branch: config.branch })} ${
          info.canPush ? t('sync.canWrite') : t('sync.cannotWrite')
        }`,
      );
    }),
  );

  pushButton.addEventListener('click', () =>
    guarded(message, async () => {
      const config = validConfig(message);
      if (!config) return;
      const value = readToken(message);
      if (!value) return;
      if (!ctx.db) throw new Error(t('data.noDb'));
      const where = `${config.owner}/${config.repo}:${config.path}`;
      if (!window.confirm(t('sync.pushConfirm', { target: where, branch: config.branch }))) {
        setMessage(message, '', t('sync.cancelled'));
        return;
      }
      let result;
      try {
        result = await pushSnapshot({ db: ctx.db, config, token: value, state: syncState });
      } catch (error) {
        if (!(error instanceof SyncConflictError)) throw error;
        if (!window.confirm(t('sync.forcePrompt'))) {
          setMessage(message, 'error', t('sync.conflict'));
          return;
        }
        result = await pushSnapshot({ db: ctx.db, config, token: value, state: syncState, force: true });
      }
      syncState = result.state;
      saveSyncState(syncState, storage);
      setMessage(message, 'success', t('sync.pushed', { records: format(result.records), path: config.path }));
      await refreshStatus();
    }),
  );

  pullButton.addEventListener('click', () =>
    guarded(message, async () => {
      const config = validConfig(message);
      if (!config) return;
      const value = readToken(message);
      if (!value) return;
      if (!ctx.db) throw new Error(t('data.noDb'));
      if (!window.confirm(t('sync.pullConfirm', { target: `${config.owner}/${config.repo}:${config.path}` }))) {
        setMessage(message, '', t('sync.cancelled'));
        return;
      }
      const result = await pullSnapshot({ db: ctx.db, config, token: value });
      syncState = result.state;
      saveSyncState(syncState, storage);
      ctx.refresh({ kind: 'success', key: 'sync.pulled', params: { records: format(result.records), path: config.path } });
    }),
  );

  function addLink(id) {
    if (!links.some((link) => link.clientId === id)) {
      links = [...links, { clientId: id }];
      saveDusurLinks(links, storage);
    }
    renderLinks();
  }

  function removeLink(id) {
    links = links.filter((link) => link.clientId !== id);
    saveDusurLinks(links, storage);
    renderLinks();
  }

  function renderLinks() {
    linkList.replaceChildren();
    if (links.length === 0) {
      linkList.append(h('li', { class: 'muted' }, t('dusur.noLinks')));
      return;
    }
    for (const link of links) {
      linkList.append(
        h(
          'li',
          {},
          h('code', { dir: 'ltr' }, link.clientId),
          ' ',
          h('button', { type: 'button', onclick: () => { clientId.input.value = link.clientId; } }, t('dusur.select')),
          ' ',
          h('button', { type: 'button', onclick: () => removeLink(link.clientId) }, t('dusur.remove')),
        ),
      );
    }
  }

  function renderDetails(record) {
    const rows = Object.entries(record.payload).map(([key, value]) =>
      h(
        'tr',
        {},
        h('th', {}, key),
        h('td', {}, value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value)),
      ),
    );
    details.replaceChildren(
      h('p', { class: 'muted' }, t('dusur.source', { path: record.path, fetchedAt: formatDate(record.fetchedAt) })),
      h('div', { class: 'table-wrap' }, h('table', {}, h('tbody', {}, rows))),
    );
  }

  fetchButton.addEventListener('click', () =>
    guarded(dusurMessage, async () => {
      const config = validConfig(dusurMessage);
      if (!config) return;
      const value = readToken(dusurMessage);
      if (!value) return;
      const id = clientId.input.value.trim();
      try {
        const record = await fetchClientRecord({ config, token: value, clientId: id, secretKey: secretKey.input.value });
        addLink(id);
        renderDetails(record);
        setMessage(dusurMessage, 'success', t('dusur.loaded', { id }));
      } finally {
        secretKey.input.value = ''; // the key is kept only for this request
      }
    }),
  );

  controls.push(saveButton, testButton, pushButton, pullButton, fetchButton);
  renderLinks();
  refreshSafely();

  const syncCard = sectionCard(
    t('sync.title'),
    t('sync.intro'),
    h(
      'div',
      { class: 'form-grid' },
      owner.element,
      repo.element,
      branch.element,
      path.element,
      clientsFolder.element,
      token.element,
    ),
    h('label', { class: 'checkbox', for: 'sync-remember' }, remember, h('span', {}, t('sync.remember'))),
    h('div', { class: 'button-row' }, saveButton, testButton, pushButton, pullButton),
    statusLine,
    message,
  );

  const dusurCard = sectionCard(
    t('dusur.title'),
    t('dusur.intro'),
    h('div', { class: 'form-grid' }, clientId.element, secretKey.element),
    h('div', { class: 'button-row' }, fetchButton),
    dusurMessage,
    details,
    h('h3', {}, t('dusur.linked')),
    linkList,
  );

  return [syncCard, dusurCard];
}
