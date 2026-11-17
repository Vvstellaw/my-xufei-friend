(function () {
  function notice(message) {
    var status = document.getElementById('startup-message');
    if (!status) return;
    status.textContent = message;
    var retry = document.getElementById('startup-retry');
    if (retry) retry.hidden = false;
  }
  window.addEventListener('error', function (event) {
    if (event.error || (event.target && event.target.tagName === 'SCRIPT')) {
      notice('页面暂时没能打开，请重新试一次。');
    }
  }, true);
  window.addEventListener('unhandledrejection', function () {
    notice('页面暂时没能打开，请重新试一次。');
  });
  window.setTimeout(function () {
    notice('网络有些慢，还在打开聊天。也可以点下面重新试一次。');
  }, 15000);
}());
