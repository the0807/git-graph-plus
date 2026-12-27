<script lang="ts">
  import { fileIconStore } from '../../lib/stores/fileIcons.svelte';

  // Theme icon for a file or folder row, or the plain codicon when no icon
  // theme is loaded or the theme has no image for it.
  let { path, folder = false, expanded = false }: { path: string; folder?: boolean; expanded?: boolean } = $props();

  const src = $derived(folder ? fileIconStore.folderIcon(path, expanded) : fileIconStore.fileIcon(path));
</script>

{#if src}
  <img class="file-icon" {src} alt="" aria-hidden="true" draggable="false" />
{:else}
  <i class="codicon" class:codicon-file={!folder} class:codicon-folder={folder}></i>
{/if}

<style>
  .file-icon {
    width: 1.6rem;
    height: 1.6rem;
    flex-shrink: 0;
    object-fit: contain;
  }
</style>
