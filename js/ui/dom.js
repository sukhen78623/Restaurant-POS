// Tiny helpers for building screens without any framework.
import { AppError } from '../core/errors.js';

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  appendKids(el, kids);
  return el;
}

function appendKids(el, kids) {
  for (const kid of kids) {
    if (Array.isArray(kid)) appendKids(el, kid);
    else if (kid === null || kid === undefined || kid === false) continue;
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}

// Replace everything inside `el`. Unlike the browser's own replaceChildren, this accepts lists
// and skips empty values (the browser would turn them into the text "null").
export function setKids(el, ...kids) {
  el.replaceChildren();
  appendKids(el, kids);
  return el;
}

export function toast(message, kind = 'ok') {
  const box = document.getElementById('toasts');
  if (!box) return;
  const t = h('div', { class: 'toast' + (kind === 'bad' ? ' bad' : '') }, message);
  box.append(t);
  setTimeout(() => t.remove(), 3500);
}

export function showError(err) {
  if (err instanceof AppError) toast(err.message, 'bad');
  else {
    console.error(err);
    toast('Something went wrong. Your saved data is safe. Please try again.', 'bad');
  }
}

// Wraps a button action: ignores taps while it is still running, so a double tap does nothing twice.
export function guarded(fn) {
  let busy = false;
  return async (e) => {
    if (busy) return;
    busy = true;
    const btn = e && e.currentTarget;
    if (btn && btn.setAttribute) btn.setAttribute('aria-busy', 'true');
    try {
      await fn(e);
    } catch (err) {
      showError(err);
    } finally {
      busy = false;
      if (btn && btn.removeAttribute) btn.removeAttribute('aria-busy');
    }
  };
}

// Pop-up window. `build(close)` returns { title, body, actions }.
export function openModal({ title, body, actions = [], onClose }) {
  const back = h('div', { class: 'modal-back', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const close = () => {
    back.remove();
    if (onClose) onClose();
  };
  const box = h('div', { class: 'modal' }, h('h3', null, title), body, h('div', { class: 'actions' }, actions.map((a) => a(close))));
  back.append(box);
  back.addEventListener('click', (e) => {
    if (e.target === back) close();
  });
  document.body.append(back);
  const first = box.querySelector('input, select, textarea');
  if (first) first.focus();
  return close;
}

export function modalButton(label, onClick, cls = '', { closeAfter = true } = {}) {
  return (close) =>
    h(
      'button',
      {
        class: 'btn full ' + cls,
        type: 'button',
        onclick: guarded(async () => {
          const ok = await onClick();
          if (closeAfter && ok !== false) close();
        }),
      },
      label,
    );
}

export function cancelButton(label = 'Cancel') {
  return (close) => h('button', { class: 'btn full outline', type: 'button', onclick: close }, label);
}

// Asks for a line of text. With `required`, an empty answer keeps the window open and shows a red message.
export function askText({ title, label, initial = '', placeholder = '', confirm = 'Save', multiline = false, required = false }) {
  return new Promise((resolve) => {
    const input = multiline
      ? h('textarea', { class: 't', placeholder, maxlength: '200' }, initial)
      : h('input', { class: 't', type: 'text', value: initial, placeholder, maxlength: '120' });
    const problem = h('div', { class: 'err', role: 'alert' });
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    openModal({
      title,
      body: h('div', null, h('label', { class: 'f' }, label), input, problem),
      actions: [
        modalButton(confirm, () => {
          if (required && !input.value.trim()) {
            problem.textContent = 'Please fill this in.';
            input.focus();
            return false; // keep the window open
          }
          finish(input.value);
        }),
        cancelButton(),
      ],
      onClose: () => finish(null),
    });
  });
}

export function confirmBox({ title, message, confirm = 'Yes', danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    openModal({
      title,
      body: h('p', { class: 'muted', style: 'font-size:15px' }, message),
      actions: [modalButton(confirm, () => finish(true), danger ? 'danger' : ''), cancelButton('Go back')],
      onClose: () => finish(false),
    });
  });
}

// Asks for a reason and/or the password. Returns { reason, password } or null if the person goes back.
export function askAuth({ title, message = '', reasonLabel = null, reasonPlaceholder = '', needPassword = false, confirm = 'Continue', danger = false }) {
  return new Promise((resolve) => {
    const reason = reasonLabel ? h('input', { class: 't', type: 'text', maxlength: '120', placeholder: reasonPlaceholder }) : null;
    const pw = needPassword ? h('input', { class: 't', type: 'password', autocomplete: 'off', placeholder: 'Password' }) : null;
    const problem = h('div', { class: 'err', role: 'alert' });
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    openModal({
      title,
      body: h('div', null, message ? h('p', { class: 'muted', style: 'font-size:15px;margin-bottom:8px' }, message) : null, reason ? h('div', null, h('label', { class: 'f' }, reasonLabel), reason) : null, pw ? h('div', null, h('label', { class: 'f' }, 'Password'), pw) : null, problem),
      actions: [
        modalButton(confirm, () => {
          if (reason && !reason.value.trim()) {
            problem.textContent = 'Please give a reason.';
            reason.focus();
            return false;
          }
          if (pw && !pw.value) {
            problem.textContent = 'Please type the password.';
            pw.focus();
            return false;
          }
          finish({ reason: reason ? reason.value.trim() : '', password: pw ? pw.value : '' });
        }, danger ? 'danger' : ''),
        cancelButton('Go back'),
      ],
      onClose: () => finish(null),
    });
  });
}
