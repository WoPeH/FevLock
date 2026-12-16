<script lang="ts">
  // The main window (US-14): sidebar, entry list, details/edit panel and status bar.
  // It owns the view, the search, the selection and the panel, and runs every entry
  // action (US-04 to US-11) and the save-problem actions (US-17).
  // On Android the same logic gets the phone layout (US-16): app bar, list, bottom bar
  // (All / Favorites / Groups), + button, and full-screen details and forms that the
  // system back gesture closes.
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { cubicIn, cubicOut } from 'svelte/easing';
  import Button from '../components/Button.svelte';
  import ConfirmDialog from '../components/ConfirmDialog.svelte';
  import ContextMenu, { type MenuItem } from '../components/ContextMenu.svelte';
  import EntryDetailPanel from '../components/EntryDetail.svelte';
  import EntryForm from '../components/EntryForm.svelte';
  import EntryList from '../components/EntryList.svelte';
  import GroupList from '../components/GroupList.svelte';
  import Icon from '../components/Icon.svelte';
  import Logo from '../components/Logo.svelte';
  import SaveBanner from '../components/SaveBanner.svelte';
  import SearchField from '../components/SearchField.svelte';
  import Toasts from '../components/Toasts.svelte';
  import {
    api,
    BACK_EVENT,
    onClipboardCleared,
    subscribe,
    toCommandError,
    type ChangeResult,
    type EntryDetail,
    type EntryInput,
    type EntrySummary,
    type GroupInfo,
    type SaveProblem,
    type SearchHit,
    type VaultOverview,
    type View,
  } from '../lib/api';
  import { isEditable } from '../lib/shortcuts';
  import { CLIPBOARD_MS, toasts, UNDO_MS } from '../lib/toasts.svelte';
  import { prefersReducedMotion } from '../lib/motion';
  import { entryDrag } from '../lib/entryDrag.svelte';
  import { avatarColour, avatarLetter } from '../lib/avatar';
  import { isAndroid } from '../lib/platform';

  interface Props {
    overview: VaultOverview;
    onlock: () => void;
    /** Every action returns the new overview (counts, save state); App keeps it. */
    onoverview: (overview: VaultOverview) => void;
    /** Goes up when the vault's data was replaced outside this screen (a recovery choice
     *  right after unlock, US-02 AC 11): the entries load again. */
    reloads?: number;
  }

  let { overview, onlock, onoverview, reloads = 0 }: Props = $props();

  type PanelMode = 'closed' | 'detail' | 'add' | 'edit';

  let view = $state<View>({ kind: 'all' });
  let entries = $state<EntrySummary[]>([]);
  let loaded = $state(false);
  let selectedId = $state<string | null>(null);
  let panel = $state<PanelMode>('closed');
  let detail = $state<EntryDetail | null>(null);
  let addedId = $state<string | null>(null);
  let formBusy = $state(false);
  let formError = $state<string | null>(null);
  /** A row to open once the open form was closed (it may ask first). */
  let pendingOpen: string | null = null;
  let menu = $state<{ id: string; x: number; y: number } | null>(null);
  /** "Saving…" shows only when a save takes longer than 300 ms (US-17 table). */
  let saving = $state(false);
  let bannerBusy = $state(false);
  let bannerError = $state<string | null>(null);
  let externalChange = $state(false);
  let conflictOpen = $state(false);
  let list = $state<EntryList>();
  let form = $state<EntryForm>();
  let searchField = $state<SearchField>();
  let groupList = $state<GroupList>();
  /** All entries, Favorites and the groups scroll together, under one highlight. */
  let sidebarScroll = $state<HTMLDivElement>();
  /** The active item's place, for the highlight that glides between items (US-15). */
  let indicator = $state<{ top: number; left: number; width: number; height: number; for: string } | null>(null);
  /** No glide for the first placement: the highlight starts where it belongs. */
  let indicatorReady = $state(false);
  let groupMenu = $state<{ id: string; x: number; y: number } | null>(null);
  /** Phone: the app bar's ⋮ menu (US-16 AC 12). */
  let moreMenu = $state(false);
  /** The group waiting for "Delete group?" (US-12 AC 5). */
  let deletingGroup = $state<GroupInfo | null>(null);
  let groupBusy = $state(false);

  /** The phone layout (US-16). Read once: the platform doesn't change. */
  const mobile = isAndroid;
  /** Phone: toasts sit above what is at the bottom of the screen: the bottom bar and the
   *  + button on the list, Cancel and Save on a form. The details have nothing there, so their
   *  toasts sit at the bottom, clear of the large copy buttons on a short screen (D-05). */
  const toastBottom = $derived(
    panel === 'detail' ? 'var(--space-4)' : 'calc(var(--bottom-nav-height) + var(--fab-size) + 2 * var(--space-4))',
  );
  /** Phone: the Groups tab shows the list of groups (AC 2) until one is opened. */
  let showGroups = $state(false);

  // ----- Search (US-11) --------------------------------------------------------------
  // Only kept here, in memory, while the vault is open (AC 8).

  /** What is in the search field. */
  let query = $state('');
  /** Results shown, or `null` when no search is active (the view's entries are shown). */
  let results = $state<SearchHit[] | null>(null);
  /** The query `results` belong to; it can lag one key press behind `query`. */
  let resultsQuery = $state<string | null>(null);
  /** Numbers each search, so an answer to an older query is dropped (AC 10). */
  let searchSeq = 0;

  const searching = $derived(results !== null);
  /** What the list shows: search results (all entries, AC 3) or the view. */
  const shown = $derived<EntrySummary[]>(results ?? entries);

  const defaultGroupId = $derived(overview.groups.find((g) => g.isDefault)?.id ?? overview.groups[0]?.id ?? '');
  const viewTitle = $derived(
    searching
      ? 'Results'
      : view.kind === 'all'
      ? 'All entries'
      : view.kind === 'favorites'
        ? 'Favorites'
        : (overview.groups.find((g) => view.kind === 'group' && g.id === view.id)?.name ?? 'Group'),
  );
  const countText = $derived(`${overview.entryCount} ${overview.entryCount === 1 ? 'entry' : 'entries'}`);
  const saveState = $derived(saving ? 'saving' : overview.saveState);
  const shownDetail = $derived(detail && detail.id === selectedId ? detail : null);
  const panelKey = $derived(panel === 'add' ? 'add' : `${panel}-${shownDetail?.id ?? 'none'}`);

  // ----- Loading -------------------------------------------------------------------

  async function loadEntries() {
    try {
      entries = await api.listEntries(view);
      loaded = true;
    } catch (e) {
      showError(e);
    }
  }

  // A new view (sidebar) loads its entries, and so does data replaced from outside.
  $effect(() => {
    void reloads;
    void api.listEntries(view).then(
      (list) => {
        entries = list;
        loaded = true;
      },
      (e) => showError(e),
    );
  });

  /** After a change: reload the view, and the results if a search is shown. */
  async function refresh() {
    await loadEntries();
    if (query.trim() !== '') await runSearch(query);
  }

  async function runSearch(q: string) {
    const seq = ++searchSeq;
    try {
      const hits = await api.searchEntries(q);
      if (seq !== searchSeq) return;
      results = hits;
      resultsQuery = q;
    } catch (e) {
      if (seq === searchSeq) showError(e);
    }
  }

  function onSearchInput(value: string) {
    query = value;
    if (value.trim() === '') dropResults();
    else void runSearch(value);
  }

  /** Back to the view; an answer still on its way is ignored. */
  function dropResults() {
    searchSeq += 1;
    results = null;
    resultsQuery = null;
  }

  /** Esc or × (AC 6): the previous view comes back. */
  function clearSearch() {
    query = '';
    dropResults();
  }

  async function loadDetail(id: string) {
    try {
      const next = await api.entryDetail(id);
      if (selectedId === id) detail = next;
    } catch (e) {
      showError(e);
    }
  }

  function showError(e: unknown) {
    toasts.show({ kind: 'error', message: toCommandError(e).message, duration: 5000 });
  }

  /** Runs a change and shows "Saving…" if it takes longer than 300 ms. */
  async function change<T>(work: () => Promise<T>): Promise<T> {
    const timer = setTimeout(() => (saving = true), 300);
    try {
      return await work();
    } finally {
      clearTimeout(timer);
      saving = false;
    }
  }

  function applyResult(result: { overview: VaultOverview }) {
    bannerError = null;
    onoverview(result.overview);
  }

  // ----- Selection and panel ----------------------------------------------------------

  function setView(next: View) {
    if (formOpen()) return form?.requestCancel();
    clearSearch();
    view = next;
    selectedId = null;
    closePanel(false);
  }

  function formOpen() {
    return panel === 'add' || panel === 'edit';
  }

  function select(id: string) {
    if (formOpen()) return;
    selectedId = id;
    // An open details panel follows the selection.
    if (panel === 'detail') void loadDetail(id);
  }

  function openDetail(id: string) {
    if (formOpen()) {
      if (id !== (panel === 'edit' ? detail?.id : null)) {
        pendingOpen = id;
        form?.requestCancel();
      }
      return;
    }
    selectedId = id;
    panel = 'detail';
    void loadDetail(id);
  }

  function closePanel(focusList = true) {
    panel = 'closed';
    detail = null;
    formError = null;
    // On the phone, focusing the list would only bring up a focus mark.
    if (focusList && !mobile) list?.focus();
  }

  function openAdd() {
    if (formOpen()) return;
    formError = null;
    panel = 'add';
  }

  async function openEdit(id: string) {
    if (formOpen()) return;
    selectedId = id;
    if (detail?.id !== id) await loadDetail(id);
    if (detail?.id === id) {
      formError = null;
      panel = 'edit';
    }
  }

  function formCancelled() {
    formError = null;
    const next = pendingOpen;
    pendingOpen = null;
    if (next) {
      panel = 'closed';
      openDetail(next);
    } else if (panel === 'edit' && detail) {
      panel = 'detail';
    } else {
      closePanel();
    }
  }

  // ----- Changes (US-05, US-07, US-08) -----------------------------------------------

  function flash(id: string) {
    addedId = id;
    setTimeout(() => {
      if (addedId === id) addedId = null;
    }, 1000);
  }

  async function save(input: EntryInput, changed: boolean) {
    formError = null;
    if (panel === 'edit' && !changed) {
      // US-07 AC 8: back to details, nothing written.
      panel = 'detail';
      return;
    }
    formBusy = true;
    try {
      if (panel === 'add') {
        const result = await change(() => api.addEntry(input));
        applyResult(result);
        const id = result.id as string;
        // A new entry may not match the search; show it in its view instead.
        clearSearch();
        flash(id);
        await loadEntries();
        selectedId = id;
        await loadDetail(id);
        panel = 'detail';
        await tick();
        list?.reveal(id);
      } else if (detail) {
        const id = detail.id;
        const result = await change(() => api.updateEntry(id, input));
        applyResult(result);
        await refresh();
        await loadDetail(id);
        panel = 'detail';
        await tick();
        list?.reveal(id);
      }
    } catch (e) {
      formError = toCommandError(e).message;
    } finally {
      formBusy = false;
    }
  }

  async function remove(id: string) {
    try {
      const result = await change(() => api.deleteEntry(id));
      applyResult(result);
      if (selectedId === id) {
        selectedId = null;
        if (panel !== 'closed') closePanel(false);
      }
      await refresh();
      toasts.show({
        kind: 'undo',
        message: 'Entry deleted',
        duration: UNDO_MS,
        action: { label: 'Undo', testid: 'toast-undo', run: () => void undo(id) },
      });
    } catch (e) {
      showError(e);
    }
  }

  async function undo(id: string) {
    try {
      const result: ChangeResult = await change(() => api.undoDelete(id));
      applyResult(result);
      flash(id);
      await refresh();
      selectedId = id;
      await tick();
      list?.reveal(id);
    } catch (e) {
      showError(e);
    }
  }

  // ----- Groups (US-12) ---------------------------------------------------------------

  /** A new group is selected at once, so you land in its (empty) view. */
  async function createGroup(name: string): Promise<string | null> {
    try {
      const result = await change(() => api.addGroup(name));
      applyResult(result);
      if (!formOpen() && result.id) setView({ kind: 'group', id: result.id });
      return null;
    } catch (e) {
      return toCommandError(e).message;
    }
  }

  async function renameGroup(id: string, name: string): Promise<string | null> {
    try {
      applyResult(await change(() => api.renameGroup(id, name)));
      return null;
    } catch (e) {
      return toCommandError(e).message;
    }
  }

  /** An empty group goes at once; one with entries asks first (AC 5). */
  function requestDeleteGroup(id: string) {
    const group = overview.groups.find((g) => g.id === id);
    if (!group || group.isDefault) return;
    if (group.entryCount > 0) deletingGroup = group;
    else void deleteGroup(group);
  }

  async function deleteGroup(group: GroupInfo) {
    const target = overview.groups.find((g) => g.isDefault);
    groupBusy = true;
    try {
      applyResult(await change(() => api.deleteGroup(group.id)));
      deletingGroup = null;
      if (view.kind === 'group' && view.id === group.id) {
        // Show where the entries went. The selection and the panel stay: the entries
        // still exist, only their group changed.
        clearSearch();
        view = { kind: 'group', id: defaultGroupId };
      } else {
        await refresh();
      }
      if (panel === 'detail' && selectedId) await loadDetail(selectedId);
      const moved = group.entryCount;
      toasts.show({
        kind: 'info',
        message:
          moved === 0
            ? 'Group deleted'
            : `Group deleted. ${moved} ${moved === 1 ? 'entry' : 'entries'} moved to ${target?.name ?? 'the default group'}`,
        duration: 4000,
      });
    } catch (e) {
      deletingGroup = null;
      showError(e);
    } finally {
      groupBusy = false;
    }
  }

  /** A row dropped on a group (AC 9). In that group's old view the row leaves. */
  async function moveEntry(id: string, groupId: string) {
    const name = overview.groups.find((g) => g.id === groupId)?.name ?? 'the group';
    if (panel === 'edit' && detail?.id === id) {
      // The form would put the old group back on save.
      toasts.show({ kind: 'info', message: 'Save or cancel the edit first', duration: 3000 });
      return;
    }
    try {
      applyResult(await change(() => api.moveEntry(id, groupId)));
      await refresh();
      if (panel === 'detail' && detail?.id === id) await loadDetail(id);
      toasts.show({ kind: 'info', message: `Moved to ${name}`, duration: 3000 });
    } catch (e) {
      showError(e);
    }
  }

  function groupMenuItems(id: string): MenuItem[] {
    const isDefault = overview.groups.find((g) => g.id === id)?.isDefault ?? false;
    return [
      { label: 'Rename', testid: 'menu-rename-group', run: () => groupList?.startRename(id) },
      {
        label: 'Delete',
        testid: 'menu-delete-group',
        run: () => requestDeleteGroup(id),
        danger: !isDefault,
        disabled: isDefault,
        hint: isDefault ? "The default group can't be deleted" : undefined,
      },
    ];
  }

  // ----- Favorites (US-13) -----------------------------------------------------------

  /** Favorite changes go to Rust one after another, so the last click always wins. */
  let favoriteQueue: Promise<unknown> = Promise.resolve();

  /** The heart changes at once (US-15 AC 3); in *Favorites* a removed row leaves (AC 5). */
  function showFavorite(id: string, favorite: boolean) {
    const patch = <T extends EntrySummary>(list: T[]): T[] =>
      list.map((e) => (e.id === id ? { ...e, favorite } : e));
    entries =
      view.kind === 'favorites' && !favorite ? entries.filter((e) => e.id !== id) : patch(entries);
    if (results) results = patch(results);
    if (detail?.id === id) detail = { ...detail, favorite };
  }

  function setFavorite(id: string, favorite: boolean) {
    // Back on in *Favorites* (from the panel): the row returns once Rust has it.
    const returns = view.kind === 'favorites' && favorite && !entries.some((e) => e.id === id);
    showFavorite(id, favorite);
    const request = favoriteQueue.then(() => change(() => api.setFavorite(id, favorite)));
    favoriteQueue = request.catch(() => {});
    void request.then(
      async (result) => {
        applyResult(result);
        if (returns) {
          flash(id);
          await loadEntries();
        }
      },
      async (e) => {
        showError(e);
        // Show what Rust really has.
        await refresh();
        if (detail?.id === id) await loadDetail(id);
      },
    );
  }

  function isFavorite(id: string): boolean {
    return shown.find((e) => e.id === id)?.favorite ?? (detail?.id === id && detail.favorite);
  }

  // ----- Clipboard (US-09) -----------------------------------------------------------

  async function copy(id: string, what: 'username' | 'password') {
    try {
      await (what === 'username' ? api.copyUsername(id) : api.copyPassword(id));
      copied(what);
    } catch (e) {
      const error = toCommandError(e);
      toasts.show({
        kind: 'error',
        message: error.code === 'NothingToCopy' ? `This entry has no ${what}` : error.message,
        duration: 4000,
      });
    }
  }

  function copied(what: 'username' | 'password') {
    toasts.show({
      kind: 'copy',
      message: `${what === 'password' ? 'Password' : 'Username'} copied — clears in 30s`,
      duration: CLIPBOARD_MS,
    });
  }

  // The id is captured here: choosing an item closes the menu (menu = null) first.
  function menuItemsFor(id: string): MenuItem[] {
    const favorite = isFavorite(id);
    return [
      { label: 'Copy username', testid: 'menu-copy-username', run: () => void copy(id, 'username') },
      { label: 'Copy password', testid: 'menu-copy-password', run: () => void copy(id, 'password') },
      {
        label: favorite ? 'Remove from favorites' : 'Add to favorites',
        testid: 'menu-favorite',
        run: () => setFavorite(id, !favorite),
      },
      { label: 'Edit', testid: 'menu-edit', run: () => void openEdit(id) },
      { label: 'Delete', testid: 'menu-delete', run: () => void remove(id), danger: true },
    ];
  }

  // ----- Save problems (US-17) -------------------------------------------------------

  // A new conflict opens the dialog (AC 6). Each failed save brings a new problem object.
  let lastProblem: SaveProblem | null = null;
  $effect(() => {
    const problem = overview.saveProblem;
    if (problem !== lastProblem) {
      if (problem?.kind === 'conflict') conflictOpen = true;
      lastProblem = problem;
    }
  });

  async function bannerAction(work: () => Promise<VaultOverview | null>): Promise<boolean> {
    bannerBusy = true;
    bannerError = null;
    try {
      const next = await change(work);
      if (next) {
        onoverview(next);
        return true;
      }
      return false;
    } catch (e) {
      bannerError = toCommandError(e).message;
      return false;
    } finally {
      bannerBusy = false;
    }
  }

  /**
   * "Save a copy…" (US-16 AC 12, 13): a backup in a file the user picks. Not through
   * `change()`: the picker can stay open a long time, and that isn't "Saving…".
   */
  async function saveBackup() {
    moreMenu = false;
    try {
      const next = await api.saveBackupCopy();
      if (next) {
        onoverview(next);
        toasts.show({ kind: 'info', message: 'Copy saved', duration: 3000 });
      }
    } catch (e) {
      toasts.show({ kind: 'error', message: toCommandError(e).message, duration: 5000 });
    }
  }

  async function dismissStoredOnlyHere() {
    try {
      onoverview(await api.dismissStoredOnlyHere());
    } catch (e) {
      toasts.show({ kind: 'error', message: toCommandError(e).message, duration: 5000 });
    }
  }

  async function reload() {
    const ok = await bannerAction(() => api.reloadVault());
    // `null`: the file could not be read and Rust locked the vault; App switches screens.
    if (ok) {
      externalChange = false;
      if (formOpen()) panel = 'closed';
      await refresh();
      if (selectedId && shown.some((e) => e.id === selectedId)) {
        if (panel === 'detail') await loadDetail(selectedId);
      } else {
        selectedId = null;
        closePanel(false);
      }
    }
  }

  async function resolveConflict(choice: 'overwrite' | 'copy' | 'cancel') {
    if (choice === 'cancel') {
      conflictOpen = false;
      return;
    }
    const done = await bannerAction(() => (choice === 'overwrite' ? api.forceSave() : api.saveCopyAs()));
    if (done) conflictOpen = false;
  }

  // US-17 AC 7: check for outside changes when the window gets focus, or the page is shown
  // again: Android's WebView fires only `visibilitychange` when the app comes back to the
  // foreground, never `focus`.
  async function checkOutsideChange() {
    if (overview.saveState !== 'saved') return;
    try {
      externalChange = await api.checkExternalChange();
    } catch {
      // Not worth bothering the user; the next save checks again.
    }
  }

  // ----- Keyboard (TD-03) ------------------------------------------------------------

  function onWindowKeydown(event: KeyboardEvent) {
    // Shortcuts are off while a dialog is open.
    if (document.querySelector('[aria-modal="true"]')) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (mod && !event.altKey && !event.shiftKey && key === 'n') {
      event.preventDefault();
      openAdd();
    } else if (mod && !event.altKey && !event.shiftKey && key === 'f') {
      event.preventDefault();
      menu = null;
      searchField?.focus();
    } else if (mod && !event.altKey && !event.shiftKey && key === 'e' && !isEditable(event.target)) {
      event.preventDefault();
      if (selectedId) void openEdit(selectedId);
    } else if (key === 'Escape' && !mod) {
      if (menu) menu = null;
      else if (groupMenu) groupMenu = null;
      else if (formOpen()) form?.requestCancel();
      else if (panel === 'detail') closePanel();
      else if (query !== '') clearSearch();
    }
  }

  onMount(() =>
    subscribe(
      onClipboardCleared(() => {
        toasts.dismissKind('copy');
      }),
    ),
  );

  // ----- Sidebar keyboard (US-14 AC 5) -------------------------------------------------
  // The views (All entries, Favorites, the groups) are one Tab stop, the active one.
  // ↑/↓ move to the previous/next view and show it, Home/End to the first/last,
  // like the arrows in the entry list. The item scrolls into sight.

  function onSidebarKeydown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const target = event.target as HTMLElement;
    if (!target.matches('[data-nav-item]') || !sidebarScroll) return;
    const items = [...sidebarScroll.querySelectorAll<HTMLElement>('[data-nav-item]')];
    const index = items.indexOf(target);
    const next =
      event.key === 'ArrowDown'
        ? items[Math.min(items.length - 1, index + 1)]
        : event.key === 'ArrowUp'
          ? items[Math.max(0, index - 1)]
          : event.key === 'Home'
            ? items[0]
            : event.key === 'End'
              ? items[items.length - 1]
              : undefined;
    if (!next) return;
    event.preventDefault();
    if (next === target) return;
    next.focus();
    next.scrollIntoView?.({ block: 'nearest' });
    next.click();
  }

  // ----- Sidebar highlight (US-15 "Sidebar") ------------------------------------------

  /** Puts the highlight behind the item with `aria-current="page"`, or hides it. */
  function placeIndicator() {
    const active = sidebarScroll?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) {
      indicator = null;
      return;
    }
    const box = active.getBoundingClientRect();
    const root = (sidebarScroll as HTMLDivElement).getBoundingClientRect();
    indicator = {
      // In the scroll area's content, so it scrolls with the items.
      top: box.top - root.top + (sidebarScroll as HTMLDivElement).scrollTop,
      left: box.left - root.left,
      width: box.width,
      height: box.height,
      for: active.dataset.groupId ?? active.dataset.testid ?? '',
    };
    if (!indicatorReady) requestAnimationFrame(() => (indicatorReady = true));
  }

  // Any change in there (view, group added, renamed, deleted, a name field opened)
  // moves the highlight; so does a size change.
  $effect(() => {
    const root = sidebarScroll;
    if (!root) return;
    untrack(placeIndicator);
    const mutations = new MutationObserver(placeIndicator);
    mutations.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current'] });
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(placeIndicator) : null;
    resize?.observe(root);
    return () => {
      mutations.disconnect();
      resize?.disconnect();
    };
  });

  // ----- Phone layout (US-16) ---------------------------------------------------------

  type Tab = 'all' | 'favorites' | 'groups';
  const TABS: { id: Tab; label: string; icon: 'list' | 'heart' | 'folder' }[] = [
    { id: 'all', label: 'All', icon: 'list' },
    { id: 'favorites', label: 'Favorites', icon: 'heart' },
    { id: 'groups', label: 'Groups', icon: 'folder' },
  ];
  const tab = $derived<Tab>(showGroups || view.kind === 'group' ? 'groups' : view.kind);
  const mobileTitle = $derived(showGroups ? 'Groups' : viewTitle);
  /** A group opened from the Groups tab: back returns to the list of groups. */
  const inGroup = $derived(view.kind === 'group' && !showGroups);

  function showTab(next: Tab) {
    menu = null;
    if (next === 'groups') {
      clearSearch();
      selectedId = null;
      closePanel(false);
      showGroups = true;
    } else {
      showGroups = false;
      setView({ kind: next });
    }
  }

  /** Swipe left deletes (with Undo), swipe right copies the password (AC 5). */
  function onSwipe(id: string, direction: 'left' | 'right') {
    if (direction === 'left') void remove(id);
    else void copy(id, 'password');
  }

  function openGroup(id: string) {
    showGroups = false;
    setView({ kind: 'group', id });
  }

  // The system back gesture (AC 3, AC 15). While a layer is open (a menu, the form, the
  // details screen, a search, a group opened from the Groups tab), MainActivity hands back
  // to the page as the `fevlock-back` event, and the top layer closes. With none, it moves
  // the app to the background (it doesn't lock, US-03 decides that).
  // No browser history is used: Chromium skips entries a page adds without a tap, so an
  // entry added again after a back that only closed the generator made the next back
  // leave the app.
  const layerOpen = $derived(
    mobile && (inGroup || query !== '' || panel !== 'closed' || !!menu || !!groupMenu || moreMenu),
  );
  /** What MainActivity should know, and what it was last told. */
  let backWanted = false;
  let backTold: boolean | null = null;
  let backSending = false;

  /** One call at a time, so the answers can't arrive at Android out of order. */
  async function tellBack() {
    if (backSending) return;
    backSending = true;
    try {
      while (backTold !== backWanted) {
        const open = backWanted;
        await api.setBackLayers(open);
        backTold = open;
      }
    } catch {
      // Not on Android (component tests): nothing to tell.
    } finally {
      backSending = false;
    }
  }

  $effect(() => {
    if (!mobile) return;
    backWanted = layerOpen;
    untrack(() => void tellBack());
  });

  $effect(() => {
    if (!mobile) return;
    const onBack = () => closeTopLayer();
    window.addEventListener(BACK_EVENT, onBack);
    return () => window.removeEventListener(BACK_EVENT, onBack);
  });

  /** What back does, top layer first. */
  function closeTopLayer() {
    if (menu) menu = null;
    else if (groupMenu) groupMenu = null;
    else if (moreMenu) moreMenu = false;
    else if (formOpen()) form?.requestCancel();
    else if (panel === 'detail') closePanel(false);
    else if (query !== '') clearSearch();
    else if (inGroup) showGroups = true;
  }

  /** The back arrows on screen do what the system back does. */
  function goBack() {
    closeTopLayer();
  }

  function screenIn(node: Element) {
    if (prefersReducedMotion()) return fade(node, { duration: 120 });
    // The add form comes up as a sheet (AC 4); details slide in from the side (AC 3).
    return panel === 'add'
      ? fly(node, { y: '100%', duration: 260, easing: cubicOut, opacity: 1 })
      : fly(node, { x: '100%', duration: 240, easing: cubicOut, opacity: 1 });
  }

  function screenOut(node: Element) {
    if (prefersReducedMotion()) return fade(node, { duration: 100 });
    return (node as HTMLElement).dataset.mode === 'add'
      ? fly(node, { y: '100%', duration: 200, easing: cubicIn, opacity: 1 })
      : fly(node, { x: '100%', duration: 200, easing: cubicIn, opacity: 1 });
  }

  // Locking ends "Undo" for good (US-08 AC 4); its toast must go too. On the phone, back
  // goes back to Android, so back on the unlock screen leaves.
  onDestroy(() => {
    toasts.clear();
    if (mobile) {
      backWanted = false;
      void tellBack();
    }
  });

  function panelIn(node: Element) {
    return prefersReducedMotion()
      ? fade(node, { duration: 120 })
      : fly(node, { x: 24, duration: 200, easing: cubicOut });
  }

  function panelOut(node: Element) {
    return prefersReducedMotion()
      ? fade(node, { duration: 100 })
      : fly(node, { x: 24, duration: 150, easing: cubicIn });
  }
</script>

<svelte:window onkeydown={onWindowKeydown} onfocus={() => void checkOutsideChange()} />
<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === 'visible') void checkOutsideChange();
  }}
/>

{#snippet banner()}
  <SaveBanner
    problem={overview.saveProblem}
    {externalChange}
    busy={bannerBusy}
    error={bannerError}
    onretry={() => void bannerAction(() => api.retrySave())}
    onforcesave={() => void bannerAction(() => api.forceSave())}
    onsaveagain={() => void bannerAction(() => api.saveAgainAs())}
    onsavecopy={() => void bannerAction(() => api.saveCopyAs())}
    onresolve={() => (conflictOpen = true)}
    onreload={() => void reload()}
    ondismissexternal={() => (externalChange = false)}
    storedOnlyHere={mobile && overview.storedOnlyHere === true}
    onbackup={() => void saveBackup()}
    ondismissstored={() => void dismissStoredOnlyHere()}
  />
{/snippet}

{#snippet listArea()}
  <div class="list-area">
    {#if searching && shown.length === 0}
      <div class="empty" data-testid="search-empty" in:fade={{ duration: 150 }}>
        <p class="title">No entries match '{resultsQuery}'</p>
        <p class="muted">Search looks at titles, usernames, websites and notes.</p>
      </div>
    {:else if !searching && loaded && entries.length === 0}
      <div class="empty" data-testid="list-empty" in:fade={{ duration: 150 }}>
        <p class="title">No entries yet</p>
        <p class="muted">Entries you add will show up here.</p>
        <Button variant="primary" testid="list-add-entry" onclick={openAdd}>Add entry</Button>
      </div>
    {:else}
      <EntryList
        bind:this={list}
        entries={shown}
        {selectedId}
        {addedId}
        filterKey={resultsQuery}
        onselect={select}
        onopen={openDetail}
        oncopyusername={(id) => void copy(id, 'username')}
        oncopypassword={(id) => void copy(id, 'password')}
        oncontextmenu={(id, x, y) => (menu = { id, x, y })}
        onfavorite={setFavorite}
        onmove={(id, groupId) => void moveEntry(id, groupId)}
        onswipe={mobile ? onSwipe : undefined}
      />
    {/if}
  </div>
{/snippet}

{#snippet panelContent(screen: boolean)}
  {#key panelKey}
    <div class="panel-layer" in:fade={{ duration: 160, delay: 60 }} out:fade={{ duration: 100 }}>
      {#if panel === 'add'}
        <EntryForm
          bind:this={form}
          mode="add"
          groups={overview.groups}
          initialGroupId={view.kind === 'group' ? view.id : defaultGroupId}
          busy={formBusy}
          error={formError}
          onsave={(input, changed) => void save(input, changed)}
          oncancel={formCancelled}
        />
      {:else if panel === 'edit' && shownDetail}
        <EntryForm
          bind:this={form}
          mode="edit"
          entry={shownDetail}
          groups={overview.groups}
          initialGroupId={shownDetail.groupId}
          busy={formBusy}
          error={formError}
          onsave={(input, changed) => void save(input, changed)}
          oncancel={formCancelled}
        />
      {:else if panel === 'detail' && shownDetail}
        {@const entry = shownDetail}
        <EntryDetailPanel
          {entry}
          {screen}
          groupName={overview.groups.find((g) => g.id === entry.groupId)?.name ?? ''}
          onedit={() => void openEdit(entry.id)}
          ondelete={() => void remove(entry.id)}
          onfavorite={(favorite) => setFavorite(entry.id, favorite)}
          onclose={screen ? goBack : () => closePanel()}
          oncopied={copied}
          onerror={(message) => toasts.show({ kind: 'error', message, duration: 4000 })}
        />
      {/if}
    </div>
  {/key}
{/snippet}

{#if mobile}
  <div class="phone" data-testid="screen-main" data-layout="phone">
    <header class="appbar">
      {#if inGroup}
        <button type="button" class="appbar-btn" aria-label="Back to groups" data-testid="appbar-back" onclick={goBack}>
          <Icon name="back" size={20} />
        </button>
      {/if}
      <h1 data-testid="list-title">{mobileTitle}</h1>
      {#if !showGroups && loaded}
        <span class="muted" data-testid="list-count">{shown.length}</span>
      {/if}
      <span class="spacer"></span>
      <button type="button" class="appbar-btn" aria-label="Lock" data-testid="appbar-lock" onclick={onlock}>
        <Icon name="lock" size={20} />
      </button>
      <button
        type="button"
        class="appbar-btn"
        aria-label="More"
        aria-haspopup="menu"
        data-testid="appbar-more"
        onclick={() => (moreMenu = true)}
      >
        <Icon name="more" size={20} />
      </button>
    </header>

    {@render banner()}

    {#if showGroups}
      <div class="groups-screen" data-testid="groups-screen">
        <GroupList
          bind:this={groupList}
          groups={overview.groups}
          activeId={null}
          touch
          onselect={openGroup}
          oncreate={createGroup}
          onrename={renameGroup}
          oncontextmenu={(id, x, y) => {
            menu = null;
            groupMenu = { id, x, y };
          }}
        />
      </div>
    {:else}
      <div class="search-row">
        <SearchField
          bind:this={searchField}
          value={query}
          oninput={onSearchInput}
          onclear={clearSearch}
          ondown={() => list?.focusFirst()}
        />
      </div>
      {@render listArea()}
      <button type="button" class="fab" aria-label="New entry" data-testid="fab-new-entry" onclick={openAdd}>
        <Icon name="plus" size={24} />
      </button>
    {/if}

    <nav class="bottom-nav" aria-label="Vault">
      {#each TABS as item (item.id)}
        <button
          type="button"
          class="tab"
          class:active={tab === item.id}
          aria-current={tab === item.id ? 'page' : undefined}
          data-testid="nav-{item.id}"
          onclick={() => showTab(item.id)}
        >
          <span class="tab-icon"><Icon name={item.icon} size={22} /></span>
          <span class="tab-label">{item.label}</span>
        </button>
      {/each}
    </nav>

    {#if panel !== 'closed'}
      <section class="screen" aria-label="Entry" data-testid="panel" data-mode={panel} in:screenIn out:screenOut>
        {@render panelContent(true)}
      </section>
    {/if}
  </div>
{:else}
<div class="shell" class:panel-open={panel !== 'closed'} data-testid="screen-main">
  <nav class="sidebar" aria-label="Vault">
    <div class="brand">
      <Logo size={22} />
      <span>FevLock</span>
    </div>

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="sidebar-scroll" bind:this={sidebarScroll} onkeydown={onSidebarKeydown}>
      {#if indicator}
        <span
          class="indicator"
          class:ready={indicatorReady}
          aria-hidden="true"
          data-testid="sidebar-indicator"
          data-for={indicator.for}
          style:width="{indicator.width}px"
          style:height="{indicator.height}px"
          style:transform="translate({indicator.left}px, {indicator.top}px)"
        ></span>
      {/if}
      <ul class="nav">
        <li>
          <button
            class="item"
            class:active={view.kind === 'all'}
            aria-current={view.kind === 'all' ? 'page' : undefined}
            tabindex={view.kind === 'all' ? 0 : -1}
            data-nav-item
            data-testid="sidebar-all"
            onclick={() => setView({ kind: 'all' })}
          >
            <span>All entries</span>
            <span class="count">{overview.entryCount}</span>
          </button>
        </li>
        <li>
          <button
            class="item"
            class:active={view.kind === 'favorites'}
            aria-current={view.kind === 'favorites' ? 'page' : undefined}
            tabindex={view.kind === 'favorites' ? 0 : -1}
            data-nav-item
            data-testid="sidebar-favorites"
            onclick={() => setView({ kind: 'favorites' })}
          >
            <span>Favorites</span>
            <span class="count" data-testid="sidebar-favorites-count">{overview.favoriteCount}</span>
          </button>
        </li>
      </ul>

      <hr />

      <div class="groups">
        <GroupList
          bind:this={groupList}
          groups={overview.groups}
          activeId={view.kind === 'group' ? view.id : null}
          onselect={(id) => setView({ kind: 'group', id })}
          oncreate={createGroup}
          onrename={renameGroup}
          oncontextmenu={(id, x, y) => {
            menu = null;
            groupMenu = { id, x, y };
          }}
        />
      </div>
    </div>

    <div class="bottom">
      <Button variant="ghost" testid="sidebar-new-entry" onclick={openAdd} title="New entry (Ctrl+N)">
        <Icon name="plus" /> New entry
      </Button>
      <Button variant="ghost" testid="sidebar-lock" onclick={onlock} title="Lock (Ctrl+L)">
        <Icon name="lock" /> Lock
      </Button>
    </div>
  </nav>

  <main class="content">
    <header class="list-header">
      <h1 data-testid="list-title">{viewTitle}</h1>
      {#if loaded}
        <span class="muted" data-testid="list-count">{shown.length}</span>
      {/if}
      <span class="spacer"></span>
      <div class="search-slot">
        <SearchField
          bind:this={searchField}
          value={query}
          oninput={onSearchInput}
          onclear={clearSearch}
          ondown={() => list?.focusFirst()}
        />
      </div>
    </header>

    {@render banner()}

    {@render listArea()}
  </main>

  {#if panel !== 'closed'}
    <aside class="panel" aria-label="Entry" data-testid="panel" data-mode={panel} in:panelIn out:panelOut>
      {@render panelContent(false)}
    </aside>
  {/if}

  <footer class="statusbar">
    <span data-testid="statusbar-file">{overview.fileName}</span>
    <span aria-hidden="true">·</span>
    <span data-testid="statusbar-count">{countText}</span>
    <span class="spacer"></span>
    <button
      type="button"
      class="save"
      class:not-saved={saveState === 'notSaved'}
      data-testid="statusbar-save-state"
      data-state={saveState}
      disabled={saveState !== 'notSaved'}
      title={overview.saveProblem?.message}
      onclick={() => {
        if (overview.saveProblem?.kind === 'conflict') conflictOpen = true;
        else document.querySelector<HTMLButtonElement>('[data-testid="save-banner"] button')?.focus();
      }}
    >
      {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? '✓ Saved' : '⚠ Not saved'}
    </button>
  </footer>
</div>
{/if}

<Toasts bottom={mobile ? toastBottom : undefined} />

{#if menu}
  {@const menuId = menu.id}
  <ContextMenu
    x={menu.x}
    y={menu.y}
    items={menuItemsFor(menuId)}
    sheet={mobile}
    title={shown.find((e) => e.id === menuId)?.title}
    onclose={() => (menu = null)}
  />
{/if}

{#if entryDrag.entry}
  {@const dragged = entryDrag.entry}
  <div
    class="drag-label"
    class:can-drop={entryDrag.over !== null}
    style:transform="translate({entryDrag.x + 14}px, {entryDrag.y + 12}px)"
    aria-hidden="true"
    data-testid="drag-label"
  >
    <span class="drag-avatar" style:background={avatarColour(dragged.title)}>{avatarLetter(dragged.title)}</span>
    <span class="drag-title">{dragged.title}</span>
  </div>
{/if}

{#if groupMenu}
  {@const groupMenuId = groupMenu.id}
  <ContextMenu
    x={groupMenu.x}
    y={groupMenu.y}
    items={groupMenuItems(groupMenuId)}
    sheet={mobile}
    title={overview.groups.find((g) => g.id === groupMenuId)?.name}
    onclose={() => (groupMenu = null)}
  />
{/if}

{#if moreMenu}
  <ContextMenu
    x={0}
    y={0}
    sheet
    items={[{ label: 'Save a copy…', testid: 'menu-save-copy', run: () => void saveBackup() }]}
    onclose={() => (moreMenu = false)}
  />
{/if}

{#if deletingGroup}
  {@const group = deletingGroup}
  {@const target = overview.groups.find((g) => g.isDefault)?.name ?? 'the default group'}
  <ConfirmDialog
    testid="delete-group-dialog"
    title={`Delete "${group.name}"?`}
    message={`Its ${group.entryCount} ${group.entryCount === 1 ? 'entry moves' : 'entries move'} to ${target}. No entries are deleted.`}
    busy={groupBusy}
    actions={[
      { value: 'cancel', label: 'Cancel', testid: 'delete-group-cancel', cancel: true },
      { value: 'delete', label: 'Delete group', variant: 'primary', testid: 'delete-group-confirm' },
    ]}
    onchoose={(choice) => {
      if (choice === 'delete') void deleteGroup(group);
      else deletingGroup = null;
    }}
  />
{/if}

{#if conflictOpen}
  <ConfirmDialog
    testid="conflict-dialog"
    title="This vault was changed outside FevLock"
    message="Choose what to do with your changes. Overwriting loses the changes made outside FevLock."
    busy={bannerBusy}
    error={bannerError}
    actions={[
      { value: 'cancel', label: 'Cancel', testid: 'conflict-cancel', cancel: true },
      { value: 'copy', label: 'Save my version as a copy', testid: 'conflict-save-copy' },
      { value: 'overwrite', label: 'Overwrite with my version', variant: 'primary', testid: 'conflict-overwrite' },
    ]}
    onchoose={(choice) => void resolveConflict(choice)}
  />
{/if}

<style>
  .shell {
    position: relative;
    display: grid;
    grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) var(--statusbar-height);
    height: 100%;
    /* Nothing may scroll the whole window sideways (focus() would otherwise do it). */
    overflow: clip;
  }

  /* US-14 AC 1: side by side from 1,100 px. */
  .shell.panel-open {
    grid-template-columns: var(--sidebar-width) minmax(0, 1fr) var(--panel-width);
  }

  .sidebar {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-4) var(--space-3) var(--space-3);
    background: var(--bg-panel);
    overflow: hidden;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-2) var(--space-3);
    font-size: var(--text-lg);
    font-weight: 650;
  }

  .nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .sidebar-scroll {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--space-2);
    min-height: 0;
    overflow-y: auto;
  }

  /* Items fill the scroll area's width, which would cut an outer focus ring off. */
  .sidebar-scroll :global(.item:focus-visible) {
    outline-offset: -2px;
  }

  /* One highlight behind the active item; it glides when the view changes (US-15). */
  .indicator {
    position: absolute;
    top: 0;
    left: 0;
    border-radius: var(--radius);
    background: var(--bg-raised);
    pointer-events: none;
  }

  .indicator.ready {
    transition:
      transform var(--dur) var(--ease-out),
      width var(--dur) var(--ease-out),
      height var(--dur) var(--ease-out);
  }

  @media (prefers-reduced-motion: reduce) {
    .indicator.ready {
      transition: none;
    }
  }


  .item {
    /* Above the gliding highlight. */
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    height: 32px;
    padding: 0 var(--space-3);
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--text-muted);
    text-align: left;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .item:hover {
    background: var(--bg-hover);
    color: var(--text);
  }

  /* The background comes from the gliding highlight. */
  .item.active {
    color: var(--text);
  }

  .item.active:hover {
    background: transparent;
  }

  .count {
    color: var(--text-muted);
    font-size: var(--text-xs);
  }

  hr {
    width: 100%;
    margin: var(--space-2) 0;
    border: none;
    border-top: 1px solid var(--divider);
  }

  .bottom {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .bottom :global(.btn) {
    justify-content: flex-start;
    color: var(--text-muted);
  }

  .bottom :global(.btn:not(:disabled):hover) {
    color: var(--text);
  }

  .content {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--bg-app);
  }

  .list-header {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    padding: var(--space-5) var(--space-5) var(--space-3);
  }

  .search-slot {
    align-self: center;
    min-width: 0;
  }

  h1 {
    font-size: var(--text-xl);
    font-weight: 650;
  }

  .list-area {
    flex: 1;
    min-height: 0;
    display: grid;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    text-align: center;
  }

  .title {
    font-size: var(--text-lg);
    font-weight: 600;
  }

  .muted {
    color: var(--text-muted);
  }

  .empty .muted {
    margin-bottom: var(--space-3);
  }

  .panel {
    grid-column: 3;
    grid-row: 1;
    display: grid;
    /* The panel is exactly 320 px; its content shrinks to fit, never the other way. */
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    min-width: 0;
    min-height: 0;
    overflow: clip;
    background: var(--bg-panel);
  }

  .panel-layer {
    grid-area: 1 / 1;
    min-width: 0;
    min-height: 0;
  }

  /* US-14 AC 2: narrower than 1,100 px, the panel slides over the list. */
  @media (max-width: 1099px) {
    .shell.panel-open {
      grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
    }

    .panel {
      position: absolute;
      top: 0;
      right: 0;
      bottom: var(--statusbar-height);
      z-index: 3;
      width: var(--panel-width);
      box-shadow: -12px 0 32px rgb(0 0 0 / 0.45);
    }
  }

  /* Follows the pointer while a row is dragged onto a group (US-12 AC 9). */
  .drag-label {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 240px;
    padding: var(--space-1) var(--space-3) var(--space-1) var(--space-1);
    border-radius: var(--radius);
    background: var(--bg-hover);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.5);
    pointer-events: none;
    opacity: 0.85;
    transition: opacity var(--dur-fast) var(--ease-out);
  }

  .drag-label.can-drop {
    opacity: 1;
  }

  .drag-avatar {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-sm);
    font-size: var(--text-sm);
    font-weight: 600;
  }

  .drag-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 550;
  }

  .statusbar {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-4);
    background: var(--bg-panel);
    color: var(--text-muted);
    font-size: var(--text-xs);
  }

  .spacer {
    flex: 1;
  }

  .save {
    padding: 2px var(--space-2);
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: inherit;
    font-size: inherit;
  }

  .save.not-saved {
    color: var(--warning);
    cursor: pointer;
  }

  .save.not-saved:hover {
    background: var(--bg-hover);
  }

  /* ----- Phone layout (US-16) ----------------------------------------------------- */

  .phone {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: clip;
    background: var(--bg-app);
  }

  .appbar {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    height: var(--appbar-height);
    padding: 0 var(--space-2) 0 var(--space-4);
  }

  .appbar:has(.appbar-btn:first-child) {
    padding-left: var(--space-1);
  }

  .appbar h1 {
    overflow: hidden;
    font-size: var(--text-xl);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .appbar-btn {
    display: grid;
    flex: none;
    place-items: center;
    width: 48px;
    height: 48px;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--text);
  }

  .appbar-btn:active {
    background: var(--bg-hover);
  }

  .search-row {
    flex: none;
    padding: 0 var(--space-4) var(--space-2);
  }

  .search-row :global(.search) {
    width: 100%;
  }

  .phone .list-area {
    flex: 1;
  }

  /* Room under the last row, so the + button never covers it. */
  .phone .list-area :global(.viewport) {
    padding-bottom: calc(var(--fab-size) + 2 * var(--space-4));
  }

  .phone .empty {
    padding: 0 var(--space-5);
  }

  .groups-screen {
    flex: 1;
    min-height: 0;
    padding: 0 var(--space-3);
    overflow-y: auto;
  }

  /* The sidebar's group list, at phone size (AC 2, AC 7). */
  .groups-screen :global(.item) {
    -webkit-touch-callout: none;
  }

  .groups-screen :global(.item),
  .groups-screen :global(input) {
    height: 56px;
    font-size: var(--text-base);
  }

  .fab {
    position: absolute;
    right: var(--space-4);
    bottom: calc(var(--bottom-nav-height) + var(--space-4));
    z-index: 2;
    display: grid;
    place-items: center;
    width: var(--fab-size);
    height: var(--fab-size);
    border: none;
    border-radius: 16px;
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: 0 6px 20px rgb(0 0 0 / 0.45);
    transition: transform var(--dur-fast) var(--ease-out);
  }

  .fab:active {
    transform: scale(0.94);
  }

  .bottom-nav {
    display: flex;
    flex: none;
    height: var(--bottom-nav-height);
    background: var(--bg-panel);
  }

  .tab {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    transition: color var(--dur-fast) var(--ease-out);
  }

  .tab-icon {
    display: grid;
    place-items: center;
    width: 56px;
    height: 30px;
    border-radius: 15px;
    transition: background-color var(--dur) var(--ease-out);
  }

  .tab.active {
    color: var(--text);
  }

  .tab.active .tab-icon {
    background: var(--bg-raised);
  }

  /* Details and forms cover the whole app, bottom bar included (AC 3, AC 4). */
  .screen {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    background: var(--bg-app);
  }

  @media (prefers-reduced-motion: reduce) {
    .tab-icon,
    .fab {
      transition: none;
    }
  }
</style>
