import { useEffect, useState } from 'react'
import { printNode } from '../../lib/printNode'
import { supabase } from '../../lib/supabase'
import { rpc, STATUS, fmtTime, ui, KIND, shopMode, usePartNumbers, priceOf, tzs } from '../../lib/store'
import Receipt from './Receipt'

// Order details: receipt (with release code for people allowed to see it),
// full release history, cancel (shop) and clear-flag (owner).
export default function OrderModal({ k, orderId, onClose, onChanged, autoPrint }) {
  const [d, setD] = useState(null)
  const parts = usePartNumbers(k.shop?.id)
  const showValue = !k.modules?.pos
  const [prices, setPrices] = useState({})
  useEffect(() => {
    if (!showValue || !d?.items?.length) return
    supabase.from('products').select('id,sell_price,wholesale_price').in('id', d.items.map(i => i.product_id))
      .then(({ data }) => setPrices(Object.fromEntries((data || []).map(p => [String(p.id), p]))))
  }, [showValue, d?.items?.length])
  const lineValue = (i) => Number(i.qty) * priceOf(prices[String(i.product_id)], i.kind || 'retail')
  const [reason, setReason] = useState('')
  const [askCancel, setAskCancel] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    const [o, it, rel, sec] = await Promise.all([
      supabase.from('release_orders').select('*').eq('id', orderId).single(),
      supabase.from('release_order_items').select('*').eq('order_id', orderId).order('line_no'),
      supabase.from('release_order_releases').select('*').eq('order_id', orderId).order('created_at'),
      supabase.from('release_order_secrets').select('code').eq('order_id', orderId).maybeSingle(),
    ])
    setD({ order: o.data, items: it.data || [], releases: rel.data || [], code: sec.data?.code || null })
  }
  useEffect(() => { load() }, [orderId])
  useEffect(() => {
    if (autoPrint && d?.order) { const t = setTimeout(() => { try { printNode('.kb-print') } catch (e) {} }, 700); return () => clearTimeout(t) }
  }, [autoPrint, !!d?.order])

  const act = async (fn) => {
    setErr(''); setBusy(true)
    try { await fn(); await load(); onChanged && onChanged() } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  const o = d?.order
  return (
    <div onClick={e => e.target === e.currentTarget && onClose()} style={{ position: 'fixed', inset: 0, background: 'rgba(21,24,58,0.5)', zIndex: 50, overflowY: 'auto', padding: '24px 12px' }}>
      <div style={{ ...ui.card, maxWidth: 760, margin: '0 auto', position: 'relative' }}>
        <button onClick={onClose} aria-label="Funga" style={{ position: 'absolute', right: 10, top: 8, background: 'none', border: 'none', color: '#5B607E', fontSize: 26 }}>×</button>
        {!o ? <p style={ui.muted}>Inapakia…</p> : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 4, paddingRight: 30 }}>
              <span style={{ ...ui.mono, fontSize: 22, fontWeight: 800 }}>{o.order_no}</span>
              <span style={ui.pill(o.status)}>{STATUS[o.status].label}</span>
              {o.flagged && <span style={{ ...ui.pill('CANCELLED'), color: '#B93A16', background: '#FBE1D8' }}>FLAGGED — karatasi haifanani</span>}
            </div>
            {d.code && <p style={{ ...ui.muted, marginBottom: 14 }}>Namba ya siri <b style={{ ...ui.mono, color: '#15183A', fontSize: 15, letterSpacing: 2 }}>{d.code}</b> — mpe mchukuaji pamoja na risiti</p>}

            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              {d.code ? <Receipt order={o} items={d.items} code={d.code} shopName={k.shop?.name} shopId={k.shop?.id} /> : null}
              <div style={{ flex: 1, minWidth: 240, display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {d.code && <button onClick={() => printNode('.kb-print')} style={ui.primary}>🖨 Chapisha</button>}
                  {k.can('order.cancel') && o.status === 'PENDING' && !askCancel && <button onClick={() => setAskCancel(true)} style={ui.danger}>Sitisha oda</button>}
                  {k.can('kibali.audit') && o.flagged && <button disabled={busy} onClick={() => act(() => rpc('kibali_clear_flag', { p_order_id: o.id }))} style={ui.btn}>Ondoa flag (nimethibitisha na duka)</button>}
                </div>
                {askCancel && (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Sababu ya kusitisha" autoFocus />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button disabled={busy || !reason.trim()} onClick={() => act(async () => { await rpc('kibali_cancel_order', { p_order_id: o.id, p_reason: reason }); setAskCancel(false) })} style={ui.danger}>Thibitisha kusitisha</button>
                      <button onClick={() => setAskCancel(false)} style={ui.btn}>Acha</button>
                    </div>
                  </div>
                )}
                {err && <div style={ui.banner('#B93A16')}>{err}</div>}

                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr style={{ color: '#5B607E', textAlign: 'left' }}><th style={th}>Bidhaa</th><th style={thr}>Oda</th><th style={thr}>Imetoka</th><th style={thr}>Imebaki</th>{showValue && <th style={thr}>Thamani</th>}</tr></thead>
                  <tbody>{d.items.map(i => (
                    <tr key={i.id} style={{ borderTop: '1px solid #DCDFEC' }}>
                      <td style={td}>{i.product_name} {shopMode() === 'both' && <span style={{ fontSize: 11, fontWeight: 700, color: KIND[i.kind || 'retail'].c }}>{KIND[i.kind || 'retail'].sw}</span>}{parts[String(i.product_id)] && <div style={{ fontSize: 11, color: '#5B607E', fontFamily: 'JetBrains Mono, monospace' }}>{parts[String(i.product_id)]}</div>}</td>
                      <td style={tdr}>{i.qty}</td>
                      <td style={{ ...tdr, color: '#0B7A6C' }}>{i.released}</td>
                      <td style={{ ...tdr, color: i.qty - i.released ? '#9A5B00' : '#5B607E' }}>{i.qty - i.released}</td>
                      {showValue && <td style={{ ...tdr, whiteSpace: 'nowrap' }}>{tzs(lineValue(i))}</td>}
                    </tr>))}
                  </tbody>
                  {showValue && <tfoot><tr style={{ borderTop: '2px solid #15183A' }}>
                    <td style={{ ...td, fontWeight: 700 }} colSpan={4}>Thamani ya oda <span style={{ fontWeight: 400, fontSize: 11, color: '#5B607E' }}>(bei za sasa · si mauzo)</span></td>
                    <td style={{ ...tdr, fontWeight: 800, whiteSpace: 'nowrap' }}>{tzs(d.items.reduce((a, i) => a + lineValue(i), 0))}</td>
                  </tr></tfoot>}
                </table>

                <div>
                  <p style={{ fontWeight: 800, marginBottom: 8 }}>Historia</p>
                  <Event c="#2D2F8F" t={`Oda imetengenezwa${o.customer_name ? ' — ' + o.customer_name : ''}`} s={`${fmtTime(o.created_at)} · ${o.created_by_name}`} />
                  {d.releases.map(r => (
                    <Event key={r.id} c="#0B7A6C" t={'Imetoka: ' + r.lines.map(l => `${l.qty} ${l.product_name}`).join(', ')}
                      s={`${fmtTime(r.created_at)} · ${r.released_by_name} → ${r.collector_name}${r.collector_phone ? ' · ' + r.collector_phone : ''}`} />
                  ))}
                  {o.status === 'CANCELLED' && <Event c="#5B607E" t={'Imesitishwa: ' + (o.cancel_reason || '')} s={`${fmtTime(o.updated_at)} · ${o.cancelled_by_name || ''}`} />}
                  {(o.status === 'PENDING' || o.status === 'PARTIAL') && <Event c="#9A5B00" t="Inasubiri kuchukuliwa store" s="Bidhaa zimehifadhiwa kwa oda hii" hollow />}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Event({ c, t, s, hollow }) {
  return (
    <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
      <span style={{ width: 10, height: 10, borderRadius: 10, marginTop: 5, flexShrink: 0, background: hollow ? 'transparent' : c, border: `2px solid ${c}` }} />
      <div><p style={{ fontSize: 13, fontWeight: 700 }}>{t}</p><p style={ui.muted}>{s}</p></div>
    </div>
  )
}
const th = { padding: '6px 4px', fontWeight: 600, fontSize: 11 }
const thr = { ...th, textAlign: 'right' }
const td = { padding: '8px 4px' }
const tdr = { ...td, textAlign: 'right', fontFamily: 'ui-monospace, Menlo, monospace', fontWeight: 700 }
