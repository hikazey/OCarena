// A short message at the bottom of the page, with an optional action such as Undo.

let timer;

export function toast(message, actionLabel, action) {
  const box = document.getElementById('toast');
  box.replaceChildren(message);
  if (action) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: actionLabel });
    b.addEventListener('click', () => { box.hidden = true; action(); });
    box.append(b);
  }
  box.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { box.hidden = true; }, action ? 8000 : 4000);
}
