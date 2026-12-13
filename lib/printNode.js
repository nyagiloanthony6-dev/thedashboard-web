// Print one element (a receipt / kibali) on its own page in a hidden iframe.
// window.print() on the whole app printed the receipt twice: the page behind the
// modal still takes up space (2 pages) and Chrome repeats fixed-position boxes on every page.
export function printNode(target) {
  const el = typeof target === 'string' ? document.querySelector(target) : target
  if (!el) { window.print(); return }
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(f)
  const doc = f.contentDocument
  doc.open()
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>&nbsp;</title><style>
    @page { size: 80mm auto; margin: 0 }
    html, body { margin: 0; padding: 0; background: #fff }
    * { color: #000 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact }
  </style></head><body>${el.outerHTML}</body></html>`)
  doc.close()
  const go = () => {
    try { f.contentWindow.focus(); f.contentWindow.print() } catch (e) { window.print() }
    setTimeout(() => f.remove(), 60000)
  }
  const imgs = Array.from(doc.images)
  Promise.all(imgs.map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r })))).then(() => setTimeout(go, 80))
}
