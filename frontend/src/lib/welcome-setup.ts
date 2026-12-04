import type { Locale } from './i18n';
import type { LauncherState, Settings } from './model';
import {
  resolveWelcomeAccount,
  type WelcomeAccountMode,
} from './welcome-account';

interface WelcomeChoices {
  settings: Settings;
  locale: Locale;
  accountMode: WelcomeAccountMode;
  accountId?: string;
}

/** Build the pending setup without rebuilding the unchanged desktop or encoding media. */
export function createWelcomeState(
  state: LauncherState,
  choices: WelcomeChoices
): LauncherState {
  const draft = choices.settings;
  const selection = resolveWelcomeAccount(
    state.accounts,
    choices.accountMode === 'offline'
      ? state.activeAccountId
      : (choices.accountId ?? state.activeAccountId),
    choices.accountMode,
    draft.username
  );
  return {
    ...state,
    accounts: selection.accounts,
    activeAccountId: selection.activeAccountId,
    settings: {
      ...draft,
      locale: choices.locale,
      username: selection.username,
      // Only settings are editable during setup. Detach their mutable objects
      // so a save failure or a later retry cannot change committed preferences.
      experience: {
        ...draft.experience,
        sound: {
          ...draft.experience.sound,
          clips: { ...draft.experience.sound.clips },
        },
        background: { ...draft.experience.background },
      },
      discord: { ...draft.discord, buttons: draft.discord.buttons.map((button) => ({ ...button })) },
      developer: { ...draft.developer },
    },
  };
}
