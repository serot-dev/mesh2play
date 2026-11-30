<!-- Mesh2Play — developed by Serot.Dev — MIT License -->
<!--
  A live demo in the page, with a toolbar: full screen (and back), open in a new tab, view the
  code on GitHub, restart. Usage: <Demo src="/demos/mesh.html" code="examples/mesh/run.ts" title="Mesh mode" />
  On the Spanish pages the demo opens in Spanish (?lang=es) unless `src` already chooses.
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useData, withBase } from 'vitepress';

const props = withDefaults(defineProps<{ src: string; title: string; code?: string; height?: number; eager?: boolean }>(), { height: 560 });
const { lang } = useData();
const es = computed(() => lang.value.startsWith('es'));
const t = (en: string, of: string) => (es.value ? of : en);

const url = computed(() => {
  const base = withBase(props.src);
  return es.value && !/[?&]lang=/.test(base) ? `${base}${base.includes('?') ? '&' : '?'}lang=es` : base;
});
const codeUrl = computed(() => (props.code ? `https://github.com/serot-dev/mesh2play/blob/main/${props.code}` : ''));

const box = ref<HTMLElement | null>(null);
const full = ref(false);
const run = ref(0); // changing the key reloads the frame

// The Fullscreen API where there is one; a window-filling overlay where there is not (iPhone Safari).
const toggle = async () => {
  if (full.value) {
    if (document.fullscreenElement) await document.exitFullscreen();
    full.value = false;
    return;
  }
  full.value = true;
  try {
    await box.value?.requestFullscreen?.();
  } catch {
    /* the overlay is already on */
  }
};
const onChange = () => {
  if (!document.fullscreenElement && full.value && box.value?.requestFullscreen) full.value = false;
};
const onKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && full.value && !document.fullscreenElement) full.value = false;
};
onMounted(() => {
  document.addEventListener('fullscreenchange', onChange);
  document.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', onChange);
  document.removeEventListener('keydown', onKey);
});
</script>

<template>
  <div ref="box" class="m2p-demo" :class="{ full }">
    <div class="m2p-demo-bar" role="toolbar" :aria-label="title">
      <span class="m2p-demo-title">{{ title }}</span>
      <button type="button" @click="run++">↻ {{ t('Restart', 'Reiniciar') }}</button>
      <a v-if="code" :href="codeUrl" target="_blank" rel="noopener">{{ t('View code', 'Ver código') }} ↗</a>
      <a :href="url" target="_blank" rel="noopener">{{ t('New tab', 'Pestaña nueva') }} ↗</a>
      <button type="button" :aria-pressed="full" @click="toggle">{{ full ? t('Exit full screen', 'Salir de pantalla completa') : t('Full screen', 'Pantalla completa') }} ⛶</button>
    </div>
    <iframe :key="run" :src="url" :title="title" :loading="eager ? 'eager' : 'lazy'" :style="full ? undefined : { height: `${height}px` }" allow="fullscreen; autoplay" />
  </div>
</template>

<style scoped>
.m2p-demo { margin: 16px 0; border: 1px solid var(--vp-c-divider); border-radius: 12px; overflow: hidden; background: #0a0d14; }
.m2p-demo-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 8px; background: #121722; border-bottom: 1px solid #1f2633; }
.m2p-demo-title { flex: 1 1 auto; min-width: 8em; padding-left: 4px; color: #c9d1dd; font-size: 13px; font-weight: 600; }
.m2p-demo-bar button, .m2p-demo-bar a { padding: 3px 10px; border: 1px solid #2c3a52; border-radius: 6px; background: #1a2130; color: #dfe6f0; font-size: 13px; line-height: 1.6; text-decoration: none; white-space: nowrap; }
.m2p-demo-bar button:hover, .m2p-demo-bar a:hover { border-color: #5ed6f0; color: #fff; }
iframe { display: block; width: 100%; border: 0; background: #0a0d14; }
.m2p-demo.full { position: fixed; inset: 0; z-index: 1000; margin: 0; border: 0; border-radius: 0; display: flex; flex-direction: column; }
.m2p-demo.full iframe { flex: 1 1 auto; height: auto; }
.m2p-demo:fullscreen { display: flex; flex-direction: column; border-radius: 0; }
.m2p-demo:fullscreen iframe { flex: 1 1 auto; height: auto; }
</style>
