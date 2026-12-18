// F9 copies the audio report to the clipboard, with or without ?debug, so it can be pressed right after a cut and pasted into a chat.
// Where the browser refuses the clipboard, the text is shown in a box to copy by hand.

/** Puts `text` on the clipboard; false when the browser refuses (no permission, no focus, no secure context). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

let note: HTMLDivElement | null = null;
let noteTimer = 0;

function toast(msg: string): void {
  if (!note) {
    note = document.createElement('div');
    note.style.cssText =
      'position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:300;padding:8px 14px;border-radius:6px;background:rgba(10,12,20,0.92);color:#fff;font:600 14px system-ui,sans-serif;pointer-events:none';
    document.body.appendChild(note);
  }
  note.textContent = msg;
  note.style.display = 'block';
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => note && (note.style.display = 'none'), 3000);
}

/** The report in a box, selected, for a browser that would not take it on the clipboard. Esc or a click on the dark closes it. */
function showBox(text: string): void {
  const back = document.createElement('div');
  back.style.cssText = 'position:fixed;inset:0;z-index:301;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center';
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.readOnly = true;
  ta.style.cssText = 'width:min(90vw,820px);height:min(70vh,520px);font:12px ui-monospace,monospace;background:#0b0e16;color:#e8ecf5;border:1px solid #556;padding:10px';
  const close = (): void => back.remove();
  back.addEventListener('pointerdown', (e) => e.target === back && close());
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.code === 'Escape') close();
  });
  back.append(ta);
  document.body.appendChild(back);
  ta.focus();
  ta.select();
}

/** Copies the report and says so on screen (or shows it to copy by hand). Also the debug panel's button. */
export async function copyAudioReport(build: () => string): Promise<void> {
  const text = build();
  console.info(text);
  if (await copyText(text)) toast('Audio report copied. Paste it in the chat.');
  else showBox(text);
}

export function installAudioReportKey(build: () => string): void {
  addEventListener('keydown', (e) => {
    if (e.code !== 'F9' || e.repeat) return;
    e.preventDefault();
    void copyAudioReport(build);
  });
}
