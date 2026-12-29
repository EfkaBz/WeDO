// Fenêtre témoin : note ce que la souris et le clavier injectés y produisent.
const { app, BrowserWindow, screen } = require('electron');
app.whenReady().then(() => {
  const d = screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x)[+process.env.TARGET_SCREEN || 0];
  const w = new BrowserWindow({ x: d.workArea.x + 200, y: d.workArea.y + 200, width: 500, height: 300, title: 'Test WeDO', alwaysOnTop: true });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.loadURL('data:text/html,<body style="height:2000px;margin:0"><textarea id=t style="width:480px;height:200px"></textarea><style>@keyframes a{to{transform:translateX(400px)}}b{display:block;width:60px;height:60px;background:red;animation:a 1s infinite linear}</style><b></b><script>log=[];for(const n of ["mousedown","mouseup","dblclick","contextmenu","wheel","keydown","keyup"])addEventListener(n,e=>log.push([n,e.button,e.clientX,e.clientY,e.code,e.deltaY]),true)</script>');
});
app.on('window-all-closed', () => app.quit());
