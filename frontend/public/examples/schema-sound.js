// Runs in an isolated worker. Return notes instead of playing audio directly.
// Events: playClick, gameStarted, error, profileSwitch, welcomeComplete.
self.onSchemaSound = (event, api) => {
  const frequencies = {
    playClick: [440, 660],
    gameStarted: [330, 440, 660, 880],
    error: [220, 147],
    profileSwitch: [523, 659],
    welcomeComplete: [523, 659, 784, 1047],
  };
  return (frequencies[event] || []).map((frequency) =>
    api.note(frequency, event === 'error' ? 0.14 : 0.08, 'triangle')
  );
};
