<!-- Mesh2Play — developed by Serot.Dev — MIT License -->
<!--
  A screenshot with a visible explanation under it, which opens full size on click.
  Usage in Markdown (leave the blank lines, so the caption is Markdown too):

    <Shot src="/frames/costs.png" alt="Short description for screen readers">

    **What you see:** … **Legend:** … **Notice:** …

    </Shot>
-->
<script setup lang="ts">
import { ref } from 'vue';
import { useData, withBase } from 'vitepress';

const props = defineProps<{ src: string; alt: string }>();
const { lang } = useData();
const dialog = ref<HTMLDialogElement | null>(null);
const t = (en: string, es: string) => (lang.value.startsWith('es') ? es : en);

const open = () => dialog.value?.showModal();
const close = () => dialog.value?.close();
</script>

<template>
  <figure class="m2p-shot">
    <button type="button" class="m2p-shot-open" :title="t('Click to enlarge', 'Clic para ampliar')" @click="open">
      <img :src="withBase(props.src)" :alt="props.alt" loading="lazy" />
      <span class="m2p-shot-zoom" aria-hidden="true">⤢</span>
    </button>
    <figcaption><slot /></figcaption>
    <dialog ref="dialog" class="m2p-shot-dialog" :aria-label="props.alt" @click="close">
      <img :src="withBase(props.src)" :alt="props.alt" />
      <button type="button" class="m2p-shot-close" @click.stop="close">{{ t('Close', 'Cerrar') }} ✕</button>
    </dialog>
  </figure>
</template>

<style scoped>
.m2p-shot { margin: 24px 0; }
.m2p-shot-open { position: relative; display: block; width: 100%; padding: 0; border: 1px solid var(--vp-c-divider); border-radius: 10px; overflow: hidden; background: #0b0e14; cursor: zoom-in; }
.m2p-shot-open img { display: block; width: 100%; height: auto; margin: 0; }
.m2p-shot-zoom { position: absolute; top: 8px; right: 8px; padding: 2px 8px; border-radius: 6px; background: rgba(0, 0, 0, 0.6); color: #fff; font-size: 14px; opacity: 0.8; }
.m2p-shot-open:hover .m2p-shot-zoom, .m2p-shot-open:focus-visible .m2p-shot-zoom { opacity: 1; }
figcaption { margin-top: 10px; padding: 10px 14px; border-left: 3px solid var(--vp-c-brand-1); border-radius: 0 8px 8px 0; background: var(--vp-c-bg-soft); font-size: 14px; line-height: 1.6; color: var(--vp-c-text-2); }
figcaption :deep(p) { margin: 4px 0; }
figcaption :deep(strong) { color: var(--vp-c-text-1); }
.m2p-shot-dialog { max-width: 100vw; max-height: 100vh; width: 100vw; height: 100vh; margin: 0; padding: 24px; border: 0; background: rgba(5, 7, 10, 0.94); cursor: zoom-out; }
.m2p-shot-dialog[open] { display: flex; align-items: center; justify-content: center; }
.m2p-shot-dialog img { max-width: 100%; max-height: 100%; object-fit: contain; }
.m2p-shot-close { position: fixed; top: 14px; right: 18px; padding: 6px 12px; border-radius: 8px; background: rgba(255, 255, 255, 0.12); color: #fff; font-size: 14px; }
</style>
