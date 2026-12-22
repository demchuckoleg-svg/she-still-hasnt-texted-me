import '@fontsource/jersey-20/400.css';
import { Sandbox } from './sandbox';
import './ui/styles.css';

const sandbox = new Sandbox(document.getElementById('app')!);
// Lets browser tests and the console inspect the running game during development.
if (import.meta.env.DEV) Object.assign(window, { sandbox });
