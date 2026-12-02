// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/client`: client utilities independent of the rendering engine
 * (work with Phaser, PixiJS, Canvas or anything else).
 * @packageDocumentation
 */
export { IsoProjection } from './iso';
export { vectorToDir, screenDirToIsoDir, keysToDir } from './directions';
export { InterpolationBuffer, lerpAngle, type InterpolationOptions } from './interpolation';
export { VirtualJoystick, KeyboardDirection, type DirectionState, type JoystickOptions } from './input';
export { ActionInput, type ActionBindings, type ActionInputOptions, type BindingStore, type GamepadLike } from './actions';
export { createI18n, setLanguage, detectLanguage, translateDom, type I18nOptions } from './i18n';
