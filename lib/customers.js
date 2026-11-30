import { supabase } from './supabase'

// Match phones in any format: 0713 631 660 = 0713631660 = +255713631660
export const phoneNorm = p => {
  let d = String(p || '').replace(/\D/g, '')
  if (d.startsWith('255') && d.length === 12) d = '0' + d.slice(3)
  else if (d.length === 9 && /^[67]/.test(d)) d = '0' + d
  return d
}

export async function findCustomerByPhone(shopId, phone) {
  const n = phoneNorm(phone)
  if (n.length < 9) return null
  const pat = '%' + n.slice(-9).split('').join('%') + '%'
  const { data } = await supabase.from('customers').select('*').eq('shop_id', shopId).ilike('phone', pat).limit(20)
  const hits = (data || []).filter(c => phoneNorm(c.phone) === n).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))
  return hits[0] || null
}

export async function findOrCreateCustomer(shopId, name, phone) {
  const { data, error } = await supabase.rpc('td_find_or_create_customer', { p_shop: shopId, p_name: name || null, p_phone: phone || null })
  if (!error && Array.isArray(data) && data[0]) return data[0]
  const found = await findCustomerByPhone(shopId, phone)
  if (found) return found
  const { data: nc } = await supabase.from('customers').insert({ shop_id: shopId, name: (name || '').trim() || 'Customer', phone: (phone || '').trim() || null, total_spent: 0, visit_count: 0 }).select().single()
  return nc || null
}
