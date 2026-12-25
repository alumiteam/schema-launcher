## Mini update

Small fixes and a seasonal extra.

- Horizon: the launcher now reads the new Horizon release catalog, so Horizon versions show up in the list again. The catalog is now served as a signed envelope, which the launcher unpacks; downloads are still checked against the pinned SHA-256. The previous catalog address is still tried as a fallback.
- Mod conflict detector: Java requirements are checked against the Java selected for the instance, incompatible mods that are not installed no longer raise warnings when another jar cannot be read, version ranges that end with `-` (for example `<26.4-`) are understood, and Fabric `fabric_loader_dependencies.json` overrides are applied instead of being reported as unproven problems.
- When the mod conflict detector finds a problem that normally stops the game from starting, Play now asks "Launch anyway?" with "Launch" and "Don't launch" instead of blocking the launch outright.
- Falling snow from December 1 to January 15. It can be switched off in Settings > Appearance, and it turns itself off (and the option disappears) after January 15.
- Visual fixes in settings: card titles in Appearance, spacing and card titles in Background & sounds, alignment on the About page and in the Appearance layout rows, spacing of the AI provider switch, and the scroll list in the mod conflict panel.
