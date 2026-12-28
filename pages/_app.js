import '../styles/globals.css'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import { supabase } from '../lib/supabase'
import { loadModules, ownedShop, isPlatformAdmin, loadFeatures, featureOn, PAGE_FEATURE } from '../lib/store'

const PUBLIC = ['/', '/auth/login', '/auth/register', '/invest']

const ROLE_ROUTES = {
  shop_admin:  '/dashboard',
  super_admin: '/dashboard',
  cashier:     '/cashier',
  sales_rep:   '/rep',
  shop_clerk:  '/store/shop',
  storekeeper: '/store/release',
}

// Pages each role is allowed to access. A path ending in '$' must match
// exactly; any other path also allows its sub-pages.
const ROLE_ALLOWED = {
  shop_admin:  ['/dashboard', '/branches', '/sales', '/stock', '/warehouse', '/customers', '/orders', '/expenses', '/credit', '/loans', '/whatsapp', '/reports', '/reports/monthly', '/team', '/settings', '/vendors', '/batches', '/investors', '/store'],
  super_admin: ['/dashboard', '/branches', '/sales', '/stock', '/warehouse', '/customers', '/orders', '/expenses', '/credit', '/loans', '/whatsapp', '/reports', '/reports/monthly', '/team', '/settings', '/vendors', '/batches', '/investors', '/store'],
  cashier:     ['/cashier', '/store$', '/store/shop'],
  sales_rep:   ['/rep'],
  shop_clerk:  ['/store$', '/store/shop'],
  storekeeper: ['/store$', '/store/release'],
}
// Owner pages for a shop that has Store but not POS
const KIBALI_ONLY_ADMIN = ['/store', '/stock', '/team', '/settings']
// Staff in a Store-only shop: a cashier works as a shop clerk; sales reps have no Store screen
const KIBALI_ONLY_STAFF = { cashier: ['/store$', '/store/shop'], sales_rep: ['/store$'] }

// Role + modules are cached per user so route changes don't re-query
let access = null
async function getAccess(userId) {
  if (access?.userId === userId) return access
  const { data: prof } = await supabase.from('app_users').select('role,shop_id').eq('id', userId).single()
  const shopId = prof?.shop_id || (await ownedShop(userId))?.id
  const modules = await loadModules(shopId)
  // Serengeti Labs admin account with no shop (e.g. admin@thedashboard.co.tz): admin pages only
  const platformOnly = !shopId && await isPlatformAdmin()
  access = { userId, role: prof?.role || 'shop_admin', modules, shopId, platformOnly }
  return access
}
const matches = (path, p) => p.endsWith('$') ? path === p.slice(0, -1) : path.startsWith(p)

export default function App({ Component, pageProps }) {
  const router = useRouter()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      const pub = PUBLIC.includes(router.pathname)

      if (!session && !pub) {
        // remember where they were going (e.g. /admin/shops) so login can return there
        const next = router.asPath && router.asPath !== '/' ? '?next=' + encodeURIComponent(router.asPath) : ''
        router.push('/auth/login' + next)
        return
      }

      if (session) {
        const { role, modules, platformOnly } = await getAccess(session.user.id)
        const isAdmin = role === 'shop_admin' || role === 'super_admin'
        const kibaliShop = !modules.pos && modules.kibali
        const kibaliOnly = isAdmin && kibaliShop
        const staffOverride = kibaliShop && !isAdmin ? KIBALI_ONLY_STAFF[role] : null
        const homeRoute = platformOnly ? '/admin/shops' : kibaliOnly ? '/store/owner' : staffOverride ? (role === 'cashier' ? '/store/shop' : '/store') : (ROLE_ROUTES[role] || '/dashboard')
        const allowed = platformOnly ? ['/admin'] : kibaliOnly ? KIBALI_ONLY_ADMIN : (staffOverride || ROLE_ALLOWED[role] || ['/dashboard'])

        // Redirect from login page to home
        if (router.pathname === '/auth/login') {
          const next = typeof router.query.next === 'string' && /^\/(?!\/)/.test(router.query.next) ? router.query.next : ''
          router.push(next || homeRoute)
          return
        }

        // Block access to pages this role can't see
        if (!pub) {
          const basePath = '/' + router.pathname.split('/')[1]
          const canAccess = allowed.some(p => matches(router.pathname, p)) ||
            (router.pathname.startsWith('/admin') && await isPlatformAdmin())
          // Feature switched off in Serengeti Admin: treat the page as not allowed
          const feat = PAGE_FEATURE[router.pathname]
          if (canAccess && feat && access.shopId && !featureOn(await loadFeatures(access.shopId), feat)) {
            router.replace(homeRoute); return
          }
          if (!canAccess) {
            router.push(homeRoute)
            return
          }
        }
      }

      setReady(true)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === 'SIGNED_OUT') { access = null; router.push('/auth/login') }
      if (e === 'SIGNED_IN') access = null
    })
    return () => subscription.unsubscribe()
  }, [router.pathname])

  if (!ready) return (<><Head>
      {/* Phones use their real screen width (without this iPhone draws the page 980px wide and shrinks it) */}
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta name="theme-color" content="#2D2F8F" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-title" content="TheDashboard" />
    </Head>
    <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:'100vh',background:'#F6F7FB'}}>
      <div style={{width:36,height:36,border:'3px solid #DCDFEC',borderTopColor:'#2D2F8F',borderRadius:'50%',animation:'spin 0.8s linear infinite'}}/>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div></>
  )
  return <><Head>
      {/* Phones use their real screen width (without this iPhone draws the page 980px wide and shrinks it) */}
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta name="theme-color" content="#2D2F8F" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-title" content="TheDashboard" />
    </Head><Component {...pageProps} /></>
}
