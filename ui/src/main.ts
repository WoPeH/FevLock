import { mount } from 'svelte';
import '@fontsource-variable/inter';
import './styles/tokens.css';
import './styles/base.css';
import App from './App.svelte';
import { isAndroid } from './lib/platform';

// The Android app is a touch layout, whatever pointer the WebView reports. WebView 105 on
// the API 28 emulator, whose input device also claims a stylus and a trackball, reports a fine
// pointer (D-02). The styles give `html.android` what they give `(pointer: coarse)`.
if (isAndroid) document.documentElement.classList.add('android');

const app = mount(App, { target: document.getElementById('app')! });

export default app;
