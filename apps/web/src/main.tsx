import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { takeSignInError } from './account/signInError.ts';
import { App } from './App.tsx';
import './styles/global.css';

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');

// Before the router reads the address.
const signInError = takeSignInError(window);

createRoot(root).render(
  <StrictMode>
    <App signInError={signInError} />
  </StrictMode>,
);
