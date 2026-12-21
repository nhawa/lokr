import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import Sidepanel from './Sidepanel';
import './sidepanel.css';

const container = document.getElementById('root');
if (!container) throw new Error('Side panel root is missing.');
createRoot(container).render(<StrictMode><Sidepanel /></StrictMode>);
