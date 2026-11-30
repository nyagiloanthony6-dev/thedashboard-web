import { useEffect, useMemo, useState } from 'react'
import { PieChart, Pie, Cell, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts'
import { supabase, fmt, fmtK } from '../lib/supabase'

// Month analysis: category & product contribution, top client, customer value segments,
// most frequently bought product, highest-margin product, payment mix and weekday pattern.
const CAT = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'] // validated categorical order
const OTHER = '#B8BBD0'
const REV = '#3D3FAE', PROF = '#0B8A7A'
const SEG = { A: '#2D2F8F', B: '#6668C9', C: '#A9ABE8' } // validated ordinal ramp
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const N = v => Number(v) || 0
const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0)
const RPLegend = () => (
  <div style={{ display: 'flex', gap: 16, justifyContent: 'center', fontSize: 12, color: '#15183A' }}>
    {[['Revenue', REV], ['Profit', PROF]].map(([l, c]) => <span key={l} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: c }} />{l}</span>)}
  </div>
)
const short = v => { const a = Math.abs(v); return (v < 0 ? '−' : '') + (a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? Math.round(a / 1e3) + 'K' : Math.round(a)) }

export default function MonthInsights({ shopId, year, month, monthName }) {
  const [sales, setSales] = useState([])
  const [prodInfo, setProdInfo] = useState({})
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [prodSort, setProdSort] = useState('revenue')

  useEffect(() => {
    if (!shopId) return
    let gone = false
    ;(async () => {
      setLoading(true); setErr('')
      const from = `${year}-${String(month + 1).padStart(2, '0')}-01`
      const last = new Date(year, month + 1, 0).getDate()
      const to = `${year}-${String(month + 1).padStart(2, '0')}-${String(last).padStart(2, '0')}`
      const nextDay = new Date(year, month + 1, 1).toISOString()
      const startTs = new Date(year, month, 1).toISOString()
      const rows = []
      for (let page = 0; page < 20; page++) {
        const { data, error } = await supabase.from('sales')
          .select('id,total,total_profit,payment_method,sale_date,created_at,customer_id,customers(name,phone),sale_items(product_id,product_name,qty,line_total,line_profit,sale_type)')
          .eq('shop_id', shopId)
          .or(`and(sale_date.gte.${from},sale_date.lte.${to}),and(sale_date.is.null,created_at.gte.${startTs},created_at.lt.${nextDay})`)
          .order('id').range(page * 1000, page * 1000 + 999)
        if (error) { if (!gone) setErr(error.message); break }
        rows.push(...(data || []))
        if (!data || data.length < 1000) break
      }
      // product categories + part numbers
      const info = {}
      for (let page = 0; page < 20; page++) {
        const { data } = await supabase.from('products').select('id,name,category').eq('shop_id', shopId).order('id').range(page * 1000, page * 1000 + 999)
        ;(data || []).forEach(p => { info[p.id] = { name: p.name, category: p.category || 'Uncategorised', part: '' } })
        if (!data || data.length < 1000) break
      }
      const { data: pf } = await supabase.from('product_custom_fields').select('id,field_name').eq('shop_id', shopId)
      const partField = (pf || []).find(f => /part/i.test(f.field_name || ''))
      if (partField) {
        for (let page = 0; page < 20; page++) {
          const { data } = await supabase.from('product_field_values').select('product_id,value').eq('field_id', partField.id).order('product_id').range(page * 1000, page * 1000 + 999)
          ;(data || []).forEach(v => { if (info[v.product_id] && v.value) info[v.product_id].part = String(v.value).trim() })
          if (!data || data.length < 1000) break
        }
      }
      if (!gone) { setSales(rows); setProdInfo(info); setLoading(false) }
    })()
    return () => { gone = true }
  }, [shopId, year, month])

  const A = useMemo(() => {
    const totRev = sales.reduce((a, s) => a + N(s.total), 0)
    const totProf = sales.reduce((a, s) => a + N(s.total_profit), 0)
    const prod = {}, cat = {}, cust = {}, pay = {}, dow = DOW.map(d => ({ d, revenue: 0, profit: 0, n: 0 }))
    let walkRev = 0, walkN = 0
    for (const s of sales) {
      const day = new Date((s.sale_date || s.created_at?.slice(0, 10)) + 'T00:00:00').getDay()
      if (!isNaN(day)) { dow[day].revenue += N(s.total); dow[day].profit += N(s.total_profit); dow[day].n++ }
      const pm = (s.payment_method || 'other').toLowerCase()
      const pmLabel = pm === 'cash' ? 'Cash' : ['mpesa', 'tigo', 'airtel', 'mobile', 'halopesa'].includes(pm) ? 'Mobile money' : pm === 'bank' ? 'Bank' : pm === 'loan' ? 'Loan (credit)' : pm === 'split' ? 'Split (cash + credit)' : pm.charAt(0).toUpperCase() + pm.slice(1)
      pay[pmLabel] = (pay[pmLabel] || 0) + N(s.total)
      const nm = s.customers?.name
      if (s.customer_id || nm) {
        const k = s.customer_id || nm
        cust[k] = cust[k] || { name: nm || 'Customer', phone: s.customers?.phone || '', revenue: 0, profit: 0, n: 0 }
        cust[k].revenue += N(s.total); cust[k].profit += N(s.total_profit); cust[k].n++
      } else { walkRev += N(s.total); walkN++ }
      const seen = new Set()
      for (const it of s.sale_items || []) {
        const info = prodInfo[it.product_id] || {}
        const key = it.product_id || ('name:' + (it.product_name || ''))
        const name = info.name || it.product_name || 'Unknown'
        prod[key] = prod[key] || { name, part: info.part || '', category: info.category || 'Uncategorised', revenue: 0, profit: 0, qty: 0, sales: 0 }
        prod[key].revenue += N(it.line_total); prod[key].profit += N(it.line_profit); prod[key].qty += N(it.qty)
        if (!seen.has(key)) { prod[key].sales++; seen.add(key) }
        const c = info.category || 'Uncategorised'
        cat[c] = cat[c] || { name: c, revenue: 0, profit: 0, qty: 0 }
        cat[c].revenue += N(it.line_total); cat[c].profit += N(it.line_profit); cat[c].qty += N(it.qty)
      }
    }
    const products = Object.values(prod).map(p => ({ ...p, margin: pct(p.profit, p.revenue) }))
    const itemsRev = products.reduce((a, p) => a + p.revenue, 0)
    const cats = Object.values(cat).map(c => ({ ...c, margin: pct(c.profit, c.revenue) })).sort((a, b) => b.revenue - a.revenue)
    const catPie = cats.slice(0, 7).map((c, i) => ({ name: c.name, value: c.revenue, color: CAT[i] }))
    const rest = cats.slice(7).reduce((a, c) => a + c.revenue, 0)
    if (rest > 0) catPie.push({ name: `Other (${cats.length - 7})`, value: rest, color: OTHER })
    // customers: ABC by revenue share
    const custs = Object.values(cust).sort((a, b) => b.revenue - a.revenue)
    const custRev = custs.reduce((a, c) => a + c.revenue, 0)
    let run = 0
    custs.forEach(c => { const before = run; run += c.revenue; c.share = pct(c.revenue, custRev); c.seg = pct(before, custRev) < 70 ? 'A' : pct(before, custRev) < 90 ? 'B' : 'C' })
    const segs = ['A', 'B', 'C'].map(k => { const l = custs.filter(c => c.seg === k); return { k, n: l.length, revenue: l.reduce((a, c) => a + c.revenue, 0), profit: l.reduce((a, c) => a + c.profit, 0) } })
    const payPie = Object.entries(pay).sort((a, b) => b[1] - a[1]).map(([name, value], i) => ({ name, value, color: CAT[i % CAT.length] }))
    const minSales = Math.max(2, Math.ceil(sales.length * 0.01))
    const marginList = products.filter(p => p.revenue > 0 && p.sales >= minSales).sort((a, b) => b.margin - a.margin)
    return {
      totRev, totProf, itemsRev, products, cats, catPie, custs, custRev, segs, walkRev, walkN, payPie, dow, minSales,
      topClient: custs[0], topFreq: [...products].sort((a, b) => b.sales - a.sales || b.qty - a.qty)[0],
      topMargin: marginList[0], marginList, topCat: cats[0],
    }
  }, [sales, prodInfo])

  const card = { background: '#fff', border: '1px solid #DCDFEC', borderRadius: 14, padding: 18 }
  const h = { fontSize: 11, color: '#5B607E', letterSpacing: 0.8, fontWeight: 700, margin: '0 0 12px' }
  const lbl = p => (p.part ? `${p.name} · ${p.part}` : p.name)
  const Tip = ({ active, payload, label }) => active && payload?.length ? (
    <div style={{ background: '#fff', border: '1px solid #DCDFEC', borderRadius: 10, padding: '8px 12px', boxShadow: '0 6px 18px rgba(21,24,58,.12)', fontSize: 12 }}>
      {label && <div style={{ fontWeight: 700, marginBottom: 4, color: '#15183A' }}>{label}</div>}
      {payload.map(x => <div key={x.dataKey || x.name} style={{ color: '#15183A' }}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: x.color || x.payload?.color, marginRight: 6 }} />{x.name}: <b>{fmt(Math.round(x.value))}</b></div>)}
    </div>) : null
  const Donut = ({ data, total, center }) => (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ width: 200, height: 200, position: 'relative' }}>
        <ResponsiveContainer><PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={92} paddingAngle={1.5} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
          {data.map(d => <Cell key={d.name} fill={d.color} />)}</Pie><Tooltip content={<Tip />} /></PieChart></ResponsiveContainer>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ fontSize: 18, fontWeight: 900, color: '#15183A' }}>{short(total)}</div><div style={{ fontSize: 10, color: '#5B607E' }}>{center}</div>
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 180 }}>
        {data.map(d => (
          <div key={d.name} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: '1px solid #F0F1F7', fontSize: 13 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: d.color, flex: 'none' }} />
            <span style={{ flex: 1, color: '#15183A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
            <span style={{ color: '#5B607E', fontVariantNumeric: 'tabular-nums' }}>{short(d.value)}</span>
            <span style={{ width: 46, textAlign: 'right', fontWeight: 700, color: '#15183A', fontVariantNumeric: 'tabular-nums' }}>{pct(d.value, total).toFixed(0)}%</span>
          </div>
        ))}
      </div>
    </div>
  )

  if (loading) return <div style={{ ...card, color: '#5B607E', fontSize: 13, marginBottom: 16 }}>Loading {monthName} analysis…</div>
  if (err) return <div style={{ ...card, color: '#B93A16', fontSize: 13, marginBottom: 16 }}>Could not load the month analysis: {err}</div>
  if (!sales.length) return null

  const sortedProducts = [...A.products].sort((a, b) => prodSort === 'margin' ? b.margin - a.margin : prodSort === 'qty' ? b.qty - a.qty : prodSort === 'sales' ? b.sales - a.sales : b.revenue - a.revenue)
  const top10 = [...A.products].sort((a, b) => b.revenue - a.revenue).slice(0, 10).map(p => ({ ...p, label: lbl(p) }))
  const freq = [...A.products].sort((a, b) => b.sales - a.sales || b.qty - a.qty).slice(0, 8)
  const maxFreq = Math.max(1, ...freq.map(p => p.sales))
  const segName = { A: 'A · Key', B: 'B · Regular', C: 'C · Occasional' }
  const segDesc = { A: 'Bring the first 70% of customer sales', B: 'Next 20% of customer sales', C: 'Last 10% of customer sales' }

  const Highlight = ({ icon, title, main, sub, extra, color }) => (
    <div style={{ ...card, borderTop: `4px solid ${color}` }}>
      <div style={{ fontSize: 10, color: '#5B607E', letterSpacing: 0.8, fontWeight: 700 }}>{icon} {title}</div>
      <div style={{ fontSize: 17, fontWeight: 800, color: '#15183A', marginTop: 8, lineHeight: 1.2 }}>{main || '—'}</div>
      {sub && <div style={{ fontSize: 12, color: '#2D2F8F', fontWeight: 700, marginTop: 4 }}>{sub}</div>}
      {extra && <div style={{ fontSize: 12, color: '#5B607E', marginTop: 4 }}>{extra}</div>}
    </div>
  )

  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: '#15183A', margin: '6px 0 12px' }}>📊 {monthName} {year} analysis</div>

      {/* Highlights */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 12, marginBottom: 16 }}>
        <Highlight icon="🏆" title="TOP CLIENT" color="#2D2F8F" main={A.topClient?.name} sub={A.topClient && fmt(Math.round(A.topClient.revenue))}
          extra={A.topClient && `${A.topClient.n} purchase${A.topClient.n !== 1 ? 's' : ''} · ${pct(A.topClient.revenue, A.totRev).toFixed(0)}% of month sales${A.topClient.phone ? ' · ' + A.topClient.phone : ''}`} />
        <Highlight icon="🔁" title="MOST FREQUENTLY BOUGHT" color="#1baf7a" main={A.topFreq && lbl(A.topFreq)} sub={A.topFreq && `In ${A.topFreq.sales} sales`}
          extra={A.topFreq && `${A.topFreq.qty} units · ${fmtK(A.topFreq.revenue)}`} />
        <Highlight icon="💎" title="HIGHEST PROFIT MARGIN" color="#eda100" main={A.topMargin && lbl(A.topMargin)} sub={A.topMargin && `${A.topMargin.margin.toFixed(0)}% margin`}
          extra={A.topMargin ? `${fmtK(A.topMargin.profit)} profit on ${fmtK(A.topMargin.revenue)} · sold ${A.topMargin.sales}×` : `Needs a product sold at least ${A.minSales} times`} />
        <Highlight icon="🏷" title="TOP CATEGORY" color="#eb6834" main={A.topCat?.name} sub={A.topCat && `${pct(A.topCat.revenue, A.itemsRev).toFixed(0)}% of revenue`}
          extra={A.topCat && `${fmtK(A.topCat.revenue)} · ${A.topCat.margin.toFixed(0)}% margin`} />
      </div>

      {/* Category contribution */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(380px,1fr))', gap: 12, marginBottom: 16 }}>
        <div style={card}><p style={h}>REVENUE SHARE BY CATEGORY</p><Donut data={A.catPie} total={A.itemsRev} center="revenue" /></div>
        <div style={card}>
          <p style={h}>REVENUE VS PROFIT BY CATEGORY</p>
          <div style={{ height: 260 }}>
            <ResponsiveContainer><BarChart data={A.cats.slice(0, 8)} margin={{ top: 4, right: 8, left: 4, bottom: 40 }} barGap={2}>
              <CartesianGrid vertical={false} stroke="#EEF0F6" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#5B607E' }} interval={0} angle={-25} textAnchor="end" tickLine={false} axisLine={{ stroke: '#DCDFEC' }} />
              <YAxis tickFormatter={short} tick={{ fontSize: 11, fill: '#5B607E' }} tickLine={false} axisLine={false} width={44} />
              <Tooltip content={<Tip />} cursor={{ fill: 'rgba(45,47,143,.05)' }} />
              <Legend verticalAlign="top" height={26} content={RPLegend} />
              <Bar dataKey="revenue" name="Revenue" fill={REV} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
              <Bar dataKey="profit" name="Profit" fill={PROF} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
            </BarChart></ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top products clustered bars */}
      <div style={{ ...card, marginBottom: 16 }}>
        <p style={h}>TOP 10 PRODUCTS · REVENUE VS PROFIT</p>
        <div style={{ height: Math.max(220, top10.length * 38 + 40) }}>
          <ResponsiveContainer><BarChart data={top10} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 4 }} barGap={2}>
            <CartesianGrid horizontal={false} stroke="#EEF0F6" />
            <XAxis type="number" tickFormatter={short} tick={{ fontSize: 11, fill: '#5B607E' }} tickLine={false} axisLine={{ stroke: '#DCDFEC' }} />
            <YAxis type="category" dataKey="label" width={250} tick={{ fontSize: 11, fill: '#15183A' }} tickLine={false} axisLine={false} />
            <Tooltip content={<Tip />} cursor={{ fill: 'rgba(45,47,143,.05)' }} />
            <Legend verticalAlign="top" height={26} content={RPLegend} />
            <Bar dataKey="revenue" name="Revenue" fill={REV} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
            <Bar dataKey="profit" name="Profit" fill={PROF} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
          </BarChart></ResponsiveContainer>
        </div>
      </div>

      {/* Frequent + margin lists */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(380px,1fr))', gap: 12, marginBottom: 16 }}>
        <div style={card}>
          <p style={h}>🔁 MOST FREQUENTLY PURCHASED (NUMBER OF SALES)</p>
          {freq.map((p, i) => (
            <div key={i} style={{ padding: '6px 0', borderBottom: '1px solid #F0F1F7' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span style={{ color: '#15183A', fontWeight: 600 }}>{i + 1}. {p.name}{p.part && <span style={{ color: '#2D2F8F', fontSize: 11, fontWeight: 700 }}> · {p.part}</span>}</span>
                <span style={{ fontWeight: 800, color: '#15183A' }}>{p.sales}×</span>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: '#EEF0F6', marginTop: 5, overflow: 'hidden' }}><div style={{ width: `${pct(p.sales, maxFreq)}%`, height: 6, background: '#1baf7a', borderRadius: 3 }} /></div>
            </div>
          ))}
        </div>
        <div style={card}>
          <p style={h}>💎 HIGHEST PROFIT MARGIN <span style={{ fontWeight: 400, letterSpacing: 0 }}>(sold at least {A.minSales}×)</span></p>
          {A.marginList.slice(0, 8).map((p, i) => (
            <div key={i} style={{ padding: '6px 0', borderBottom: '1px solid #F0F1F7' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, gap: 8 }}>
                <span style={{ color: '#15183A', fontWeight: 600 }}>{i + 1}. {p.name}{p.part && <span style={{ color: '#2D2F8F', fontSize: 11, fontWeight: 700 }}> · {p.part}</span>}</span>
                <span style={{ fontWeight: 800, color: '#0B7A6C', whiteSpace: 'nowrap' }}>{p.margin.toFixed(0)}% <span style={{ fontWeight: 400, color: '#5B607E', fontSize: 11 }}>· {fmtK(p.profit)}</span></span>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: '#EEF0F6', marginTop: 5, overflow: 'hidden' }}><div style={{ width: `${Math.max(0, Math.min(100, p.margin))}%`, height: 6, background: '#eda100', borderRadius: 3 }} /></div>
            </div>
          ))}
          {!A.marginList.length && <div style={{ fontSize: 13, color: '#5B607E' }}>No product sold {A.minSales}+ times this month yet.</div>}
        </div>
      </div>

      {/* Customers */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(380px,1fr))', gap: 12, marginBottom: 16 }}>
        <div style={card}>
          <p style={h}>CUSTOMER SEGMENTS BY VALUE</p>
          <Donut data={A.segs.filter(s => s.revenue > 0).map(s => ({ name: `${segName[s.k]} (${s.n})`, value: s.revenue, color: SEG[s.k] }))} total={A.custRev} center="named customers" />
          <div style={{ marginTop: 10, fontSize: 12, color: '#5B607E', lineHeight: 1.5 }}>
            {A.segs.map(s => <div key={s.k}><b style={{ color: SEG[s.k] }}>{s.k}</b>: {segDesc[s.k]} · {s.n} customer{s.n !== 1 ? 's' : ''}{s.n ? ` · avg ${fmtK(s.revenue / s.n)}` : ''}</div>)}
            {A.walkN > 0 && <div style={{ marginTop: 4 }}>🚶 Walk-in (no name): {A.walkN} sales · {fmtK(A.walkRev)} ({pct(A.walkRev, A.totRev).toFixed(0)}% of all sales)</div>}
          </div>
        </div>
        <div style={card}>
          <p style={h}>TOP CUSTOMERS</p>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr>{['#', 'Customer', 'Seg', 'Buys', 'Revenue', '% of sales'].map(x => <th key={x} style={{ textAlign: x === 'Customer' || x === '#' ? 'left' : 'right', fontSize: 10, color: '#5B607E', padding: '4px 4px 8px', borderBottom: '1px solid #DCDFEC' }}>{x.toUpperCase()}</th>)}</tr></thead>
            <tbody>
              {A.custs.slice(0, 10).map((c, i) => (
                <tr key={i} style={{ borderBottom: '1px solid #F0F1F7', background: i === 0 ? '#F3F3FC' : undefined }}>
                  <td style={{ padding: '7px 4px', color: '#5B607E' }}>{i === 0 ? '🏆' : i + 1}</td>
                  <td style={{ padding: '7px 4px', fontWeight: 600 }}>{c.name}{c.phone && <div style={{ fontSize: 11, color: '#8A8FAE', fontWeight: 400 }}>{c.phone}</div>}</td>
                  <td style={{ padding: '7px 4px', textAlign: 'right' }}><span style={{ background: SEG[c.seg], color: '#fff', borderRadius: 6, padding: '2px 7px', fontSize: 11, fontWeight: 800 }}>{c.seg}</span></td>
                  <td style={{ padding: '7px 4px', textAlign: 'right', color: '#5B607E' }}>{c.n}</td>
                  <td style={{ padding: '7px 4px', textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmtK(c.revenue)}</td>
                  <td style={{ padding: '7px 4px', textAlign: 'right', color: '#5B607E' }}>{pct(c.revenue, A.totRev).toFixed(0)}%</td>
                </tr>
              ))}
              {!A.custs.length && <tr><td colSpan={6} style={{ padding: 16, color: '#5B607E' }}>No named customers this month.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment mix + weekday */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(380px,1fr))', gap: 12, marginBottom: 16 }}>
        <div style={card}><p style={h}>HOW CUSTOMERS PAID</p><Donut data={A.payPie} total={A.totRev} center="sales" /></div>
        <div style={card}>
          <p style={h}>BEST DAYS OF THE WEEK</p>
          <div style={{ height: 240 }}>
            <ResponsiveContainer><BarChart data={[...A.dow.slice(1), A.dow[0]]} margin={{ top: 4, right: 8, left: 4, bottom: 4 }} barGap={2}>
              <CartesianGrid vertical={false} stroke="#EEF0F6" />
              <XAxis dataKey="d" tick={{ fontSize: 12, fill: '#5B607E' }} tickLine={false} axisLine={{ stroke: '#DCDFEC' }} />
              <YAxis tickFormatter={short} tick={{ fontSize: 11, fill: '#5B607E' }} tickLine={false} axisLine={false} width={44} />
              <Tooltip content={<Tip />} cursor={{ fill: 'rgba(45,47,143,.05)' }} />
              <Legend verticalAlign="top" height={26} content={RPLegend} />
              <Bar dataKey="revenue" name="Revenue" fill={REV} radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false} />
              <Bar dataKey="profit" name="Profit" fill={PROF} radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false} />
            </BarChart></ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* All products table */}
      <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', flexWrap: 'wrap', gap: 8 }}>
          <p style={{ ...h, margin: 0 }}>CONTRIBUTION BY PRODUCT (NAME · PART NUMBER) · {A.products.length} products</p>
          <div style={{ display: 'flex', gap: 6 }}>
            {[['revenue', 'Revenue'], ['margin', 'Margin'], ['qty', 'Qty'], ['sales', 'Times sold']].map(([k, l]) => (
              <button key={k} onClick={() => setProdSort(k)} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid', borderColor: prodSort === k ? '#2D2F8F' : '#DCDFEC', background: prodSort === k ? 'rgba(45,47,143,.1)' : '#fff', color: prodSort === k ? '#2D2F8F' : '#5B607E', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{l}</button>
            ))}
          </div>
        </div>
        <div style={{ maxHeight: 520, overflowY: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead style={{ position: 'sticky', top: 0, background: '#F6F7FB' }}><tr>{['Product', 'Part no.', 'Category', 'Qty', 'Sold', 'Revenue', 'Profit', 'Margin', 'Share'].map(x => <th key={x} style={{ textAlign: ['Product', 'Part no.', 'Category'].includes(x) ? 'left' : 'right', fontSize: 10, color: '#5B607E', padding: '9px 12px', borderBottom: '1px solid #DCDFEC', letterSpacing: 0.6 }}>{x.toUpperCase()}</th>)}</tr></thead>
            <tbody>
              {sortedProducts.map((p, i) => (
                <tr key={i} style={{ borderBottom: '1px solid #F0F1F7' }}>
                  <td style={{ padding: '8px 12px', fontWeight: 600 }}>{p.name}</td>
                  <td style={{ padding: '8px 12px', color: '#2D2F8F', fontWeight: 600, whiteSpace: 'nowrap' }}>{p.part || '—'}</td>
                  <td style={{ padding: '8px 12px', color: '#5B607E' }}>{p.category}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right' }}>{p.qty}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', color: '#5B607E' }}>{p.sales}×</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmt(Math.round(p.revenue))}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', color: p.profit >= 0 ? '#0B7A6C' : '#B93A16', fontVariantNumeric: 'tabular-nums' }}>{fmt(Math.round(p.profit))}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 700, color: p.margin >= 0 ? '#15183A' : '#B93A16' }}>{p.margin.toFixed(0)}%</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', minWidth: 110 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                      <div style={{ width: 56, height: 6, borderRadius: 3, background: '#EEF0F6', overflow: 'hidden' }}><div style={{ width: `${Math.min(100, pct(p.revenue, A.itemsRev) * 3)}%`, height: 6, background: REV }} /></div>
                      <span style={{ width: 38, color: '#5B607E', fontSize: 12 }}>{pct(p.revenue, A.itemsRev).toFixed(1)}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
