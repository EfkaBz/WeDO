// npx electron build/make-icon.cjs : régénère icon.png et tray.png depuis icon.svg
const { app, BrowserWindow } = require('electron'); const fs = require('fs'), path = require('path');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 10, height: 10, show: false });
  await w.loadURL('about:blank');
  const svg = fs.readFileSync(path.join(__dirname, 'icon.svg')).toString('base64');
  for (const [f, s] of [['icon.png', 1024], ['tray.png', 64]]) {
    const url = await w.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src='data:image/svg+xml;base64,${svg}';await i.decode();const c=document.createElement('canvas');c.width=c.height=${s};c.getContext('2d').drawImage(i,0,0,${s},${s});return c.toDataURL()})()`);
    fs.writeFileSync(path.join(__dirname, f), Buffer.from(url.split(',')[1], 'base64'));
  }
  app.quit();
});
