((dark) => {
  if (!['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(location.hostname)) return;
  const root = document.documentElement;
  function sync() {
    const active = root.dataset.launcherTheme === 'dark';
    if (active && root.getAttribute('dark') !== 'true') root.setAttribute('dark', 'true');
    else if (!active && root.hasAttribute('dark')) root.removeAttribute('dark');
    root.style.colorScheme = root.dataset.launcherTheme;
  }
  if (!root.hasAttribute('data-launcher-theme')) {
    // YouTube can restore its account theme during in-page navigation.
    new MutationObserver(() => requestAnimationFrame(sync))
      .observe(root, { attributes: true, attributeFilter: ['dark'] });
  }
  root.dataset.launcherTheme = dark ? 'dark' : 'light';
  sync();
})
