<script lang="ts">
  // US-02 AC 11 / TD-02 "Recovery copies": asked right after unlock.
  import ConfirmDialog from './ConfirmDialog.svelte';
  import { api, type RecoveryChoice, type RecoveryOffer, type VaultOverview } from '../lib/api';
  import type { DialogAction } from '../lib/dialog';
  import { formatSavedAt } from '../lib/format';

  interface Props {
    offer: RecoveryOffer;
    onresolved: (overview: VaultOverview) => void;
  }

  let { offer, onresolved }: Props = $props();

  let busy = $state(false);
  let error = $state<string | null>(null);

  const when = $derived(formatSavedAt(offer.savedAt));

  const title = $derived(offer.kind === 'newer' ? 'Restore unsaved changes?' : 'Unsaved changes found');
  const message = $derived(
    offer.kind === 'newer'
      ? `Restore unsaved changes from ${when}?`
      : `Unsaved changes from ${when} were found, but the vault was changed since.`,
  );
  const actions = $derived<DialogAction<RecoveryChoice>[]>(
    offer.kind === 'newer'
      ? [
          { value: 'discard', label: 'Discard', testid: 'recovery-discard' },
          { value: 'restore', label: 'Restore', variant: 'primary', testid: 'recovery-restore' },
        ]
      : [
          { value: 'discard', label: 'Discard', testid: 'recovery-discard' },
          { value: 'saveAsCopy', label: 'Save as a copy', testid: 'recovery-save-copy' },
          { value: 'restore', label: 'Restore anyway', variant: 'primary', testid: 'recovery-restore' },
        ],
  );

  async function onchoose(choice: RecoveryChoice) {
    busy = true;
    error = null;
    try {
      const overview = await api.resolveRecovery(choice);
      // `null`: the "save as" dialog was cancelled; the question stays open.
      if (overview) onresolved(overview);
    } catch (e) {
      error = (e as { message: string }).message;
    } finally {
      busy = false;
    }
  }
</script>

<ConfirmDialog testid="recovery-dialog" {title} {message} {actions} {busy} {error} {onchoose} />
