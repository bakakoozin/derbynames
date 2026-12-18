import { createSignal, onMount, Show } from 'solid-js'
import { useNavigate } from '@solidjs/router'
import { endSession, refreshSession, session } from '~/features/account/session'
import { messageOf } from '~/features/client'
import { contactBoxes } from "~/features/contact/model"
import { useConfirmation } from "~/ui/confirmation"
import { MenuLink } from '~/components/menu-link'

export function Menu() {

  const [isOpen, setIsOpen] = createSignal(false)
  const [flags, setFlags] = createSignal<{ premiumBadges?: boolean }>({})

  const [logoutBusy, setLogoutBusy] = createSignal(false)
  const [notice, setNotice] = createSignal('')
  const navigate = useNavigate()
  const confirm = useConfirmation()

  onMount(async () => {
    void refreshSession().catch(() => {})
    try {
      const res = await fetch('/api/feature-flags')
      const j = await res.json().catch(() => ({}))
      setFlags(j)
    } catch {
      setFlags({})
    }
  })

  const handleToggle = () => setIsOpen(!isOpen())
  const handleClose = () => setIsOpen(false)

  async function logout() {
    setLogoutBusy(true)
    setNotice('')
    try {
      if (await endSession(() => confirm({
        title: "Se déconnecter ?",
        message: "Un match est en cours ou des données Lineup restent à synchroniser. La copie locale sera supprimée.",
        action: "Se déconnecter",
      }))) {
        handleClose()
        navigate('/')
      }
    } catch (error) { setNotice(messageOf(error)) }
    finally { setLogoutBusy(false) }
  }

  return (
    <>
      <button
        type="button"
        class="fixed top-4 left-2 flex gap-1 flex-col z-50 md:hidden cursor-pointer"
        aria-label={isOpen() ? "Fermer le menu" : "Ouvrir le menu"}
        aria-expanded={isOpen()}
        aria-controls="main-navigation"
        onClick={handleToggle}
      >
        {
          Array(3).fill(0).map(() => <div class={`h-2 w-8 bg-dn-500`} />)
        }
      </button>
      <div data-open={isOpen()} class="
        z-30
          fixed inset-0 backdrop-filter backdrop-blur-sm
          bg-blur transition-color data-[open=false]:pointer-events-none
          data-[open=false]:opacity-0 md:opacity-0">
        <div class="fixed inset-0 bg-dn-500 opacity-10" />
      </div>
      <nav
        id="main-navigation"
        aria-label="Navigation principale"
        data-open={isOpen()}
        class="
          z-30 md:z-10
          flex flex-col gap-2 px-2 pb-2 pr-4 md:pr-2 pt-14 md:pt-2
          fixed md:relative top-0 bottom-0 left-0 bg-dn-100 overflow-y-auto
          transition-all data-[open=false]:-left-full
          md:data-[open=false]:left-0
        ">
        <MenuLink link="/actions" text="AJOUTER / MODIFIER MON DERBY NAME" onClick={handleClose} />
        <div class='border-b border-dn-500 my-2' />
        {[{
          link: '/',
          text: 'LISTE DERBY NAMES'
        }, {
          link: '/clubs',
          text: 'CLUBS DE ROLLER DERBY'
        }, {
          link: '/historique',
          text: 'HISTORIQUE DERBY NAMES'
        }, ...(flags().premiumBadges ? [{
          link: '/badge-info',
          text: 'BADGE PREMIUM'
        }] : [])].map((link) => <MenuLink {...link} onClick={handleClose} />)}

        <div class='border-b border-dn-500 my-2' />
        <div role="group" aria-label="Actions du compte" class="grid gap-2">
          <MenuLink link="/compte" text="MON COMPTE" onClick={handleClose} />
          <Show when={session()}>
            <MenuLink link="/lineup" text="LINEUP" onClick={handleClose} />
            <Show when={session()?.admin}>
              <div role="group" aria-labelledby="admin-navigation" class="grid gap-2">
                <span id="admin-navigation" class="text-sm font-bold">Administration</span>
                <MenuLink link="/admin/sauvegardes" text="Sauvegardes" onClick={handleClose} />
                {Object.values(contactBoxes).map(({ href, label }) => <MenuLink link={href} text={label} onClick={handleClose} />)}
              </div>
            </Show>
            <button type="button" class="btn" onClick={logout} disabled={logoutBusy()}>Se déconnecter</button>
            <p role="status" class="empty:hidden">{notice()}</p>
          </Show>
        </div>
        <div class='border-b border-dn-500 my-2' />
        {[{
          link: '/contact',
          text: 'Contact'
        }, {
          link: '/legal',
          text: 'Mentions légales'
        }].map((link) => <MenuLink {...link} onClick={handleClose} />)}
      </nav>
    </>
  )
}
