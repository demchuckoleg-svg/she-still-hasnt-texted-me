import '@fontsource/jersey-20/400.css';
import { Game } from './game';
import './ui/styles.css';

const game = new Game(document.getElementById('app')!);
// Lets browser tests and the console inspect the running game during development.
if (import.meta.env.DEV) Object.assign(window, { game });
