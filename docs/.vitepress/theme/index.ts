// Mesh2Play — developed by Serot.Dev — MIT License
import DefaultTheme from 'vitepress/theme';
import type { Theme } from 'vitepress';
import Demo from './Demo.vue';
import Drawing from './Drawing.vue';
import Shot from './Shot.vue';
import './brand.css';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('Demo', Demo); // live demo with full screen, new tab, code and restart
    app.component('Drawing', Drawing); // a drawing, in the page's language and colours
    app.component('Shot', Shot); // screenshot with a visible explanation, enlarges on click
  },
} satisfies Theme;
