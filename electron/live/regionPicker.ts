// "Watch region": the member drags a rectangle over the screen; screen context then only
// looks at that part (a shared code editor, say), as fractions of the display.
import { BrowserWindow, screen } from "electron"
import { validRegion, type Region } from "./screenContext"

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;cursor:crosshair;user-select:none;background:rgba(0,0,0,.35);font:14px system-ui,sans-serif}
#tip{position:fixed;top:24px;left:50%;transform:translateX(-50%);background:#111;color:#fff;padding:8px 14px;border-radius:8px}
#box{position:fixed;border:2px solid #4ade80;background:rgba(74,222,128,.12);display:none}
</style></head><body><div id="tip">Drag over the part of the screen to watch. Esc to cancel.</div><div id="box"></div>
<script>
let s=null;const b=document.getElementById('box');
const done=(r)=>{document.title=r?('region:'+JSON.stringify(r)):'cancel'};
addEventListener('keydown',e=>{if(e.key==='Escape')done(null)});
addEventListener('mousedown',e=>{s={x:e.clientX,y:e.clientY};b.style.display='block';move(e)});
addEventListener('mousemove',e=>{if(s)move(e)});
function move(e){const x=Math.min(s.x,e.clientX),y=Math.min(s.y,e.clientY);
b.style.left=x+'px';b.style.top=y+'px';b.style.width=Math.abs(e.clientX-s.x)+'px';b.style.height=Math.abs(e.clientY-s.y)+'px'}
addEventListener('mouseup',e=>{if(!s)return;const W=innerWidth,H=innerHeight;
const x=Math.min(s.x,e.clientX)/W,y=Math.min(s.y,e.clientY)/H,w=Math.abs(e.clientX-s.x)/W,h=Math.abs(e.clientY-s.y)/H;
s=null;if(w<0.03||h<0.03){b.style.display='none';return}done({x,y,width:w,height:h})});
</script></body></html>`

/** Shows the picker on the display under `near` and resolves with the chosen region (or null). */
export function pickRegion(near: BrowserWindow | null): Promise<Region | null> {
  const display = near && !near.isDestroyed() ? screen.getDisplayMatching(near.getBounds()) : screen.getPrimaryDisplay()
  const { x, y, width, height } = display.bounds
  const picker = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    hasShadow: false,
    fullscreenable: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  })
  picker.setAlwaysOnTop(true, "screen-saver")
  picker.setContentProtection(true)
  return new Promise((resolve) => {
    let settled = false
    const finish = (value: Region | null) => {
      if (settled) return
      settled = true
      if (!picker.isDestroyed()) picker.close()
      resolve(value)
    }
    picker.webContents.on("page-title-updated", (_e, title) => {
      if (title === "cancel") return finish(null)
      if (!title.startsWith("region:")) return
      try {
        const r = JSON.parse(title.slice(7))
        finish(validRegion(r) ? r : null)
      } catch {
        finish(null)
      }
    })
    picker.on("closed", () => finish(null))
    picker.on("blur", () => finish(null))
    void picker.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`)
    picker.focus()
  })
}
