const app = document.getElementById('app');
const recovery = document.getElementById('startup-recovery');
recovery.hidden = true;

if (location.protocol === 'file:') {
  document.getElementById('local-launch-help').hidden = false;
} else {
  app.hidden = false;
  import('./main.js').catch(error => {
    console.error('Slimewar startup failed.', error);
    // A modal would keep Retry inert even after its parent is hidden.
    const menu = document.getElementById('menu');
    if (menu?.open) menu.close();
    app.hidden = true;
    document.getElementById('startup-status').textContent = 'Slimewar could not start.';
    recovery.hidden = false;
    document.getElementById('startup-retry').focus({preventScroll: true});
  });
}
