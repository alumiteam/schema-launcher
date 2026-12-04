/** Modal dialogs make outside controls inert; keep the titlebar in the active dialog's top layer. */
export function windowTitlebar(node: HTMLElement) {
  const document = node.ownerDocument;
  const home = document.createComment('window-titlebar');
  node.before(home);
  function sync() {
    const dialogs = document.querySelectorAll('dialog:modal');
    const parent = dialogs[dialogs.length - 1] ?? home.parentElement;
    if (parent && node.parentElement !== parent) {
      node.hidePopover();
      parent.append(node);
    }
    if (!node.matches(':popover-open')) node.showPopover();
  }
  const observer = new MutationObserver(sync);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open'],
  });
  sync();
  return {
    destroy() {
      observer.disconnect();
      node.hidePopover();
      home.after(node);
      home.remove();
    },
  };
}
