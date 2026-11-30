// Shown instead of Settings when the owner turned on "Open Settings" protection.
import { h, guarded } from '../ui/dom.js';

export function lockScreen({ svc, go, onUnlock }) {
  const pw = h('input', { class: 't', type: 'password', autocomplete: 'off', placeholder: 'Password' });
  const unlock = guarded(async () => {
    await svc.security.authorize('settings', pw.value);
    onUnlock();
  });
  return h('div', { class: 'screen' },
    h('div', { class: 'title' }, 'Settings are locked'),
    h('div', { class: 'muted', style: 'margin-bottom:12px' }, 'Type the authorization password to open Settings.'),
    pw,
    h('button', { class: 'btn big full', style: 'margin-top:12px', onclick: unlock }, 'Unlock'),
    h('button', { class: 'btn outline full', style: 'margin-top:8px', onclick: () => go('#/') }, 'Back to Home'));
}
