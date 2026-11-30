// Security and reprints: authorization password, which actions ask for it, reprint limits, and the activity log.
import { h, guarded, toast, setKids, openModal, modalButton, cancelButton } from '../ui/dom.js';
import { PROTECTED_ACTIONS } from '../services/security.js';

export async function securityScreen({ svc, go, rerender }) {
  const [cfg, audit] = await Promise.all([svc.security.getConfig(), svc.security.listAudit(20)]);
  const st = {
    protect: { ...cfg.protect },
    kotEnabled: cfg.kotReprintEnabled,
    kotMax: cfg.kotReprintMax,
    billEnabled: cfg.billReprintEnabled,
    billMax: cfg.billReprintMax,
  };
  const body = h('div', { class: 'screen' });

  function passwordModal() {
    const field = (label, ph) => h('input', { class: 't', type: 'password', autocomplete: 'off', placeholder: ph || label });
    const oldPw = cfg.passwordSet ? field('Current password') : null;
    const newPw = field('New password');
    const again = field('Type the new password again');
    const problem = h('div', { class: 'err', role: 'alert' });
    openModal({
      title: cfg.passwordSet ? 'Change password' : 'Set password',
      body: h('div', null,
        h('p', { class: 'muted', style: 'font-size:14px;margin-bottom:6px' }, 'At least 4 characters. It is kept scrambled on this device and never saved as plain text.'),
        oldPw ? h('div', null, h('label', { class: 'f' }, 'Current password'), oldPw) : null,
        h('label', { class: 'f' }, 'New password'), newPw,
        h('label', { class: 'f' }, 'New password again'), again,
        problem),
      actions: [
        modalButton('Save password', async () => {
          if (newPw.value !== again.value) {
            problem.textContent = 'The two passwords are not the same.';
            return false;
          }
          await svc.security.setPassword(newPw.value, oldPw ? oldPw.value : undefined);
          toast('Password saved.');
          await rerender();
        }),
        cancelButton(),
      ],
    });
  }

  const toggle = (on, onclick, disabled = false) => h('button', { type: 'button', class: 'tog' + (on ? ' on' : ''), disabled, onclick }, on ? 'On' : 'Off');
  const stepper = (value, set) =>
    h('div', { class: 'qty' },
      h('button', { type: 'button', 'aria-label': 'Fewer', onclick: () => { set(Math.max(1, value - 1)); paint(); } }, '−'),
      h('span', { style: 'min-width:28px;text-align:center;font-weight:700' }, String(value)),
      h('button', { type: 'button', class: 'plus', 'aria-label': 'More', onclick: () => { set(Math.min(10, value + 1)); paint(); } }, '+'));
  const row = (label, control) => h('div', { class: 'row', style: 'min-height:56px' }, h('div', { class: 'name', style: 'font-size:16px;font-weight:500' }, label), control);

  const save = guarded(async () => {
    await svc.security.updateConfig({ protect: st.protect, kotReprintEnabled: st.kotEnabled, kotReprintMax: st.kotMax, billReprintEnabled: st.billEnabled, billReprintMax: st.billMax });
    toast('Saved.');
    await rerender();
  });

  function paint() {
    setKids(body,
      h('div', { class: 'title' }, 'Security and reprints'),
      h('div', { class: 'card' },
        h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, h('div', { class: 'name', style: 'font-size:17px;font-weight:700' }, 'Authorization password'), h('div', { class: 'tag ' + (cfg.passwordSet ? 'ok' : 'open') }, cfg.passwordSet ? 'Set' : 'Not set')),
        h('div', { class: 'muted', style: 'font-size:14px;margin:4px 0 10px' }, 'Kept scrambled on this device, never as plain text. Protection is off until you turn it on.'),
        h('button', { class: 'btn outline full', onclick: passwordModal }, cfg.passwordSet ? 'Change password' : 'Set password')),
      h('h2', { style: 'margin-top:14px' }, 'Ask for the password before'),
      cfg.passwordSet ? null : h('div', { class: 'muted', style: 'font-size:14px;margin-bottom:6px' }, 'Set a password first, then switch these on.'),
      h('div', { class: 'list' }, Object.entries(PROTECTED_ACTIONS).map(([key, label]) => row(label, toggle(st.protect[key], () => { st.protect[key] = !st.protect[key]; paint(); }, !cfg.passwordSet)))),
      h('h2', { style: 'margin-top:14px' }, 'KOT reprints'),
      h('div', { class: 'list' }, row('Allow KOT reprints', toggle(st.kotEnabled, () => { st.kotEnabled = !st.kotEnabled; paint(); })), row('Most reprints per KOT', stepper(st.kotMax, (v) => { st.kotMax = v; }))),
      h('h2', { style: 'margin-top:14px' }, 'Bill reprints'),
      h('div', { class: 'list' }, row('Allow bill reprints', toggle(st.billEnabled, () => { st.billEnabled = !st.billEnabled; paint(); })), row('Most reprints per bill', stepper(st.billMax, (v) => { st.billMax = v; }))),
      h('button', { class: 'btn big full', style: 'margin-top:16px', onclick: save }, 'Save'),
      h('h2', { style: 'margin-top:18px' }, 'Recent activity'),
      audit.length === 0
        ? h('div', { class: 'card muted' }, 'Nothing yet. Password checks and reprint attempts appear here.')
        : h('div', { class: 'list' }, audit.map((a) => h('div', { class: 'row', style: 'min-height:52px' },
            h('div', null, h('div', { class: 'name', style: 'font-size:15px' }, PROTECTED_ACTIONS[a.action] || (a.action === 'changePassword' ? 'Password' : a.action)), h('div', { class: 'meta' }, `${a.detail} · ${new Date(a.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`)),
            h('div', { class: 'tag ' + (a.result === 'allowed' ? 'ok' : 'bad') }, a.result === 'allowed' ? 'Allowed' : 'Blocked')))),
    );
  }
  paint();

  return h('div', { style: 'display:flex;flex-direction:column;flex:1;min-height:0' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => go('#/settings') }, '‹ Settings')),
    body);
}
