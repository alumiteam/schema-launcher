import { invoke } from '@tauri-apps/api/core';
import { themeVariables } from './lib/theme';

const { schemaTray } = window as Window & {
  schemaTray?: {
    theme: 'dark' | 'light';
    accentColor: string;
    locale: string;
    open: string;
    exit: string;
  };
};

document.documentElement.style.cssText = themeVariables(schemaTray ?? {});
if (schemaTray) document.documentElement.lang = schemaTray.locale;

const buttons = Array.from(
  document.querySelectorAll<HTMLButtonElement>('button')
);
let pending = false;
async function run(action: 'open' | 'exit' | 'dismiss') {
  if (pending) return;
  pending = true;
  try {
    await invoke('tray_menu_action', { action });
  } catch (error) {
    pending = false;
    console.error(error);
  }
}

for (const button of buttons) {
  const action = button.dataset.action as 'open' | 'exit';
  if (schemaTray) button.lastElementChild!.textContent = schemaTray[action];
  button.onclick = () => void run(action);
}

document.addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    void run('dismiss');
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const next =
      document.activeElement === buttons[0] ? buttons[1] : buttons[0];
    next.focus();
  }
});
