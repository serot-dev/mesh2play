<!-- Mesh2Play — developed by Serot.Dev — MIT License -->
<!--
  A drawing of `docs/.vitepress/drawings`, in the page's language and with the page's colours:

    <Drawing name="mesh" />
-->
<script setup lang="ts">
import { computed } from 'vue';
import { useData } from 'vitepress';
import { drawing } from '../drawings/index.mjs';
import { COLORS, styles } from '../drawings/kit.mjs';

const props = defineProps<{ name: string }>();
const { lang } = useData();
// (Our own drawings, written in the repository: nothing in them comes from outside.)
const svg = computed(() => drawing(props.name, lang.value.startsWith('es') ? 'es' : 'en'));
const css = `.m2p-drawing{${COLORS.light}}.dark .m2p-drawing{${COLORS.dark}}${styles('.m2p-drawing')}`;
</script>

<template>
  <figure class="m2p-drawing">
    <component :is="'style'">{{ css }}</component>
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div v-html="svg" />
  </figure>
</template>

<style scoped>
.m2p-drawing { margin: 20px auto; max-width: 460px; }
.m2p-drawing :deep(svg) { display: block; width: 100%; height: auto; }
</style>
