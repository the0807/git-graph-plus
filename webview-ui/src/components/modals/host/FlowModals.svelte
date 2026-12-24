<script lang="ts">
  import { flowShortName } from '../../../../../src/git/flow-name';
  import { modalStore } from '../../../lib/stores/modals.svelte';
  import type { FlowConfig } from '../../../lib/types';
  import { getVsCodeApi } from '../../../lib/vscode-api';
  import FlowFinishModal from '../FlowFinishModal.svelte';
  import FlowInitModal from '../FlowInitModal.svelte';
  import FlowStartModal from '../FlowStartModal.svelte';

  // Git Flow.

  interface Props {
    /** git-flow's branch names and prefixes; the start and finish modals need it. */
    flowConfig: FlowConfig | null;
  }
  let { flowConfig }: Props = $props();

  const vscode = getVsCodeApi();
</script>

{#if modalStore.flowInit.show}
  <FlowInitModal
    onClose={() => { modalStore.closeFlowInit(); }}
    onInit={(options) => {
      modalStore.closeFlowInit();
      vscode.postMessage({ type: 'flowInit', payload: options });
    }}
  />
{/if}

{#if modalStore.flowStart.show && flowConfig?.topics[modalStore.flowStart.flowType]}
  {@const flowType = modalStore.flowStart.flowType}
  {@const topic = flowConfig.topics[flowType]!}
  <FlowStartModal
    {flowType}
    prefix={topic.prefix}
    baseBranch={topic.startPoint}
    onClose={() => { modalStore.closeFlowStart(); }}
    onStart={(name) => {
      const ft = flowType;
      modalStore.closeFlowStart();
      vscode.postMessage({ type: 'flowAction', payload: { flowType: ft, action: 'start', name } });
    }}
  />
{/if}

{#if modalStore.flowFinish.show && flowConfig?.topics[modalStore.flowFinish.flowType]}
  {@const topic = flowConfig.topics[modalStore.flowFinish.flowType]!}
  <FlowFinishModal
    flowType={modalStore.flowFinish.flowType}
    branchName={modalStore.flowFinish.branchName}
    config={flowConfig}
    {topic}
    onClose={() => { modalStore.closeFlowFinish(); }}
    onFinish={() => {
      const ft = modalStore.flowFinish.flowType;
      const bn = modalStore.flowFinish.branchName;
      const name = flowShortName(bn, topic);
      modalStore.closeFlowFinish();
      vscode.postMessage({ type: 'flowAction', payload: { flowType: ft, action: 'finish', name } });
    }}
  />
{/if}

<!-- Commit row modals (opened from the graph's menus and double-clicks) -->
